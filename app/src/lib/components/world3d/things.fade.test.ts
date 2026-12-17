import { describe, expect, it } from 'vitest';
import { fadeStep } from './things.ts';

describe('a critter\'s fade (things.ts fadeStep)', () => {
  it('in over 600 ms and out over 600, at most a 90 ms step a frame: a long gap never jumps it', () => {
    expect(fadeStep(0, 1, 60)).toBeCloseTo(0.1, 6);
    expect(fadeStep(0, 1, 1000)).toBeCloseTo(0.15, 6);
    expect(fadeStep(0.95, 1, 90)).toBe(1);
    expect(fadeStep(1, 0, 300)).toBeCloseTo(0.85, 6);
    expect(fadeStep(0.05, 0, 90)).toBe(0);
    expect(fadeStep(0.4, 1, -5)).toBe(0.4);
  });
  it('out of view: at its end at once', () => {
    expect(fadeStep(0.2, 1, 16, true)).toBe(1);
    expect(fadeStep(0.7, 0, 16, true)).toBe(0);
  });
  it('at 12 frames a second (a slow phone’s 83 ms each) a fade in takes 8 frames, every step the same', () => {
    let a = 0;
    const steps: number[] = [];
    while (a < 1) steps.push((a = fadeStep(a, 1, 1000 / 12)));
    expect(steps.length).toBe(8);
    expect(steps[0]).toBeCloseTo(1 / 7.2, 6);
  });
});
