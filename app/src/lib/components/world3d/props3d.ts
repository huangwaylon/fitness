// An art key's NH model as a prop on the 3D island (the balloon and its present, a villager's hat or tool in hand):
// loaded (each caller keeps its own, by key), its materials NH's soft Lambert, bent with the island here (engine.ts
// add() bends what a group holds when it's added, not what comes in later: unbent, a rod and a hat were drawn off their
// hand and head by the bend's drop, more the further from the camera's pivot), casting no shadow (the map isn't redrawn
// for a mover) and never culled (it moves with its holder, whose bounds don't hold it).
import type { Mesh, MeshLambertMaterial, MeshStandardMaterial, Object3D } from 'three';
import type { AssetKey, AssetModel } from './assets.ts';
import { keyModel, member, MODELS, modelUrl } from './models3d.ts';
import { bend } from './bend.ts';
import { nhLambert, withMaps } from './blank.ts';
import { glbLoader, modelFailed } from './gltf.ts';

export interface Prop {
  scene: Object3D;
  /** Its art key's model and how it stands (`s`: world units a model unit). */
  key: AssetKey;
  bounds: AssetModel;
  /** Its materials (the time of day's self-light: `emissiveIntensity`). */
  mats: MeshLambertMaterial[];
}

/** `key`'s model as a prop (`lift`: the self-light; `byColour`: lit by its own colour where untextured), or null when
 *  the key has none or it didn't load. */
export function islandProp(key: string, o: { lift: number; byColour?: boolean }): Promise<Prop | null> {
  const a = keyModel(key), b = a ? MODELS[a.m] : null;
  if (!a || !b) return Promise.resolve(null);
  return glbLoader({ ktx2: true }).loadAsync(modelUrl(a.m)).then((pack) => {
    const g = member(pack, a.m);
    if (!g) return null;
    const mats: MeshLambertMaterial[] = [];
    g.scene.traverse((n) => {
      const m = n as Mesh;
      if (!m.isMesh) return;
      const mat = nhLambert(m.material as MeshStandardMaterial, o);
      mats.push(mat);
      m.material = bend(withMaps(mat));
      m.castShadow = false;
      m.frustumCulled = false;
    });
    return { scene: g.scene, key: a, bounds: b, mats };
  }, (e: unknown) => modelFailed('world3d: prop', key, e));
}
