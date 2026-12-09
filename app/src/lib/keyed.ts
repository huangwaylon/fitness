// The app's one HTTP client for the relay's and the bots' Workers' routes (docs/backend.md; the record's own sync is
// sync/transport.ts, its body-key protocol): `keyed` a members-only call, the phone's key as a Bearer header; `publicRead` a
// public read (no key, no header of ours: a simple request, no preflight). The answer sorted into one vocabulary:
// `unpaired` (no key here, or no endpoint in this build), `refused` (401, 403, 404: not this key's, the guest's, or a
// Worker without the route), `failed` (another status: the reply kept for the caller to read), `unreached` (fetch
// threw: offline, a preflight refused), `timeout`, `aborted` (the caller's signal). Never throws. The bots word these
// their way (bots/types.ts botErr).

export type KeyedMiss = 'unpaired' | 'refused' | 'failed' | 'unreached' | 'timeout' | 'aborted';

/** The log's failure (sync/log.ts plugs it in): one `keyed.fail` an incident by endpoint class (contract/log.ts keyedEp) and
 *  kind. Not for `unpaired` or `aborted`: no call, or the caller's own. */
let sink: (url: string, why: KeyedMiss, http?: number) => void = () => {};
export const keyedSink = (fn: typeof sink): void => void (sink = fn);

export interface KeyedInit extends Omit<RequestInit, 'headers' | 'body'> {
  headers?: Record<string, string>;
  body?: BodyInit;
  /** Sent as the JSON body (its Content-Type with it). */
  json?: unknown;
  /** An X-Request-Id (8 hex digits) the Worker logs (`rid=`): the result's `rid`, for the caller's own log. */
  rid?: true;
  /** The body read as JSON (`body`: null when it isn't), under the same deadline: `answerMs` is then the whole answer's. */
  read?: true;
  /** The caller logs its failures itself (its.fail, gym.fail…): no keyed.fail. */
  own?: true;
}

/** The answer (2xx or a 304), or why not; a refused or failed one carries the reply (and its `body`, read), an
 *  unreached one fetch's error message (WebKit's is mostly "Load failed"); `ms` how long it took, once sent. */
export type Keyed =
  | { ok: true; res: Response; body?: unknown; rid?: string; ms: number }
  | { ok: false; why: 'refused' | 'failed'; res: Response; body?: unknown; rid?: string; ms: number }
  | { ok: false; why: 'unpaired' | 'unreached' | 'timeout' | 'aborted'; res?: undefined; msg?: string; rid?: string; ms?: number };

/** That request begun already (gym/early.ts: gym.html's), given the call's signal: its answer taken instead (null: none). */
type Early = (signal: AbortSignal | undefined) => Promise<Response> | null;

/** `init` sent to `url` with `key`; `answerMs`: how long its answer (the headers, never the body's download unless
 *  `read`) is waited for (`timeout`); `early`: a request begun already, its answer taken instead. A dead signal sends
 *  nothing (`aborted`). */
export function keyed(url: string, key: string | null | undefined, init: KeyedInit = {}, answerMs?: number, early?: Early): Promise<Keyed> {
  return logged(url, init, key && url ? call(url, key, init, answerMs, early) : Promise.resolve({ ok: false, why: 'unpaired' }));
}

/** A public read of `url` (a bot's /status, status.json): `keyed`'s, with no key and no header of ours. */
export const publicRead = (url: string, init: KeyedInit = {}, answerMs?: number, early?: Early): Promise<Keyed> =>
  logged(url, init, url ? call(url, null, init, answerMs, early) : Promise.resolve({ ok: false, why: 'unpaired' }));

async function logged(url: string, init: KeyedInit, p: Promise<Keyed>): Promise<Keyed> {
  const r = await p;
  if (!r.ok && !init.own && r.why !== 'unpaired' && r.why !== 'aborted') sink(url, r.why, r.res?.status);
  return r;
}

/** 8 hex digits: the Worker's log and the phone's say the same. */
const newRid = (): string => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');

async function call(url: string, key: string | null, init: KeyedInit, answerMs?: number, early?: Early): Promise<Keyed> {
  if (init.signal?.aborted) return { ok: false, why: 'aborted' };
  const { json, rid: wantRid, read, own: _own, headers, ...rest } = init;
  const rid = wantRid ? newRid() : undefined;
  const ids = rid ? { rid } : {};
  // (the deadline's clock AbortSignal.timeout, let go of once the answer is in: a body read later is never cut)
  const clock = answerMs === undefined ? null : AbortSignal.timeout(answerMs);
  const late = clock && new AbortController();
  const fire = () => late?.abort(clock?.reason);
  clock?.addEventListener('abort', fire);
  const signal = late && init.signal ? AbortSignal.any([init.signal, late.signal]) : (late?.signal ?? init.signal);
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const head = { ...headers, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(rid ? { 'X-Request-Id': rid } : {}), ...(json === undefined ? {} : { 'Content-Type': 'application/json' }) };
  const sent = {
    ...rest,
    ...(Object.keys(head).length ? { headers: head } : {}),
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
    ...(signal ? { signal } : {})
  };
  let res: Response, body: unknown;
  try {
    res = await (early?.(signal ?? undefined) ?? fetch(url, sent));
    if (read) body = await res.json().catch(() => null);
    if (late?.signal.aborted) return { ok: false, why: 'timeout', ...ids, ms: ms() };
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    const why = late?.signal.aborted || name === 'TimeoutError' ? 'timeout' : name === 'AbortError' ? 'aborted' : 'unreached';
    return { ok: false, why, ...(why === 'unreached' ? { msg: e instanceof Error ? e.message : String(e) } : {}), ...ids, ms: ms() };
  } finally {
    clock?.removeEventListener('abort', fire);
  }
  const got = { res, ...(read ? { body } : {}), ...ids, ms: ms() };
  if (res.ok || res.status === 304) return { ok: true, ...got };
  return { ok: false, why: res.status === 401 || res.status === 403 || res.status === 404 ? 'refused' : 'failed', ...got };
}
