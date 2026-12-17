// The critters' shapes and their 3D moves (critterTypes.ts, critterMotion3d.ts: out of critters.svelte.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLEE, poolOf, seaPool, type Bug, type Fish } from './critterTypes.ts';
import { critterMotion3d } from './critterMotion3d.ts';
import { shadowLen } from '#lib/world/critters.ts';
import type { Line as MyLine } from '#lib/world/fishing.ts';
import { fadeStep } from '../world3d/things.ts';
import { FPS } from '#lib/ui-state/frameRate.ts';

const fish = (o: Partial<Fish> = {}): Fish => ({
  n: 1, item: 'sea-bass', water: 'sea', pool: 'sea', size: 3, x: 100, z: 50, ms: 0, ax: 100, az: 50, flip: false,
  area: {} as Fish['area'], gone: false, dash: false, ...o
}) as Fish;
const bug = (o: Partial<Bug> = {}): Bug => ({
  n: 7, id: 'common-butterfly', flight: 'flutter', place: 'flower', x: 20, z: 30, lift: 10, ax: 20, az: 30, ms: 0,
  flip: false, gone: false, sat: false, ...o
}) as Bug;

describe('the pools', () => {
  it('a sea shadow by its stretch of coast, a fresh water by its own name', () => {
    expect([seaPool(), seaPool(0), seaPool(2)]).toEqual(['sea', 'sea', 'sea2']);
    expect([poolOf('sea'), poolOf('sea', 3), poolOf('pond', 3), poolOf('river')]).toEqual(['sea', 'sea3', 'pond', 'river']);
  });
});

describe('the 3D moves', () => {
  afterEach(() => vi.restoreAllMocks());
  const motion = (line: MyLine | null = null) =>
    critterMotion3d({ line: () => line, nose: () => null, lineN: () => 0, relayNow: () => 0, snapshot: (v) => v });

  it('names each critter’s model, and a shadow’s 3D length is its size’s (a fin’s the model’s own)', () => {
    const m = motion();
    expect([m.fishId(fish({ water: 'pond', n: 4 })), m.bugId(bug())]).toEqual(['fish-pond-4', 'bug-7']);
    expect(m.len3(fish({ size: 3 }))).toBe(shadowLen(3, undefined));
    expect(m.len3(fish({ shape: 'fin' }))).toBe(64);
  });

  it('a still shadow’s nose half a body ahead of its middle, at the water’s depth; it holds its heading', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const m = motion(), f = fish(), half = m.len3(f) / 2;
    const [x, z, lift] = [...m.fish3(f)];
    expect(lift).toBe(-2.5);
    // (heading left, unmirrored: yawOf(−1, 0))
    expect(Math.hypot(x - f.x, z - f.z)).toBeCloseTo(half, 0);
    const yaw = m.fishYaw(f);
    expect(m.fish3(f)[0]).toBeCloseTo(x, 5);
    expect(Math.abs(m.fishYaw(f) - yaw)).toBeLessThan(0.1); // (its slow wag only)
  });

  it('a bug glides from where it is to where it goes, and fades once it’s leaving, over its leave’s last 600 ms', () => {
    let t = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const m = motion(), b = bug();
    expect([...m.bug3(b)]).toEqual([20, 30, 10]);
    m.mirrorBug(Object.assign(b, { x: 60, ms: 1000 }))();
    expect(m.bug3(b)[0]).toBe(20); // (the move starts from where it is, this frame)
    t = 1500;
    const mid = m.bug3(b)[0];
    expect(mid).toBeGreaterThan(20);
    expect(mid).toBeLessThan(60);
    t = 2000;
    expect(m.bug3(b)[0]).toBeCloseTo(60, 5);
    expect(m.bugOff(b)).toBe(false);
    m.mirrorBug(Object.assign(b, { gone: true, goneAt: 2100, ms: 1000 }))();
    t = 2400;
    expect(m.bugOff(b)).toBe(false);
    t = 2600;
    expect(m.bugOff(b)).toBe(true);
  });

  // A missed bite (critterFish.svelte.ts fleeFrom: FLEE.sea u off from the float in FLEE.ms, EASE.dash), its model's spot
  // (the nose: fish3) frame by frame with its 3D fade out alongside (things.ts fadeStep, 1 → 0 from the dart's start), at
  // the game's rate and the ambient rest rate. Read off drawn frames (critters3d.spec, flaky on loaded runners) the
  // speed hung on the page's cadence: the fade steps at most 90 ms a frame while the dart keeps time, so a loaded
  // runner's frames a third of a second apart stretched the seen part to 2 s, the dart long over: 23 u/s (115 here at
  // 30 a second, 87 at 12).
  it.each([['30', 1000 / FPS], ['12', 1000 / 12]])('a missed bite: it darts off over 30 u/s while it fades out, never a jump (%s frames a second)', (_, dt) => {
    let t = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    // (nose to the float at its left, as it bit: yawOf(−1, 0); off to the right, away from it)
    const m = motion(), f = fish({ x: 100, z: 50 });
    m.fish3(f);
    t += dt;
    m.mirrorFish(Object.assign(f, { x: 100 + FLEE.sea, ms: FLEE.ms, dash: true, gone: true, flip: true }))();
    const seen: { t: number; x: number; z: number }[] = [];
    for (let a = 1; a > 0; t += dt, a = fadeStep(a, 0, dt)) {
      const [x, z] = m.fish3(f);
      seen.push({ t, x, z });
    }
    // fading over frames, not gone in one
    expect(seen.length).toBeGreaterThan(5);
    const [a, b] = [seen[0], seen.at(-1)!];
    expect((Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t)) * 1000).toBeGreaterThan(30);
    // (it turns tail and bolts: the head swings round over its body's length, quick at first; a jump would be all of
    // that in one frame: under 25 u a 60th of a second, a frame's step as a speed)
    for (let i = 1; i < seen.length; i++) {
      const p = seen[i - 1], q = seen[i];
      expect((Math.hypot(q.x - p.x, q.z - p.z) * (1000 / 60)) / Math.max(1000 / FPS, q.t - p.t)).toBeLessThan(25);
    }
  });

  it('a netted bug holds still where it was seen', () => {
    let t = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const m = motion(), b = bug();
    const at = [...m.bug3(b)];
    m.mirrorBug(Object.assign(b, { held: true, x: 90, ms: 300 }))();
    t = 2000;
    expect([...m.bug3(b)]).toEqual(at);
  });
});
