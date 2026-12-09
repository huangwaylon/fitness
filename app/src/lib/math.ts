// Small numeric helpers and easing curves shared by the 3D rooms, the island and the charts, and a number as typed
// (the goals', ごはん's fields). Pure, imports nothing.

/** `v` held to [lo, hi]. */
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** An angle (radians) in (−π, π]: the short way round. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** `v` held to [0, 1]. */
export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** The smoothstep curve 3k² − 2k³, unclamped (for a k already in [0, 1]). */
export const hermite = (k: number): number => k * k * (3 - 2 * k);

/** The smoothstep curve over [0, 1], `v` clamped first. */
export const smooth01 = (v: number): number => hermite(clamp01(v));

/** GLSL's smoothstep: 0 at `a`, 1 at `b` (either way round), smooth between; 1 when a = b. */
export const smoothstep = (a: number, b: number, v: number): number => (a === b ? 1 : smooth01((v - a) / (b - a)));

/** Ease out, cubic: quick, then settling (k in [0, 1]). */
export const cubicOut = (k: number): number => 1 - (1 - k) ** 3;

/** Turned from `a` toward `b` the short way round, a `k`-per-second ease over `dt` ms (never past it). */
export const turn = (a: number, b: number, dt: number, k: number): number => a + wrapAngle(b - a) * Math.min(1, (k * dt) / 1000);

/** The straight-line distance between two points (their first two coordinates). */
export const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** A route's length: from `from` through each of `pts` in turn. */
export function pathLength(from: readonly number[], pts: readonly (readonly number[])[]): number {
  let len = 0, at = from;
  for (const p of pts) {
    len += dist(at, p);
    at = p;
  }
  return len;
}

/** The middle value (of an even count, the mean of the middle two); NaN for none. */
export function median(xs: readonly number[]): number {
  const v = [...xs].sort((a, b) => a - b), m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** A retry's wait after the `n`-th failure (n ≥ 0): `base` × 2ⁿ, at most `max`; `jitter` spreads it ± that share
 *  (rounded to whole ms), `r` the draw in [0, 1). */
export function backoffMs(n: number, { base, max, jitter = 0 }: { base: number; max: number; jitter?: number }, r?: number): number {
  const d = Math.min(max, base * 2 ** Math.max(0, n));
  return jitter ? Math.round(d * (1 - jitter + 2 * jitter * (r ?? Math.random()))) : d;
}

/** Ease in and out, cubic (k in [0, 1]). */
export const cubicInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

/** A number as typed on a phone (a goal, a food's grams): full-width digits, point and comma (「６５０」, 「１２．５」) as
 *  ASCII, a trailing unit (`units`: `g|ml`) dropped, thousands commas (`1,200`) or else a decimal comma (`68,4`), five
 *  digits at most before the point. null: nothing typed; undefined: not a number. */
export function parseTyped(text: string, units: string): number | null | undefined {
  const raw = text.trim().replace(/[０-９．，]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(new RegExp(`\\s*(${units})$`, 'i'), '');
  const s = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.');
  if (!s) return null;
  return /^\d{1,5}(\.\d+)?$/.test(s) ? Number(s) : undefined;
}
