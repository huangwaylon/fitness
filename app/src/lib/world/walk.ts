// Where a walk has its walker by a time (pure): the director's own walks, a remote villager's caught up mid-way, a
// late joiner's (island/trackPlay.ts) and the ambient schedule's (island/ambientPlan.ts) all read it the same way.
import type { Pt } from './world.ts';

/** Where a walk along `pts` from `from` taking `ms` has its walker `t` ms after it set off: the point, the rest of the
 *  way, and how long that takes (0: arrived). Segments share the time by length (as the director's walkTo does). */
export function along(from: Pt, pts: readonly Pt[], ms: number, t: number): { at: Pt; rest: Pt[]; left: number } {
  const end = pts.length ? pts[pts.length - 1] : from;
  if (!pts.length || ms <= 0 || t >= ms) return { at: end, rest: [], left: 0 };
  const lens: number[] = [];
  let prev = from;
  for (const p of pts) {
    lens.push(Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    prev = p;
  }
  const len = lens.reduce((s, l) => s + l, 0);
  if (len < 1) return { at: end, rest: [], left: 0 };
  const t0 = Math.max(0, t);
  let d = (t0 / ms) * len;
  prev = from;
  for (let i = 0; i < pts.length; i++) {
    if (d <= lens[i]) {
      const k = lens[i] ? d / lens[i] : 1;
      return { at: [prev[0] + (pts[i][0] - prev[0]) * k, prev[1] + (pts[i][1] - prev[1]) * k], rest: pts.slice(i), left: ms - t0 };
    }
    d -= lens[i];
    prev = pts[i];
  }
  return { at: end, rest: [], left: 0 };
}
