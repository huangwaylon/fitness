import { describe, expect, it } from 'vitest';
import { along } from './walk.ts';

describe('along', () => {
  it('where the walk has its walker by a time, the rest of the way and how long it takes', () => {
    expect(along([0, 0], [[100, 0], [100, 100]], 2000, 500)).toEqual({ at: [50, 0], rest: [[100, 0], [100, 100]], left: 1500 });
    expect(along([0, 0], [[100, 0], [100, 100]], 2000, 1500)).toEqual({ at: [100, 50], rest: [[100, 100]], left: 500 });
    expect(along([0, 0], [[100, 0]], 1000, 1000)).toEqual({ at: [100, 0], rest: [], left: 0 });
    expect(along([0, 0], [[100, 0]], 1000, -50)).toEqual({ at: [0, 0], rest: [[100, 0]], left: 1000 });
  });
});
