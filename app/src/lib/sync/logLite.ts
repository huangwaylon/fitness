// The log's few calls every page's first load makes (the queue's, the transport's ids, the reload's, a route's error:
// hooks.client.ts), apart from the log itself (sync/log.ts, ~8 KB with its registry, contract/log.ts): that one comes
// with the island's shell (routes/AppShell.svelte, which starts it) or a sheet (ui/Sheet.svelte), never in a bare
// page's first load (お金's, 共有リンク's, ジム's, where it never starts). Calls made before it loads are held (HELD_MAX)
// and handed to it as it loads, so none is lost: it takes them as it took them before (before startLog, only a route's
// error is kept: log.ts routeError).
import type * as Log from './log.ts';
import { LIVE } from './storage.ts';

type Real = Pick<typeof Log, 'log' | 'count' | 'routeError' | 'persistLog' | 'clearLog'>;
/** The calls held till the log loads (a launch makes a few: more are dropped, counted by nobody: the log is off then). */
const HELD_MAX = 64;
let real: Real | null = null;
const held: ((r: Real) => void)[] = [];
const later = (f: (r: Real) => void): void => void (real ? f(real) : held.length < HELD_MAX && held.push(f));

/** A short random id (session, request, batch): 10 of [0-9a-z]. */
export function logId(): string {
  const a = new Uint8Array(10);
  typeof globalThis.crypto?.getRandomValues === 'function' ? crypto.getRandomValues(a) : a.forEach((_, i) => (a[i] = Math.floor(Math.random() * 256)));
  return Array.from(a, (x) => (x % 36).toString(36)).join('');
}
const session = { id: logId() };
/** This app session's id (sent with each `/api` request as `sid`; the log's batches carry it). */
export const sessionId = (): string => session.id;
/** Tests (log.ts configureLog's reset): a new session. */
export const renewSession = (): void => void (session.id = logId());

/** The page is going: a pagehide, or the app's own reload (ui-state/reload.ts safeReload). Imports in flight are cut
 *  off by the navigation (13:52 on 11-11: 4 chunk.fail and a js.error 256 ms after an update's reload): no chunk.fail
 *  then, and an error is a warning `leaving` (log.ts). */
export const isLeaving = { now: false };
export const markLeaving = (): void => void (isLeaving.now = true);
/** Whether the page is going (markLeaving, a pagehide): nothing more is asked of the network (ui-state/reload.ts). */
export const leavingNow = (): boolean => isLeaving.now;

export const log: Real['log'] = (...a) => later((r) => r.log(...a));
export const count: Real['count'] = (...a) => later((r) => r.count(...a));
export const routeError: Real['routeError'] = (...a) => later((r) => r.routeError(...a));
/** (nothing to write before the log loads: it holds no events till then) */
export const persistLog = (): void => real?.persistLog();
/** Paired as someone else: the old person's stored log goes now, loaded or not (log.ts clearLog). */
export function clearLog(): void {
  if (real) return real.clearLog();
  held.length = 0;
  try {
    globalThis.localStorage?.removeItem(LIVE.log);
  } catch {
    /* nothing to do */
  }
}

/** The log, as it loads (log.ts, once): the held calls handed to it in order. */
export function attachLog(r: Real): void {
  real = r;
  for (const f of held.splice(0)) f(r);
}
