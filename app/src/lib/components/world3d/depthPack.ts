// three's depth packing (its shaders' `packing` chunk) on the CPU: a depth read back from a MeshDepthMaterial's
// RGBADepthPacking pixel, a perspective depth as the view's z (engine.ts depthAt), and the world point it stands for.
import { Vector3, type PerspectiveCamera, type Vector4 } from 'three';

const DOWN = 255 / 256;
/** A packed RGBA depth (0…1 a channel) → the depth (0 the near plane … 1 the far). */
export const unpackRGBAToDepth = (v: Vector4): number => v.x * DOWN + v.y * (DOWN / 256) + v.z * (DOWN / 65536) + v.w / 16777216;
/** A perspective depth → the view's z (negative in front of the camera). */
export const perspectiveDepthToViewZ = (d: number, near: number, far: number): number => (near * far) / ((far - near) * d - far);

const rayV = new Vector3(), fwdV = new Vector3();
/** The island's world point (x, z: on the ground's plane, its height dropped) drawn at canvas px (sx, sy) of a `w` × `h`
 *  canvas at view depth `d` through `camera` (its sub-view when it has one, as depthAt reads it): engine.ts surfaceAt. */
export function surfaceOf(camera: PerspectiveCamera, sx: number, sy: number, d: number, w: number, h: number): { x: number; z: number } {
  const v = camera.view, nx = v ? (sx - v.offsetX) / v.width : sx / w, ny = v ? (sy - v.offsetY) / v.height : sy / h;
  rayV.set(nx * 2 - 1, 1 - ny * 2, 0.5).unproject(camera).sub(camera.position);
  const t = d / rayV.dot(camera.getWorldDirection(fwdV));
  return { x: camera.position.x + rayV.x * t, z: -(camera.position.z + rayV.z * t) };
}
