// What of the 3D island is in view (engine.ts's frames): three can't cull what the log bends in the shader, so the
// still things (things.ts cull) and the placed groups (a home, a bridge, a pond: engine.ts placeGroup) are tested here
// against the view with their bounds bent, once a camera rev (or a thing or group placed, or the sun moved).
import { Box3, Frustum, Matrix4, Sphere, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { SEA_Y } from '#lib/layout/height.ts';
import type { Things } from './things.ts';
import type { TodLook } from './look.ts';

/** A placed group: its object, its removal, its bounds (unbent). */
interface Placed {
  obj: Object3D;
  off: () => void;
  ball: Sphere;
}

/** The culling through `camera`; `bent` bends a point (three's) about the frame's pivot (project.ts). */
export function createCull(camera: PerspectiveCamera, things: Pick<Things, 'cull' | 'cullRev'>, bent: (x: number, y: number, z: number) => Float64Array, look: () => TodLook, shadows: () => boolean) {
  const groups = new Map<string, Placed>();
  const frustum = new Frustum(), viewProj = new Matrix4(), bentBall = new Sphere();
  let culledRev = -1, culledThings = -1, culledSun: readonly number[] | null = null;
  const swept = new Box3(), bentBox = new Box3(), corner = new Vector3();
  /** A still thing's box (three's space, unbent: things.ts cull) in view, or its shadow: swept down the sun's way from
   *  its top to the ground as low as the sea's (one under the screen's bottom edge whose shadow falls on it stays
   *  drawn), its corners bent, a margin round them, tested against the view. */
  function seen(box: Box3): boolean {
    const [sx, sy, sz] = look().sunAt;
    const reach = shadows() ? Math.max(0, box.max.y - SEA_Y) / Math.max(0.2, sy) : 0;
    swept.copy(box);
    swept.min.y = Math.min(swept.min.y, SEA_Y);
    swept.expandByPoint(corner.set(box.min.x - sx * reach, SEA_Y, box.min.z - sz * reach));
    swept.expandByPoint(corner.set(box.max.x - sx * reach, SEA_Y, box.max.z - sz * reach));
    bentBox.makeEmpty();
    for (let i = 0; i < 8; i++) {
      const p = bent(i & 1 ? swept.max.x : swept.min.x, i & 2 ? swept.max.y : swept.min.y, i & 4 ? swept.max.z : swept.min.z);
      bentBox.expandByPoint(corner.set(p[0], p[1], p[2]));
    }
    return frustum.intersectsBox(bentBox.expandByScalar(20));
  }
  return {
    groups,
    seen,
    /** A group placed or taken away: the next frame culls again. */
    dirty() {
      culledRev = -1;
    },
    /** The frame's culling at the camera's `rev`; true: something came into view or left it (the shadows changed).
     *  Each group's ball is bent (its middle; its radius doubled, for the shadow it casts into view). */
    frame(rev: number): boolean {
      const sun = look().sunAt;
      if (culledRev === rev && culledThings === things.cullRev() && culledSun === sun) return false;
      culledRev = rev;
      culledThings = things.cullRev();
      culledSun = sun;
      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProj);
      let changed = things.cull(seen);
      for (const g of groups.values()) {
        const c = g.ball.center, p = bent(c.x, c.y, c.z);
        bentBall.center.set(p[0], p[1], p[2]);
        bentBall.radius = g.ball.radius * 2 + 20;
        const on = frustum.intersectsSphere(bentBall);
        if (g.obj.visible !== on) {
          g.obj.visible = on;
          changed = true;
        }
      }
      return changed;
    }
  };
}
