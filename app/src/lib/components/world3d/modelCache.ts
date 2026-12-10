// The page's model caches (fetched, decoded, converted: CPU-side), one way for all: the rooms' furniture and shells
// (tent/models.ts), the museum's (museum/kit.ts), the island's (things.ts), the homes' parts and colours (home.ts), the
// villagers' (villager3d.ts) and the players' parts (player3d.ts). Kept across visits, so a room or the island come
// back to builds at once, with no fetch, meshopt or image decode again; kept without the loader's parser (release.ts
// lean); a failed load isn't kept (told once: gltf.ts modelFailed; a fetch that settles on null itself is: home.ts albedo). GPU copies go with each renderer (a user's
// release(), freeLoaded(): three's listeners on a cached model's resources would hold the renderer, and three uploads
// them again to the next). Bounded: the users of each are counted (use, unuse; or a renderer's user()), and of those
// none uses, the `keep` last used stay (back at once), the older let go of (geometry, textures, images closed; fetched
// again if asked for again). One loaded and never used stays for the page's life (the island's standing models). Two
// keep their own, outside it: structure.ts's page-wide GLBs (the bridges', never let go of) and a mount's props
// (props3d.ts islandProp's callers: per mount, gone with it).
import { Texture, type Object3D } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { keepUsed } from './keepUsed.ts';
import { lean, resourcesOf } from './release.ts';
import { modelFailed } from './gltf.ts';

/** A model's GPU copies let go of on every renderer (its geometries, materials, their textures and those a shader
 *  takes from its userData, skeletons' bone textures: release.ts resourcesOf); `close`: its decoded images too
 *  (evicted: it's not to be drawn again). `seen`: what's already let go of (or never to be: a shared stand-in). */
export function freeModel(root: Object3D, close = false, seen = new Set<object>()) {
  for (const r of resourcesOf(root)) {
    if (seen.has(r)) continue;
    seen.add(r);
    r.dispose();
    if (close && r instanceof Texture) (r.image as { close?: () => void } | null)?.close?.();
  }
}

export interface CacheOpts<T> {
  /** Let one go (default: a GLTF's scene, freeModel): `close` when evicted, `seen` what's let go of already. */
  free?: (v: T, close: boolean, seen: Set<object>) => void;
  /** Never let go of (a shared stand-in in the models: blank.ts WHITE). */
  skip?: readonly object[];
}

/** A cache of what `fetch` makes (a model, by default), by key; `ctx` what a load needs besides its key (a player's
 *  part's file and folder). `label`: its warnings'. */
export function modelCache<T extends object = GLTF, C = void>(keep: number, fetch: (key: string, ctx: C) => Promise<T | null>, label: string, o: CacheOpts<T> = {}) {
  const models = new Map<string, Promise<T | null>>();
  /** The same, loaded (what a release lets go of at once: no wait on the loads still under way). */
  const loaded = new Map<string, T>();
  const free = (v: T, close: boolean, seen = new Set<object>()) => {
    for (const s of o.skip ?? []) seen.add(s);
    if (o.free) o.free(v, close, seen);
    else freeModel((v as unknown as GLTF).scene, close, seen);
  };
  const kept = keepUsed<string>(keep, (k) => {
    const v = loaded.get(k);
    models.delete(k);
    loaded.delete(k);
    if (v) free(v, true);
  });
  function load(k: string, ctx: C): Promise<T | null> {
    let p = models.get(k);
    if (p) return p;
    p = fetch(k, ctx).then((v) => {
      if (!v) return null;
      if ('parser' in v) lean(v);
      // (evicted while it loaded: handed to its caller, but kept by no one, so let go of here)
      if (models.get(k) === p) loaded.set(k, v);
      else free(v, true);
      return v;
    }, (e: unknown) => {
      if (models.get(k) === p) models.delete(k);
      return modelFailed(label, k, e);
    });
    models.set(k, p);
    return p;
  }
  return {
    /** `k` (loaded once; null when it can't be), held by no one: use() it first to keep it. */
    load,
    /** One more user of `k`: taken before its load is awaited, so an eviction never frees what it's about to draw. */
    use: kept.use,
    /** One user fewer: at none it's unused, the unused past `keep` evicted. */
    unuse: kept.unuse,
    /** Every unused one `spare` doesn't keep evicted now (a browse's leftovers). */
    drop: kept.drop,
    /** Every loaded one's GPU copies let go of (a renderer gone: whichever of its users drew it), kept decoded. */
    freeLoaded(seen = new Set<object>()) {
      for (const v of loaded.values()) free(v, false, seen);
    },
    /** A renderer's use: what it loads stays kept till release(), which lets go of their GPU copies (on it). */
    user() {
      const used = new Set<string>();
      return {
        load(k: string, ctx: C) {
          if (!used.has(k)) (used.add(k), kept.use(k));
          return load(k, ctx);
        },
        /** One model handed back mid-visit (a preview tried and let go: none of it left in the room), its GPU copies
         *  let go of on this renderer; asked for again, it is uploaded again. */
        unload(k: string) {
          if (!used.delete(k)) return;
          const v = loaded.get(k);
          if (v) free(v, false);
          kept.unuse(k);
        },
        /** At once (a quick way back in must not have its new room's uploads let go of a tick later), and handed
         *  back (the unused past `keep` evicted). */
        release(seen = new Set<object>()) {
          for (const k of used) {
            const v = loaded.get(k);
            if (v) free(v, false, seen);
            kept.unuse(k);
          }
          used.clear();
        }
      };
    },
    /** Loaded, used, kept unused. */
    stats: () => ({ loaded: loaded.size, ...kept.stats() })
  };
}
