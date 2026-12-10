// The 3D island's billboards (docs/design.md "World"): a villager with no NH model (or while its model loads: their
// official renders, as the tent draws them), and anything whose NH model hasn't landed yet (today's art on a card). The
// visitors are never cards: NH's models only (world3d/villagers.ts). Each is a card standing at its
// feet, leaning back a little with the camera's pitch (all the way would cut its head into what stands behind it),
// stretched up so it shows as tall as the 2D island draws it (the island's overlays, a balloon or a 「！」, sit on its
// head), alpha-tested and depth-tested, with a soft blob shadow. Textures are shared by URL.
import {
  CanvasTexture, CircleGeometry, DoubleSide, Mesh, MeshBasicMaterial, MeshDepthMaterial, PlaneGeometry, RGBADepthPacking,
  SRGBColorSpace, Texture, type Scene
} from 'three';
import { bend } from './bend.ts';
import { ANSWER_MS, answered } from './fetchBytes.ts';

export interface CardSpec {
  url: string;
  /** Width over height of the art. */
  aspect: number;
  /** Its height (u). */
  h: number;
  x: number;
  z: number;
  /** Units above the ground (a hop, a flight). */
  lift?: number;
  /** Mirrored. */
  flip?: boolean;
  hidden?: boolean;
  /** A squash and stretch (+: wider and shorter), and a tilt (radians, about its feet). */
  squash?: number;
  tilt?: number;
  /** Its blob shadow's radius (u; none: 0). */
  shadow?: number;
  /** Untinted by the time of day (a light). */
  lit?: boolean;
  /** The art's foot is this share of its height above the image's bottom (a render with a margin). */
  foot?: number;
  opacity?: number;
  /** The figure's box in the image (a padded render: art.ts's box), as shares [x, y, w, h] from its top-left. */
  crop?: readonly [number, number, number, number];
  /** Where its feet are across the art (a share from its left; default the middle). */
  ax?: number;
  /** It casts a real shadow (a still thing: the shadow map redraws when it changes); else its blob only. */
  cast?: boolean;
}

export interface Cards {
  set(id: string, spec: CardSpec | null): void;
  /** Place every card for this camera: `lean` (its pitch's share), and how tall a card shows there (screen px of its
   *  height per world unit over the px a unit across): it's stretched by the inverse. */
  frame(lean: number, stretch: (x: number, y: number, z: number, lean: number) => number, feet: (x: number, z: number) => number): boolean;
  /** A tap's jiggle (a squash and a sway, as a model's wobble): true if there's such a card. */
  jiggle(id: string, strength?: number): boolean;
  tint(hex: number): void;
  /** The cards waiting on their art (a card gone, or one whose art failed, waits on nothing). */
  pending(): number;
  /** Each art's arrival (its URL, ms on the page's clock: in, or failed), first loads only, in order (perf.boot lastC). */
  arrivals(): readonly (readonly [string, number])[];
  dispose(): void;
}

/** NH's soft round shadow under a thing (a card's; the balloon's, world3d/balloon3d.ts; the rooms' villagers'), of
 *  `rgb` ('r,g,b'), its full dark from `inner` px of its 32 out; `srgb`: its colours sRGB (the museum's are not). */
export function softDisc(rgb = '30,40,20', inner = 2, srgb = true): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, inner, 32, 32, 31);
  r.addColorStop(0, `rgba(${rgb},0.42)`);
  r.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

/** An art's image: fetched (through the worker: its art cache) and made from its bytes, not an image element's own
 *  load. On the phones the people's villager art asked at the mount that way (at a high priority) came in ~0.7 s
 *  after it, later than the launch's ~50 models asked after it by fetch (perf.boot lastC villagers/<id> in 15 of 15
 *  launches, cardF; desktop WebKit 4 ms): the models' way. */
async function image(url: string): Promise<HTMLImageElement> {
  // (given up unanswered after ANSWER_MS, as a model is: an uncached art on lie-fi held `loaded` for good)
  const src = URL.createObjectURL(await (await answered(url, ANSWER_MS, { priority: 'high' })).blob());
  try {
    return await new Promise<HTMLImageElement>((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = fail;
      img.src = src;
    });
  } finally {
    URL.revokeObjectURL(src);
  }
}
/** Arts asked for before the cards that will draw them (prefetchArt), till the next island's cards take them. */
const early = new Map<string, Promise<HTMLImageElement>>();
/** Ask for these arts now, ahead of the island's engine and its first wave of models (Island3D's mount: the people's
 *  villager cards, which it asked for only from its first frame; the phones' launches then waited on them, perf.boot
 *  sCards 207-606 ms). The next createCards takes them. */
export function prefetchArt(urls: Iterable<string>): void {
  for (const url of urls) {
    if (early.has(url)) continue;
    const p = image(url);
    p.catch(() => {}); // (one never taken: no unhandled rejection; a card's own load sees its failure)
    early.set(url, p);
  }
}

/** `changed(shadows, added)`: draw again (and the shadow map, when a caster changed); `added` false: nothing new in the
 *  scene (a card's spec again or one gone: no material for the engine to look for, things.ts). */
export function createCards(scene: Scene, changed: (shadows: boolean, added?: boolean) => void): Cards {
  /** Each art by URL: its load, the texture once in, whether the load is over, the cards using it. */
  interface Tex {
    t: Promise<Texture | null>;
    got: Texture | null;
    done: boolean;
    n: number;
  }
  const texs = new Map<string, Tex>();
  const ins: [string, number][] = [];
  const arrived = (url: string) => void ins.push([url, performance.now()]);
  let tintHex = 0xffffff, disposed = false;
  const load = (url: string, img?: Promise<HTMLImageElement>): Tex => {
    let e = texs.get(url);
    if (!e) {
      const entry: Tex = { t: Promise.resolve(null), got: null, done: false, n: 0 };
      entry.t = (img ?? image(url)).then((im) => {
        const t = new Texture(im);
        t.needsUpdate = true;
        t.colorSpace = SRGBColorSpace;
        t.anisotropy = 4;
        entry.got = t;
        entry.done = true;
        arrived(url);
        return t;
      }, () => ((entry.done = true), arrived(url), null));
      texs.set(url, (e = entry));
    }
    return e;
  };
  const tex = (url: string) => {
    const e = load(url);
    e.n++;
    return e;
  };
  // (the arts asked for ahead: kept for the cards that ask, let go of with the rest)
  for (const [url, img] of early) load(url, img);
  early.clear();
  const release = (url: string) => {
    const e = texs.get(url);
    if (!e || --e.n > 0) return;
    texs.delete(url);
    void e.t.then((t) => t?.dispose());
  };
  const cardGeo = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const disc = softDisc();
  const shadowGeo = new CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const shadowMat = bend(new MeshBasicMaterial({ map: disc, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  interface Card {
    spec: CardSpec;
    mesh: Mesh;
    mat: MeshBasicMaterial;
    depth: MeshDepthMaterial;
    shadow: Mesh;
    art: Tex;
    own?: Texture;
  }
  const cards = new Map<string, Card>();

  function set(id: string, spec: CardSpec | null) {
    const was = cards.get(id);
    if (was && (!spec || spec.url !== was.spec.url || String(spec.crop) !== String(was.spec.crop))) {
      scene.remove(was.mesh, was.shadow);
      was.mat.dispose();
      was.depth.dispose();
      was.own?.dispose();
      release(was.spec.url);
      cards.delete(id);
    }
    if (!spec) return changed(!!was?.spec.cast, false);
    const have = cards.get(id);
    if (have) {
      const cast = !!have.spec.cast || !!spec.cast;
      have.spec = spec;
      have.mesh.castShadow = !!spec.cast;
      return changed(cast, false);
    }
    const mat = bend(new MeshBasicMaterial({ alphaTest: 0.5, side: DoubleSide, color: spec.lit ? 0xffffff : tintHex, transparent: spec.opacity !== undefined }));
    mat.visible = false;
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, alphaTest: 0.5 }); // (flat: things.ts)
    const mesh = new Mesh(cardGeo, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = !!spec.cast;
    mesh.customDepthMaterial = depth;
    mesh.renderOrder = 5;
    const shadow = new Mesh(shadowGeo, shadowMat);
    shadow.frustumCulled = false;
    shadow.renderOrder = 4;
    const e = tex(spec.url);
    const c: Card = { spec, mesh, mat, depth, shadow, art: e };
    cards.set(id, c);
    scene.add(mesh, shadow);
    // a cropped figure: its own copy of the texture (the image itself shared) shifted to the box
    const use = (t: Texture) => {
      const crop = spec.crop;
      let m = t;
      if (crop) {
        m = t.clone();
        m.repeat.set(crop[2], crop[3]);
        m.offset.set(crop[0], 1 - crop[1] - crop[3]);
        c.own = m;
      }
      mat.map = depth.map = m;
      mat.visible = true;
      mat.needsUpdate = depth.needsUpdate = true;
    };
    if (e.got) use(e.got);
    else void e.t.then((t) => {
      if (disposed || cards.get(id) !== c || !t) return;
      use(t);
      changed(!!c.spec.cast);
    });
    changed(!!spec.cast);
  }

  const jigs = new Map<string, { t0: number; k: number }>();
  const JIG_MS = 520;
  function frame(lean: number, stretch: (x: number, y: number, z: number, lean: number) => number, feet: (x: number, z: number) => number): boolean {
    const t = performance.now();
    let more = false;
    for (const [id, j] of jigs) if (t - j.t0 >= JIG_MS || !cards.has(id)) jigs.delete(id);
    for (const [id, c] of cards) {
      const s = c.spec, on = !s.hidden && !!c.mat.map;
      c.mesh.visible = on;
      c.shadow.visible = on && !!s.shadow;
      if (!on) continue;
      const gy = feet(s.x, s.z), y = gy + (s.lift ?? 0);
      const k = stretch(s.x, y, s.z, lean);
      const j = jigs.get(id), jk = j ? (t - j.t0) / JIG_MS : 1, je = j ? (1 - jk) * j.k : 0;
      if (j) more = true;
      const sq = (s.squash ?? 0) + Math.sin(jk * Math.PI * 3) * 0.07 * je;
      const w = s.h * s.aspect * (1 + sq), h = s.h * (1 - sq) * k;
      c.mesh.position.set(s.x + (0.5 - (s.ax ?? 0.5)) * w * (s.flip ? -1 : 1), y - (s.foot ?? 0) * h, -s.z);
      c.mesh.rotation.set(-lean, 0, (s.tilt ?? 0) + Math.sin(jk * Math.PI * 4) * 0.07 * je, 'XZY');
      c.mesh.scale.set(s.flip ? -w : w, h, 1);
      if (s.opacity !== undefined) c.mat.opacity = s.opacity;
      if (s.shadow) {
        const r = s.shadow * (1 - Math.min(0.35, (s.lift ?? 0) / 50));
        c.shadow.position.set(s.x, gy + 0.4, -s.z);
        c.shadow.scale.set(r, 1, r * 0.62);
      }
    }
    return more;
  }

  return {
    set,
    frame,
    jiggle(id, k = 1) {
      if (!cards.has(id)) return false;
      jigs.set(id, { t0: performance.now(), k });
      changed(false, false); // (nothing added: no walk of the scene for new materials)
      return true;
    },
    tint(hex) {
      tintHex = hex;
      for (const c of cards.values()) if (!c.spec.lit) c.mat.color.set(hex);
    },
    arrivals: () => ins,
    pending() {
      let n = 0;
      for (const c of cards.values()) if (!c.art.done) n++;
      return n;
    },
    dispose() {
      disposed = true;
      for (const id of [...cards.keys()]) set(id, null);
      cardGeo.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      disc.dispose();
      for (const e of texs.values()) void e.t.then((t) => t?.dispose());
      texs.clear();
    }
  };
}
