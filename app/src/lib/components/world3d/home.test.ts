// A home's colour (home.ts lambertAll, readAsOwn): the albedo swapped in reads the part's UVs as its own map does. The
// GLBs' UVs are quantized, their decode a KHR_texture_transform GLTFLoader puts on the map it makes; a colour's albedo
// without it sampled the texture's top-left sixteenth (tent-n's colour B drawn black, the user's report 12-16).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BoxGeometry, Mesh, MeshStandardMaterial, Texture, type Material, type MeshLambertMaterial } from 'three';
import { lambertAll, readAsOwn } from './home.ts';
import HOMES from '#lib/layout/homes.json';

/** A part's own map as GLTFLoader leaves it (tent-n.glb's mTent: gltfpack's transform). */
const own = () => {
  const t = new Texture();
  t.offset.set(0.0146639198, 0.0140535804);
  t.repeat.set(15.6197815, 15.6561661);
  return t;
};

describe("a home's colour reads the part's UVs as its own map does", () => {
  it('the albedo swapped in takes its own map’s transform: offset, scale, its matrix too', () => {
    const src = new MeshStandardMaterial({ name: 'mTent', map: own() }), mesh = new Mesh<BoxGeometry, Material>(new BoxGeometry(), src), b = new Texture();
    lambertAll(mesh, (m) => (m.name === 'mTent' ? b : null));
    const m = mesh.material as MeshLambertMaterial;
    expect(m.map).toBe(b);
    expect(b.offset.toArray()).toEqual(src.map!.offset.toArray());
    expect(b.repeat.toArray()).toEqual(src.map!.repeat.toArray());
    b.updateMatrix();
    expect(b.matrix.elements).toEqual((src.map!.updateMatrix(), src.map!.matrix.elements));
  });

  it('none swapped: its own map as it was; none of its own: the albedo untouched', () => {
    const src = new MeshStandardMaterial({ map: own() }), mesh = new Mesh<BoxGeometry, Material>(new BoxGeometry(), src);
    lambertAll(mesh, () => null);
    expect((mesh.material as MeshLambertMaterial).map).toBe(src.map);
    const b = new Texture();
    expect(readAsOwn(b, null)?.repeat.toArray()).toEqual([1, 1]);
    expect(readAsOwn(null, own())).toBeNull();
  });

  // (one albedo a family, colour and material, shared by its GLB and its snowy one: their transforms must agree)
  it('a swapped material’s transform is the same in its family’s snowy GLB', () => {
    const dir = join(import.meta.dirname, '../../../../static/room/homes');
    const transforms = (file: string): Record<string, string> => {
      const b = readFileSync(join(dir, `${file}.glb`)), n = b.readUInt32LE(12);
      const j = JSON.parse(b.subarray(20, 20 + n).toString()) as { materials: { name: string; pbrMetallicRoughness?: { baseColorTexture?: { extensions?: { KHR_texture_transform?: unknown } } } }[] };
      return Object.fromEntries(j.materials.map((m) => [m.name, JSON.stringify(m.pbrMetallicRoughness?.baseColorTexture?.extensions?.KHR_texture_transform ?? null)]));
    };
    const fams = (HOMES as unknown as { families: Record<string, { colours?: Record<string, string[]>; snow?: unknown }> }).families;
    let checked = 0;
    for (const [family, f] of Object.entries(fams)) {
      if (!f?.snow || !f.colours) continue;
      const a = transforms(family), s = transforms(`${family}-snow`);
      for (const mat of new Set(Object.values(f.colours).flat())) {
        expect(s[mat], `${family} ${mat}`).toBe(a[mat]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});
