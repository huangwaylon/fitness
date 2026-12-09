// The three Durable Objects by name (one instance each) and the relay's log sink over the log's.
import type { Env } from './index.ts';
import { relaySink } from './logRoute.ts';
import { errData, errName, type RelayEvent } from './log.ts';

/** The record (storeObject.ts). */
export const record = (env: Pick<Env, 'STORE'>) => env.STORE.get(env.STORE.idFromName('record'));
/** The island room (roomObject.ts IslandRoom). */
export const room = (env: Pick<Env, 'ROOM'>) => env.ROOM.get(env.ROOM.idFromName('island'));
/** The log (logObject.ts). */
export const logDo = (env: Pick<Env, 'LOG'>) => env.LOG.get(env.LOG.idFromName('log'));

/** An object's failure it gets over by itself (the next try, the next tick): the console and a `do.error` (its class
 *  and scrubbed message, log.ts errData; warn unless `l`). */
export const warnOf = (log: (evs: RelayEvent[]) => void) => (where: string, e: unknown, l: 2 | 3 = 2): void => {
  console.warn(where, errName(e));
  log([{ e: 'do.error', l, d: errData(where, e) }]);
};

/** The relay's events to the log (logRoute.ts relaySink: best effort, in the background); none with the off switch. */
export function sinkOf(env: Pick<Env, 'LOG' | 'LOG_OFF'>, waitUntil: (p: Promise<unknown>) => void): (evs: RelayEvent[]) => void {
  if (env.LOG_OFF === '1') return () => {};
  return relaySink(() => logDo(env), waitUntil, Date.now);
}
