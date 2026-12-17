// Sitting and lying in the tent (docs/design.md "The tent": NH's chairs, sofas and beds), pure: a piece's seats (NH's
// interaction from the ACNH spreadsheet: a Chair is sat on, a Bed lain on; a sofa seats one a tile across, a double bed
// two), each its model's own pose (seats-own.json: the seat's or the mattress's top, a bed's long axis and pillow end,
// from its geometry; a packed piece's in seats-more.json; the room's chunk's alone, not the island's first load) turned and placed with
// the piece, and the free side one gets on and off it from.
import { ITEMS } from './items.ts';
import { TILE, centreOf, toRoom, type Facing, type Pt } from './grid.ts';
import { anchorsOf, type Anchor, type Shape } from '../villager3d/seats3d.ts';
import { REACH, isStandUse } from '../villager3d/poses-stand.ts';
import { playSpot } from './toggles.ts';
import ownSeats from './seats-own.json';
import more from './seats-more.json';

const OWN = ownSeats.tent as unknown as Record<string, Shape>, MORE = more.tent as unknown as Record<string, Shape>;
/** A piece's seat or bed: its model's own (seats-own.json, or seats-more.json for a packed piece). */
export const seatShape = (item: string): Shape | null => OWN[item] ?? MORE[item] ?? null;
/** How a piece is got onto: sat or lain on (NH's), or used in place (its use's spot, seats3d.ts `u`: the gym's, a bath, a
 *  stall), or not (undefined). */
const howOf = (item: string): 's' | 'l' | undefined => ITEMS[item]?.u ?? (seatShape(item)?.k === 'u' ? 's' : undefined);
/** Whether a tap on a piece gets on it (sits, lies or uses it). */
export const usable = (item: string): boolean => !!howOf(item);

export interface Seat {
  /** The piece's id and which of its seats. */
  id: string;
  n: number;
  lie: boolean;
  /** Where one sits or lies (model units), how high, and the way the piece faces (its front). */
  at: Pt;
  y: number;
  front: Pt;
  /** Where to stand to get on and off it: the nearest free side's step. */
  from: Pt;
  /** Where a 3D villager sits or lies on it (its model's own seat, from its geometry: villager3d/seats3d.ts). */
  anchor: Anchor;
}

/** How far out of the footprint one stands to get on. */
const STEP = 4;

/** A seat's steps in the piece's own frame (+z its front), the one it prefers first: a seat's front, then its sides
 *  (a chair pushed in at a table); a bed's own side (a double bed's slot its half's), the other, then its foot. */
function stepsOf(item: string, n: number): [number, number][] {
  const m = ITEMS[item], sh = seatShape(item)!, W = (m.w * TILE) / 2 + STEP, D = (m.d * TILE) / 2 + STEP;
  if (sh.k === 's') {
    // (a turned seat, a ride-on's: its steps in its own frame, turned back into the piece's)
    const f = sh.yaw ?? 0, c = Math.cos(f), s = Math.sin(f), [w, d] = f ? [D, W] : [W, D];
    const x = sh.x[n], z = (sh.z0 + sh.z1) / 2;
    const steps: [number, number][] = [[x, d], [x < 0 ? -w : w, z], [x < 0 ? w : -w, z]];
    return f ? steps.map(([sx, sz]) => [sx * c + sz * s, -sx * s + sz * c]) : steps;
  }
  // (used in place: its own step first, then its front and sides, onto its spot)
  if (sh.k === 'u') return [[sh.fx, sh.fz], [sh.x, D], [-W, sh.z], [W, sh.z]];
  if (sh.k !== 'l') return [];
  const c = sh.c[n], mid = (sh.s[0] + sh.s[1]) / 2, side = c < 0 ? -1 : 1, foot = -sh.head;
  return sh.a === 'x'
    ? [[mid, side * D], [mid, -side * D], [foot * W, c]]
    : [[side * W, mid], [-side * W, mid], [c, foot * D]];
}

/** The rocking seats that rock with their rider (tent/uses.ts; seats3d.ts Anchor.rock): how high over the floor the
 *  piece rocks about (model units: its rockers' curve's middle, or a springy ride-on's spring low by its foot), and
 *  whether it's ridden astride (the rocking horse, the Aries chair's ram, the ride-ons). */
export const ROCKERS: Readonly<Record<string, { r: number; ride?: true }>> = {
  f1103: { r: 12 }, f5954: { r: 9, ride: true }, f83: { r: 9, ride: true }, f4379: { r: 1, ride: true }, f12921: { r: 1, ride: true }
};

/** A piece's seats as it stands (its spot in the room and its height off the floor, a thing on a table being none);
 *  none when its model has no pose for every seat (it isn't offered). `free`: whether one can stand at a point (the
 *  room's: grid.ts standable), `near`: who's getting on (the nearest free step is theirs; else the preferred free one). */
export function seatsOf(p: { id: string; item: string; x: number; z: number; f: Facing; y?: number }, free?: (at: Pt) => boolean, near?: Pt): Seat[] {
  const m = ITEMS[p.item], u = howOf(p.item);
  if (!u || (p.y ?? 0) > 0) return [];
  const n = Math.max(1, m.n ?? 1), [cx, cz] = centreOf(p);
  const own = anchorsOf(seatShape(p.item), { x: cx, z: cz, y: 0, yaw: (p.f * Math.PI) / 2, s: 1 });
  if (own.length !== n || own.some((a) => a.lie !== (u === 'l'))) return [];
  const [fx, , fz] = toRoom([0, 0, 1], p.f), front: Pt = [fx, fz], rk = ROCKERS[p.item];
  // stood at (a stove, a desk, a shelf): its front's step, else a side's, else its back's (toggles.ts playSpot's tiers,
  // the left before the right: every phone the same spot), facing it; none free, no seat (the tap's a one-off then)
  if (free && isStandUse(own[0].use)) {
    const spot = playSpot([cx, cz], [(m.w * TILE) / 2, (m.d * TILE) / 2], p.f, free, [cx, cz]);
    if (!spot) return [];
    // (a little in toward it, for an eyepiece or a board inside its footprint)
    const dx = cx - spot[0], dz = cz - spot[1], d = Math.hypot(dx, dz), k = (REACH[own[0].use] ?? 0) / (d || 1);
    const at: Pt = [spot[0] + dx * k, spot[1] + dz * k];
    const an = { ...own[0], x: at[0], z: at[1], yaw: Math.atan2(dx, dz), from: spot };
    return [{ id: p.id, n: 0, lie: false, at, y: an.y, front, from: spot, anchor: an }];
  }
  return own.map((an, i) => {
    if (rk && an.sway && !an.lie) an = { ...an, rock: [cx, an.floor + rk.r, cz], ride: !!rk.ride };
    const steps = stepsOf(p.item, i).map(([x, z]): Pt => ((o) => [cx + o[0], cz + o[2]] as const)(toRoom([x, 0, z], p.f)));
    const ok = free ? steps.filter(free) : steps, d = (q: Pt) => (near ? Math.hypot(q[0] - near[0], q[1] - near[1]) : 0);
    const from: Pt = ok.length ? ok.reduce((a, b) => (d(b) < d(a) ? b : a)) : (steps[0] ?? an.from);
    return { id: p.id, n: i, lie: an.lie, at: [an.x, an.z] as Pt, y: an.y, front, from, anchor: { ...an, from: [from[0], from[1]] } };
  });
}
