import { describe, expect, it } from 'vitest';
import { NOSE_GAP, nibbleBump } from './critterMotion3d.ts';
import { NIBBLE_MS } from '../world3d/fishing3d.ts';

describe('a nibble: the nose bumps the float (critterMotion3d.ts nibbleBump)', () => {
  it('from backed off to on the float a quarter in, back off by 60 %, smooth at 12 fps', () => {
    expect(nibbleBump(0)).toBe(0);
    expect(nibbleBump(0.25)).toBeCloseTo(1, 6);
    expect(nibbleBump(0.6)).toBe(0);
    expect(nibbleBump(0.9)).toBe(0);
    const steps: number[] = [];
    for (let t = 0; t <= NIBBLE_MS; t += 1000 / 12) steps.push(NOSE_GAP * nibbleBump(t / NIBBLE_MS));
    for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i] - steps[i - 1])).toBeLessThan(NOSE_GAP);
  });
});
