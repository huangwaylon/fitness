import { BufferGeometry, Mesh, MeshLambertMaterial, Scene, Texture } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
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
