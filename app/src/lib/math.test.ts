// math.ts: the helpers' edges (clamped ends, a = b, the curves' ends and middles).
import { expect, test } from 'vitest';
import { backoffMs, clamp, clamp01, cubicInOut, cubicOut, dist, hermite, median, pathLength, smooth01, smoothstep, turn } from './math.ts';

test('clamp and clamp01 hold the ends', () => {
  expect([clamp(-1, 0, 2), clamp(1, 0, 2), clamp(3, 0, 2)]).toEqual([0, 1, 2]);
  expect([clamp01(-0.5), clamp01(0.25), clamp01(7)]).toEqual([0, 0.25, 1]);
});

test('the smoothstep family: 0 → 0, ½ → ½, 1 → 1; clamped outside but for hermite; a = b is 1', () => {
  expect([0, 0.5, 1].map(hermite)).toEqual([0, 0.5, 1]);
  expect(hermite(-1)).toBe(5);
  expect([-1, 0.5, 2].map(smooth01)).toEqual([0, 0.5, 1]);
  expect([smoothstep(1, 3, 2), smoothstep(3, 1, 3), smoothstep(3, 1, 0), smoothstep(2, 2, 0)]).toEqual([0.5, 0, 1, 1]);
});

test('the cubic curves', () => {
  expect([0, 0.5, 1].map(cubicOut)).toEqual([0, 0.875, 1]);
  expect([0, 0.25, 0.5, 1].map(cubicInOut)).toEqual([0, 0.0625, 0.5, 1]);
});

test('backoffMs doubles from base to max, its jitter a share either way; median, dist, turn the short way', () => {
  const q = { base: 1000, max: 300_000, jitter: 0.2 };
  expect([0, 2, 30].map((n) => backoffMs(n, q, 0.5))).toEqual([1000, 4000, 300_000]);
  expect([backoffMs(0, q, 0), backoffMs(0, q, 0.999)]).toEqual([800, 1200]);
  expect(backoffMs(3, { base: 5000, max: 30_000 })).toBe(30_000);
  expect([median([3, 1, 2]), median([4, 1, 3, 2]), median([])]).toEqual([2, 2.5, NaN]);
  expect(dist([0, 0], [3, 4])).toBe(5);
  expect(pathLength([0, 0], [[3, 4], [3, 10]])).toBe(11);
  expect(pathLength([1, 1], [])).toBe(0);
  expect(turn(3, -3, 1000, 1)).toBeCloseTo(2 * Math.PI - 3, 9); // across ±π: the short way (-3 is 2π - 3), all of it in a second at k 1
  expect(turn(0, 1, 500, 1)).toBeCloseTo(0.5, 9);
});
