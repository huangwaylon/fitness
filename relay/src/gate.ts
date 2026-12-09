// The keyless public routes' gate (docs/sharing.md "Guardrails"): `POST /share`, `GET /share/p/…`, `GET /img/<id>`,
// `GET /himg/<id>` answer before any Durable Object call
// - 503 when the account's day (cfUsage.ts, the isolate's copy: never awaited on a visitor's request, a stale or
//   missing copy read again in the background) is past GATE_PCT of the Free plan's Worker requests or Durable Object
//   requests. No reading (no token, Cloudflare failing, none yet today): open.
// - 429 past a network's (ipNet: an IPv4 address, an IPv6 /64) requests a minute in this isolate (netCounter).
// - the friends' routes' 503 for the rest of the Tokyo day once the record says their budget is spent (ShareStop).
// Free of the Workers runtime (test/gate.test.ts).
import type { Usage } from '../../app/src/lib/contract/jobs.ts';
import { tokyoMidnightAfter } from '../../app/src/lib/contract/tokyo.ts';
import { cfUsage, type UsageCache, type UsageDeps } from './cfUsage.ts';
import { WindowCounter } from './limit.ts';

/** The share of the day's Worker or DO requests past which the public routes refuse. */
const GATE_PCT = 60;
/** A network's requests a minute per isolate: `POST /share` (a visitor opens a link, reloads it), the pictures (a
 *  member's phone opening トレイル's photos, or a friend's a trails share's, fetches many at once), `POST /share/mark`
 *  (a friend's calendar marks, batched by the page). */
export const GATE_PER_MINUTE = { share: 30, img: 120, mark: 20 } as const;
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

/** An address as the limits key it: an IPv4 one whole, an IPv6 one by its first 64 bits (one subscriber's network). */
export function ipNet(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::') as [string, string | undefined];
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/** A route's networks' requests a minute (in memory: a new isolate forgets them). */
export const netCounter = (): WindowCounter => new WindowCounter(60_000, NETS_MAX);

/** The gate's verdict for a request: null (through), 503 (the day), 429 (the network). */
export type GateOut = null | 503 | 429;
export function gateOf(limits: Record<GateRoute, WindowCounter>, usage: () => Usage | null, now: () => number) {
  return (route: GateRoute, ip: string): GateOut => {
    const t = now();
    if (overDay(usage(), t)) return 503;
    return limits[route].hit(ipNet(ip), t) > GATE_PER_MINUTE[route] ? 429 : null;
  };
}

/** A request's address (Cloudflare's CF-Connecting-IP; '' without one). */
export const ipOf = (req: Request): string => req.headers.get('CF-Connecting-IP') ?? '';

/** The Worker's own stop for the friends' routes (per isolate): once the record says the day's budget is spent, every
 *  later `POST /share` and `GET /share/p/…` is refused here (busy 503) until the next Tokyo day, no object asked. */
export class ShareStop {
  private until = 0;
  constructor(private readonly now: () => number = Date.now) {}
  get shut(): boolean {
    return this.now() < this.until;
  }
  /** The record said `spent`: shut until Tokyo's next midnight. */
  spent(): void {
    this.until = tokyoMidnightAfter(this.now());
  }
}
