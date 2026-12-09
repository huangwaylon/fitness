// The rooms' turn and zoom (orbitCam.ts): hard limits, or soft ones a finger can lean past and settle eases back
// inside of; ↺ easing back to NH's view and the pan home in HOME_MS.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { orbitCam } from './orbitCam.ts';
import { HOME_MS, PITCH_MAX, PITCH_MIN } from './view.ts';

const T0 = 1000;
function cam(soft?: boolean) {
  const pan = { fling: vi.fn(), home: vi.fn(), isHome: () => true };
  const c = orbitCam({ def: { az: 0, pitch: 0.8, k: 1 }, kMin: 0.5, kMax: 2, soft, rview: { pinch: vi.fn(), pan } as never, aim: () => {}, invalidate: () => {} });
  return { c, pan };
}

beforeEach(() => void vi.spyOn(performance, 'now').mockReturnValue(T0));
afterEach(() => vi.restoreAllMocks());

describe("a room's camera", () => {
  it('hard limits: never past them', () => {
    const { c } = cam();
    c.zoom(0.1);
    c.orbit(0, 5);
    expect(c.view.k).toBe(2);
    expect(c.view.pitch).toBe(PITCH_MAX);
    c.zoom(100);
    c.orbit(0, -5);
    expect(c.view.k).toBe(0.5);
    expect(c.view.pitch).toBe(PITCH_MIN);
    // (nothing to settle)
    c.settle();
    expect(c.easing()).toBe(false);
  });
  it('soft limits: a little past under a finger, eased back inside in 240 ms once it lets go', () => {
    const { c } = cam(true);
    c.zoom(0.45);
    expect(c.view.k).toBeGreaterThan(2);
    expect(c.view.k).toBeLessThan(2.06);
    c.settle();
    expect(c.step(T0 + 120)).toBe(true);
    expect(c.view.k).toBeGreaterThan(2);
    expect(c.step(T0 + 240)).toBe(true);
    expect(c.view.k).toBe(2);
    expect(c.easing()).toBe(false);
    expect(c.step(T0 + 300)).toBe(false);
  });
  it('↺: back to NH\'s view (the shortest way round) and the pan home, in HOME_MS', () => {
    const { c, pan } = cam();
    c.orbit(3, 0.2);
    c.zoom(1.5);
    c.resetView();
    expect(pan.home).toHaveBeenCalledWith(T0, HOME_MS);
    c.step(T0 + HOME_MS / 2);
    expect(c.isDefault()).toBe(false);
    c.step(T0 + HOME_MS);
    expect(c.view.az).toBeCloseTo(0, 9);
    expect(c.view.pitch).toBeCloseTo(0.8, 9);
    expect(c.view.k).toBeCloseTo(1, 9);
    expect(c.easing()).toBe(false);
  });
  it('a finger mid-ease takes over (the ease let go)', () => {
    const { c } = cam();
    c.orbit(1, 0);
    c.resetView();
    c.orbit(0.1, 0);
    expect(c.easing()).toBe(false);
  });
});
