// Where a villager is on the floor (walkers.ts spotOf): standing, its spot; seated, its seat's middle.
import { describe, expect, it } from 'vitest';
import { spotOf } from './walkers.ts';
import type { Anchor } from '../villager3d/seats3d.ts';

describe('spotOf', () => {
  it('standing: where it stands', () => {
    expect(spotOf({ pos: [3, 4], seat: null })).toEqual([3, 4]);
  });
  it('seated: out from the anchor along its facing by 0.45 of the seat’s depth', () => {
    const [x, z] = spotOf({ pos: [0, 0], seat: { x: 10, z: 20, yaw: Math.PI / 2, depth: 10 } as Anchor });
    expect(x).toBeCloseTo(14.5);
    expect(z).toBeCloseTo(20);
  });
});
