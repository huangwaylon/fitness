// The cutaway's slab test (cutaway.ts hides): whether a wall's box, turned and grown by a margin, crosses the segment
// from the camera to a body.
import { describe, expect, it } from 'vitest';
import { hides } from './cutaway.ts';
import type { Box } from './walls.ts';

// a wall along x at z = 0: 40 long (half 20), 30 high, 2 thick (half 1)
const wall: Box = { x: 0, z: 0, c: 1, s: 0, l: 20, h: 30, t: 1 };

describe('hides', () => {
  it('a segment through the wall: hidden; one beside it, over it or short of it: not', () => {
    expect(hides(wall, 0, 0, 10, 50, 0, 2, -20)).toBe(true);
    expect(hides(wall, 0, 30, 10, 50, 30, 2, -20)).toBe(false);
    expect(hides(wall, 0, 0, 80, 50, 0, 40, -20)).toBe(false);
    expect(hides(wall, 0, 0, 10, 50, 0, 2, 10)).toBe(false);
  });
  it('the margin grows the box: a segment just past its end is hidden with one', () => {
    expect(hides(wall, 0, 23, 10, 50, 23, 2, -20)).toBe(false);
    expect(hides(wall, 4, 23, 10, 50, 23, 2, -20)).toBe(true);
  });
  it('a turned wall is tested in its own frame (a quarter turn: along z)', () => {
    const turned: Box = { ...wall, c: 0, s: 1 };
    expect(hides(turned, 0, 50, 10, 0, -20, 2, 0)).toBe(true);
    expect(hides(turned, 0, 50, 10, 30, -20, 2, 30)).toBe(false);
  });
});
