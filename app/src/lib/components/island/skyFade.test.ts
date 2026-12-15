import { describe, expect, it } from 'vitest';
import { skyMix } from './skyFade.ts';

describe('skyMix: the blend snapped at its ends', () => {
  it('within 1e-3 of an end it is the end; between, as it is', () => {
    expect(skyMix(0.99998802)).toBe(1);
    expect(skyMix(0.999)).toBe(1);
    expect(skyMix(1)).toBe(1);
    expect(skyMix(1.2e-5)).toBe(0);
    expect(skyMix(0.001)).toBe(0);
    expect(skyMix(0)).toBe(0);
    expect(skyMix(0.5)).toBe(0.5);
    expect(skyMix(0.0011)).toBe(0.0011);
    expect(skyMix(0.9989)).toBe(0.9989);
  });
});
