import { describe, expect, it } from 'vitest';
import { Vector4 } from 'three';
import { perspectiveDepthToViewZ, unpackRGBAToDepth } from './depthPack.ts';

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
