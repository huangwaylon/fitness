// Who may connect: the person keys (Worker secrets KEY_A / KEY_B, the members', and KEY_C, the guest's:
// docs/backend.md#the-guest) and the page origins a browser may open the socket from. The origin check only keeps other
// sites' pages out; the key is the authentication.
import type { Who } from '../../app/src/lib/contract/live-protocol.ts';
import { ROOM_PROTOCOL, sameKey, ticketIn, ticketOwner } from '../../app/src/lib/contract/ticket.ts';

export interface Keys {
  KEY_A?: string;
  KEY_B?: string;
  /** The guest's key (role `guest`: who `G`). Unset: no guest. */
  KEY_C?: string;
  /** The places pull's admin secret (sign.ts placesSecret): never a person's key. Unset: that path off. */
  PLACES_KEY?: string;
}

/** Whose key this is (`G`: the guest's), or null. An unset or empty secret matches nothing, so a relay without secrets lets nobody in. */
export function keyOwner(key: string, keys: Keys): Who | null {
  const k = key.toLowerCase();
  const a = keys.KEY_A?.trim().toLowerCase();
  const b = keys.KEY_B?.trim().toLowerCase();
  const c = keys.KEY_C?.trim().toLowerCase();
  if (a && sameKey(k, a)) return 'A';
  if (b && sameKey(k, b)) return 'B';
  if (c && sameKey(k, c)) return 'G';
  return null;
}

/** A key's shape (32–128 hex, either case). */
export const KEY_RE = /^[0-9a-fA-F]{32,128}$/;
/** Whose key a body's `key` is (a string of the key's shape), or null. */
export const roleOfKey = (key: unknown, keys: Keys): Who | null => (typeof key === 'string' && KEY_RE.test(key) ? keyOwner(key, keys) : null);

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/** The page origins allowed to open the socket: the listed ones (ALLOWED_ORIGINS, comma-separated) and localhost. */
export function originAllowed(origin: string | null, allowed: string): boolean {
  if (!origin) return false;
  if (LOCAL.test(origin)) return true;
  return allowed.split(',').map((s) => s.trim()).filter(Boolean).includes(origin);
}

/** CORS for a page on an allowed origin (a request without an Origin, a Shortcut's or a server's, needs none); null:
 *  refused (403). */
export function corsOf(origin: string | null, allowed: string): Record<string, string> | null {
  if (!origin) return {};
  return originAllowed(origin, allowed) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : null;
}

/** A CORS preflight's answer (204): `headers` (corsOf's, and any the route adds) with the methods and request
 *  headers allowed, cached a day. */
export function preflight(headers: Record<string, string>, methods: string, allow: string): Response {
  return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': methods, 'Access-Control-Allow-Headers': allow, 'Access-Control-Max-Age': '86400' } });
}

/** A page-facing route's opening: refused (403) off an allowed origin, the preflight (204, `allow`: the request headers
 *  allowed), 405 for any method but `method`; else the headers to answer with (CORS, Cache-Control `cache`). */
export function corsRoute(req: Request, allowed: string, allow: string, method: 'GET' | 'POST' = 'POST', cache = 'no-store'): Record<string, string> | Response {
  const cors = corsOf(req.headers.get('Origin'), allowed);
  if (!cors) return new Response('forbidden', { status: 403 });
  const headers = { ...cors, 'Cache-Control': cache };
  if (req.method === 'OPTIONS') return preflight(headers, method, allow);
  if (req.method !== method) return new Response('method not allowed', { status: 405, headers: { ...headers, Allow: method } });
  return headers;
}

/** A JSON reply with `headers` (a string body sent as it is). */
export const jsonReply = (headers: Record<string, string>) => (body: object | string, status = 200): Response =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

/** What a keyed route is given: the page origins allowed and whose a key is (roleOfKey). */
export interface KeyedEnv {
  allowed: string;
  roleOf(key: string): Who | null;
}

/** A page-facing route a person's key opens (`Authorization: Bearer <key>`, the guest's too): corsRoute's opening
 *  (`allow` by default `Authorization, Content-Type`), then `off` (503 `off`), then the key (401 `unauthorized`); else
 *  the role, the headers and their JSON reply. */
export function keyedRoute(req: Request, env: KeyedEnv, o: { method?: 'GET' | 'POST'; allow?: string; cache?: string; off?: boolean } = {}): { role: Who; headers: Record<string, string>; json: ReturnType<typeof jsonReply> } | Response {
  const headers = corsRoute(req, env.allowed, o.allow ?? 'Authorization, Content-Type', o.method, o.cache);
  if (headers instanceof Response) return headers;
  const json = jsonReply(headers);
  if (o.off) return json({ ok: false, error: 'off' }, 503);
  const role = env.roleOf(bearerOf(req));
  if (!role) return json({ ok: false, error: 'unauthorized' }, 401);
  return { role, headers, json };
}

/** The token of a request's `Authorization: Bearer <token>` ('' without one). */
export function bearerOf(req: Request): string {
  const auth = req.headers.get('Authorization') ?? '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

/** Whether `token` is the service token `secret` (a Worker secret: unset or empty matches nothing), in constant time:
 *  their SHA-256 digests compared, so of equal length whatever the input. */
export async function tokenOk(token: string, secret: string | undefined): Promise<boolean> {
  const want = secret?.trim();
  if (!want || !token) return false;
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(token), digest(want)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The header the Worker tells the room whose ticket a socket came with (never a client's: always set or removed here). */
export const TICKET_HEADER = 'X-Island-Ticket';

/**
 * The admission (relay review O3, the server half): a socket's request with a ticket among its subprotocols
 * (contract/ticket.ts) goes on marked with whose it is (TICKET_HEADER); one without a ticket, or with a bad or stale
 * one, is refused (null: 403) before it costs the room a request and a hello's alarm (2026-11-10, review 5: every
 * build since 11-05 sends one; since 11-24 a phone never opens one without: sync/live.ts connect).
 */
export async function admission(req: Request, keys: Keys, now: number): Promise<Request | null> {
  const t = ticketIn(req.headers.get('Sec-WebSocket-Protocol'));
  const who = t ? await ticketOwner(t, keys, now) : null;
  if (!who) return null;
  const headers = new Headers(req.headers);
  headers.set(TICKET_HEADER, who);
  return new Request(req, { headers });
}

/** The subprotocol a socket's answer names: ROOM_PROTOCOL when it was offered, else the first offered (null: none). */
export function subprotocolOf(header: string | null): string | null {
  const offered = (header ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!offered.length) return null;
  return offered.includes(ROOM_PROTOCOL) ? ROOM_PROTOCOL : offered[0];
}
