// The 3D island's projection (engine.ts): a world point (x, z on the ground, `lift` above it) to the canvas's px through
// the island's camera and the log's bend (bend.ts, every material's), and a screen point back to the ground. Hot: at()
// runs for every moving DOM node each frame, every node while the camera moves; stretch for every card. So no object
// a call: the bent point and the screen point go into scratch arrays (bp, sp), `out` is written into.
// Plain functions over the camera: sync() gives them the frame's pivot and the canvas's size (engine.ts aim).
import { Vector3, type PerspectiveCamera } from 'three';
import { bendU, overLog, unbendRay } from './bend.ts';
import { horizonAt } from './islandCam.ts';
import type { At } from './island3.ts';

/** bendTo's point (three's space, bent). */
const bp = new Float64Array(3);
/** A point (three's x, y, z: z is the world's −z) bent onto the log about the pivot's z (`pivotZ`, three's), radius R:
 *  into bp (bend.ts bendPoint's). */
function bendTo(x: number, y: number, z: number, pivotZ: number, R: number) {
  const th = (pivotZ - z) / R, r = R + y;
  bp[0] = x;
  bp[1] = r * Math.cos(th) - R;
  bp[2] = pivotZ - r * Math.sin(th);
}

export interface Projection {
  /** The frame's camera: its pivot z, the canvas's size and its focal (px at depth 1). */
  sync(camZ: number, w: number, h: number, focal: number): void;
  /** A point (three's) bent about the frame's pivot: bp. */
  bent(x: number, y: number, z: number): Float64Array;
  at(x: number, z: number, lift: number, out?: At): At;
  /** An instance's silhouette on screen (Island3 outline). */
  outline(id: string): readonly (readonly [number, number])[] | null;
  groundAt(sx: number, sy: number): { x: number; z: number } | null;
  /** Where the ground's silhouette is on screen (px from the top): once a sync. */
  horizon(): number;
  /** How much a card must stretch to show as tall as it's wide-scaled (cards.ts frame). */
  stretch(x: number, y: number, z: number, lean: number): number;
}

/** The projection through `camera` over the ground (`height`, `feet`: a walker's), the models' outlines from
 *  `outlineEach` (things.ts). */
export function createProjection(
  camera: PerspectiveCamera,
  height: (x: number, z: number) => number,
  feet: (x: number, z: number) => number,
  outlineEach: (id: string, fn: (p: Vector3) => void) => boolean
): Projection {
  let camZ = 0, W = 1, H = 1, focal = 1, horizonY = NaN;
  const v3 = new Vector3(), sp = new Float64Array(3), tg = new Float64Array(2);
  /** A three-space point (already bent) → canvas px and its view depth, into sp. */
  function screenTo(x: number, y: number, z: number) {
    v3.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const depth = -v3.z;
    v3.applyMatrix4(camera.projectionMatrix);
    sp[0] = ((v3.x + 1) / 2) * W;
    sp[1] = ((1 - v3.y) / 2) * H;
    sp[2] = depth;
  }
  function at(x: number, z: number, lift: number, out?: At): At {
    const R = bendU.uBendR.value, pz = -camZ;
    const gy = feet(x, z);
    bendTo(x, gy + lift, -z, pz, R);
    const by = bp[1], bz = bp[2];
    screenTo(bp[0], by, bz);
    const sx = sp[0], sy = sp[1], depth = sp[2];
    const k = depth > 1 ? focal / depth : 0;
    // the foreshortening of an upright (a model's height) and of the ground, here
    bendTo(x, gy + lift + 10, -z, pz, R);
    screenTo(bp[0], bp[1], bp[2]);
    const uy2 = sp[1];
    bendTo(x, gy, -(z + 6), pz, R);
    screenTo(bp[0], bp[1], bp[2]);
    const fy2 = sp[1];
    const up = k ? Math.max(0.05, (sy - uy2) / (10 * k)) : 1, ground = k ? Math.max(0, (sy - fy2) / (6 * k)) : 0;
    // in front of the horizon: the ground faces the camera here (a tall thing's top may still show over it)
    const th = (z - camZ) / R, ny = Math.cos(th), nz = -Math.sin(th);
    const cy = camera.position.y - by, cz = camera.position.z - bz;
    // (lifted: its sight line over the ground under it, its foot may be past the curve: overLog)
    const visible = depth > 1 && ((ny * cy + nz * cz) / Math.hypot(cy, cz) > -0.12 || (lift > 0 && overLog(by, bz, camera.position.y, camera.position.z, gy, pz, R)));
    if (!out) return { sx, sy, k, up, ground, depth, visible };
    out.sx = sx;
    out.sy = sy;
    out.k = k;
    out.up = up;
    out.ground = ground;
    out.depth = depth;
    out.visible = visible;
    return out;
  }
  // (outline's points: one array of pairs kept and refilled, no arrays a point a frame: 1.1 MB/s while dragging)
  const shape: [number, number][] = [];
  // (its pairs kept apart: the list's cut to each outline's length, a longer one's next refilled the same pairs)
  const pairs: [number, number][] = [];
  let shapeN = 0, behind = false;
  const toShape = (p: Vector3) => {
    if (behind) return;
    bendTo(p.x, p.y, p.z, -camZ, bendU.uBendR.value);
    screenTo(bp[0], bp[1], bp[2]);
    if (sp[2] <= 1) return void (behind = true);
    const q = (shape[shapeN] = pairs[shapeN] ??= [0, 0]);
    q[0] = sp[0];
    q[1] = sp[1];
    shapeN++;
  };
  return {
    sync(z, w, h, f) {
      camZ = z;
      W = w;
      H = h;
      focal = f;
      horizonY = NaN;
    },
    bent(x, y, z) {
      bendTo(x, y, z, -camZ, bendU.uBendR.value);
      return bp;
    },
    at,
    outline(id) {
      shapeN = 0;
      behind = false;
      if (!outlineEach(id, toShape) || behind || !shapeN) return null;
      shape.length = shapeN;
      return shape;
    },
    groundAt(sx, sy) {
      v3.set((sx / W) * 2 - 1, -(sy / H) * 2 + 1, 0.5).unproject(camera);
      const o = camera.position, d = v3.sub(o).normalize();
      let h = 3, hitP: { x: number; z: number } | null = null;
      for (let i = 0; i < 3; i++) {
        const p = unbendRay([o.x, o.y, o.z], [d.x, d.y, d.z], h, -camZ, bendU.uBendR.value);
        if (!p) return hitP;
        hitP = { x: p[0], z: -p[1] };
        h = Math.max(-2, height(hitP.x, hitP.z));
      }
      return hitP;
    },
    // the tangent from the camera to the log, seen in the y-z plane
    horizon() {
      if (!Number.isNaN(horizonY)) return horizonY;
      horizonAt(camera, camZ, tg);
      screenTo(camera.position.x, tg[0], tg[1]);
      return (horizonY = Math.max(0, sp[1]));
    },
    // the inverse of its height's foreshortening
    stretch(x, y, z, lean) {
      const R = bendU.uBendR.value;
      bendTo(x, y, -z, -camZ, R);
      const bx = bp[0], by = bp[1], bz = bp[2];
      screenTo(bx, by, bz);
      const sy = sp[1], depth = sp[2];
      const th = (z - camZ) / R, a = lean + th;
      // its up: leaning back by its lean and the log's slope there
      screenTo(bx, by + 10 * Math.cos(a), bz - 10 * Math.sin(a));
      const ty = sp[1];
      const k = depth > 1 ? focal / depth : 1;
      return Math.min(2.2, Math.max(1, (10 * k) / Math.max(0.1, sy - ty)));
    }
  };
}
