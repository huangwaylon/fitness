import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3, Vector4 } from 'three';
import { REACH } from '#lib/layout/grid.ts';
import { perspectiveDepthToViewZ, surfaceOf, unpackRGBAToDepth } from './depthPack.ts';

/** three's packDepthToRGBA (its `packing` chunk), as the GPU writes it (8 bits a channel). */
function pack(v: number): Vector4 {
  const F = 16777216, a = v * F;
  let vuf = Math.floor(a);
  const af = a - vuf, bf = (vuf / 256) % 1;
  vuf = Math.floor(vuf / 256);
  const gf = (vuf / 256) % 1;
  vuf = Math.floor(vuf / 256);
  const q = (x: number) => Math.round(x * 255) / 255;
  return new Vector4(q(vuf / 255), q(gf * (256 / 255)), q(bf * (256 / 255)), q(af));
}

describe('depthPack: three’s packing undone', () => {
  it('reads back a packed depth to about 1e-6', () => {
    for (const d of [0.01, 0.5, 0.97, 0.99987]) expect(unpackRGBAToDepth(pack(d))).toBeCloseTo(d, 5);
  });
  it('turns a perspective depth into the view’s z: the near plane at 0, the far at 1', () => {
    expect(perspectiveDepthToViewZ(0, 3, 6000)).toBeCloseTo(-3);
    expect(perspectiveDepthToViewZ(1, 3, 6000)).toBeCloseTo(-6000);
  });
});

describe('surfaceOf: the world point a depth stands for, on the ground’s plane', () => {
  it('a villager a tile and a half off, tapped at the chest from the eyes: 45 u on the ground (in reach), not its 52 in 3D', () => {
    const w = 390, h = 844, cam = new PerspectiveCamera(70, w / h, 3, 5000);
    // (the eyes 66 u up over world (0, 0), looking at a chest 40 u up and 45 u into the island: three's −z)
    cam.position.set(0, 66, 0);
    cam.lookAt(0, 40, -45);
    cam.updateMatrixWorld();
    for (const [x, y] of [[0, 40], [10, 40], [-8, 20]] as const) {
      const p = new Vector3(x, y, -45), q = p.clone().project(cam), d = -p.clone().applyMatrix4(cam.matrixWorldInverse).z;
      const s = surfaceOf(cam, ((q.x + 1) / 2) * w, ((1 - q.y) / 2) * h, d, w, h);
      expect(s.x).toBeCloseTo(x, 3);
      expect(s.z).toBeCloseTo(45, 3);
    }
    expect(45).toBeLessThanOrEqual(REACH);
  });
});
