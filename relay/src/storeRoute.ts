// The record's HTTP side (docs/backend.md#the-record), free of the Workers runtime so it is unit-testable. The Worker
// checks the origin, the method, the size, that an `/api` body carries a person's key (a bounded scan, keyGate) and an
// `/admin` request a signature of the right shape and time, and hands the body on: the parsing, the key's and the
// signature's own checks and the JSON reply happen in the Durable Object, whose CPU budget is far larger than the Free
// plan's ~10 ms per Worker request.
// - `POST /api`: the app's and the Shortcut's requests, one body (`{key, action, ...}` as text/plain JSON, a simple
//   request: no preflight from a page, no key in a URL or a header); every reply is JSON with status 200 (`{ok:false,
//   error}` included), so a client tells a refusal from an outage.
// - `POST /admin`: the record tool's operations (relay/scripts/record.ts: counts, bookmarks, restore, a new epoch, a dump, a load, the log, the weather), signed (sign.ts): only who holds both keys can sign.
// Each `/api` request is timed here (the wall time of the record's answer: in a Worker the clock moves only across
// I/O, so this is the round trip to the object, its queue and its work) and handed to `onReq` with the record's meta
// (reqMeta.ts): the relay's `req` event in the log (docs/ops/observability.md).
import { corsRoute, keyOwner, KEY_RE, type Keys } from './auth.ts';
import { digestHex } from './bytes.ts';
import type { Who } from '../../app/src/lib/contract/api.ts';
import { SIG_HEADER, TIME_HEADER, VIA_HEADER, sigShaped, verifyAdmin } from './sign.ts';
import { textCapped } from './body.ts';
import { ipNet, ipOf } from './gate.ts';
import { MAX_BODY_CHARS } from '../../app/src/lib/contract/api.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { isLogId, LOG_ACTIONS } from '../../app/src/lib/contract/log.ts';
import { errName } from './log.ts';
import type { ReqMeta } from './reqMeta.ts';
import { PAIR_BODY_MAX } from './finPair.ts';
import { WindowCounter } from './limit.ts';

/** What the routes need from the store (the Durable Object's RPC methods). */
export interface StoreRoom {
  /** An `/api` body → its JSON reply, with the request's meta for the log (reqMeta.ts). */
  apiMeta(text: string): Promise<{ body: string; meta: ReqMeta }> | { body: string; meta: ReqMeta };
  /** A signed `/admin` body → the status and the JSON reply; `via` the tool that sent it (its audit's). */
  adminSigned(text: string, t: string | null, sig: string | null, via?: string | null): Promise<{ status: number; body: string }> | { status: number; body: string };
}

const ADMIN_MAX_CHARS = 4_000_000;

/** A `"key"` member of a body and its string value, the name in any JSON spelling (each letter itself or its `\u00XX`
 *  escape: `"k\u0065y"` is the key to JSON.parse, so it is to the gate too) and the value as written (escapes decoded by
 *  keyValue; a key is 32–128 hex characters, ≤ 768 escaped). Inside a JSON string a quote is escaped, so this never
 *  matches text in a value; a nested object's `key` (a pref's: a name, never hex) is matched but isn't a key's shape. */
const KEY_FIELD = /"(?:k|\\u006[bB])(?:e|\\u0065)(?:y|\\u0079)"\s*:\s*"((?:[^"\\]|\\.){1,800})"/g;
/** A `"key"` member's value as JSON.parse reads it, when it has a key's shape; else null. */
function keyValue(raw: string): string | null {
  let v: unknown = raw;
  if (raw.includes('\\')) {
    try {
      v = JSON.parse(`"${raw}"`);
    } catch {
      return null;
    }
  }
  return typeof v === 'string' && KEY_RE.test(v) ? v : null;
}
/** A body without a key at all that still goes on to the record: keyless `health`, a `pairredeem` (so as large as the
 *  record takes one), or small junk it refuses. */
const KEYLESS_MAX = PAIR_BODY_MAX;

/**
 * Whether a body may go on to the record (the Worker's check, before it spends a Durable Object request): one of its
 * first 8 `"key"` members is a person's key (`who`), or it has none and is small (keyless `health`, `pairredeem`). A
 * bounded scan, not a parse: the record parses and checks the key again. Refused: `ok` false and the first key it
 * presented, if any.
 */
function keyGate(text: string, keys: Keys): { ok: boolean; seen?: string; who?: Who } {
  let n = 0, seen: string | undefined;
  for (const m of text.matchAll(KEY_FIELD)) {
    const key = keyValue(m[1]);
    if (key === null) continue;
    const who = keyOwner(key, keys);
    if (who) return { ok: true, who };
    seen ??= key;
    if (++n >= 8) return { ok: false, seen };
  }
  return { ok: n === 0 && text.length <= KEYLESS_MAX, seen };
}

/** A literal as JSON may spell it: each letter or `_` itself or its `\u00XX` escape (any case), for finGate. */
const jsonLit = (s: string): string => [...s].map((c) => `(?:${c}|\\\\u00${c.charCodeAt(0).toString(16)})`).join('');
/** The money in a body (contract/finSlot.ts FIN_AUDIENCE: every `fin_*` type the members' or an owner's): an op of a
 *  `fin_*` type, a snapshot of any `kinds` (each is the money's: SNAPSHOT_KINDS `fin`, `bank`), its history (`finlog`),
 *  a pairing code asked for. */
const FIN_GATE = new RegExp(`"${jsonLit('type')}"\\s*:\\s*"${jsonLit('fin_')}|"${jsonLit('kinds')}"\\s*:|"${jsonLit('action')}"\\s*:\\s*"(?:${jsonLit('paircode')}|${jsonLit('finlog')})"`, 'i');

/**
 * Whether a body asks for the money (finGate's first layer: the guest's key is refused it here, before the record
 * parses the batch; the record's own rule, contract/guest.ts audienceSees / membersOnly, is the second). A scan of the text, escapes too, so
 * no spelling of `fin_` slips by; a member's body is never scanned. @public (test/finance.test.ts)
 */
export const finGate = (text: string): boolean => FIN_GATE.test(text);

/** A presented key's hash as the log keeps it (`kh`): the first 4 hex of its SHA-256 (lower case, as keys compare), never
 *  the key. */
const keyHash = (key: string): Promise<string> => digestHex(key.toLowerCase(), 2);

/** A refused body's action and ids for its `req` row (which caller a stale key is: a Shortcut's ingest, an old app),
 *  parsed only when small (the Worker's CPU: a refused body is a few hundred bytes). */
function callerOf(text: string): { action: string; rid: string | null; sid: string | null } {
  let b: unknown = null;
  try {
    b = text.length <= 8_192 ? JSON.parse(text) : null;
  } catch {
    b = null;
  }
  const o = isRec(b) ? b : {};
  return { action: (LOG_ACTIONS as readonly unknown[]).includes(o.action) ? String(o.action) : 'other', rid: isLogId(o.rid) ? o.rid : null, sid: isLogId(o.sid) ? o.sid : null };
}

/** Pairing redeems a minute from one address (CF-Connecting-IP), shed in the Worker before the record's own ceiling
 *  (finance.ts PAIR_TRIES_PER_MINUTE, everyone's together): one sender's junk never uses up everyone's minute. */
export const PAIR_IP_PER_MINUTE = 5;
/** The addresses one isolate counts in a minute at most (past it the count starts over: the record's ceiling holds). */
const PAIR_IPS_MAX = 10_000;
/** A redeem's place in its address's minute: `ok` on to the record, else refused `busy` (`log`: the minute's first
 *  refusal, the only one logged). */
export type PairIp = (ip: string) => { ok: boolean; log: boolean };

/** The Worker's per-address count of `pairredeem` (in the isolate's memory: an eviction or another isolate only forgives
 *  a minute; the record's global ceiling is the bound). @public (index.ts, test/finance.test.ts) */
export function pairLimiter(now: () => number = Date.now): PairIp {
  const n = new WindowCounter(60_000, PAIR_IPS_MAX), refused = new WindowCounter(60_000);
  return (ip) => {
    const t = now();
    if (n.hit(ip, t) <= PAIR_IP_PER_MINUTE) return { ok: true, log: false };
    return { ok: false, log: refused.hit('', t) === 1 };
  };
}

/** Whether a small body is a `pairredeem` (parsed: it is at most PAIR_BODY_MAX, so any spelling of the action counts). */
function isRedeem(text: string): boolean {
  try {
    const b: unknown = JSON.parse(text);
    return isRec(b) && b.action === 'pairredeem';
  } catch {
    return false;
  }
}

/** A request's `req` event, with its wall time (ms). */
export type OnReq = (meta: ReqMeta, ms: number) => void;

/** `pairIp`: the per-address count of pairing redeems (pairLimiter; none: not counted here). */
/** The Worker's own refusals of `/api` bodies (too large, no person's key, the guest's money), each kind (key hash,
 *  action, status) logged at most once a minute per isolate, the ones between folded into the next line's `same`: an
 *  Origin-less loop of junk posts costs the log a row a minute, never its day's info cap (~4,000 such rows once
 *  closed the relay's info bucket till 00:00 UTC, every phone's `req` line with it). */
const refusedReq = new Map<string, { n: number; at: number }>();
const REFUSED_MS = 60_000, REFUSED_KINDS_MAX = 500;
function refusedOnce(onReq: OnReq | undefined, m: ReqMeta, ms: number, now = Date.now()): void {
  const k = `${m.kh ?? ''}|${m.action}|${m.st}`, c = refusedReq.get(k) ?? { n: 0, at: -Infinity };
  c.n++;
  if (now - c.at >= REFUSED_MS) {
    onReq?.({ ...m, ...(c.n > 1 ? { same: c.n } : {}) }, ms);
    c.n = 0;
    c.at = now;
  }
  if (!refusedReq.has(k) && refusedReq.size >= REFUSED_KINDS_MAX) refusedReq.clear();
  refusedReq.set(k, c);
}
/** Tests: forget the refusals' minutes. */
export const resetRefusedReq = (): void => refusedReq.clear();

export async function apiRoute(req: Request, allowed: string, store: () => StoreRoom, onReq?: OnReq, keys?: Keys, pairIp?: PairIp): Promise<Response> {
  const headers = corsRoute(req, allowed, 'Content-Type');
  if (headers instanceof Response) return headers;
  // the request id echoed (the phone sent it in the body: its failure joins the relay's `req` row); the page's resource
  // timing opened to it (Timing-Allow-Origin: the phases of a slow call, the phone's api.* `pre` … `dl`)
  const tao: Record<string, string> = headers['Access-Control-Allow-Origin'] ? { 'Timing-Allow-Origin': headers['Access-Control-Allow-Origin'] } : {};
  const json = (body: string, rid?: string | null) => new Response(body, {
    headers: { ...headers, ...tao, 'Content-Type': 'application/json', ...(rid ? { 'X-Request-Id': rid, ...(headers['Access-Control-Allow-Origin'] ? { 'Access-Control-Expose-Headers': 'X-Request-Id' } : {}) } : {}) }
  });
  const t0 = Date.now();
  const bare = (st: string, inB: number, exc?: string): ReqMeta => ({ action: 'other', st, role: null, rid: null, sid: null, inB, outB: 0, ...(exc ? { exc } : {}) });
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY_CHARS * 4) {
    refusedOnce(onReq, bare('too_large', Number(req.headers.get('Content-Length'))), 0);
    return json('{"ok":false,"error":"too_large"}');
  }
  // (read no further than the cap: a chunked body has no Content-Length to refuse it by)
  const text = await textCapped(req, MAX_BODY_CHARS);
  if (text === null) {
    refusedOnce(onReq, bare('too_large', MAX_BODY_CHARS), Date.now() - t0);
    return json('{"ok":false,"error":"too_large"}');
  }
  // no person's key: refused here (a stranger's body never reaches the record), its key's hash in the log
  const gate: ReturnType<typeof keyGate> = keys ? keyGate(text, keys) : { ok: true };
  if (!gate.ok) {
    refusedOnce(onReq, { ...bare('unauthorized', text.length), ...callerOf(text), ...(gate.seen ? { kh: await keyHash(gate.seen) } : {}) }, Date.now() - t0);
    return json('{"ok":false,"error":"unauthorized"}');
  }
  // a pairing redeem: counted by its network here (ipNet, as every limit: a rotating IPv6 /64 is one), before the
  // record (pairLimiter), whatever key it carries (the record refuses a key-bearing or larger one before its shared
  // count: finance.ts redeem); off Cloudflare (tests, a local run) the header is missing and they share one count
  if (pairIp && text.length <= PAIR_BODY_MAX && isRedeem(text)) {
    const r = pairIp(ipNet(ipOf(req)) || 'local');
    if (!r.ok) {
      if (r.log) onReq?.({ ...bare('busy', text.length), action: 'pairredeem' }, Date.now() - t0);
      return json('{"ok":false,"error":"busy"}');
    }
  }
  // the guest's key and the shared money: refused here, before the record parses a byte (finGate)
  if (gate.who === 'G' && finGate(text)) {
    refusedOnce(onReq, { ...bare('forbidden', text.length), ...callerOf(text), role: 'G', why: 'fin' }, Date.now() - t0);
    return json('{"ok":false,"error":"forbidden","detail":"members only"}');
  }
  try {
    const r = await store().apiMeta(text);
    onReq?.(r.meta, Date.now() - t0);
    return json(r.body, r.meta.rid);
  } catch (e) {
    // its class only: a message can quote the body
    console.error('api', errName(e));
    onReq?.(bare('unavailable', text.length, errName(e)), Date.now() - t0);
    return json('{"ok":false,"error":"unavailable"}');
  }
}

/** `onRefuse`: a request refused here (the log's counted `admin.refused`: index.ts refusal). */
export async function adminRoute(req: Request, store: () => StoreRoom, keys: Keys, now: () => number = Date.now, onRefuse?: (why: 'shape' | 'size' | 'sig') => void): Promise<Response> {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: { Allow: 'POST' } });
  const unauthorized = (why: 'shape' | 'sig') => (onRefuse?.(why), new Response('unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } }));
  const tooLarge = () => (onRefuse?.('size'), new Response('too large', { status: 413 }));
  const t = req.headers.get(TIME_HEADER), sig = req.headers.get(SIG_HEADER);
  if (!sigShaped(t, sig, now())) return unauthorized('shape');
  const text = await textCapped(req, ADMIN_MAX_CHARS);
  if (text === null) return tooLarge();
  // the signature itself, here too (the record checks it again): a forged one never spends a Durable Object request
  if (!(await verifyAdmin(keys, t, sig, text, now()))) return unauthorized('sig');
  const r = await store().adminSigned(text, t, sig, req.headers.get(VIA_HEADER));
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.status === 200 ? 'application/json' : 'text/plain', 'Cache-Control': 'no-store' } });
}
