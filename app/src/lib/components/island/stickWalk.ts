// The stick's walking, in plain numbers (island/stick.ts drives it; docs/design.md "First person"): a push (px from its
// base) as a speed, its way on the island (the eyes' heading, or up the screen), one frame's step slid along what
// blocks it, and when a steered walk is told to the other phones.
import { SPEED } from '#lib/world/speed.ts';
import type { Pt } from '#lib/world/world.ts';

/** The push (px from the base) under which the stick does nothing, and at which it's full (the run). */
export const DEAD = 8, FULL = 48;
/** The slowest a push past the dead zone walks (u/s), the walk's top (half the run), and the push's share from which it
 *  runs (SPEED.run: its last 15 %, ≥ 42 px). */
export const SLOW = 60, WALK = SPEED.run / 2, RUN_AT = 0.85;
/** How far ahead each frame's steer looks (ms): renewed every frame, so the feet never reach it while the stick's held. */
export const LOOK_MS = 120;
/** A steered walk told every SHARE_MS while it goes, or on a turn past TURN once GAP_MS since the last (ms, rad). */
export const SHARE_MS = 600, GAP_MS = 400;
const TURN = (25 * Math.PI) / 180;

/** A push of (dx, dy) px: its share of the full one (0 in the dead zone, 1 at FULL or more), and its direction on
 *  screen (unit: right, down). */
export function push(dx: number, dy: number): { share: number; sx: number; sy: number } {
  const d = Math.hypot(dx, dy);
  if (d <= DEAD) return { share: 0, sx: 0, sy: 0 };
  return { share: Math.min(1, (d - DEAD) / (FULL - DEAD)), sx: dx / d, sy: dy / d };
}
/** A share's speed (u/s): a walk from SLOW to WALK, eased (a small push strolls), the run from RUN_AT. */
export const speedOf = (share: number): number =>
  share <= 0 ? 0 : share >= RUN_AT ? SPEED.run : SLOW + (WALK - SLOW) * (share / RUN_AT) ** 1.4;

/** The world way (x, z, unit) of a push's screen direction: at my eyes up is where they look (`yaw`, a villager's,
 *  three's: forward (sin, cos), world (sin, −cos)) and right their right; with no eyes (null), up is into the island
 *  (+z) and right +x, as the island's camera has it. */
export function wayOf(sx: number, sy: number, yaw: number | null): [number, number] {
  const [fx, fz] = yaw === null ? [0, 1] : [Math.sin(yaw), -Math.cos(yaw)];
  const [rx, rz] = yaw === null ? [1, 0] : [-Math.cos(yaw), -Math.sin(yaw)];
  const x = fx * -sy + rx * sx, z = fz * -sy + rz * sx, l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

/** From `from`, `dist` u along (ux, uz): the straight way if it's clear (tap-walk's: nav.ts clear), else slid along the
 *  axis that is (its share of the step), else null: blocked. */
export function stepOn(clear: (a: Pt, b: Pt) => boolean, from: Pt, ux: number, uz: number, dist: number): Pt | null {
  const to: Pt = [from[0] + ux * dist, from[1] + uz * dist];
  if (clear(from, to)) return to;
  const along: [number, number][] = Math.abs(ux) >= Math.abs(uz) ? [[ux, 0], [0, uz]] : [[0, uz], [ux, 0]];
  for (const [ax, az] of along) {
    if (Math.abs(ax) + Math.abs(az) < 0.2) continue;
    const s: Pt = [from[0] + ax * dist, from[1] + az * dist];
    if (clear(from, s)) return s;
  }
  return null;
}

/** The last time a steered walk was told (its time and way), null: not yet this push. */
export type Told = { t: number; ux: number; uz: number } | null;
/** Whether to tell the other phones now (`here`: the partner's on the island; away, only the stop is told). */
export function shareWhen(now: number, told: Told, ux: number, uz: number, here: boolean): boolean {
  if (!here) return false;
  if (!told) return true;
  const dt = now - told.t;
  if (dt >= SHARE_MS) return true;
  const turn = Math.acos(Math.max(-1, Math.min(1, told.ux * ux + told.uz * uz)));
  return dt >= GAP_MS && turn > TURN;
}
