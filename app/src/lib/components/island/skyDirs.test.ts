import { describe, expect, it } from 'vitest';
import { CLOUDS, MOON, PERIOD, STARS, SUN, dirAt, lensOf, place, wrapTo, type Dir, type SkyView, type Spot } from './skyDirs.ts';

const D = Math.PI / 180;
const W = 390, H = 844;
/** The eyes facing compass `heading` (degrees), tilted `pitch` (degrees), lens `fov`: the horizon where a level camera
 *  of that tilt draws it. */
function view(heading: number, pitch = 0, fov = 70): SkyView {
  const f = H / 2 / Math.tan((fov * D) / 2);
  return { yaw: Math.PI - heading * D, pitch: pitch * D, fovY: fov, horizonPx: H / 2 + f * Math.tan(pitch * D), w: W, h: H };
}
const at = (v: SkyView, d: Dir, half = 0, period?: number, drift = 0): Spot => place(lensOf(v), d, { x: 0, y: 0, on: false }, half, period, drift);
const f70 = H / 2 / Math.tan(35 * D);
/** Half the lens across at 70° on a 390 × 844 canvas (degrees): ~17.9°. */
const HALF_ACROSS = Math.atan((Math.tan(35 * D) * W) / H) / D;

describe('skyDirs: the sky in world directions', () => {
  it('the sun by the time of day: east at dawn, south at midday, west at dusk, low', () => {
    expect(SUN.dawn.az / D).toBeCloseTo(95);
    expect(SUN.day.az / D).toBeCloseTo(180);
    expect(SUN.dusk.az / D).toBeCloseTo(265);
    for (const s of Object.values(SUN)) expect(s.el).toBeLessThan(13 * D);
  });

  it('the sun straight ahead: in the middle across, its elevation over the horizon', () => {
    const s = at(view(180), SUN.day);
    expect(s.on).toBe(true);
    expect(s.x).toBeCloseTo(W / 2);
    expect(s.y).toBeCloseTo(H / 2 - f70 * Math.tan(SUN.day.el));
  });

  it('the sun behind: off; a quarter turn: off; a turn back: where it was', () => {
    expect(at(view(0), SUN.day).on).toBe(false);
    expect(at(view(90), SUN.day).on).toBe(false);
    expect(at(view(270), SUN.day).on).toBe(false);
    expect(at(view(180 + 360), SUN.day).x).toBeCloseTo(W / 2);
  });

  it('turning right moves it left, by f·tan of the turn', () => {
    const level: Dir = { az: 180 * D, el: 0 };
    const s = at(view(190), level);
    expect(s.x).toBeCloseTo(W / 2 - f70 * Math.tan(10 * D));
    expect(s.y).toBeCloseTo(H / 2);
  });

  it('at the screen edge: drawn while any of it is in, off past its half width', () => {
    const level: Dir = { az: 180 * D, el: 0 };
    expect(at(view(180 - HALF_ACROSS), level).x).toBeCloseTo(W);
    expect(at(view(180 - HALF_ACROSS - 0.5), level).on).toBe(false);
    expect(at(view(180 - HALF_ACROSS - 0.5), level, 40).on).toBe(true);
    expect(at(view(180 - HALF_ACROSS - 6), level, 40).on).toBe(false);
    expect(at(view(180 + HALF_ACROSS + 0.5), level).on).toBe(false);
  });

  it('wraps at ±180°: a direction just west of south faced from just east of north the other way round', () => {
    const d: Dir = { az: -175 * D, el: 0 };
    const s = at(view(175), d);
    expect(s.on).toBe(true);
    expect(s.x).toBeCloseTo(W / 2 + f70 * Math.tan(10 * D));
    expect(at(view(-175), { az: 175 * D, el: 0 }).x).toBeCloseTo(W / 2 - f70 * Math.tan(10 * D));
    expect(wrapTo(190 * D, 2 * Math.PI) / D).toBeCloseTo(-170);
    expect(wrapTo(130 * D, PERIOD) / D).toBeCloseTo(10);
    expect(wrapTo(-70 * D, PERIOD) / D).toBeCloseTo(50);
  });

  it('a look up brings it down the screen, a look down up it; level with the head it is in the middle', () => {
    const level = at(view(180), SUN.day).y;
    const up = at(view(180, 10), SUN.day), down = at(view(180, -22), SUN.day);
    expect(up.y).toBeGreaterThan(level);
    expect(down.y).toBeLessThan(level);
    expect(at(view(180, SUN.day.el / D), SUN.day).y).toBeCloseTo(H / 2);
    // (the head tilted down, the horizon point stays on the horizon given)
    const v = view(180, -22);
    expect(at(v, { az: Math.PI, el: 0 }).y).toBeCloseTo(v.horizonPx);
    // (looked straight down past it: behind the eye)
    expect(at(view(180, -95), { az: Math.PI, el: 60 * D }).on).toBe(false);
  });

  it('a wider lens draws it nearer the middle and smaller, a narrower one further out and bigger', () => {
    const d: Dir = { az: 190 * D, el: 5 * D };
    const n = at(view(180, 0, 70), d), w = at(view(180, 0, 120), d), z = at(view(180, 0, 50), d);
    expect(Math.abs(w.x - W / 2)).toBeLessThan(Math.abs(n.x - W / 2));
    expect(Math.abs(z.x - W / 2)).toBeGreaterThan(Math.abs(n.x - W / 2));
    expect(lensOf(view(180, 0, 70)).s).toBeCloseTo(1);
    expect(lensOf(view(180, 0, 120)).s).toBeLessThan(0.5);
    expect(lensOf(view(180, 0, 50)).s).toBeGreaterThan(1.4);
  });

  it('the stars at night: some in view whichever way, each moving the turn\'s way, no jump while on screen', () => {
    for (const lens of [50, 70, 130])
      for (let h = 0; h < 360; h += 2) {
        const v = view(h, 8, lens), next = view(h + 2, 8, lens);
        let seen = 0;
        STARS.forEach((s) => {
          const a = at(v, s, 6, PERIOD), b = at(next, s, 6, PERIOD);
          if (a.on) seen++;
          // (both on screen: it slid left by the 2° turn, never wrapped to its next copy)
          if (a.on && b.on) {
            expect(b.x).toBeLessThan(a.x);
            expect(a.x - b.x).toBeLessThan(f70 * 2.5 * Math.tan(2 * D) * (lens === 50 ? 1.5 : 1));
          }
        });
        expect(seen, `${lens}° lens facing ${h}°`).toBeGreaterThan(0);
      }
    // (a star's direction repeats each period, and only then)
    const s0 = at(view(30, 8), STARS[0], 0, PERIOD), s1 = at(view(150, 8), STARS[0], 0, PERIOD);
    expect(s1.x).toBeCloseTo(s0.x);
    expect(at(view(90, 8), STARS[0], 0, PERIOD).x).not.toBeCloseTo(s0.x);
    expect(MOON.el).toBeGreaterThan(0);
  });

  it('the clouds: a strip around the whole sky, its jumps off screen at the widest lens, drifting east', () => {
    const half = 60 * lensOf(view(0, 0, 130)).s;
    for (let h = 0; h < 360; h += 1)
      CLOUDS.forEach((c) => {
        const a = at(view(h, -22, 130), c, half, PERIOD), b = at(view(h + 1, -22, 130), c, half, PERIOD);
        if (a.on && b.on) expect(b.x).toBeLessThan(a.x);
      });
    // (the drift: a later time moves it east, to the right while facing north)
    const now = at(view(10), CLOUDS[0], 60, PERIOD), later = at(view(10), CLOUDS[0], 60, PERIOD, 2 * D);
    expect(later.x).toBeGreaterThan(now.x);
  });

  it('a screen spot as a direction (a firework’s): drawn back where it was, whichever way the head looks', () => {
    for (const [h, p, fov] of [[180, 0, 70], [30, -22, 70], [300, 25, 120], [95, -40, 50]])
      for (const [x, y] of [[195, 120], [20, 300], [370, 40], [195, 600]]) {
        const l = lensOf(view(h, p, fov)), d = dirAt(l, x, y), back = place(l, d, { x: 0, y: 0, on: false });
        expect(back.x).toBeCloseTo(x, 6);
        expect(back.y).toBeCloseTo(y, 6);
      }
    // (the middle of the screen, level: straight ahead on the horizon)
    const d = dirAt(lensOf(view(180)), W / 2, H / 2);
    expect(wrapTo(d.az - Math.PI, 2 * Math.PI)).toBeCloseTo(0);
    expect(d.el).toBeCloseTo(0);
  });
});
