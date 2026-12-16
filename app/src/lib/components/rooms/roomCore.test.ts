// The room engines' shared walker parts (roomCore.ts): the tent's and the museum's villagers alike.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CircleGeometry, MeshBasicMaterial, TextureLoader, type WebGLRenderer } from 'three';
import { quietSink } from '#lib/quiet.ts';
import type { Villager3D } from '../villager3d/villager3d.ts';
import { VILLAGER_H, walkOf } from './view.ts';
import { V3_SCALE, blobShadow, entryHold, gpuMem, hopNow, hopping, loadTexture, modelIn, seedOf, walkStep, warmer } from './roomCore.ts';

afterEach(() => {
  vi.restoreAllMocks();
  quietSink(() => {}, () => {});
});

/** A model's stand-in: what modelIn and the hop touch. */
const fakeV3 = () => {
  const v = { disposed: 0, scale: 0, lifted: -1, acted: '' as string, dispose: () => void v.disposed++, lift: (k: number) => void (v.lifted = k), act: (a: string) => void (v.acted = a),
    group: { scale: { setScalar: (s: number) => void (v.scale = s) } } };
  return v;
};
const asV3 = (v: ReturnType<typeof fakeV3>) => v as unknown as Villager3D;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('room walkers (shared)', () => {
  it('the models scaled from the island’s 80 u to the rooms’ VILLAGER_H; seeds staggered by letter or name', () => {
    expect(V3_SCALE * 80).toBeCloseTo(VILLAGER_H);
    expect(seedOf('A')).toBeCloseTo(65 * 0.7);
    expect(seedOf('G')).toBeCloseTo(71 * 0.7);
    expect(seedOf('n:mabel')).not.toBe(seedOf('n:sable'));
  });

  it('a model in: scaled, lit as the light is then, over the one it had (disposed); stale, disposed; a failed load, nothing', async () => {
    const hold = entryHold(() => {});
    const old = fakeV3(), w = { v3: asV3(old) as Villager3D | null };
    let k = 0.1, had: boolean | null = null;
    const v = fakeV3();
    modelIn(hold, Promise.resolve(asV3(v)), w, () => false, () => k, (_, h) => void (had = h));
    k = 0.3;
    await tick();
    expect(w.v3).toBe(asV3(v));
    expect([old.disposed, v.scale, v.lifted, had]).toEqual([1, V3_SCALE, 0.3, true]);
    const gone = fakeV3(), onIn = vi.fn();
    modelIn(hold, Promise.resolve(asV3(gone)), w, () => true, () => 0, onIn);
    await tick();
    expect([gone.disposed, w.v3 === asV3(v)]).toEqual([1, true]);
    modelIn(hold, Promise.reject(new Error('404')), w, () => false, () => 0, onIn);
    modelIn(hold, null, w, () => false, () => 0, onIn);
    await tick();
    expect(onIn).not.toHaveBeenCalled();
    const first = { v3: null as Villager3D | null };
    modelIn(hold, Promise.resolve(asV3(fakeV3())), first, () => false, () => 0, (_, h) => void (had = h));
    await tick();
    expect(had).toBe(false);
    hold.dispose();
  });

  it('a walk’s step: where it has the walker, turned toward its leg, dropped once over', () => {
    const { path } = walkOf([0, 0], [[10, 0]], {});
    const w = { pos: [0, 0] as [number, number], was: [0, 0] as [number, number], path: path as typeof path | null, posing: false, yaw: 0 };
    const a = walkStep(w, path.t0 + path.ms / 2, 16);
    expect(w.pos[0]).toBeCloseTo(5);
    expect(a.done).toBe(false);
    expect(w.yaw).toBeGreaterThan(0);
    walkStep(w, path.t0 + path.ms + 1, 16);
    expect(w.pos).toEqual([10, 0]);
    expect(w.path).toBeNull();
  });

  it('a hop: its model’s hop, frames for 1.4 s, then cleared', () => {
    const v = fakeV3(), w = { hop: 0, v3: asV3(v) as Villager3D | null };
    hopNow(w);
    expect(v.acted).toBe('hop');
    expect(hopping(w, w.hop + 100)).toBe(true);
    expect(hopping(w, w.hop + 1401)).toBe(false); // (+1400 exactly: a float clock can make it 1399.99…)
    expect(w.hop).toBe(0);
    expect(hopping(w, 5)).toBe(false);
  });

  it('the blob shadow lies on the floor, over its decals', () => {
    const geo = new CircleGeometry(4, 8), mat = new MeshBasicMaterial();
    const s = blobShadow(geo, mat);
    expect([s.geometry, s.material, s.rotation.x, s.renderOrder]).toEqual([geo, mat, -Math.PI / 2, 2]);
  });

  it('a picture that fails to load is null, counted under the engine’s own tag, never a rejection', async () => {
    const tags: string[] = [];
    quietSink((t) => tags.push(t), () => {});
    vi.spyOn(TextureLoader.prototype, 'loadAsync').mockRejectedValue(new Error('404'));
    await expect(loadTexture('x.webp', 'museum.card')).resolves.toBeNull();
    expect(tags).toEqual(['museum.card']);
  });

  it('the GPU memory: geometries, textures, programs', () => {
    const r = { info: { memory: { geometries: 3, textures: 5 }, programs: [1, 2] } } as unknown as WebGLRenderer;
    expect(gpuMem(r)).toEqual([3, 5, 2]);
    expect(gpuMem({ info: { memory: { geometries: 0, textures: 0 } } } as unknown as WebGLRenderer)).toEqual([0, 0, 0]);
  });
});

describe('warmer', () => {
  it('one timer: a later replaces a pending later or soon, and dispose cancels whichever is pending', () => {
    vi.useFakeTimers();
    try {
      const ran: string[] = [];
      const w = warmer(50, () => ran.push('run'), () => true);
      w.later(() => ran.push('a'), 100);
      w.later(() => ran.push('b'), 100);
      vi.advanceTimersByTime(150);
      expect(ran).toEqual(['b']);
      w.soon();
      w.later(() => ran.push('c'), 100);
      w.dispose();
      vi.advanceTimersByTime(500);
      expect(ran).toEqual(['b']);
    } finally {
      vi.useRealTimers();
    }
  });
});
