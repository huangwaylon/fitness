// A public bot status read (ジム's Worker /status, メニュー's status.json): keyed.ts publicRead (no key, no header of ours: a
// simple request, no preflight), 20 s for the whole answer (a hung read would hold the page's 更新中 and the dot's read
// for the session). Never throws; a failure is logged as `logEvent` (the HTTP status, the phone's code `offline`
// `timeout` `http` `json`, ms), but not the caller's abort (the page left). `early`: a read begun already (gym/early.ts).
import { publicRead } from '#lib/keyed.ts';
import { log } from '#lib/sync/log.ts';
import type { BotReply } from './types.ts';

const TIMEOUT_MS = 20_000;

export type PublicReply<S> = { ok: true; status: S } | { ok: false; err: 'offline' | 'timeout' | 'http' | 'json'; http: number | null };

export async function fetchPublic<S>(url: string, logEvent: 'gym.fail' | 'kalori.fail', parse: (x: unknown) => S | null,
  o: { signal?: AbortSignal; cache?: RequestCache; early?: (signal: AbortSignal | undefined) => Promise<Response> | null } = {}): Promise<PublicReply<S> & BotReply<S>> {
  const c = await publicRead(url, { ...(o.signal ? { signal: o.signal } : {}), ...(o.cache ? { cache: o.cache } : {}), read: true, own: true }, TIMEOUT_MS, o.early);
  const s = c.ok ? parse(c.body) : null;
  const r: PublicReply<S> = s ? { ok: true, status: s }
    : c.res ? { ok: false, err: c.ok ? 'json' : 'http', http: c.res.status }
    : { ok: false, err: c.why === 'timeout' ? 'timeout' : 'offline', http: null };
  if (!r.ok && !o.signal?.aborted) log(logEvent, { op: 'status', err: r.err, ms: c.ms ?? 0, ...(r.http === null ? {} : { http: r.http }) }, r.err === 'offline' ? 1 : 2);
  return r;
}
