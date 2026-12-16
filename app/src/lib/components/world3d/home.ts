// The homes in 3D (docs/island-layout.md "Homes"): a home's style built from NH's parts (layout/homes.ts partsOf:
// a wall, a roof and a door in their colours, or a tent), as converted by scripts/home-models.ts into
// static/room/homes/ (each part's GLB in its first colour, the other colours' albedos as KTX2 packs beside it; their WebPs the
// fallbacks', ktx2.ts). The wall and the roof
// share NH's origin (the house's front wall, its middle); the door stands in the wall's doorway (homes.json `door`: NH's
// DoorModel0 joint); a colour swaps the albedo of the materials it names. NH's soft look: Lambert, lit a little by its own colour (things.ts's), a lamp's own glow its night
// light. The scene places the group (engine.ts attach: bent there; homePlaces for where).
import { Group, MeshLambertMaterial, SRGBColorSpace, type CompressedTexture, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type Side, Texture } from 'three';
import { NH_LIFT, nhLambert, withMaps } from './blank.ts';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadTexture } from './ktx2.ts';
import { FAMILIES, partsOf, type HomeStyle } from '#lib/layout/homes.ts';
import { familyUrl, modelUrl, siteDir } from './models3d.ts';
import { splitSides } from './sides.ts';
import { glbLoader, modelFailed } from './gltf.ts';
import { freeModel, modelCache } from './modelCache.ts';

/** World units a model unit (the island's furniture scale: 10 model units a 30u tile). */
const HOME_U = 3;

const loader = glbLoader({ ktx2: true });
/** The parts and colours no home built uses, kept (the island's three homes', ~11, back at once after a room). */
const HOME_KEEP = 12;
type Part = { base: string; family: string; colour?: string; mat?: string; snow?: boolean };
// Each built home holds what it's made of (`glb:<family>`, `map:<family.colour.mat>`: world3d/modelCache.ts, one bound
// for both) till releaseHome: of those no home holds, the HOME_KEEP last stay and the older go (geometry, textures,
// images), and a picker closed lets go of all but the island's own (trimHomes: a browse of the catalogue kept every
// one for the page's life, ~8-18 MB).
const kept = modelCache<GLTF | Texture, Part>(HOME_KEEP, (k, p) => (k.startsWith('glb:') ? loader.loadAsync(glbUrl(p)) : albedo(p)), 'home: part', {
  free(v, close, seen) {
    if (!(v instanceof Texture)) return freeModel(v.scene, close, seen);
    v.dispose();
    (v.image as { close?: () => void } | null)?.close?.();
    if ((v as CompressedTexture).isCompressedTexture) (v as CompressedTexture).mipmaps = [];
  }
});
/** A part's model: its family's, or in winter its snowy look where NH has one (homes.json `snow`). */
function glbUrl({ base, family, snow }: Part): string {
  const f = FAMILIES[family];
  return snow && f?.snow ? familyUrl(base, `${family}-snow`, f.snow.v) : familyUrl(base, family, f?.v);
}
/** A part's model's key in the cache: its winter look its own. */
const glbKey = (family: string, winter: boolean) => `glb:${family}${winter && FAMILIES[family]?.snow ? '-snow' : ''}`;
/** What a built home holds (its group's userData). */
const HOLDS = 'homeHolds';
/** A built home's parts and colours let go of (the group's left the scene for good: replaced, or the scene gone). */
export function releaseHome(g: Object3D | null | undefined): void {
  const holds = g?.userData[HOLDS] as string[] | undefined;
  if (!holds) return;
  delete g!.userData[HOLDS];
  for (const k of holds) kept.unuse(k);
}
/** What a home of `style` is made of (its parts' models, in winter their snowy looks, their colours' albedos), as held. */
const holdsOf = (style: HomeStyle, winter = false): string[] =>
  partsOf(style).flatMap(({ family, colour }) => [glbKey(family, winter), ...(FAMILIES[family]?.colours[colour] ?? []).map((mat) => `map:${family}.${colour}.${mat}`)]);
/** The parts and colours no home holds let go of, but those of `styles` (the island's homes, either season's: back on
 *  it, at once). */
export function trimHomes(styles: HomeStyle[]): void {
  const spare = new Set(styles.flatMap((s) => [...holdsOf(s), ...holdsOf(s, true)]));
  kept.drop((k) => spare.has(k));
}
const baseUrl = (base?: string) => base ?? siteDir('room/homes/');

const glb = (base: string, family: string, winter: boolean) => kept.load(glbKey(family, winter), { base, family, snow: winter }) as Promise<GLTF | null>;
/** A colour's albedo for one of a part's materials; null when it can't be had (told once, and kept: never fetched
 *  again for each home built). */
function albedo({ base, family, colour, mat }: Part): Promise<Texture | null> {
  const key = `${family}.${colour}.${mat}`;
  // (a colour's KTX2s in a pack beside them, by material: texHash.ts looseTextures; the WebP, never a file of its
  // own, from the fallbacks' packs by its path)
  return loadTexture(`${base}${key}.webp?v=${FAMILIES[family]?.v ?? 0}`, { flipY: false, ktx2: `${family}.${colour}.ktx2p#${mat}` }).then(
    (t) => {
      t.colorSpace = SRGBColorSpace;
      return t;
    },
    (e: unknown) => modelFailed('home: colour', key, e)
  );
}

/** A home's 3D model (a new group each call: the parts' geometry shared), at HOME_U a model unit, its origin the
 *  front wall's middle on the ground, facing the camera (+z in three's space); in `winter` NH's settled snow on the
 *  parts that have it (their snowy models, the summer's never fetched); null when nothing could load. */
export async function buildHome(style: HomeStyle, base?: string, winter = false): Promise<Group | null> {
  const b = baseUrl(base);
  // the campsite's tent: the island's own model (world3d's), for a picker's preview
  if (style.m === 'campsite') {
    const g = await loader.loadAsync(modelUrl('tent')).catch((e: unknown) => modelFailed('home: model', 'tent', e));
    if (!g) return null;
    const root = g.scene.clone(true);
    lambertAll(root, () => null);
    const group = new Group();
    group.add(root);
    group.scale.setScalar(HOME_U);
    return group;
  }
  const parts = partsOf(style);
  if (!parts.length) return null;
  // (held before the loads: an eviction meanwhile never frees what this home is about to draw)
  const holds = holdsOf(style, winter);
  for (const k of holds) kept.use(k);
  const group = new Group();
  group.name = `home:${style.m}`;
  group.userData[HOLDS] = holds;
  const loaded = await Promise.all(parts.map(async ({ family, colour, at }) => {
    const g = await glb(b, family, winter);
    const fam = FAMILIES[family];
    // (a part's colour albedos all at once, not one after another)
    const mats = fam?.colours[colour] ?? [];
    const maps = await Promise.all(mats.map((mat) => kept.load(`map:${family}.${colour}.${mat}`, { base: b, family, colour, mat }) as Promise<Texture | null>));
    const swap = new Map<string, Texture | null>(mats.map((mat, i) => [mat, maps[i]]));
    return { g, swap, at };
  }));
  for (const { g, swap, at } of loaded) {
    if (!g) continue;
    const root = g.scene.clone(true);
    if (at) root.position.set(at[0], at[1], at[2]);
    lambertAll(root, (src) => swap.get(src.name) ?? null, true);
    group.add(root);
  }
  if (!group.children.length) return (releaseHome(group), null);
  group.scale.setScalar(HOME_U);
  return group;
}

/** Every mesh under root in NH's soft look (homeLambert, its map `mapOf` its source material's), casting and taking
 *  shadows if `shadows`; a see-through two-sided part as two (sides.ts). */
export function lambertAll(root: Object3D, mapOf: (src: MeshStandardMaterial) => Texture | null, shadows = false): void {
  const meshes: Mesh[] = [];
  root.traverse((n) => void ((n as Mesh).isMesh && meshes.push(n as Mesh)));
  for (const mesh of meshes) {
    const src = mesh.material as MeshStandardMaterial, map = readAsOwn(mapOf(src), src.map);
    mesh.material = homeLambert(src, map);
    if (shadows) mesh.castShadow = mesh.receiveShadow = true;
    splitSides(mesh, (side) => homeLambert(src, map, side));
  }
}

/** A colour's albedo read through the UVs as the part's own map reads them: the GLBs' UVs are quantized
 *  (KHR_mesh_quantization), their decode a KHR_texture_transform on each material's texture (×14-16 and an offset) that
 *  GLTFLoader puts on the map it makes, never on one swapped in; without it a colour sampled the albedo's top-left
 *  sixteenth (tent-n's B: its dark gutter, a black tent). Set on the albedo itself: one per family, colour and material,
 *  and a material's transform the same in its snowy GLB (home.test.ts). */
export function readAsOwn(map: Texture | null, own: Texture | null | undefined): Texture | null {
  if (!map || !own || map === own) return map;
  map.offset.copy(own.offset);
  map.repeat.copy(own.repeat);
  map.center.copy(own.center);
  map.rotation = own.rotation;
  map.channel = own.channel;
  map.matrixAutoUpdate = own.matrixAutoUpdate;
  if (own.matrixAutoUpdate) map.updateMatrix();
  else map.matrix.copy(own.matrix);
  return map;
}

/** NH's soft look on a part's material (things.ts's): Lambert, a little self-light, a lamp's own map its glow. */
function homeLambert(src: MeshStandardMaterial, map: Texture | null = null, side: Side = src.side): Material {
  const m = nhLambert(src, { lift: NH_LIFT, lamp: { color: 0xffe2a8, at: 0 }, side, map, see: true });
  m.userData.lamp = !!src.emissiveMap;
  return withMaps(m);
}

/** The time of day on a built home: its lamp lit (0 … 1) and its self-light. */
export function homeTod(g: Group, lamps: number, lift = NH_LIFT): void {
  g.traverse((n) => {
    const m = (n as Mesh).material as MeshLambertMaterial | undefined;
    if (!m || !(n as Mesh).isMesh) return;
    m.emissiveIntensity = m.userData.lamp ? lamps : lift;
  });
}
