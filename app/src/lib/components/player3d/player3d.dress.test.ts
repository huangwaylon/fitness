// createPlayer's caches and a dress() racing dispose() (player3d.ts), over stand-in files: the packs a fake network's
// (each file's bytes its index in the table's files), the GLB parser and the texture loader answering with tiny skinned
// models and plain textures, the animator and the face tuning stubbed (no WebGL, no real fetch).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bone, BufferAttribute, BufferGeometry, Color, Group, Material, MeshLambertMaterial, MeshStandardMaterial, Skeleton, SkinnedMesh, Texture, type Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_LOOKS, type PlayerLook } from '#lib/contract/look.ts';
import { PARTS } from './parts.ts';
import { ktx2Of, tableFiles } from './packing.ts';

/** The table's files (a texture's KTX2 beside it), by index: the fake packs' bytes at a file's place are its index. */
const FILES: { path: string; at: [number, number, number] }[] = tableFiles(PARTS).flatMap(({ path, spec }) => [
  ...(spec.at ? [{ path, at: spec.at }] : []), ...(spec.k ? [{ path: ktx2Of(path), at: spec.k }] : [])]);
const packBytes = new Map<string, Uint8Array>();
for (const [i, f] of FILES.entries()) {
  const stem = PARTS.packs![f.at[0]];
  let b = packBytes.get(stem) ?? new Uint8Array(0);
  if (b.length < f.at[1] + f.at[2]) {
    const g = new Uint8Array(f.at[1] + f.at[2]);
    g.set(b);
    packBytes.set(stem, (b = g));
  }
  new DataView(b.buffer).setUint32(f.at[1], i, true);
}
/** The file a fake file's bytes are. */
const pathOf = (b: ArrayBuffer) => FILES[new DataView(b).getUint32(0, true)].path;
const net = async (url: string, init?: RequestInit) => {
  const b = packBytes.get(/\/([^/?]+)\.pak/.exec(url)![1])!;
  const r = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('range') ?? '');
  return r ? new Response(b.slice(Number(r[1]), Number(r[2]) + 1), { status: 206 }) : new Response(b.slice());
};
// (a GPU format, as on a phone: a texture's KTX2 where it has one)
vi.mock('../world3d/ktx2.ts', () => ({
  ktx2Plugin: (l: unknown) => l,
  ktx2On: () => true,
  textureFrom: async (_id: string, o: { ktx2?: () => Promise<ArrayBuffer | null>; webp: () => Promise<ArrayBuffer | null> }) => {
    const b = (o.ktx2 && (await o.ktx2())) || (await o.webp());
    await gate(pathOf(b!));
    // (as a KTX2's: its image in its mipmaps, which file's said)
    const t = new Texture();
    t.mipmaps = [{ file: pathOf(b!) } as unknown as HTMLCanvasElement];
    return t;
  }
}));

vi.mock('../villager3d/villager3d.ts', () => ({
  animateModel: (_id: string, model: Object3D) => ({ group: model, dispose: () => model.removeFromParent() })
}));
vi.mock('./tune.ts', () => ({ playerKind: () => ({ cell: () => 0, rebind() {} }) }));
const { createPlayer, glbStats, texStats, wearable } = await import('./player3d.ts');
const { remapsOf } = await import('./skin.ts');

/** A one-vertex skinned mesh on Root → Head, its material named `mat` (with a texture of its own). */
function model(mats: string[]): GLTF {
  const scene = new Group(), root = new Bone(), head = new Bone();
  root.name = 'Root';
  head.name = 'Head';
  root.add(head);
  scene.add(root);
  for (const n of mats) {
    const g = new BufferGeometry();
    made.push(g);
    g.addEventListener('dispose', () => void gone.add(g));
    g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
    g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array([0, 0, 0, 0]), 4));
    g.setAttribute('skinWeight', new BufferAttribute(new Float32Array([1, 0, 0, 0]), 4));
    const m = new SkinnedMesh(g, new MeshStandardMaterial({ name: n, map: new Texture({ close: () => void closed++ } as unknown as ImageBitmap) }));
    scene.add(m);
    scene.updateMatrixWorld(true);
    m.bind(new Skeleton([root, head]));
  }
  return { scene } as unknown as GLTF;
}
const BODY = ['mSkin', 'mSocks', 'mEye', 'mMouth', 'mCheek', 'mNose0'];
/** Images closed (an evicted GLB's). */
let closed = 0;
/** Every part geometry made, and those let go of (an evicted GLB's). */
const made: BufferGeometry[] = [], gone = new Set<BufferGeometry>();

/** Loads held back by URL part (released by hand). */
let holdBack: { match: string; go: () => void }[] = [];
const gate = (url: string) => {
  const h = holdBack.find((x) => url.includes(x.match));
  return h ? new Promise<void>((ok) => (h.go = ok)) : Promise.resolve();
};
let disposedMats: Set<Material>;
beforeEach(() => {
  holdBack = [];
  disposedMats = new Set();
  vi.stubGlobal('fetch', net);
  vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockImplementation(async (b: ArrayBuffer | string) => {
    const url = pathOf(b as ArrayBuffer);
    await gate(url);
    return model(url.includes('body.glb') ? BODY : ['mPart']);
  });
  const d0 = Material.prototype.dispose;
  vi.spyOn(Material.prototype, 'dispose').mockImplementation(function (this: Material) {
    disposedMats.add(this);
    d0.call(this);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const A = DEFAULT_LOOKS.A;
/** The bundled table's tops with a mesh of their own, and eyes, other than A's. */
const tops = Object.entries(PARTS.items).filter(([id, it]) => it.slot === 'top' && it.mesh && !it.onepiece && id !== A.top && PARTS.items[A.top!].mesh !== it.mesh)
  .filter(([, it], i, all) => all.findIndex(([, o]) => o.mesh === it.mesh) === i).map(([id]) => id);
const eyes = Object.keys(PARTS.face).filter((k) => /^PlayerEye/.test(k) && k !== A.eye);
const hairs = Object.keys(PARTS.hair).filter((h) => h !== A.hair);
const settle = () => new Promise((ok) => setTimeout(ok, 0));
const meshMats = (g: Object3D) => {
  const out: Material[] = [];
  g.traverse((n) => (n as SkinnedMesh).isSkinnedMesh && out.push((n as SkinnedMesh).material as Material));
  return out;
};

describe('a player dressed as it goes (player3d.ts)', () => {
  it('closed while a garment loads: the queued dress makes nothing it keeps (no texture held, no GLB worn, its materials disposed)', async () => {
    expect(tops.length).toBeGreaterThan(2);
    const p = await createPlayer('t', A, '/r');
    expect(texStats().held).toBeGreaterThan(0);
    expect(glbStats().worn).toBeGreaterThan(0);
    const top = PARTS.items[tops[0]];
    holdBack = [{ match: `mesh/${top.mesh}.glb`, go: () => {} }];
    const next: PlayerLook = { ...A, top: tops[0], eye: eyes[0] };
    const dressed = p.dress(next);
    await settle();
    p.dispose();
    // (the new eye's sheet and iris, fetched before the top, cached but held by none till the sweep)
    expect(texStats().held).toBe(0);
    holdBack[0].go();
    await dressed;
    await settle();
    expect(texStats()).toEqual({ held: 0, refs: 0, cached: 0 });
    expect(glbStats().worn).toBe(0);
    for (const m of meshMats(p.group)) expect(disposedMats.has(m), m.name).toBe(true);
    // a dress after dispose does nothing at all
    await p.dress({ ...A, top: tops[1] });
    expect(texStats()).toEqual({ held: 0, refs: 0, cached: 0 });
    expect(glbStats().worn).toBe(0);
  });

  it('latest wins: looks asked for while one is under way are skipped but the newest (the newest worn, each promise its)', async () => {
    const p = await createPlayer('t', A, '/r');
    const top = PARTS.items[tops[0]];
    holdBack = [{ match: `mesh/${top.mesh}.glb`, go: () => {} }];
    const parsed: string[] = [];
    const parse = vi.mocked(GLTFLoader.prototype.parseAsync).getMockImplementation()!;
    vi.mocked(GLTFLoader.prototype.parseAsync).mockImplementation(async function (this: GLTFLoader, b, path) {
      parsed.push(pathOf(b as ArrayBuffer));
      return parse.call(this, b, path);
    });
    const first = p.dress({ ...A, top: tops[0] });
    await settle();
    const mid = p.dress({ ...A, top: tops[1] }), last = p.dress({ ...A, top: tops[2] });
    holdBack[0].go();
    await Promise.all([first, mid, last]);
    expect(p.look().top).toBe(tops[2]);
    // the one in between never fetched
    const meshOf = (id: string) => `mesh/${PARTS.items[id].mesh}.glb`;
    expect(parsed.some((u) => u.includes(meshOf(tops[1])))).toBe(false);
    expect(parsed.some((u) => u.includes(meshOf(tops[2])))).toBe(true);
    p.dispose();
  });

  it('keeps the GLBs worn and the 16 last worn, the older let go of (geometry and images)', async () => {
    const p = await createPlayer('t', A, '/r');
    expect(hairs.length).toBeGreaterThan(20);
    const worn = glbStats().worn;
    closed = 0;
    for (const h of hairs.slice(0, 22)) await p.dress({ ...A, hair: h });
    const s = glbStats();
    expect(s.worn).toBe(worn);
    expect(s.idle).toBe(16);
    // (the body's own, never counted, besides)
    expect(s.cached).toBe(worn + 16 + 1);
    // A's own hair and the first five tried on: their images closed
    await settle();
    expect(closed).toBeGreaterThanOrEqual(6);
    // and their geometries' remaps (skin.ts dropRemaps), while a GLB still worn keeps its own
    const freed = made.filter((g) => gone.has(g));
    expect(freed.length).toBeGreaterThanOrEqual(6);
    expect(freed.map(remapsOf)).toEqual(freed.map(() => 0));
    expect(made.some((g) => !gone.has(g) && remapsOf(g) > 0)).toBe(true);
    // back to an evicted one: fetched again, worn
    await p.dress({ ...A, hair: hairs[0] });
    expect(glbStats()).toMatchObject({ worn, idle: 16 });
    p.dispose();
    expect(glbStats().worn).toBe(0);
  });

  it('a face swapped shows the new sheet: its image and, a KTX2\'s, its mipmaps (not the first face\'s)', async () => {
    const p = await createPlayer('t', A, '/r');
    const map = () => (meshMats(p.group).find((m) => m.name === 'mEye') as MeshLambertMaterial).map!;
    await p.dress({ ...A, eye: eyes[0] });
    expect(map().mipmaps).toEqual([{ file: expect.stringContaining(`${eyes[0]}.`) }]);
    await p.dress({ ...A, eye: eyes[1] });
    expect(map().mipmaps).toEqual([{ file: expect.stringContaining(`${eyes[1]}.`) }]);
    p.dispose();
  });

  it('lets a face sheet no one wears any more go (the cached atlas, not only its copy)', async () => {
    const p = await createPlayer('t', A, '/r');
    const held0 = texStats().held, cached0 = texStats().cached;
    for (const e of eyes.slice(0, 8)) await p.dress({ ...A, eye: e });
    // as many held and cached as with the first eye: each old sheet (and its iris) let go of
    expect(texStats().held).toBe(held0);
    expect(texStats().cached).toBe(cached0);
    p.dispose();
    expect(texStats()).toEqual({ held: 0, refs: 0, cached: 0 });
  });
});

describe('a hairstyle\'s colour (player3d.ts)', () => {
  // (one no other test wears: the GLB cache's copy is this test's)
  const HS = 'PlayerHair32';
  it('every material of it takes the hair colour, its mHairSkin too (an undercut, cornrows: never the skin\'s)', async () => {
    const parse = vi.mocked(GLTFLoader.prototype.parseAsync).getMockImplementation()!;
    vi.mocked(GLTFLoader.prototype.parseAsync).mockImplementation(async function (this: GLTFLoader, b, path) {
      if (!pathOf(b as ArrayBuffer).includes(`mesh/${HS}.glb`)) return parse.call(this, b, path);
      // (as the GLB has it: the conversion's skin tag on mHairSkin)
      const g = model(['mHair', 'mHairSkin']);
      g.scene.traverse((n) => (n as SkinnedMesh).isSkinnedMesh && (((n as SkinnedMesh).material as Material).userData = { tint: /Skin$/.test(((n as SkinnedMesh).material as Material).name) ? 'skin' : 'hair' }));
      return g;
    });
    const p = await createPlayer('t', { ...A, hair: HS, hairColor: '#2f241d', skin: '#f5d0b0' }, '/r');
    const hair = meshMats(p.group).filter((m) => /^mHair/.test(m.name)) as MeshLambertMaterial[];
    expect(hair.map((m) => m.name).sort()).toEqual(['mHair', 'mHairSkin']);
    for (const m of hair) expect(m.color.getHexString(), m.name).toBe(new Color('#2f241d').getHexString());
    // (an undercut's shaved layer the hair colour whole: UNDERCUT_FADE off; no skin mask)
    expect(hair.map((m) => m.customProgramCacheKey()).some((k) => k.startsWith('player-hair-skin'))).toBe(false);
    // (drawn a little off the scalp it lies on: a buzz cut's shell, PlayerHair31's, never z-fights the skin)
    for (const m of hair) expect(m.customProgramCacheKey(), m.name).toMatch(/-lifted$/);
    p.dispose();
  });
});

describe('a hairstyle that is its shaved layer alone (player3d.ts)', () => {
  it('keeps the layer\'s skin mask (cornrows: the skin in the partings), in the hair colour', async () => {
    const HS = 'PlayerHair34';
    const parse = vi.mocked(GLTFLoader.prototype.parseAsync).getMockImplementation()!;
    vi.mocked(GLTFLoader.prototype.parseAsync).mockImplementation(async function (this: GLTFLoader, b, path) {
      return pathOf(b as ArrayBuffer).includes(`mesh/${HS}.glb`) ? model(['mHairSkin']) : parse.call(this, b, path);
    });
    const p = await createPlayer('t', { ...A, hair: HS, hairColor: '#2f241d' }, '/r');
    const m = meshMats(p.group).find((x) => x.name === 'mHairSkin') as MeshLambertMaterial;
    expect(m.customProgramCacheKey()).toBe('player-hair-skin-lifted');
    expect(m.color.getHexString()).toBe(new Color('#2f241d').getHexString());
    p.dispose();
  });
});

describe('wearable (player3d.ts): offline, a part never fetched is drawn as the いつもの look\'s', () => {
  // (only the everyday pack to be had, as a phone offline that has drawn only its いつもの look)
  const offline = (u: string, i?: RequestInit) => (u.includes('/everyday.') ? net(u, i) : Promise.reject(new TypeError('offline')));
  const saved: PlayerLook = { ...A, hair: 'PlayerHair11', top: 'TopsTexOnepieceAlineHLinen0', bottom: null, glasses: null };

  it('online, as asked', async () => {
    expect(await wearable(saved, PARTS, '/on', A)).toEqual(saved);
  });
  it('offline, each part it can\'t have the base\'s (a one-piece\'s stand-in brings its bottoms); one it can, as asked', async () => {
    vi.stubGlobal('fetch', offline);
    expect(await wearable(saved, PARTS, '/off', A)).toEqual({ ...saved, hair: A.hair, top: A.top, bottom: A.bottom });
    expect(await wearable({ ...A, top: DEFAULT_LOOKS.B.top }, PARTS, '/off', A)).toEqual({ ...A, top: DEFAULT_LOOKS.B.top });
    // a part the table hasn't (the whole table not to be had): the base's too
    expect(await wearable({ ...A, shoes: 'ShoesNoSuchThing0' }, PARTS, '/off', A)).toEqual(A);
  });
});
