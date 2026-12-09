import { Bone, BufferGeometry, Mesh, MeshLambertMaterial, Scene, Skeleton, SkinnedMesh, Texture } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { freeModel, modelCache } from './modelCache.ts';

/** A model of one mesh and one texture, its disposals counted. */
function fake(freed: string[]) {
  return async (k: string) => {
    const map = new Texture(), geo = new BufferGeometry();
    map.addEventListener('dispose', () => freed.push(`${k}:tex`));
    geo.addEventListener('dispose', () => freed.push(`${k}:geo`));
    const scene = new Scene();
    scene.add(new Mesh(geo, new MeshLambertMaterial({ map })));
    return { scene, scenes: [scene], animations: [], cameras: [], asset: {}, userData: {} } as unknown as GLTF;
  };
}

describe('modelCache user().unload (a preview let go mid-visit)', () => {
  it("frees that model's GPU copies on this renderer and hands it back; the rest stay till release()", async () => {
    const freed: string[] = [];
    const cache = modelCache(8, fake(freed), 'test');
    const room = cache.user();
    await Promise.all(['sofa', 'rug-a', 'rug-b'].map((k) => room.load(k)));
    expect(cache.stats()).toMatchObject({ loaded: 3, used: 3 });
    room.unload('rug-a');
    room.unload('rug-a'); // twice: once only
    room.unload('lamp'); // never loaded: nothing
    expect(freed.sort()).toEqual(['rug-a:geo', 'rug-a:tex']);
    // kept CPU-side (unused, under keep): tried again, it builds at once
    expect(cache.stats()).toMatchObject({ loaded: 3, used: 2, idle: 1 });
    room.release();
    expect(freed.length).toBe(6);
    expect(cache.stats()).toMatchObject({ used: 0, idle: 3 });
  });
});

describe('modelCache use/unuse (the villagers, the players, the island, the homes)', () => {
  it('evicts the unused past keep, but never what `skip` names; a failed load is not kept', async () => {
    const freed: string[] = [];
    const shared = new Texture();
    shared.addEventListener('dispose', () => freed.push('shared'));
    const make = fake(freed);
    const cache = modelCache(1, async (k) => {
      if (k === 'bad') throw new Error('no such model');
      const g = await make(k);
      g.scene.add(new Mesh(new BufferGeometry(), new MeshLambertMaterial({ map: shared })));
      return g;
    }, 'test', { skip: [shared] });
    for (const k of ['a', 'b']) {
      cache.use(k);
      await cache.load(k);
    }
    cache.unuse('a');
    expect(freed).toEqual([]);
    cache.unuse('b');
    // (a evicted: b, the last used, stays; the shared stand-in is never freed)
    expect(freed.sort()).toEqual(['a:geo', 'a:tex']);
    expect(cache.stats()).toMatchObject({ loaded: 1, used: 0, idle: 1 });
    expect(await cache.load('bad')).toBeNull();
    expect(cache.stats().loaded).toBe(1);
  });

  it('a model evicted while it loads is handed to its caller and let go of, not kept', async () => {
    const freed: string[] = [];
    const make = fake(freed);
    let arrive!: () => void;
    const cache = modelCache(0, (k) => new Promise<GLTF>((ok) => (arrive = () => void make(k).then(ok))), 'test');
    cache.use('a');
    const p = cache.load('a');
    cache.unuse('a'); // (none uses it, keep 0: evicted before it's in)
    arrive();
    expect(await p).not.toBeNull();
    expect(freed.sort()).toEqual(['a:geo', 'a:tex']);
    expect(cache.stats()).toMatchObject({ loaded: 0, used: 0, idle: 0 });
  });

  it("a fetch's own null is kept: not fetched again", async () => {
    let n = 0;
    const cache = modelCache<GLTF>(4, async () => (n++, null), 'test');
    expect(await cache.load('x')).toBeNull();
    expect(await cache.load('x')).toBeNull();
    expect(n).toBe(1);
  });

  it("a renderer's release() lets go of its GPU copies; the model stays kept while another renderer uses it", async () => {
    const freed: string[] = [];
    const cache = modelCache(0, fake(freed), 'test');
    const room = cache.user(), island = cache.user();
    await Promise.all([room.load('a'), island.load('a')]);
    room.release();
    expect(freed.sort()).toEqual(['a:geo', 'a:tex']);
    expect(cache.stats()).toMatchObject({ loaded: 1, used: 1 });
    room.release(); // (twice: nothing more)
    expect(cache.stats()).toMatchObject({ loaded: 1, used: 1 });
    island.unload('a');
    // (the last user gone, keep 0: evicted)
    expect(cache.stats()).toMatchObject({ loaded: 0, used: 0, idle: 0 });
  });

  it("freeModel lets go of a skinned mesh's skeleton (its bone texture)", () => {
    const bone = new Bone(), sk = new Skeleton([bone]), mesh = new SkinnedMesh(new BufferGeometry(), new MeshLambertMaterial());
    mesh.add(bone);
    mesh.bind(sk);
    const scene = new Scene();
    scene.add(mesh);
    const dispose = vi.spyOn(sk, 'dispose');
    freeModel(scene);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('freeModel lets go of the textures a shader takes from its userData', () => {
    const iris = new Texture(), scene = new Scene(), mat = new MeshLambertMaterial();
    mat.userData.iris = iris;
    let n = 0;
    iris.addEventListener('dispose', () => n++);
    scene.add(new Mesh(new BufferGeometry(), mat));
    freeModel(scene);
    expect(n).toBe(1);
  });
});
