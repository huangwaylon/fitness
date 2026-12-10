// A keyed call to a bot (ジム's and 保養所's Workers, the relay's /jobs): the one shell around keyed.ts the three made by
// hand (R9b B-M1). No store, a request id, the whole answer read, the phone's own (keyed.ts logs nothing for it):
// `botCall`; no answer or a refusal as the phone's code (botErr: no_key, offline, timeout, http) or the bot's
// (errCode) and its HTTP status: `failOf`; and the one log line a failure gets: `logFail` (never for no key or the
// caller's abort). Each bot keeps its parse and its extras (Retry-After, a 409's conflict, the outage's usage).
import { keyed, type Keyed, type KeyedInit } from '#lib/keyed.ts';
import { log } from '#lib/sync/log.ts';
import { botErr, errCode } from './types.ts';

export type BotFail = { err: string; http: number | null };

/** `init` (method, json, signal) to `url` with `key`, its answer waited for `ms`. A dead signal sends nothing. */
export const botCall = (url: string, key: string | null | undefined, init: Pick<KeyedInit, 'method' | 'json' | 'signal'>, ms: number): Promise<Keyed> =>
  keyed(url, key, { method: init.method, cache: 'no-store', ...(init.json !== undefined ? { json: init.json } : {}), ...(init.signal ? { signal: init.signal } : {}), rid: true, read: true, own: true }, ms);

/** No answer (the phone's code) or a refusal (the bot's `error`, else http): its code and status; null for an answer
 *  ok (the caller's parse decides). */
export function failOf(c: Keyed): BotFail | null {
  if (!c.res) return { err: botErr(c.why), http: null };
  if (c.ok) return null;
  const b = c.body;
  return { err: errCode(typeof b === 'object' && b !== null ? (b as { error?: unknown }).error : undefined), http: c.res.status };
}

/** A failure's one line (`event`: the bot's), at `level`; none for no key, nor when the caller's signal aborted (the
 *  page left). */
export function logFail(event: 'gym.fail' | 'its.fail', op: string, f: BotFail, c: Keyed, signal: AbortSignal | undefined, level: 1 | 2): void {
  if (f.err === 'no_key' || signal?.aborted) return;
  log(event, { op, err: f.err, rid: c.rid, ms: c.ms ?? 0, ...(f.http === null ? {} : { http: f.http }) }, level);
}
