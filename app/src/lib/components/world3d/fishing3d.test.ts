import { afterEach, describe, expect, it, vi } from 'vitest';
import { angle, floatWants, nibbled, onAngle } from './fishing3d.ts';

/** The page's clock, set by hand (angle and nibbled stamp performance.now). */
let now = 0;
vi.spyOn(performance, 'now').mockImplementation(() => now);
afterEach(() => (angle(null), onAngle(null)));

describe('my float\'s frames (floatWants)', () => {
  it('while the float waits (its bob, a nibble) and from the bite till the reel; no float out or flying: none', () => {
    now = 1000;
    expect(floatWants(), 'no line').toBe(false);
    angle('cast', { x: 10, z: 20 });
    expect(floatWants(), 'the line flying: the rod\'s swing is the villager\'s').toBe(false);
    angle('wait');
    expect(floatWants()).toBe(true);
    angle('bite');
    expect(floatWants(), 'from the bite till the reel').toBe(true);
    angle('reel');
    expect(floatWants()).toBe(false);
  });

  it('a nibble asks for a frame at once', () => {
    const kick = vi.fn();
    onAngle(kick);
    angle('wait');
    kick.mockClear();
    nibbled();
    expect(kick).toHaveBeenCalledTimes(1);
  });
});
