// A record request's api.* event (sync/transport.ts post), with its phases as its resource timing tells them: a module of
// its own, imported after each request, so the first load doesn't carry it.
import { API_SLOW_MS } from '#lib/contract/log.ts';
import { API_OK_SAMPLE, log } from './log.ts';
import type { ApiResult } from './transport.ts';

type Timing = Pick<PerformanceResourceTiming, 'startTime' | 'domainLookupStart' | 'domainLookupEnd' | 'connectStart' | 'connectEnd' | 'requestStart' | 'responseStart' | 'responseEnd'>;
/**
 * A request's way as its resource timing tells it (the relay's Timing-Allow-Origin opens the phases to the page): the
 * first one begun at its `t0` or after. `pre` before the network (the worker's fetch event, a connection's queue), `dns`
 * the name's lookup, `con` TCP + TLS (0: a connection reused), `ttfb` the request to the answer's first byte (the relay's
 * time + a round trip), `dl` the body. The rest of `ms` is the page's (the body's parse). None: no entry, no phases.
 */
export function netPhases(es: readonly Timing[], t0: number): { pre?: number; dns?: number; con?: number; ttfb?: number; dl?: number } {
  let e: Timing | undefined;
  for (const x of es) if (x.startTime >= t0 - 1 && (!e || x.startTime < e.startTime)) e = x;
  if (!e?.requestStart || !e.responseEnd) return {};
  const r = Math.round, n0 = e.domainLookupStart || e.connectStart || e.requestStart;
  return { pre: r(n0 - e.startTime), dns: r(e.domainLookupEnd - e.domainLookupStart), con: r(e.connectEnd - e.connectStart), ttfb: r(e.responseStart - e.requestStart), dl: r(e.responseEnd - e.responseStart) };
}

/** The phases of the request to `url` begun at `t0` (performance.now()), from the page's resource timings. */
const phasesOf = (url: string, t0: number): ReturnType<typeof netPhases> =>
  netPhases((globalThis.performance?.getEntriesByName?.(url, 'resource') ?? []) as unknown as Timing[], t0);

/** A request's event: `api.ok` (a 10 % sample, every one of API_SLOW_MS or more: a sampled rare stall is one row in days,
 *  perf review 11-29) or `api.fail` (its error the phone's or the relay's), each with its phases. */
export function logApi(url: string, t0: number, action: string, ms: number, r: ApiResult<object>, rid: string): void {
  const net = phasesOf(url, t0);
  if (r.ok) return log('api.ok', { action, ms, ...net }, 1, { r: rid, sample: ms >= API_SLOW_MS ? undefined : API_OK_SAMPLE });
  const http = /^HTTP (\d{3})$/.exec(r.detail ?? '')?.[1];
  // (`timeout`: no answer in time with the page on screen throughout; `resumed`, `hidden`: the phone's)
  const err = http ? 'http' : r.detail === 'not JSON' ? 'json' : r.detail === 'timeout' || r.detail === 'resumed' || r.detail === 'hidden' ? r.detail : r.error;
  // offline is the phone's, not a failure of ours: info
  log('api.fail', { action, err, ms, ...net, ...(http ? { http: Number(http) } : {}) }, r.error === 'offline' ? 1 : 2, { r: rid });
}
