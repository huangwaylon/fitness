// What's new in the 3D island, made ready ahead (engine.ts's frames): what's new in view is compiled before its first
// draw and not drawn until the GPU has linked its programs (KHR_parallel_shader_compile: off the main thread), their
// first use is primed and its textures are uploaded, a few a frame (warmup.ts). Drawn at once, a new material's link
// was waited for in the frame (three's first use: its uniforms), 108-129 ms long tasks as the island loaded, and the
// island's ~180 textures went up in the frame it appeared (255-533 ms in the iOS Simulator).
//   And the launch's programs linked ahead (progCache.ts): the last launch's set made right after the island's first
// frame, before the models land; this launch's set kept once the island stands whole (once a page load).
import { Mesh, MeshBasicMaterial, MeshDepthMaterial, RGBADepthPacking, FrontSide, BackSide, DoubleSide, Scene, Vector4, type BufferGeometry, type DirectionalLight, type Material, type MeshLambertMaterial, type Object3D, type PerspectiveCamera, type Side, type WebGLRenderer } from 'three';
import { createWarmup, texturesOf, WAIT_MAX_MS } from './warmup.ts';
import { letGo, preLink, primeAhead, readProgs, recOf, writeProgs, type Prog } from './progCache.ts';
import type { Things } from './things.ts';
import type { BootWait } from './boot.ts';

/** The launch's hold (launchHeld): let go of once no model has come in for this long (ms), the first for the longer. */
const LAUNCH_STALL_MS = 400, LAUNCH_FIRST_MS = 1200;
/** The launch's programs linked ahead asked for already (progCache.ts: once a page load, the launch's mount). */
let progsAsked = false;
const now = () => performance.now();

interface HoldCtx {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** The sun (its shadow map: the casters' depth programs compiled ahead). */
  sun: DirectionalLight;
  /** Whether programs link off the main thread (and anything is drawn): else nothing is held back. */
  parallel: boolean;
  shadows(): boolean;
  things: Pick<Things, 'arrivals' | 'holding'>;
  /** A frame (nothing new: a timed one). */
  kick(): void;
  /** What was held back is drawn now: its shadow too, at once. */
  whole(): void;
  /** A frame is running (a step between frames waits for the next). */
  inFrame(): boolean;
}

export function createHold({ renderer, scene, camera, sun, parallel, shadows, things, kick, whole, inFrame }: HoldCtx) {
  let disposed = false;
  /** The held meshes' geometry sent ahead (warmup.ts): each drawn once by a stand-in of its own, the one plain material,
   *  in a scene of their own under a 0-px scissor (its buffers sent, nothing drawn), then let go of (the geometry the
   *  held mesh's: never disposed here). Not culled: a culled one sends nothing. */
  const sendScene = new Scene(), plain = new MeshBasicMaterial(), scissor = new Vector4(), scissorWas = new Vector4();
  sendScene.matrixWorldAutoUpdate = false;
  function sendGeometry(gs: BufferGeometry[]): boolean {
    // (only in the engine's frame, its own render right after: a draw into the canvas between frames, scissored or not,
    // marks it changed and the compositor showed a cleared buffer, a blank island for a display frame (fitness-4e's
    // review); not before the stand-ins' own program is linked and primed: its first use would wait for the link in the
    // frame; nor while the launch's models come in: sent then, `loaded` came ~30 ms later, their parsing's time)
    if (!inFrame() || !plainReady || !warm.ready(plain) || (launching && things.holding())) return false;
    for (const g of gs) {
      const m = new Mesh(g, plain);
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      sendScene.add(m);
    }
    const test = renderer.getScissorTest(), was = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.getScissor(scissorWas);
    renderer.setRenderTarget(null);
    renderer.setScissor(scissor.set(0, 0, 0, 0));
    renderer.setScissorTest(true);
    renderer.autoClear = false;
    // (the frame's own counts kept: stats, precip's draws a frame)
    const info = { ...renderer.info.render };
    renderer.render(sendScene, camera);
    Object.assign(renderer.info.render, info);
    renderer.autoClear = auto;
    renderer.setScissorTest(test);
    renderer.setScissor(scissorWas);
    renderer.setRenderTarget(was);
    sendScene.clear();
    return true;
  }
  /** Compiled, not ready to draw yet (linking, its first use, its textures, its meshes' geometry): what uses them is
   *  held back. */
  const warm = createWarmup(renderer, now, parallel ? sendGeometry : undefined);
  /** The stand-ins' material compiled with the first new ones (linked off the main thread, primed by the warm-up). */
  let plainReady = false;
  const heldBack: Object3D[] = [];
  const warming = (m: Material) => warm.has(m);
  /** Not drawn yet: new to the renderer (the next frame compiles it), or warming. */
  const waits = (m: Material) => !renderer.properties.has(m) || warm.has(m);
  /** None of `obj`'s materials `test` (default: waits). */
  function ready(obj: Object3D, test = waits): boolean {
    if (!parallel) return true;
    let ok = true;
    obj.traverse((o) => void (ok &&= !someMaterial(o, test)));
    return ok;
  }
  let compiles = 0, holding = false, calmAt = 0;
  const drawn = (o: Object3D) => (o as Mesh).isMesh || (o as unknown as { isPoints?: boolean }).isPoints || (o as unknown as { isLine?: boolean }).isLine;
  const materialsOf = (o: Object3D): Material[] => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    return !m || !drawn(o) ? [] : Array.isArray(m) ? m : [m];
  };
  /** Whether one of `o`'s materials passes `test` (materialsOf without its array: hold looks at every object of the
   *  scene on a fresh kick, and the arrays were 0.9 MB/s). */
  const someMaterial = (o: Object3D, test: (m: Material) => boolean): boolean => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    if (!m || !drawn(o)) return false;
    if (!Array.isArray(m)) return test(m);
    for (const x of m) if (test(x)) return true;
    return false;
  };
  const programList = () => (renderer.info.programs ?? []) as object[];
  /** `root`'s meshes compiled with the island's lights and fog, and what they need handed to the warm-up: its new
   *  materials (`news`; all of them when absent), and any whose program is new. */
  function prepare(root: Object3D, news?: Set<Material>) {
    const had = new Set(programList());
    const ms = renderer.compile(root, camera, scene);
    // (no parallel compile, or nothing drawn: no warm-up, its textures uploaded at once as before)
    if (!parallel) return void ms.forEach((m) => texturesOf(m).forEach((t) => renderer.initTexture(t)));
    const depths = news ? shadowsAhead(root) : [];
    if (!plainReady) {
      plainReady = true;
      for (const x of renderer.compile(new Mesh(undefined, plain), camera, noScene)) ms.add(x);
    }
    const made = programList().filter((p) => !had.has(p));
    warm.add([...ms].filter((m) => !news || news.has(m) || made.includes((renderer.properties.get(m) as { currentProgram?: object }).currentProgram!)), made);
    warm.add(depths, []);
    kick();
  }
  /** The shadow map's depth materials, as its pass sets them up (three's WebGLShadowMap getDepthMaterial: a mesh's own
   *  customDepthMaterial or a plain RGBA one, its side, cut-out and map from the mesh's material), compiled ahead
   *  for `root`'s casters with the shadow map bound (its target's colour space: the same program keys): the pass
   *  compiled and linked them in the frame the island appeared, ~40 ms in the iOS Simulator. Its programs' links and
   *  first uses go through the warm-up too. None before the map exists (made with the engine: shadows turned on later,
   *  three's pass makes it). */
  const plainDepth = new Map<string, MeshDepthMaterial>();
  /** The pass draws into no scene of its own (three's empty one: no fog), with the island's lights. */
  const noScene = new Scene();
  const SHADOW_SIDE: Record<number, Side> = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };
  function shadowsAhead(root: Object3D): Material[] {
    const map = sun.shadow.map;
    if (!shadows() || !map) return [];
    const out = new Set<Material>(), casters: [Mesh, Material][] = [];
    root.traverse((o) => {
      if (!(o as Mesh).isMesh || !o.castShadow) return;
      for (const m of materialsOf(o)) casters.push([o as Mesh, m]);
    });
    if (!casters.length) return [];
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(map);
    // (one pass: each caster seen with its depth material as the pass sets it up, its own put back after)
    renderer.compile({
      traverse(fn: (x: Object3D) => void) {
        for (const [o, m] of casters) {
          const s = m as MeshLambertMaterial;
          let d = o.customDepthMaterial as MeshDepthMaterial | undefined;
          if (!d) {
            const k = `${s.side}|${s.alphaTest > 0 && !!s.map}`;
            if (!plainDepth.has(k)) plainDepth.set(k, new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
            d = plainDepth.get(k)!;
          }
          Object.assign(d, { side: m.shadowSide ?? SHADOW_SIDE[m.side], alphaTest: m.alphaTest, map: s.map ?? null, alphaMap: s.alphaMap ?? null });
          const own = o.material;
          o.material = d;
          fn(o);
          o.material = own;
          out.add(d);
        }
      },
      traverseVisible: (fn: (x: Object3D) => void) => scene.traverseVisible(fn)
    } as unknown as Object3D, camera, noScene);
    renderer.setRenderTarget(was);
    return [...out];
  }
  /** While something is held back, a warm-up step of its own at the display frame between two drawn ones (no draw:
   *  the frame rate's cap is the drawing's): the uploads and first uses go at the display's rate, not the cap's (the
   *  launch's island whole one or two 30 fps frames after its models are in, not five or six); all ready, the next
   *  frame draws it. */
  let midRaf = 0;
  function midStep() {
    midRaf = 0;
    // (none while the launch's models come in: its steps then took their parsing's time, `loaded` 10-25 ms later)
    if (disposed || !warm.size() || inFrame() || (launching && things.holding())) return;
    if (warm.step(launchHeld())) kick();
  }
  /** The launch: till the first placing is in (launched()), what's ready stays held with the rest (the island appears
   *  whole in one frame, as when the steps took longer than the models), unless its models stall: none in for
   *  LAUNCH_STALL_MS (LAUNCH_FIRST_MS for the first: a model the network never answers, lie-fi: the rest drawn, it
   *  joins when in); at most WAIT_MAX_MS from the engine's start. */
  let launching = true;
  const bornAt = now();
  function launchHeld(): boolean {
    if (!launching) return false;
    const ins = things.arrivals(), t = now(), last = ins.length ? ins[ins.length - 1][1] : bornAt;
    return (launching = t - bornAt < WAIT_MAX_MS && t - last < (ins.length ? LAUNCH_STALL_MS : LAUNCH_FIRST_MS));
  }
  // ---- the launch's programs linked ahead ----
  const progsKept = parallel && !progsAsked ? readProgs() : null;
  if (progsKept) progsAsked = true;
  /** The programs the first frame made (the ground's, the sky's: not kept), those made ahead, and the launch's
   *  numbers. */
  let firstProgs: Set<object> | null = null, ahead: Prog[] = [], unprime = () => {}, progHit = 0, linkedAt = 0, unlinked = false, progsDone = !progsKept;
  /** linkAhead's and keepLinks' timers, cleared by dispose: a pending one held this renderer, its context and its page
   *  (its closure's programs) up to 2 s after the island was left, one more context alive in the room just entered
   *  (leaks.spec, ~1 in 3 on CI: an island left within 2 s of standing whole). */
  let linkTimer: ReturnType<typeof setTimeout> | 0 = 0, keepTimer: ReturnType<typeof setTimeout> | 0 = 0;
  function linkAhead() {
    // (a task after the frame: never in it; those the models made meanwhile not made twice)
    linkTimer = setTimeout(() => void progsKept?.then((recs) => {
      if (disposed || !recs?.length) return;
      ahead = preLink(renderer, recs, parallel);
      unprime = primeAhead(renderer, ahead);
    }), 0);
  }
  /** At each frame of the launch: whether a program is still linking (`linkedAt`: when the last of them was in). */
  function watchLinks() {
    let un = false;
    for (const p of programList() as Prog[]) if (p.program && !p.isReady()) (un = true);
    if (unlinked && !un) linkedAt = now();
    unlinked = un;
  }
  /** The island whole: this launch's programs (all made since the first frame, the ones made ahead no material took
   *  left out) kept for the next launch, a moment later, and those made ahead let go of. */
  function keepLinks() {
    progsDone = true;
    const late = (programList() as Prog[]).filter((p) => !firstProgs?.has(p) && !(ahead.includes(p) && p.usedTimes < 2));
    progHit = ahead.filter((p) => p.usedTimes > 1).length;
    keepTimer = setTimeout(() => {
      if (disposed) return;
      unprime();
      for (const p of ahead) letGo(renderer, p);
      const gl = renderer.getContext();
      // (the same set as kept: not written again, ~0.8 MB a launch)
      void progsKept?.then((had) => {
        const keys = new Set(had?.map((r) => r.k));
        if (keys.size !== late.length || late.some((p) => !keys.has(p.cacheKey))) void writeProgs(late.map((p) => recOf(gl, p)).filter((r) => r !== null));
      });
    }, 2000);
  }

  const h = {
    /** A kick since the last frame's look (a model in, a card, a flourish: maybe a new material). Not a move's, a timed
     *  redraw's or the World's (kick(false)): those were ~210 a second on the demo, the whole scene walked every frame
     *  drawn (13.4 a second at rest, 7 ms/s at 4x CPU; now ~2, review 11/13 r2). */
    fresh: true,
    ready,
    /** None of `obj`'s materials warming (the ground drawn: stats `island`). */
    shown: (obj: Object3D) => ready(obj, warming),
    prepare,
    /** The first placing is in (the launch's hold over). */
    launched() {
      launching = false;
    },
    /** Before a frame draws: a new material compiles (in view or not yet: what's coming too, prepare); what's waiting
     *  gets this frame's step (warmup.ts), and what uses it is hidden for this frame (shown again by release). Held back
     *  together: what was waiting is drawn in one frame, as it all came. True: some is held back. */
    hold(): boolean {
      // (held, with none waiting now: a step between the frames had the last of it, midStep; drawn now as below)
      if (!parallel || (!h.fresh && !warm.size() && !holding)) return false;
      let any = h.fresh;
      h.fresh = false;
      if (any) {
        // (every new one, in view or not yet: what's coming too; its materials new to this renderer)
        const fresh: Object3D[] = [], news = new Set<Material>();
        const isNew = (m: Material) => !renderer.properties.has(m) && (news.add(m), true);
        scene.traverse((o) => {
          const m = (o as Mesh).material as Material | Material[] | undefined;
          if (!m || !drawn(o)) return;
          // (every new material of it noted, no closure an object: a fresh kick looks at the whole scene)
          let is = false;
          if (Array.isArray(m)) for (const x of m) is = isNew(x) || is;
          else is = isNew(m);
          if (is) fresh.push(o);
        });
        any = fresh.length > 0;
        if (any) {
          compiles++;
          // (theirs alone, in one pass: three's compile of the whole scene worked out every material's program again,
          // ~350 of them, a 79 ms frame in the iOS Simulator for a flourish's few; a material drawn before (a model's
          // shared one) waits only for a new program)
          prepare({ traverse: (fn: (o: Object3D) => void) => fresh.forEach(fn), traverseVisible: () => {} } as unknown as Object3D, news);
        }
      }
      if (!warm.size() || warm.step(launchHeld())) {
        // (what was held back is drawn now, its shadow too, at once)
        if (holding) whole(), (calmAt = now());
        return (holding = false);
      }
      scene.traverseVisible((o) => {
        if (someMaterial(o, warming)) heldBack.push(o);
      });
      // (their geometry sent ahead, a budget a step: else ~150 went at the reveal; an instanced mesh's own buffers aren't
      // its geometry's, they go then; a morphing one too: three keys the stand-ins' program on it, a new one compiled
      // in the send)
      warm.addGeometry(heldBack.flatMap((o) => {
        const g = (o as Mesh).geometry;
        return g && !g.morphAttributes.position && !g.morphAttributes.normal && !g.morphAttributes.color ? [g] : [];
      }));
      for (const o of heldBack) o.visible = false;
      return (holding = true);
    },
    /** After a held frame's draw: what was held back shown again, and a step at the display frame between (midStep). */
    release() {
      for (const o of heldBack) o.visible = true;
      heldBack.length = 0;
      midRaf ||= requestAnimationFrame(midStep);
    },
    /** After each frame: the launch's programs (the first frame's not kept; the rest linked ahead from a task after it;
     *  kept once the island stands whole: `island` on screen, nothing waited for). */
    drawn(island: boolean, wait: BootWait) {
      if (progsDone) return;
      if (!firstProgs) (firstProgs = new Set(programList())), linkAhead();
      else if (island) {
        watchLinks();
        if (!wait && things.arrivals().length) keepLinks();
      }
    },
    /** Something waits to be ready, or nothing has waited for `calmMs` (the flourishes' warm-up waits for it). */
    busy: (calmMs: number) => parallel && (warm.size() > 0 || h.fresh || now() - calmAt < calmMs),
    size: () => warm.size(),
    compiles: () => compiles,
    progStats: () => ({ progPre: ahead.length, progHit, linkedAt }),
    dispose() {
      disposed = true;
      warm.clear();
      unprime();
      for (const d of plainDepth.values()) d.dispose();
      sendScene.clear();
      plain.dispose();
      clearTimeout(linkTimer);
      clearTimeout(keepTimer);
      cancelAnimationFrame(midRaf);
    }
  };
  return h;
}
