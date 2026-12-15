import { describe, expect, it } from 'vitest';
import { SPEED } from '#lib/world/speed.ts';
import { DEAD, FULL, GAP_MS, RUN_AT, SHARE_MS, SLOW, WALK, push, shareWhen, speedOf, stepOn, wayOf } from './stickWalk.ts';
import type { Pt } from '#lib/world/world.ts';

describe('stickWalk: the push', () => {
  it('nothing in the dead zone; full at FULL px and past it; its way on screen', () => {
    expect(push(DEAD - 1, 0).share).toBe(0);
    expect(push(0, -FULL)).toMatchObject({ share: 1, sx: 0, sy: -1 });
    expect(push(0, -FULL * 2).share).toBe(1);
    expect(push(0, -(DEAD + FULL) / 2).share).toBeCloseTo(0.5);
  });
  it('a small push strolls, up to a walk; its last 15 % runs', () => {
    expect(speedOf(0)).toBe(0);
    expect(speedOf(0.01)).toBeGreaterThanOrEqual(SLOW);
    expect(speedOf(RUN_AT - 0.001)).toBeCloseTo(WALK, 0);
    expect(speedOf(RUN_AT / 2)).toBeLessThan((SLOW + WALK) / 2);
    expect([speedOf(RUN_AT), speedOf(1)]).toEqual([SPEED.run, SPEED.run]);
    // (42 px of 48 runs)
    expect(push(0, -42).share).toBeGreaterThanOrEqual(RUN_AT);
  });
});

describe('stickWalk: its way on the island', () => {
  it('up the screen is away from me, into the island (+z); right is +x', () => {
    expect(wayOf(0, -1).map((v) => v + 0)).toEqual([0, 1]);
    expect(wayOf(1, 0).map((v) => v + 0)).toEqual([1, 0]);
    const [x, z] = wayOf(3, 4);
    expect([x, z]).toEqual([0.6, -0.8]);
  });
});

describe('stickWalk: a step', () => {
  // (a wall along x = 100: nothing crosses it)
  const wall = (a: Pt, b: Pt) => (a[0] < 100) === (b[0] < 100) && b[0] !== 100;
  it('the straight way if clear', () => {
    expect(stepOn(wall, [0, 0], 0, 1, 10)).toEqual([0, 10]);
  });
  it('into the wall at a slant: slid along it', () => {
    const s = Math.SQRT1_2;
    expect(stepOn(wall, [95, 0], s, s, 10)).toEqual([95, 10 * s]);
  });
  it('straight into it: blocked', () => {
    expect(stepOn(wall, [95, 0], 1, 0, 10)).toBeNull();
  });
});

describe('stickWalk: telling the other phones', () => {
  it('at the start, every SHARE_MS, on a turn past 25° once GAP_MS on; never more often', () => {
    expect(shareWhen(0, null, 0, 1, true)).toBe(true);
    const told = { t: 0, ux: 0, uz: 1 };
    expect(shareWhen(GAP_MS - 1, told, 1, 0, true)).toBe(false);
    expect(shareWhen(GAP_MS, told, 1, 0, true)).toBe(true);
    expect(shareWhen(GAP_MS, told, Math.sin(0.2), Math.cos(0.2), true)).toBe(false);
    expect(shareWhen(SHARE_MS, told, 0, 1, true)).toBe(true);
  });
  it('the partner away: nothing as it goes (only where it stops, the stick’s own)', () => {
    expect(shareWhen(0, null, 0, 1, false)).toBe(false);
    expect(shareWhen(5000, { t: 0, ux: 0, uz: 1 }, 0, 1, false)).toBe(false);
  });
});
