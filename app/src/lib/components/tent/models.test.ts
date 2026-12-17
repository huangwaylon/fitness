// tent/models.ts toLambert: a model's standard material as a room's Lambert, its own see-through and depth write kept
// (S-11: the furniture's and the shells' converters on one base, roomLambert); a see-through two-sided pane one pass.
import { describe, expect, it } from 'vitest';
import { Color, DoubleSide, FrontSide, MeshStandardMaterial, Texture } from 'three';
import { toLambert } from './models.ts';

describe('toLambert', () => {
  it('keeps the model’s map, colour, cut-out, side, see-through, opacity and depth write; no glow', () => {
    const map = new Texture();
    const x = new MeshStandardMaterial({ name: 'mGlass', map, color: new Color(0x336699), alphaTest: 0.5, side: FrontSide, transparent: true, opacity: 0.4, depthWrite: false });
    const l = toLambert(x);
    expect([l.name, l.map, l.color.getHex(), l.alphaTest, l.side, l.transparent, l.opacity, l.depthWrite, l.forceSinglePass, l.emissive.getHex()])
      .toEqual(['mGlass', map, 0x336699, 0.5, FrontSide, true, 0.4, false, false, 0]);
  });
  it('a see-through two-sided pane: one pass; an opaque two-sided one: three’s own', () => {
    expect(toLambert(new MeshStandardMaterial({ side: DoubleSide, transparent: true })).forceSinglePass).toBe(true);
    expect(toLambert(new MeshStandardMaterial({ side: DoubleSide })).forceSinglePass).toBe(false);
  });
});
