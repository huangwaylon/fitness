// What the museum is built with (types.ts Kit): its textures (texCopies.ts), its models (models.json: each its own GLB or
// a pack's member) kept through a visit, the island's models (the catches, the garden's plants), its Lambert materials,
// a prop placed by its bounds, the cards' soft gradient. What this visit made is the engine's to dispose
// (`disposables`); the models' GPU copies let go of with `release`, and the models themselves (rooms/roomCaches.ts: the
// museum is entered a few times a month, its ~200 MB of decoded models not worth keeping after it).
import { Color, Group, MeshLambertMaterial, TextureLoader, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { glbLoader } from '../world3d/gltf.ts';
import { nhLambert } from '../world3d/blank.ts';
import { softDisc } from '../world3d/cards.ts';
import { modelCache } from '../world3d/modelCache.ts';
import { roomCache } from '../rooms/roomCaches.ts';
import { modelBounds } from '../world3d/models3d.ts';
import M from './models.json' with { type: 'json' };
import { decal } from './geometry.ts';
import { LIFT } from './look.ts';
import { cardsMesh } from './bake.ts';
import { textureCopies } from './texCopies.ts';
import type { Ctx, Kit } from './types.ts';

/** The museum's models as loaded, kept through a visit (world3d/modelCache.ts) and let go of as it ends (`release`), the
 *  MUSEUM_KEEP last used meanwhile: by `i:` + its URL an island model (the catches among them: drawn from
 *  their KTX2s, as on the island, ktx2.ts), `m:` + its URL the museum's own (their WebPs). NH's soft look, the
 *  island's: Lambert, a little lit by its own colour (no metal, no specular). */
const MUSEUM_KEEP = 64;
/** An exhibit's own light by its pack (look.ts LIFT: the fossils, the paintings, the statues stand out of the room). */
const liftOf = (key: string) => (/\/fossil/.test(key) ? LIFT.fossil : /\/art-paintings/.test(key) ? LIFT.painting : /\/art-statues/.test(key) ? LIFT.statue : 0);
/** The fossil bases' tint over NH's walnut (linear, past white: a light warm oak). */
const BASE_OAK = [5.2, 4.6, 4.0] as const, BONE = [2.8, 2.5, 2.1] as const;
const museumModels = roomCache('museum', modelCache(MUSEUM_KEEP, (key) => glbLoader({ ktx2: key.startsWith('i:'), plain: true }).loadAsync(key.slice(2)).then((g) => {
  const lift = key.startsWith('m:') ? liftOf(key) : 0;
  g.scene.traverse((n) => {
    const m = n as Mesh;
    if (!m.isMesh) return;
    const s = m.material as MeshStandardMaterial, l = nhLambert(s, { lift, lamp: { color: 0xffe2a8, at: 0.6 }, see: true });
    // (NH's walnut fossil bases a light warm oak here: the dark wood held the fossil rooms down)
    // (and NH's bone a light tan, as its museum shows it, over the converted texture's dim olive)
    if (s.name.startsWith('mFossilBase')) l.color.setRGB(...BASE_OAK);
    else if (lift === LIFT.fossil) l.color.multiply(new Color().setRGB(...BONE));
    l.depthWrite = !s.transparent;
    s.dispose();
    m.material = l;
  });
  return g;
}), 'museum: model'));

type LambertOpts = { color?: number; map?: Texture | null; transparent?: boolean; opacity?: number; layer?: number };

/** `base` the museum's models' and textures' folder, `world` the island's. */
export function museumKit(c: Ctx, base: string, world: string) {
  const { disposables, invalidate, warmSoon, alive } = c;
  const { tex, texCopy } = textureCopies({
    url: (name) => `${base}tex/${name}.webp`, loader: new TextureLoader(), disposables,
    arrived: () => {
      invalidate();
      warmSoon();
    }
  });
  const lambert = (p: LambertOpts) => {
    const m = new MeshLambertMaterial({ color: p.color ?? 0xffffff, map: p.map ?? null, ...(p.transparent ? { transparent: true, opacity: p.opacity ?? 1, depthWrite: false } : {}) });
    if (p.layer) decal(m, p.layer);
    disposables.push(m);
    return m;
  };
  // (kept across visits: museumModels; what this visit asked for let go of on its renderer on dispose)
  const models = museumModels.user();
  let pending = 0;
  const load = (key: string): Promise<GLTF | null> => {
    if (!alive()) return Promise.resolve(null);
    pending++;
    return models.load(key).finally(() => {
      pending--;
      if (!pending) warmSoon();
      invalidate();
    });
  };
  const MODELS = M.models as Record<string, { min: number[]; max: number[]; v: string; pack?: string }>;
  /** A pack's members, each its node as a model of its own (kept per pack, so a member's props share it). */
  const members = new WeakMap<GLTF, Map<string, GLTF | null>>();
  const memberOf = (g: GLTF, name: string): GLTF | null => {
    const by = members.get(g) ?? members.set(g, new Map()).get(g)!;
    if (!by.has(name)) {
      const node = g.scene.children.find((n) => n.name === name) ?? null;
      by.set(name, node && ({ ...g, scene: node } as GLTF));
    }
    return by.get(name)!;
  };
  const model = (name: string): Promise<GLTF | null> => {
    const b = MODELS[name];
    if (!b) return Promise.resolve(null);
    if (!b.pack) return load(`m:${base}${name}.glb?v=${b.v}`);
    return load(`m:${base}${b.pack}.glb?v=${b.v}`).then((g) => g && memberOf(g, name));
  };
  function prop(name: string, x: number, z: number, p: { yaw?: number; s?: number; y?: number; parent?: Object3D; origin?: boolean } = {}): Group {
    const holder = new Group();
    holder.position.set(x, p.y ?? 0, z);
    holder.rotation.y = p.yaw ?? 0;
    const s = p.s ?? 1;
    holder.scale.setScalar(s);
    (p.parent ?? c.scene).add(holder);
    const b = MODELS[name];
    void model(name).then((g) => {
      if (!g || !alive() || !b) return;
      const body = g.scene.clone(true);
      // its middle over the spot, its foot on the floor (NH's room props stand where they stood in its room)
      if (p.origin) body.position.set(0, 0, 0);
      else body.position.set(-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2);
      holder.add(body);
      invalidate();
    });
    return holder;
  }
  /** The cards' soft gradient (bake.ts cardsMesh: the blob shadows' program). */
  const cardMap = softDisc('255,255,255', 2, false);
  disposables.push(cardMap);
  const kit: Kit = {
    tex, model, prop, lambert, invalidate, warm: warmSoon, noDraw: c.noDraw,
    cards: (kind, cards) => cardsMesh(kind, cards, cardMap),
    critter: (kind, id) => kit.island(`critters/${kind}/${id}`),
    island: (name) => {
      const b = modelBounds(name);
      return b ? load(`i:${world}${name}.glb?v=${b.v}`) : Promise.resolve(null);
    },
    islandBounds: (name) => modelBounds(name)
  };
  return { kit, tex, texCopy, lambert, load, prop, cardMap, pending: () => pending, release: () => (models.release(), museumModels.drop(() => false)) };
}
export type MuseumKit = ReturnType<typeof museumKit>;
