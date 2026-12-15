// The sky in first person (docs/design.md "First person"): the sun, the moon, the stars and the clouds in world
// directions, projected through the eyes' lens, so a turn or a tilt of the head moves them as a skybox's. Plain maths, in
// the eyes' lazy path (SkyEyes.svelte); third person keeps the sky's fixed places (Sky.svelte).
// Directions: compass azimuth (radians; 0 north, the island's world +z, into it; π/2 east, world +x) and elevation
// (radians over the horizon). The eyes' yaw is a villager's (forward (sin, cos) in three's x/z, three's z the world's −z:
// world3d/islandEyes.ts ISLAND_YAW π faces north), so the heading is π − yaw.
import { wrapAngle } from '#lib/math.ts';
import type { Tod } from '#lib/world/scene.ts';

const D = Math.PI / 180;

export interface Dir { az: number; el: number }

/** The sun by the time of day: up in the east at dawn, south at midday, down in the west at dusk; low enough to be in
 *  view at the eyes' starting tilt (−22°, a 70° lens: the screen's top ~13° up), a look up takes it higher. */
export const SUN: Record<Exclude<Tod, 'night'>, Dir> = {
  dawn: { az: 95 * D, el: 4 * D },
  day: { az: 180 * D, el: 8 * D },
  dusk: { az: 265 * D, el: 4 * D }
};
/** The moon: south-east, a little up. */
export const MOON: Dir = { az: 150 * D, el: 7 * D };

/** The stars and the clouds are a pattern repeating every PERIOD of azimuth (3 laps of 360°): a portrait phone sees
 *  ~36° across (89° at the widest lens), so some are in view whichever way it faces, and an item's jump to its next
 *  copy happens off screen (PERIOD > the widest view and an item's width). */
export const PERIOD = 120 * D;
/** The 10 stars (third person's, Sky.svelte STARS, by index: 2 and 7 twinkle): across the period, 6°–19° up. */
export const STARS: readonly Dir[] = [
  [8, 18], [17, 52], [26, 30], [34, 70], [43, 14], [52, 46], [60, 26], [67, 64], [88, 58], [5, 78]
].map(([x, y]) => ({ az: (x / 100) * PERIOD, el: (2 + (100 - y) * 0.2) * D }));
/** The clouds' strip: three (Clouds.svelte's c1, c2, c1 again) low over the horizon, apart in the period. */
export const CLOUDS: readonly Dir[] = [
  { az: 10 * D, el: 5 * D },
  { az: 52 * D, el: 9 * D },
  { az: 88 * D, el: 3.5 * D }
];
/** The clouds' drift (ms for a whole period, eastward): third person's ~3.7 px a second at the eyes' lens. */
export const CLOUD_LAP_MS = 340_000;

/** What the sky needs of the eyes: the head's yaw and pitch (radians, up +), the lens drawn (vertical degrees), where
 *  the horizon is (px down the scene) and the canvas (px). */
export interface SkyView { yaw: number; pitch: number; fovY: number; horizonPx: number; w: number; h: number }
/** And how far the eyes have come in (0 the island's camera … 1 at the eyes, eased): third person's sky fades out by
 *  it, the eyes' in. */
export interface EyesSky extends SkyView { mix: number }

/** The lens this frame: the screen's middle across and the level horizon's point straight ahead (px), px a unit at depth
 *  1 (`f`), the size an item is drawn at against the starting 70° lens (`s`: a fixed angle in the sky), the heading. */
export interface Lens { cx: number; cy: number; f: number; s: number; w: number; heading: number; cosP: number; sinP: number }

const F0 = Math.tan(35 * D);

export function lensOf(v: SkyView, out: Lens = { cx: 0, cy: 0, f: 1, s: 1, w: 0, heading: 0, cosP: 1, sinP: 0 }): Lens {
  const t = Math.tan(Math.max(1, Math.min(179, v.fovY)) * (D / 2));
  out.f = v.h / 2 / t;
  out.s = F0 / t;
  out.w = v.w;
  out.cx = v.w / 2;
  out.cosP = Math.cos(v.pitch);
  out.sinP = Math.sin(v.pitch);
  // (the level horizon straight ahead is f·tan(pitch) under the screen's middle: the middle from where it's drawn)
  out.cy = v.horizonPx - out.f * Math.tan(v.pitch);
  out.heading = Math.PI - v.yaw;
  return out;
}

/** The direction drawn at screen px (x, y) through lens `l` (place()'s inverse: a tap or a burst's spot as a direction). */
export function dirAt(l: Lens, x: number, y: number): Dir {
  const dx = (x - l.cx) / l.f, dy = (l.cy - y) / l.f;
  const up = dy * l.cosP + l.sinP, fwd = l.cosP - dy * l.sinP;
  return { az: l.heading + Math.atan2(dx, fwd), el: Math.atan2(up, Math.hypot(dx, fwd)) };
}

/** Where an item is on screen. */
export interface Spot { x: number; y: number; on: boolean }

/** An angle into [−p/2, p/2) (p: 2π, or the pattern's period). */
export const wrapTo = (a: number, p: number): number => (p >= 2 * Math.PI ? wrapAngle(a) : a - p * Math.floor(a / p + 0.5));

/**
 * Direction `d` (its azimuth moved on by `drift`) through lens `l`: a pinhole's, the head turned to the heading and
 * tilted by the pitch. `period`: the pattern's (its copy nearest the heading), else 2π. Off (`on` false) behind the eye,
 * or past the screen's sides by more than `half` px (the item's half width at the lens: `half0 · l.s`).
 */
export function place(l: Lens, d: Dir, out: Spot, half = 0, period = 2 * Math.PI, drift = 0): Spot {
  const da = wrapTo(d.az + drift - l.heading, period), ce = Math.cos(d.el), se = Math.sin(d.el);
  const x0 = ce * Math.sin(da), z0 = ce * Math.cos(da);
  const z = z0 * l.cosP + se * l.sinP, y = se * l.cosP - z0 * l.sinP;
  if (z < 1e-3) {
    out.on = false;
    return out;
  }
  out.x = l.cx + (l.f * x0) / z;
  out.y = l.cy - (l.f * y) / z;
  out.on = out.x > -half && out.x < l.w + half;
  return out;
}
