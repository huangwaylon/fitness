// The keyless public routes' gate (docs/sharing.md "Relay hardening"): `POST /share`, `GET /img/<id>`, `GET /himg/<id>`
// answer before any Durable Object call
// - 503 when the account's day (cfUsage.ts, the isolate's copy: never awaited on a visitor's request, a stale or
//   missing copy read again in the background) is past GATE_PCT of the Free plan's Worker requests or Durable Object
//   requests. No reading (no token, Cloudflare failing, none yet today): open.
// - 429 past a network's (share.ts ipNet: an IPv4 address, an IPv6 /64) requests a minute in this isolate (NetLimiter).
// Free of the Workers runtime (test/gate.test.ts).
import type { Usage } from '../../app/src/lib/contract/jobs.ts';
import { cfUsage, type UsageCache, type UsageDeps } from './cfUsage.ts';
import { ipNet } from './share.ts';

/** The share of the day's Worker or DO requests past which the public routes refuse. */
const GATE_PCT = 60;
/** A network's requests a minute per isolate: `POST /share` (a visitor opens a link, reloads it), the pictures (a
 *  member's phone opening トレイル's photos fetches many at once; their cache is a year's). */
export const GATE_PER_MINUTE = { share: 30, img: 120 } as const;
export type GateRoute = keyof typeof GATE_PER_MINUTE;
/** The networks a limiter remembers in a minute at most (a flood of addresses forgets the oldest minute early). */
const NETS_MAX = 10_000;

/** Whether a reading of the day says refuse: Worker or DO requests used ≥ GATE_PCT of their limit. */
export function overDay(u: Usage | null, now: number): boolean {
  if (!u || !u.day || u.day !== new Date(now).toISOString().slice(0, 10)) return false;
  return u.limits.some((l) => (l.k === 'wReq' || l.k === 'doReq') && l.max > 0 && l.used * 100 >= l.max * GATE_PCT);
}

/** The isolate's reading now (its copy, held or stale), and a fresh read started in the background when it is due (one
 *  at a time). */
let reading: Promise<unknown> | null = null;
export function usageNow(c: UsageCache, d: UsageDeps, waitUntil: (p: Promise<unknown>) => void): Usage | null {
  if (!(c.u && d.now() < c.until) && !reading) {
    reading = cfUsage(c, d).finally(() => (reading = null));
    waitUntil(reading);
  }
  return c.u ?? c.good;
}

/** A network's requests a minute (in memory: a new isolate forgets them). */
export class NetLimiter {
  private minute = -1;
  private n = new Map<string, number>();
  constructor(private readonly perMinute: number) {}
  /** Count this request; whether it is over the limit. */
  over(ip: string, now: number): boolean {
    const m = Math.floor(now / 60_000);
    if (m !== this.minute || this.n.size >= NETS_MAX) {
      this.minute = m;
      this.n = new Map();
    }
    const k = ipNet(ip), v = (this.n.get(k) ?? 0) + 1;
    this.n.set(k, v);
    return v > this.perMinute;
  }
}

/** The gate's verdict for a request: null (through), 503 (the day), 429 (the network). */
export type GateOut = null | 503 | 429;
export function gateOf(limits: Record<GateRoute, NetLimiter>, usage: () => Usage | null, now: () => number) {
  /** `net` false: the network's minute skipped (the publish workflow's picture reads, PUB_KEY's). */
  return (route: GateRoute, ip: string, net = true): GateOut => {
    const t = now();
    if (overDay(usage(), t)) return 503;
    return net && limits[route].over(ip, t) ? 429 : null;
  };
}
