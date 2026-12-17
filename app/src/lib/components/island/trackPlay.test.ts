// Joining a walk under way (island/trackPlay.ts joinWalk) and a track's leg too short to walk (playTrack), on a
// director stand-in: where the actor is put, the walk it's given.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pt } from '#lib/world/world.ts';

const d = vi.hoisted(() => ({
  pos: [0, 0] as [number, number],
  walking: false,
  placed: [] as [number, number][],
  walks: [] as { pts: [number, number][]; ms: number; from?: [number, number]; then?: () => void }[]
}));
vi.mock('../motion/director.svelte.ts', () => ({
  actors: new Proxy({}, { get: () => ({ walking: d.walking }) }),
  later: () => () => {},
  livePos: () => d.pos,
  place: (_id: string, x: number, z: number) => void d.placed.push([x, z]),
  setMotion: () => {},
  walkTo: (_id: string, pts: [number, number][], o: { ms: number; from?: [number, number]; then?: () => void }) => void d.walks.push({ pts, ...o })
}));
const { joinWalk, playTrack } = await import('./trackPlay.ts');
const { glideMs, GLIDE_MS, SPEED } = await import('#lib/world/speed.ts');

beforeEach(() => {
  d.pos = [0, 0];
  d.walking = false;
  d.placed = [];
  d.walks = [];
});

describe('joinWalk (a walk already under way)', () => {
  const w = { from: [0, 0] as Pt, pts: [[100, 0]] as Pt[], ms: 1000, elapsed: 400 };

  it('over by now: null, nothing done (the caller settles it)', () => {
    expect(joinWalk('partner', { ...w, elapsed: 1000 }, true)).toBeNull();
    expect(d.walks).toEqual([]);
  });

  it('not shown: put where the walk has it by now, and walked on for the rest', () => {
    expect(joinWalk('partner', w, false)).toBe('jump');
    expect(d.placed).toEqual([[40, 0]]);
    expect(d.walks).toEqual([expect.objectContaining({ pts: [[100, 0]], ms: 600, from: [40, 0] })]);
  });

  it('shown, near: walked from where it stands, arriving when the walk does', () => {
    d.pos = [30, 0];
    expect(joinWalk('partner', w, true)).toBe('walk');
    expect(d.placed).toEqual([]);
    expect(d.walks).toEqual([expect.objectContaining({ ms: 600, from: [30, 0] })]);
  });

  it('shown, a big gap: glided off, no faster than the brisk walk allows', () => {
    d.pos = [40, 400];
    expect(joinWalk('partner', w, true)).toBe('glide');
    expect(d.walks[0].ms).toBe(glideMs(400));
    expect(d.walks[0].ms).toBeGreaterThan(600);
  });
});

describe('glideMs', () => {
  it('the brisk walk, capped', () => {
    expect(glideMs(SPEED.action)).toBe(1000);
    expect(glideMs(SPEED.action * 10)).toBe(GLIDE_MS);
    expect(glideMs(SPEED.action * 10, 3000)).toBe(3000);
  });
});

describe('playTrack', () => {
  it('a leg under way too short to walk (under 1u) still arrives', () => {
    const onArrive = vi.fn();
    const leg = { t0: 0, from: [10, 10] as Pt, pts: [[10.5, 10] as Pt], ms: 1000, stay: 5000 };
    d.pos = [10, 10];
    playTrack('partner', { key: 'k', legs: [leg], end: 6000 }, 500, false, onArrive);
    expect(onArrive).toHaveBeenCalledExactlyOnceWith('partner', leg);
  });
});
