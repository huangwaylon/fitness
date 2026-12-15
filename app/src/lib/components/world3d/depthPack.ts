// three's depth packing (its shaders' `packing` chunk) on the CPU: a depth read back from a MeshDepthMaterial's
// RGBADepthPacking pixel, and a perspective depth as the view's z (engine.ts depthAt).
import type { Vector4 } from 'three';

const DOWN = 255 / 256;
/** A packed RGBA depth (0…1 a channel) → the depth (0 the near plane … 1 the far). */
export const unpackRGBAToDepth = (v: Vector4): number => v.x * DOWN + v.y * (DOWN / 256) + v.z * (DOWN / 65536) + v.w / 16777216;
/** A perspective depth → the view's z (negative in front of the camera). */
export const perspectiveDepthToViewZ = (d: number, near: number, far: number): number => (near * far) / ((far - near) * d - far);
