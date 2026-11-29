// The 3D island's test hooks' checks (engine.ts strays, alphaBlends: docs/ops/testing.md): what's drawn wrong in a
// scene. Pure over the scene's graph.
import { Box3, type Material, type Mesh, type Object3D } from 'three';
import type { Land } from './island3.ts';

/** What's drawn now with a NaN in its bounds, or reaching far off the island (`reach` u past the ground's plan `land`):
 *  a stray vertex (a quantized mesh baked wrong) draws a line across the screen. The sea's and the water's flat planes
 *  (under 2 u tall) and backdrops (userData.backdrop) reach to the horizon by design. */
export function strays(scene: Object3D, land: Land, reach = 900): { name: string; box: number[] }[] {
  const out: { name: string; box: number[] }[] = [], b = new Box3();
  scene.updateMatrixWorld();
  scene.traverseVisible((n) => {
    const m = n as Mesh & { isInstancedMesh?: boolean; isLine?: boolean; isPoints?: boolean; count?: number; computeBoundingBox?: () => void; boundingBox?: Box3 | null };
    if (!(m.isMesh || m.isLine || m.isPoints) || !m.geometry || m.userData.backdrop) return;
    if (m.isInstancedMesh) {
      if (!m.count) return;
      m.computeBoundingBox!();
      b.copy(m.boundingBox!);
    } else {
      m.geometry.computeBoundingBox();
      b.copy(m.geometry.boundingBox!);
    }
    if (b.isEmpty()) return;
    b.applyMatrix4(m.matrixWorld);
    if (b.max.y - b.min.y < 2 && Number.isFinite(b.max.y)) return;
    const v = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z];
    const L = land;
    const far = b.min.x < L.x0 - reach || b.max.x > L.x1 + reach || b.min.y < -reach || b.max.y > reach || b.max.z > -L.z0 + reach || b.min.z < -L.z1 - reach;
    if (v.some((x) => !Number.isFinite(x)) || far) out.push({ name: `${m.type}:${m.name || m.parent?.name || '?'}`, box: v.map((x) => Math.round(x)) });
  });
  return out;
}

/** Drawn materials whose blending writes the canvas's alpha with light (three's additive, subtractive, multiply): over
 *  the transparent sky they draw a box (bend.ts glow()). */
export function alphaBlends(scene: Object3D): string[] {
  const out = new Set<string>();
  scene.traverseVisible((n) => {
    const m = (n as Mesh).material as Material | Material[] | undefined;
    for (const x of m ? (Array.isArray(m) ? m : [m]) : []) if (x.blending >= 2 && x.blending <= 4) out.add(`${x.type}:${n.name || n.parent?.name || '?'}`);
  });
  return [...out];
}
