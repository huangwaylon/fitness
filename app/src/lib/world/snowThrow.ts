// The snowball throw (docs/design.md "Snowballs"), pure: a held finger on another character throws a snowball at them.
// Its arc is the fishing line's (world3d/fishLine.ts liftOf) re-tuned for a lob: one quadratic from my hand to their
// chest, its middle raised off the straight line by a lob's share of the distance, or more, just enough to clear what
// stands under it (the ground, the blocks: a house, a tree, a fence), the ends' few units left out. A quadratic at an
// even pace across is a ballistic path (constant speed across, constant gravity), so it reads as a real throw. Any
// distance (the user, 12-11: no range): the farther, the higher and longer the lob. Something tall right in front is
// thrown over, as high as it takes; only an arc past LIFT_MAX (one standing inside a building's box) is no throw.

/** A box standing on the island: its plan (world x, z) and its top (world y) (fishLine.ts Block). */
export interface Block { x0: number; x1: number; z0: number; z1: number; top: number }
/** A point in world space: x, y (up), z. */
export type P3 = readonly [number, number, number];

/** The hand's height and a chest's over the feet (u). */
export const HAND_Y = 46, CHEST_Y = 50;
/** How far over what's under it the ball keeps (u); what's within END of either end isn't in its way (the thrower,
 *  the one hit); the lob's least rise, its share of the distance and its most; the most rise there is (u: over twice the
 *  museum's roof above the line, off the top of the screen: past it, no arc clears). */
const CLEAR = 6, END = 10, LIFT_MIN = 12, LOB = 0.18, LOB_MAX = 200, LIFT_MAX = 400;

export type Arc = { ok: true; plan: number; lift: number; ms: number } | { ok: false; why: 'blocked'; plan: number };

/** The throw from `a` (my hand) to `b` (their chest): its rise at the middle (u, over the straight line) and its flight
 *  (ms: 500–1200 by the distance), or why not. `ground`: the land's height (the water's surface over water). */
export function throwArc(a: P3, b: P3, ground: (x: number, z: number) => number, blocks: readonly Block[]): Arc {
  const plan = Math.hypot(b[0] - a[0], b[2] - a[2]);
  let lift = lobLift(plan);
  // (only the blocks the throw's plan passes over)
  const bx0 = Math.min(a[0], b[0]), bx1 = Math.max(a[0], b[0]), bz0 = Math.min(a[2], b[2]), bz1 = Math.max(a[2], b[2]);
  const near = blocks.filter((k) => k.x1 >= bx0 && k.x0 <= bx1 && k.z1 >= bz0 && k.z0 <= bz1);
  // a point every 6 u along it, and where it passes over each block's edges (a corner between two points clipped it)
  const n = Math.max(8, Math.ceil(plan / 6)), ks: number[] = [];
  for (let i = 1; i < n; i++) ks.push(i / n);
  for (const q of near) ks.push(...slab(a[0], b[0], q.x0, q.x1, a[2], b[2], q.z0, q.z1));
  for (const k of ks) {
    const s = k * plan;
    if (s < END || plan - s < END) continue;
    const x = a[0] + (b[0] - a[0]) * k, z = a[2] + (b[2] - a[2]) * k;
    let top = ground(x, z);
    for (const q of near) if (x >= q.x0 - 1e-6 && x <= q.x1 + 1e-6 && z >= q.z0 - 1e-6 && z <= q.z1 + 1e-6 && q.top > top) top = q.top;
    const need = (top + CLEAR - (a[1] + (b[1] - a[1]) * k)) / (4 * k * (1 - k));
    if (need > lift) lift = need;
  }
  if (lift > LIFT_MAX) return { ok: false, why: 'blocked', plan };
  return { ok: true, plan, lift, ms: flightMs(plan) };
}

/** A lob's rise and flight by its distance alone (u in plan): another phone's throw flown here, whatever stands between
 *  on this one. */
export const lob = (plan: number): { lift: number; ms: number } => ({ lift: lobLift(plan), ms: flightMs(plan) });
/** A lob's own rise: LOB of the distance, LIFT_MIN to LOB_MAX (past the island's width, no higher). */
const lobLift = (plan: number): number => Math.min(LOB_MAX, Math.max(LIFT_MIN, LOB * plan));
/** 0.5 s near, 1.5 ms a unit to 230 u (0.8 s), then 0.6 ms a unit: 1.2 s from about 900 u (the island across). */
const flightMs = (plan: number): number => Math.round(Math.min(1200, Math.max(500, plan <= 230 ? 450 + plan * 1.5 : 795 + (plan - 230) * 0.6)));

/** Where the segment (ax, az) → (bx, bz) enters and leaves the box [x0, x1] × [z0, z1] (its share of the way, 0–1),
 *  or none. */
function slab(ax: number, bx: number, x0: number, x1: number, az: number, bz: number, z0: number, z1: number): number[] {
  let lo = 0, hi = 1;
  for (const [p, d, m0, m1] of [[ax, bx - ax, x0, x1], [az, bz - az, z0, z1]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < m0 || p > m1) return [];
      continue;
    }
    const t0 = (m0 - p) / d, t1 = (m1 - p) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo <= hi ? [lo, hi] : [];
}

/** The ball `k` (0–1) of the way along the arc from `a` to `b` rising `lift` at its middle, into `out` (a flight's
 *  every frame: nothing made). */
export function arcAt(a: P3, b: P3, lift: number, k: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  (out[0] = a[0] + (b[0] - a[0]) * k), (out[1] = a[1] + (b[1] - a[1]) * k + 4 * k * (1 - k) * lift), (out[2] = a[2] + (b[2] - a[2]) * k);
  return out;
}

/** The nearest of `list` to `at` (in plan), or null: none. */
export function nearest<T extends { x: number; z: number }>(at: readonly [number, number], list: readonly T[]): T | null {
  let best: T | null = null, bd = Infinity;
  for (const c of list) {
    const d = Math.hypot(c.x - at[0], c.z - at[1]);
    if (d <= bd) (best = c), (bd = d);
  }
  return best;
}
