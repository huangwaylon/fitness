// The 3D island (docs/design.md "World", docs/decisions.md "The island in 3D"): the island drawn in three.js, NH's way,
// under the island's DOM (IslandScene: its World places every DOM node through this camera, and the DOM
// keeps the taps, the popups, the balloons and the marks; their art goes invisible where a model or a card draws it).
//   The camera: NH's fixed, high island camera with a long lens, the rolling log bending the world away (bend.ts, every
//   material). One finger scrolls along the island (z) with a free fling and soft ends; two pinch the zoom (out to the
//   whole land's width, in to 3.2, eased back past those, the pitch lowering as it zooms in, as NH's does). Its x is the
//   island's middle at the default zoom or wider; it backs off with the terrain's height under the view (islandCam.ts
//   liftProfile); it never rotates, and nothing but the finger moves it.
//   The ground: the layout's (terrain.ts buildGround: its land, cliffs and water, bent here).
//   The things: NH's models (things.ts); the villagers and what has no model yet: cards (cards.ts).
//   The lights: lights.ts (always-on emissive and halos, faded point lights); the time of day's: look.ts. Shadows on by
//   default.
//   The frames: the frame rate (30: ui-state/frameRate.ts) while anything moves; while only the
//   ambience does (the water, the season's fall, a fire's flicker, a sleeper's zzz, a blink) `ambient` a second (30 at
//   most; a software renderer's few), the water's only while some
//   is on screen; none when nothing does, none hidden or paused (a sheet over the island). The
//   World's step runs in each frame before it draws, so the DOM moves with the picture.
//   Its parts: island3.ts (its shapes), project.ts (world ↔ screen), cull.ts (what's in view), hold.ts (what's new made
//   ready ahead), look.ts (the time of day), sceneChecks.ts (the test hooks' checks).
// Plain TS; world3d/Island3D.svelte drives it.
import { Box3, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, MeshDepthMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, RGBADepthPacking, Scene, Sphere, Texture, Vector4, WebGLRenderTarget, PCFSoftShadowMap, type Material, type Object3D, type WebGLRenderer } from 'three';
import { perspectiveDepthToViewZ, surfaceOf, unpackRGBAToDepth } from './depthPack.ts';
import { cubicInOut, cubicOut } from '#lib/math.ts';
import { bend, bendTree, bendU } from './bend.ts';
import { waterFog } from './water.ts';
import { DEEP_Y } from '#lib/layout/height.ts';
import { createThings } from './things.ts';
import { shadowBox, sunOn, type ShadowBox } from './shadowBox.ts';
import { FOV, NEAR, PIVOT_DROP, VIEW_W, ZOOM, backAt, backFor, endsAt, liftProfile, type ZoomEnds, stretchZoom, zoomOutOf, cullBands, dropPivot, focalOf, haze, pitchAt, pose } from './islandCam.ts';
import { createCards } from './cards.ts';
import { createEffects } from './effects.ts';
import { createBiteMarks } from './biteMark.ts';
import { createLights, lampFog, type LampSpot } from './lights.ts';
import type { Inst } from './objects.ts';
import { drawOff } from '#lib/ui-state/testMode.ts';
import { DPR_MOVING, endRenderer, makeRenderer, watchContext } from './stage.ts';
import { DECAY_MS, DECAY_OUT_MS, STOP_V, rubber } from '#lib/touch.ts';
import { releaseAll, resourcesOf } from './release.ts';
import { FPS, REST_MS } from '#lib/ui-state/frameRate.ts';
import { pace as critters, pacer } from './pace.ts';
import type { BootWait } from './boot.ts';
import type { LOG_ACTIVE_TAGS } from '#lib/contract/log.ts';
import { ktx2Target } from './ktx2.ts';
import { SEA_X, midXOf } from '#lib/layout/model.ts';
import { createProjection } from './project.ts';
import { createCull } from './cull.ts';
import { createHold } from './hold.ts';
import { TOD, light as lightFor } from './look.ts';
import { alphaBlends, strays } from './sceneChecks.ts';
import type { BuiltGround, EyesHook, EyesView, Island3, Options, Tod, Want } from './island3.ts';

export type { At, Island3, EyesHook, EyesView } from './island3.ts';

/** A pinch released zoomed out past the widest goes back to it over this, eased out (the user's approved move). */
const ZOOM_BACK_MS = 350;
/** Zoomed in past the default, the view may pan sideways over the land and SEA_X (model.ts) of sea either side, the
 *  sideways room growing in over this much zoom past the default (so it's exactly centred at the default). */
const X_RAMP = 0.3;
/** Where the camera may look (the pivot's world z): the sea in front of まえ … the falls and the forest above the cliff. */
const CAM_Z = { min: 30, max: 1000 } as const;
/** The cards lean back this share of the camera's pitch. */
const LEAN = 0.42;
/** At rest (no finger on the island for REST_MS, and the last frame wanted only the ambience: no camera move under way,
 *  nothing moving at the full rate) the ambience still draws a steady 30 a second while anything moves (the user,
 *  2026-12-15: no 12 fps tier), none when nothing does. At rest the shadow map redraws at most every REST_SHADOW_MS whatever moves (a walking villager's frames, its
 *  shadow a blob, redrew it for a crawling bug's), once more after the last change; else a slow caster's move (a bug's,
 *  a thing shown or hidden: things.ts) at most every SLOW_SHADOW_MS, while a finger or a fling moves the camera every
 *  MOVING_SHADOW_MS (a crawling bug's speck, a thing at the view's edge: 13 of a pinch's 18 redraws a second), the
 *  rest's in their frame. */
const REST_SHADOW_MS = 250, SLOW_SHADOW_MS = 66, MOVING_SHADOW_MS = 200;
/** The horizon sea's half width (u: islandEyes EYE_FAR's reach; past it a gap under the horizon of 66 / this, 0.04°). */
const HORIZON_SEA_U = 90_000;
/** A fling faster than this (px/ms) rushes (Island3['rushing']): a touch on it only stops it, as iOS's scroll. */
const RUSH_V = 0.1;
/** The flourishes' warm-up waits this long after the last held-back batch was drawn (ms): its programs' first uses
 *  are sync reads that wait for the GPU, which is still busy with the island's first whole frames (a 70-84 ms frame
 *  in the iOS Simulator right after the island appeared). */
const FX_CALM_MS = 1500;
/** The screen's samples (columns × rows, below the horizon) where the camera's view is looked for water. */
const WATER_COLS = 12, WATER_ROWS = 20;
const now = () => performance.now();
const pctl = (a: number[], p: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

/** The island's renderer (createIsland's, or made ahead of it). Throws NoWebGL. */
export const islandRenderer = (canvas: HTMLCanvasElement, aa: boolean | undefined, dpr: number): WebGLRenderer => makeRenderer(canvas, { antialias: aa ?? true, alpha: true, dpr }).renderer;

export function createIsland(canvas: HTMLCanvasElement, makeGround: (renderer: WebGLRenderer) => BuiltGround, init: Partial<Options> & { aa?: boolean; renderer?: WebGLRenderer } = {}): Island3 {
  const opts: Options = { dpr: Math.min(2, window.devicePixelRatio || 1), shadows: true, ambient: 30, ...init };
  // the e2e's logic mode (testMode.ts): every frame runs (the scene, the cameras, the hooks), nothing is drawn
  const noDraw = drawOff();
  if (noDraw) Object.assign(opts, { dpr: 1, shadows: false });
  // (made ahead, a task of its own: islandRenderer, Island3D's staged mount)
  const renderer = init.renderer ?? islandRenderer(canvas, init.aa, opts.dpr);
  ktx2Target(renderer, opts.ktx2 ?? true);
  renderer.shadowMap.enabled = opts.shadows;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // (island/camera.svelte.ts ISLAND_BEND_R: the sky's horizon before this camera's up)
  bendU.uBendR.value = 1300;
  // (a ground built on this renderer: the layout's terrain bakes its look on the GPU)
  const ground = makeGround(renderer);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, NEAR, 6000);
  const fog = new Fog(0xd7f0ff, 1400, 3200);
  scene.fog = fog;
  const hemi = new HemisphereLight(0xeaf6ff, 0x9ac276, 1.55);
  const sun = new DirectionalLight(0xfff3df, 1.9);
  sun.castShadow = opts.shadows;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 1.2;
  // the map made now, as three's pass would make it in the first shadowed frame (WebGLShadowMap: its size, nearest
  // filtering), so the first prepare compiles the casters' depth programs ahead (hold.ts shadowsAhead): with none yet,
  // each mount's first frame linked 1-3 of them in the frame (review 11/13 r3 O2)
  if (opts.shadows) sun.shadow.map = new WebGLRenderTarget(sun.shadow.mapSize.x, sun.shadow.mapSize.y, { minFilter: NearestFilter, magFilter: NearestFilter });
  scene.add(hemi, sun, sun.target);
  let todLook = TOD.day;

  // ---- the ground (built on the layout), bent here ----
  const src = { height: (x: number, z: number) => ground.heightAt(x, z), feet: (x: number, z: number) => (ground.feet ?? ground.heightAt)(x, z) };
  bendTree(ground.group);
  scene.add(ground.group);

  // ---- the things, the cards, the lights ----
  const things = createThings(scene, src.height, (sh = true, added = true) => (sh && shadowed(sh === 'slow'), kick(added)), { cull: true });
  const cards = createCards(scene, (sh, added = true) => (sh && shadowed(), kick(added)));
  const lights = createLights(scene);
  const effects = createEffects(scene, src.feet, (fresh) => kick(fresh));
  const marks = createBiteMarks(addObj);
  let extraGlows: readonly LampSpot[] = [];
  /** The lamps last given to the lights, as a key: a critter or a find coming or going (no lamp) relit nothing. */
  let lampsKey = '';
  const relight = () => {
    const list = [...things.lamps(), ...extraGlows];
    let key = '';
    for (const l of list) key += `${l.id}@${l.x},${l.z},${l.y},${l.gy},${l.colour},${l.kind},${l.glow},${l.pool};`;
    if (key === lampsKey) return;
    lampsKey = key;
    lights.set(list);
  };
  async function place(list: readonly Inst[]) {
    await things.place(list);
    hold.launched();
    relight();
    shadowed();
    kick();
  }

  // ---- the projection (project.ts) and what's in view (cull.ts) ----
  const proj = createProjection(camera, src.height, src.feet, (id, fn) => things.outlineEach(id, fn));
  const cull = createCull(camera, things, proj.bent, () => todLook, () => opts.shadows);

  // ---- the surface's depth under a tap (the first person's pick: islandEyes.ts, pick3d.ts) ----
  let pickRT: WebGLRenderTarget | null = null, pickMat: MeshDepthMaterial | null = null;
  const pickPx = new Uint8Array(4), pickClear = new Color();
  /** The view depth (u) of what's drawn at canvas px (sx, sy): Infinity where nothing is (the sky), null where it can't
   *  tell (nothing drawn: the logic tier; off the canvas). The scene's depth rendered into one pixel (the camera's view
   *  narrowed to it), on a tap only. */
  function depthAt(sx: number, sy: number): number | null {
    if (noDraw || sx < 0 || sy < 0 || sx >= W || sy >= H) return null;
    pickRT ??= new WebGLRenderTarget(1, 1);
    pickMat ??= bend(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
    const view = camera.view ? { ...camera.view } : null, target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    const over = scene.overrideMaterial, autoShadow = renderer.shadowMap.autoUpdate, needs = renderer.shadowMap.needsUpdate;
    renderer.getClearColor(pickClear);
    camera.setViewOffset(W, H, sx, sy, 1, 1);
    scene.overrideMaterial = pickMat;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(pickRT);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(pickRT, 0, 0, 1, 1, pickPx);
    renderer.setRenderTarget(target);
    renderer.setClearColor(pickClear, alpha);
    scene.overrideMaterial = over;
    renderer.shadowMap.autoUpdate = autoShadow;
    renderer.shadowMap.needsUpdate = needs;
    if (view) camera.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX, view.offsetY, view.width, view.height);
    else camera.clearViewOffset();
    renderer.info.reset();
    const d = unpackRGBAToDepth(pickV.set(pickPx[0] / 255, pickPx[1] / 255, pickPx[2] / 255, pickPx[3] / 255));
    return d >= 0.9999 ? Infinity : -perspectiveDepthToViewZ(d, camera.near, camera.far);
  }
  const pickV = new Vector4();
  /** At the eyes, the sea out to the horizon: one plane under the island's water, wider than any view, past the haze's
   *  end everywhere it shows (the sky's horizon colour), so the sea meets the sky level all round, never the island's
   *  sea's edge (a band under the sky, slanted seen across its corner). Made with the eyes' first switch. */
  let horizonSea: Mesh | null = null;
  function makeHorizonSea(): Mesh {
    const m = new Mesh(new PlaneGeometry(HORIZON_SEA_U * 2, HORIZON_SEA_U * 2).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffffff }));
    m.position.y = DEEP_Y - 2;
    m.renderOrder = -2;
    m.frustumCulled = false;
    m.visible = false;
    return m;
  }
  /** The world point (x, z: the island's) of what's drawn at canvas px (sx, sy), by its depth there: 'sky' where nothing
   *  is, null where it can't tell (nothing drawn). */
  function surfaceAt(sx: number, sy: number): { x: number; z: number } | 'sky' | null {
    const d = depthAt(sx, sy);
    return d === null ? null : d === Infinity ? 'sky' : surfaceOf(camera, sx, sy, d, W, H);
  }

  // ---- the camera ----
  /** The scroll's ends at each fitted zoom (setLimits), and at the zoom now (`lim`: again as the zoom changes, aim). */
  let ends: ZoomEnds[] = [{ k: 1, ...CAM_Z }];
  const lim = { min: CAM_Z.min as number, max: CAM_Z.max as number };
  const limNow = () => Object.assign(lim, endsAt(ends, zoomK));
  let camZ = lim.min, zoomK = 1, pitch = pitchAt(1), rev = 0;
  let shadowAim: ShadowBox | null = null;
  /** The camera's rev in the last frame's scene step (its DOM nodes placed for it). */
  let framedRev = -1;
  /** The px a unit is at depth 1: the island's lens's (`focal0`), or the eyes' as they come in (the camera's lens). */
  let W = 1, H = 1, D0 = 1500, focal = 1, focal0 = 1;
  /** The island's middle (the camera's x at the default zoom): its land's (model.ts midXOf), followed as it grows. */
  const midX = () => midXOf(ground.land);
  /** The widest zoom: the land's width and a little sea (islandCam.ts zoomOutOf), followed as it grows. */
  const kMin = () => zoomOutOf(ground.land.x1 - ground.land.x0);
  /** The terrain's lift under a pivot z (islandCam.ts liftProfile), built for the layout's ground (again after a
   *  layout's change: setLimits). */
  let lift: ((z: number) => number) | null = null;
  const liftAt = () => (lift ??= liftProfile(src.height, ground.land));
  /** A focus (the bulletin board's: docs/decisions.md "The island in 3D"): the camera framing one thing, its own x,
   *  pitch, height and pivot drop, eased in (fk 0 … 1) over the finger's camera. */
  let camX = midX(), fx = camX, fy = 0, fpitch = 0, fk = 0, fdrop = 0, drop = PIVOT_DROP;
  /** The first person (islandEyes.ts) and its view this frame (null: the island's camera). */
  let eyes: EyesHook | null = null, eyesView: EyesView | null = null;
  function aim() {
    limNow();
    pitch = pitchAt(zoomK);
    if (fk > 0) pitch += (fpitch - pitch) * fk;
    // (the eyes look level: the pivot's drop goes as they come in)
    const d = (PIVOT_DROP + (fdrop - PIVOT_DROP) * fk) * (1 - (eyes?.blend() ?? 0));
    if (d !== drop) dropPivot(camera, W, H, (drop = d));
    // (backed off with the terrain's lift under the pivot, the focus's own framing taking over as it eases in)
    pose(camera, camX + (fx - camX) * fk, fy * fk, camZ, backFor(D0, zoomK, liftAt()(camZ) * (1 - fk), pitch), pitch);
    things.camera(camera.quaternion);
    bendU.uBendZ.value = -camZ;
    haze(fog, camera, camZ);
    eyesView = eyes ? eyes.aim(camera, fog, camZ, camX) : null;
    if (horizonSea) horizonSea.visible = !!eyesView;
    if (eyesView) things.camera(camera.quaternion);
    waterFog(fog, eyesView?.k ?? 0);
    lampFog.near.value = fog.near;
    lampFog.far.value = fog.far;
    // the shadow's box follows the pivot (shadowBox.ts): the map redraws only when it moves on, mid-gesture less
    const box = shadowBox(shadowAim, camZ, camX, zoomK, todLook.sunAt, VIEW_W, kMin(), touch || rushing());
    if (box) {
      sunOn(sun, (shadowAim = box), todLook.sunAt);
      shadowed();
    }
    rev++;
    focal = eyesView ? H / 2 / Math.tan((camera.fov * Math.PI) / 360) : focal0;
    proj.sync(eyesView?.pivot ?? camZ, W, H, focal);
  }
  /** The size the drawing buffer was last given: the ResizeObserver's first call (as the island mounts) is the size
   *  createIsland gave it, and setting a canvas's width reallocates its buffer even to the same value (~70 ms at 4×
   *  CPU before the first frame). */
  let sizedW = 0, sizedH = 0;
  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    if (W !== sizedW || H !== sizedH) renderer.setSize((sizedW = W), (sizedH = H), false);
    camera.aspect = W / H;
    D0 = backAt(camera.aspect);
    dropPivot(camera, W, H, drop);
    focal = focal0 = focalOf(H);
    aim();
    kick();
  }
  const { groundAt, horizon } = proj;

  // ---- the finger ----
  let touch = false, vel = 0, lastT = 0, settling = false;
  /** The finger has moved the camera since it touched (a drag or a pinch, not a tap). */
  let moved = false;
  const rushing = () => (touch ? moved : !focus && (Math.abs(vel) > RUSH_V || Math.abs(velX) > RUSH_V));
  /** The ground's units across a px at the pivot (VIEW_W across the screen at zoom 1). */
  const unitsPerPx = () => VIEW_W / (W * zoomK);
  let rawZ = camZ;
  const clampZ = (z: number) => (z < lim.min ? lim.min - rubber(lim.min - z) : z > lim.max ? lim.max + rubber(z - lim.max) : z);
  /** A lighter pixel ratio while the camera moves (the tent's way), back once it's still; never for a tap. */
  let lightened = false;
  function light(on: boolean) {
    if (on === lightened || opts.dpr <= DPR_MOVING) return;
    lightened = on;
    renderer.setPixelRatio(on ? DPR_MOVING : opts.dpr);
    renderer.setSize(W, H, false);
  }
  /** The sideways room at a zoom (u either side of the middle): none at the default or wider; zoomed in, as far as
   *  keeps the view over the land and SEA_X of sea, growing in over X_RAMP of zoom. */
  function xRoom(k = zoomK): number {
    if (k <= ZOOM.def) return 0;
    const L = ground.land, half = (L.x1 - L.x0) / 2 + SEA_X, view = VIEW_W / (2 * k);
    return Math.max(0, half - view) * Math.min(1, (k - ZOOM.def) / X_RAMP);
  }
  const clampX = (x: number) => {
    const r = xRoom(zoomK);
    const m = midX();
    return Math.max(m - r, Math.min(m + r, x));
  };
  function pan(dy: number, dx = 0) {
    lastInput = now();
    if (focus) return;
    light(true);
    settling = false;
    moved ||= touch;
    rawZ += (dy * unitsPerPx()) / Math.sin(pitch);
    camZ = clampZ(rawZ);
    // sideways only zoomed in (the drag's x moves the view with the finger)
    if (dx) camX = clampX(camX - dx * unitsPerPx());
    aim();
    activity('pan');
  }
  let rawK = zoomK;
  function zoom(f: number, sy = H * (0.5 + PIVOT_DROP), sx = W / 2) {
    lastInput = now();
    if (focus) return;
    light(true);
    settling = false;
    moved ||= touch;
    zoomBack = null;
    const before = groundAt(sx, sy);
    rawK *= f;
    zoomK = stretchZoom(rawK, kMin());
    // (toward the default the sideways room shrinks: x eases to the middle, exactly there at the default)
    camX = clampX(camX);
    aim();
    // the ground under the pinch stays put (its x only as far as the sideways room lets it)
    const after = groundAt(sx, sy);
    if (before && after) {
      camZ += before.z - after.z;
      rawZ = camZ;
      camZ = Math.max(lim.min - 160, Math.min(lim.max + 160, camZ));
      camX = clampX(camX + before.x - after.x);
      aim();
    }
    activity('zoom');
  }
  let velX = 0;
  function fling(vy: number, vx = 0) {
    lastInput = now();
    if (focus) return;
    vel = vy;
    velX = xRoom() > 0 ? vx : 0;
    lastT = now();
    activity('fling');
  }
  /** The spring back to the widest zoom after a pinch released zoomed out past it (eased out over ZOOM_BACK_MS). */
  let zoomBack: { t0: number; k0: number } | null = null;
  /** Back inside the limits (a released rubber band, the zoom past its end), eased. */
  function settle(dt: number): boolean {
    let more = false;
    const lo = kMin(), zt = Math.max(lim.min, Math.min(lim.max, camZ)), kt = Math.max(lo, Math.min(ZOOM.max, zoomK));
    const e = 1 - Math.exp(-dt / 90);
    if (Math.abs(zt - camZ) > 0.05) {
      camZ += (zt - camZ) * e;
      more = true;
    } else camZ = zt;
    // zoomed out past the widest: back to it over ZOOM_BACK_MS, eased out (x is centred all the while)
    if (!zoomBack && zoomK < lo - 0.0005) zoomBack = { t0: now(), k0: zoomK };
    if (zoomBack) {
      const k = Math.min(1, (now() - zoomBack.t0) / ZOOM_BACK_MS);
      zoomK = zoomBack.k0 + (lo - zoomBack.k0) * cubicOut(k);
      if (k >= 1) zoomBack = null;
      else more = true;
    } else if (Math.abs(kt - zoomK) > 0.0005) {
      zoomK += (kt - zoomK) * e;
      more = true;
    } else zoomK = kt;
    camX = clampX(camX);
    rawZ = camZ;
    rawK = zoomK;
    aim();
    return more;
  }

  // ---- a focus: the camera frames one thing, then goes back exactly where it was (the board's; nothing else moves it) ----
  interface Cam {
    z: number;
    k: number;
    fk: number;
    x: number;
    y: number;
    pitch: number;
    drop: number;
  }
  interface Move {
    t0: number;
    ms: number;
    from: Cam;
    to: Cam;
    done: () => void;
    /** Only once it's there (never when the next move cuts it short). */
    arrived?: () => void;
  }
  let focus: { back: { z: number; k: number; x: number } } | null = null, move: Move | null = null;
  /** NH's dolly: a cubic in and out. */
  const camNow = (): Cam => ({ z: camZ, k: zoomK, fk, x: fx, y: fy, pitch: fpitch, drop: fdrop });
  function moveTo(to: Cam, ms: number, arrived?: () => void): Promise<void> {
    move?.done();
    vel = 0;
    settling = false;
    return new Promise((done) => {
      move = { t0: now(), ms: Math.max(1, ms), from: camNow(), to, done, arrived };
      activity('move', ms + 100);
    });
  }
  function stepMove(t: number): boolean {
    if (!move) return false;
    const m = move, k = cubicInOut(Math.min(1, (t - m.t0) / m.ms)), lerp = (a: number, b: number) => a + (b - a) * k;
    camZ = rawZ = lerp(m.from.z, m.to.z);
    zoomK = rawK = lerp(m.from.k, m.to.k);
    fk = lerp(m.from.fk, m.to.fk);
    // (the framed point eases from where the last focus left it; the first one from the island's own view)
    const first = m.from.fk === 0;
    fx = first ? m.to.x : lerp(m.from.x, m.to.x);
    fy = first ? m.to.y : lerp(m.from.y, m.to.y);
    fpitch = first ? m.to.pitch : lerp(m.from.pitch, m.to.pitch);
    fdrop = first ? m.to.drop : lerp(m.from.drop, m.to.drop);
    aim();
    if (k >= 1) {
      move = null;
      m.arrived?.();
      m.done();
      return false;
    }
    return true;
  }
  /** The bulletin board's (docs/board.md): look at a rect face-on, framed in the screen above `bottom`. */
  function frameRect(f: { x: number; z: number; y: number; w: number; h: number; yaw?: number; top?: number; bottom?: number; fill?: number }, ms = 600): Promise<void> {
    if (!focus) focus = { back: { z: camZ, k: zoomK, x: camX } };
    const fill = f.fill ?? 0.9, bottom = Math.max(0, Math.min(H * 0.7, f.bottom ?? 0)), top = Math.max(0, Math.min(H * 0.5, f.top ?? 0));
    const free = Math.max(H * 0.2, H - bottom - top), t = Math.tan(((FOV / 2) * Math.PI) / 180);
    // the distance that fits its height in the free screen (between the HUD and the keyboard) and its width across
    const D = Math.max((f.h * H) / (fill * free * 2 * t), f.w / (fill * 2 * t * camera.aspect));
    // a little from above, as NH's board view; its middle at the free screen's middle
    const pitch = (8 * Math.PI) / 180;
    return moveTo({ z: f.z, k: D0 / D, fk: 1, x: f.x, y: src.feet(f.x, f.z) + f.y, pitch, drop: (top - bottom) / (2 * H) }, ms);
  }
  function focusOn(target: { x: number; z: number; lift?: number }, o: { zoom?: number; pitch?: number; ms?: number } = {}): Promise<void> {
    if (!focus) focus = { back: { z: camZ, k: zoomK, x: camX } };
    const to = { z: target.z, k: o.zoom ?? 2.2, fk: 1, x: target.x, y: src.feet(target.x, target.z) + (target.lift ?? 0), pitch: ((o.pitch ?? 30) * Math.PI) / 180, drop: 0 };
    return moveTo(to, o.ms ?? 600);
  }
  function restore(ms = 600): Promise<void> {
    if (!focus) return Promise.resolve();
    const back = focus.back;
    // (cut short by a focus move, it never arrives: that one frames now, the focus kept for the next restore)
    return moveTo({ ...camNow(), z: back.z, k: back.k, fk: 0 }, ms, () => {
      focus = null;
      camZ = rawZ = back.z;
      zoomK = rawK = back.k;
      camX = back.x;
      fk = 0;
      aim();
    });
  }

  // ---- time of day (look.ts) ----
  function tod(t: Tod, wet = 0, fogCss?: string, spooky = false) {
    todLook = lightFor({ fog, hemi, sun, ground, things, lights, cards }, t, wet, fogCss, spooky);
    aim();
    activity('tod');
  }

  // ---- options ----
  function options(o: Partial<Options>) {
    Object.assign(opts, o);
    if (o.dpr !== undefined) {
      lightened = false;
      renderer.setPixelRatio(opts.dpr);
      resize();
    }
    if (o.shadows !== undefined && renderer.shadowMap.enabled !== opts.shadows) {
      renderer.shadowMap.enabled = opts.shadows;
      sun.castShadow = opts.shadows;
      scene.traverse((n) => {
        const m = (n as Mesh).material as Material | Material[] | undefined;
        for (const x of m ? (Array.isArray(m) ? m : [m]) : []) x.needsUpdate = true;
      });
      shadowed();
    }
    activity('opts');
  }

  // ---- the frames ----
  let frames = 0, sceneCalls = 0, sceneTris = 0, shadowsDrawn = 0, shadowAt = 0, disposed = false, activeUntil = 0, lastFrame = 0, lastInput = now();
  /** The ground's water wanted its ambience in the last frame; the water's test and whether it's in view (as of
   *  the camera's rev `waterRev`). */
  let groundAmb = false, waterAt: ((x: number, z: number) => boolean) | null = null, waterRev = -1, waterOn = true;
  /** Whether any water is on screen: the screen's samples below the horizon on the ground (once a camera's rev). */
  function waterSeen(): boolean {
    if (!waterAt) return true;
    if (waterRev === rev) return waterOn;
    waterRev = rev;
    const top = Math.min(H - 1, horizon() + 2);
    for (let r = 0; r < WATER_ROWS; r++)
      for (let c = 0; c < WATER_COLS; c++) {
        const g = groundAt(((c + 0.5) / WATER_COLS) * W, top + ((r + 0.5) / WATER_ROWS) * (H - top));
        if (g && waterAt(g.x, g.z)) return (waterOn = true);
      }
    return (waterOn = false);
  }
  let wakeTimer: ReturnType<typeof setTimeout> | 0 = 0, wakeDue = Infinity;
  function wake(ms: number) {
    if (!Number.isFinite(ms) || disposed) return;
    const due = now() + Math.max(0, ms);
    if (wakeTimer && due >= wakeDue - 1) return;
    if (wakeTimer) clearTimeout(wakeTimer);
    wakeDue = due;
    wakeTimer = setTimeout(() => {
      wakeTimer = 0;
      wakeDue = Infinity;
      // (a timed redraw: nothing new in the scene for hold to look for)
      kick(false);
    }, Math.max(0, ms));
  }
  // (world3d/pace.ts: The full rate is せってい's frame rate, a finger's too: at 30 a display frame in
  // between is skipped; a kick from outside while nothing moves draws at once; the ambience's next is due at its own
  // rate: its timer lands just before, and a page with no other frames running has its rAF at once, not at a vsync)
  const pace = pacer(frame);
  /** When the shadow map is due to redraw (ms; Infinity: nothing changed since): a caster's change in the next frame,
   *  a slow caster's SLOW_SHADOW_MS after the last redraw; `shadowsNow`, changed from outside a frame (a model in, a
   *  layout's edit, the time of day): at once, at rest too, where the rest wait for REST_SHADOW_MS after the last. */
  let shadowDue = -Infinity, shadowsNow = false;
  /** The shadows changed (a caster moved or came or went; `slow`: a slow caster moved). */
  function shadowed(slow = false) {
    shadowDue = Math.min(shadowDue, slow ? shadowAt + (touch || rushing() ? MOVING_SHADOW_MS : SLOW_SHADOW_MS) : -Infinity);
    if (!inFrame && !slow) shadowsNow = true;
  }
  const shadowBy = (t: number) => (shadowsNow || !resting(t) ? shadowDue : Math.max(shadowDue, shadowAt + REST_SHADOW_MS));
  /** The last frame's: something moved (the full rate), only the ambience did. */
  let busy = false, ambience = false, paused = false, inFrame = false;
  let hook: ((t: number) => Want) | null = null;
  let drawnHook: ((t0: number, t1: number, wait: BootWait, island: boolean) => void) | null = null;
  /** A placed group's resources once it was replaced or removed (a もようがえ's home, bridge or pond: the models'
   *  cache's, maybe in nothing else in the scene by the end): let go of with the scene's at the end, or they keep this
   *  renderer alive. */
  const unplaced: ReturnType<typeof resourcesOf> = new Set();
  function addObj(obj: Object3D): () => void {
    bendTree(obj);
    scene.add(obj);
    kick();
    return () => {
      scene.remove(obj);
      kick();
    };
  }
  // ---- what's new, made ready ahead (hold.ts) ----
  const parallel = !noDraw && renderer.extensions.has('KHR_parallel_shader_compile');
  const hold = createHold({
    renderer, scene, camera, sun, parallel, things,
    shadows: () => opts.shadows,
    kick: () => kick(false),
    whole: () => (shadowed(), (shadowsNow = true)),
    inFrame: () => inFrame
  });
  /** The ground has been on screen (stats `island`). */
  let island = false;
  /** warmFx's wait (hold.ts owns its own timers), cleared by dispose. */
  let fxTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const cpu: number[] = [], gaps: number[] = [], stamps: number[] = [];
  /** What wanted the last frames (the e2e's and perf's: which part keeps the island drawing). */
  const why = new Set<string>();
  let full = 0, tagged = false;
  const fullWhy: Record<string, number> = {}, fxWhy: Record<string, number> = {};
  const counted = (name: string) => void (fullWhy[name] = (fullWhy[name] ?? 0) + 1);
  type ActiveTag = (typeof LOG_ACTIVE_TAGS)[number];
  /** The caller that set the latest activeUntil (perf.rest's `ac1`: which one keeps the island at the full rate with
   *  nothing moving). */
  let activeTag: ActiveTag = 'other';
  const activity = (tag: ActiveTag, ms = 300) => {
    const until = now() + ms;
    if (until >= activeUntil) (activeUntil = until), (activeTag = tag);
    kick(false);
  };
  /** A frame as soon as the display has one (a change from outside: a model in, a tap, the camera). A kick from inside
   *  a frame is that frame's own (what it changed is drawn in it): its parts' wants say whether another follows. At
   *  rest (no finger for REST_MS) with a frame already coming, it waits for that one (a critter's node, a falling
   *  leaf's model in: ~35 kicks a second on the demo, each a frame at once: a wake-up each).
   *  Paused or hidden, none: the frame would draw nothing (an animation frame asked for under a sheet, ~1 a second
   *  from a model in or a critter's tick); pause(false) and the page shown again kick. */
  function kick(changed = true) {
    // (something may be new in the scene: the frame looks for programs to compile first, `linking`)
    if (changed) hold.fresh = true;
    if (inFrame || disposed || paused || document.hidden) return;
    if (pace.queued() && now() - lastInput > REST_MS) return;
    pace.kick();
  }
  const want = (w: Want, name: string) => {
    if (w === true) busy = true, why.add(name);
    else if (w === 'ambient') ambience = true, why.add(`~${name}`);
  };
  /** At rest (REST_MS): no finger for a while (the frame's own wants say whether anything moves). */
  const resting = (t: number) => !touch && t - lastInput > REST_MS && t >= activeUntil;
  /** The mount's task ends with no frame drawn: the first is a display frame later, not in the frame the mount ran
   *  into (back from a room: the mount's ~80 ms and the first frame's ~90 ms at 4x CPU were one 167 ms gap). */
  let mounting = true;
  function frame(vsync = now()) {
    if (disposed || document.hidden || paused) return;
    if (mounting) return void ((mounting = false), pace.kick());
    const t = now();
    const active = touch || t < activeUntil || busy;
    if (!pace.due(vsync, active ? FPS : 0)) return;
    inFrame = true;
    busy = ambience = groundAmb = tagged = false;
    why.clear();
    try {
      draw(t);
    } finally {
      inFrame = false;
    }
    // something moves: the next display frame; only the ambience: at its rate (calmer at rest), the water's only while
    // some of it is in view; else none
    if (busy || touch || now() < activeUntil) {
      full++;
      if (touch) counted('touch');
      else if (!busy) counted(`active:${activeTag}`);
      // (the scene's own names in place of its `scene`)
      for (const w of why) if (w[0] !== '~' && !(tagged && w === 'scene')) counted(w);
      const fxk = why.has('fx') ? effects.busyKind() : null;
      if (fxk) fxWhy[fxk] = (fxWhy[fxk] ?? 0) + 1;
      pace.kick();
    } else {
      if (groundAmb && !ambience && waterSeen()) (ambience = true), why.add('~ground');
      // (what keeps the ambience going, for perf.rest's reasons: its frames are the rest's)
      if (ambience) for (const w of why) if (w[0] === '~') counted(w.slice(1));
      if (ambience && opts.ambient > 0) pace.later(Math.min(opts.ambient, FPS));
      // (a shadow held back, at rest or a slow caster's, with no frame coming to draw it: one of its own)
      if (shadowDue < Infinity && opts.shadows && !pace.queued()) wake(Math.max(0, shadowBy(now()) - now()));
    }
  }
  function draw(t: number) {
    // (the real time since the last frame, up to a quarter second: a slow GPU settles as soon as a fast one)
    const dt = lastFrame ? Math.min(250, t - lastFrame) : 16;
    want(stepMove(t), 'focus');
    if (eyes?.step(t, dt)) (aim(), want(true, 'eyes'));
    // the fling: iOS's deceleration, firmer past an end
    if (!touch && (vel || velX) && !focus) {
      const step = Math.min(50, t - lastT);
      lastT = t;
      rawZ += (vel * step * unitsPerPx()) / Math.sin(pitch);
      const out = rawZ < lim.min || rawZ > lim.max;
      vel *= Math.exp(-step / (out ? DECAY_OUT_MS : DECAY_MS));
      camZ = clampZ(rawZ);
      if (velX) {
        const x = clampX(camX - velX * step * unitsPerPx());
        // (a side's edge stops it: no rubber band sideways)
        velX = x === camX ? 0 : velX * Math.exp(-step / DECAY_MS);
        camX = x;
        if (Math.abs(velX) < STOP_V) velX = 0;
      }
      if (Math.abs(vel) < STOP_V && !velX) vel = 0;
      aim();
      want(true, 'fling');
    }
    if (!touch && !vel && !velX && !focus && !move) {
      if (settling || zoomBack || camZ < lim.min || camZ > lim.max || zoomK < kMin() || zoomK > ZOOM.max) {
        settling = settle(dt);
        want(settling, 'settle');
      }
      if (!busy) light(false);
    }
    // (a wobbling model moves its shadow, a critter's fade brings its own or takes it: the map redraws; a walker's is a
    // blob, a fish's shadow casts none)
    const th = things.frame(t, cull.seen);
    if (th === 'cast' || th === 'ambient-cast') shadowed();
    want(th === 'cast' || (th === 'ambient-cast' ? 'ambient' : th), 'things');
    if (hook) want(hook(t), 'scene');
    // (the scene placed its nodes for this camera: camStill waits for it)
    framedRev = rev;
    want(cards.frame(pitch * LEAN, proj.stretch, src.feet), 'cards');
    want(effects.frame(t, camera), 'fx');
    // (a critter's dart or move on screen, or the tarantula rearing: critters.svelte.ts, pace.ts; by kind for perf.rest)
    want(critters.full.fish > 0, 'crit-fish');
    want(critters.full.bug > 0, 'crit-bug');
    want(critters.full.rear > 0, 'crit-rear');
    want(marks.frame(t, camera, focal, W, H), 'bite');
    if (ground.update) {
      // (its water's ambience: whether it's in view is asked once nothing else wants a frame: frame())
      const g = ground.update(t);
      if (g === 'ambient') groundAmb = true;
      else want(g, 'ground');
    }
    want(lights.frame(t, camX, camZ + 110, bendU.uBendR.value, -camZ), 'lights');
    ground.near?.(eyesView?.inside ? eyesView.z : camZ);
    if (ground.chunks) cullBands(ground.chunks(), camZ, eyesView);
    if (cull.frame(rev)) shadowed();
    // (new programs compiled ahead, what waits on them held back: before the shadow map's turn, which they join once in)
    const held = !noDraw && hold.hold();
    // (the first frame only compiles: all of it is held back, and its draw was another ~20 ms of programs on top in one
    // frame; drawn in the next)
    const compileOnly = held && frames === 0;
    const shadowFrame = opts.shadows && !compileOnly && t >= shadowBy(t);
    if (shadowFrame) {
      renderer.shadowMap.needsUpdate = true;
      shadowDue = Infinity;
      shadowsNow = false;
      shadowAt = t;
      shadowsDrawn++;
    }
    if (!noDraw) {
      if (!compileOnly) renderer.render(scene, camera);
      if (!compileOnly && !shadowFrame) (sceneCalls = renderer.info.render.calls), (sceneTris = renderer.info.render.triangles);
      if (held) {
        // (the GPU's links are polled: a frame again soon, till they're in; and a step at the display frame between)
        wake(16);
        hold.release();
      }
    }
    // (nothing drawn: the counts are none, whatever the layout's ground baked on the GPU as it was built)
    else renderer.info.reset();
    // (a mount's first frame only compiles, and a held-back ground isn't drawn: the canvas still blank)
    if (!island && !compileOnly) island = noDraw || hold.shown(ground.group);
    const t1 = now();
    const wait = held ? 'link' : things.holding() ? 'models' : cards.pending() ? 'cards' : null;
    hold.drawn(island, wait);
    drawnHook?.(t, t1, wait, island);
    cpu.push(t1 - t);
    if (lastFrame) gaps.push(t - lastFrame);
    lastFrame = t;
    stamps.push(t);
    while (stamps.length && stamps[0] < t - 1000) stamps.shift();
    if (cpu.length > 300) cpu.shift();
    if (gaps.length > 300) gaps.shift();
    frames++;
  }
  const onVis = () => {
    lastFrame = 0;
    if (!document.hidden && !paused) kick();
  };
  document.addEventListener('visibilitychange', onVis);
  // a lost context: drawn again once it's back (three uploads the textures and programs again as they're drawn; the
  // ground's bakes came back blank)
  const unwatchGL = watchContext(canvas, 'island', () => {
    ground.restore?.();
    shadowed();
    resize();
  });

  resize();
  tod('day');

  return {
    resize, place, things, cards, tod, pan, zoom, fling, options,
    glows(list) {
      extraGlows = list;
      relight();
      kick();
    },
    touching(on) {
      // (a rush over: the World's next step places every node again, and camStill waits for it)
      if (rushing()) rev++;
      touch = on;
      moved = false;
      lastInput = now();
      if (on) {
        vel = velX = 0;
        zoomBack = null;
        settling = false;
        rawZ = camZ;
        rawK = zoomK;
      } else {
        settling = true;
        if (!vel) light(false);
      }
      activity('touch');
    },
    rushing,
    view: () => ({ camZ, zoom: zoomK, pitch, camX }),
    xRoom,
    zoomRange: () => ({ min: kMin(), def: ZOOM.def, max: ZOOM.max }),
    go(z, k, free, x) {
      if (k) zoomK = rawK = Math.max(kMin(), Math.min(ZOOM.max, k));
      if (free) ends = ends.map((e) => ({ k: e.k, min: Math.min(e.min, z), max: Math.max(e.max, z) }));
      limNow();
      camZ = rawZ = Math.max(lim.min, Math.min(lim.max, z));
      camX = clampX(x ?? camX);
      vel = velX = 0;
      zoomBack = null;
      aim();
      activity('go');
    },
    limits: () => ({ min: lim.min, max: lim.max }),
    alphaBlends: () => alphaBlends(scene),
    strays: (reach) => strays(scene, ground.land, reach),
    focusOn, restore, frame: frameRect,
    setLimits(e) {
      ends = e.map((x) => ({ k: x.k, min: x.min, max: Math.max(x.min, x.max) }));
      limNow();
      lift = null;
      camZ = rawZ = Math.max(lim.min, Math.min(lim.max, camZ));
      // (the ends follow a layout change: the island's middle across too, its land's)
      camX = clampX(camX);
      aim();
      activity('limits');
    },
    lamps: () => lights.lit(),
    fxCount: (tag) => effects.count(tag),
    placeGroup(id, obj, at) {
      const was = cull.groups.get(id);
      if (was) {
        was.off();
        resourcesOf(was.obj, unplaced);
        cull.groups.delete(id);
      }
      if (obj && at) {
        obj.position.set(at.x, at.y ?? src.height(at.x, at.z), -at.z);
        obj.rotation.y = at.yaw ?? 0;
        obj.updateMatrixWorld(true);
        cull.groups.set(id, { obj, off: addObj(obj), ball: new Box3().setFromObject(obj).getBoundingSphere(new Sphere()) });
        cull.dirty();
      }
      shadowed();
      kick();
    },
    add: addObj,
    placedGroups: () => [...cull.groups.keys()],
    // (once nothing has waited for FX_CALM_MS: the island's own first, whole and drawn, then the flourishes', a few a frame)
    warmFx: () => new Promise<void>((done, fail) => {
      const go = () => (disposed ? done() : hold.busy(FX_CALM_MS) ? (fxTimer = setTimeout(go, 100)) : effects.warm((s) => hold.prepare(s)).then(done, fail));
      go();
    }),
    fxWarmed: () => effects.warmed(),
    bite: (slot, at) => marks.set(slot, at),
    biteState: (slot) => marks.state(slot),
    fx(kind, x, z, lift, o) {
      // (an ambient one, tagged: the fall, a sleeper's zzz, an emitter's, plays at the ambient rate; a calm one, a
      // villager's sparkles, hearts and notes, too: activity's 400 ms at 30 drew ~12 full frames for each, review 11/13
      // r2; and one whose parts are all ambient, as a watered flower's or a star fragment's glint, every few seconds
      // each: untagged, it held the full rate 400 ms every time, perf.rest's `active` at rest since 2026-11-20)
      if (effects.spawn(kind, x, z, lift, o)) activity('fx', 400);
      else kick();
    },
    renderer: () => renderer,
    progStats: hold.progStats,
    at: proj.at, outline: proj.outline, groundAt, horizon: () => (eyesView ? horizon() + (eyesView.horizon - horizon()) * eyesView.k : horizon()),
    depthAt,
    surfaceAt,
    setEyes(h) {
      eyes = h;
      if (!h) eyesView = null;
      if (h && !horizonSea) scene.add((horizonSea = makeHorizonSea()));
      aim();
      kick();
    },
    rev: () => rev,
    kick: (added = true) => kick(added),
    camStill: () => !touch && !vel && !velX && !zoomBack && !settling && !move && (framedRev === rev || paused || document.hidden),
    isPaused: () => paused,
    pause(on) {
      if (on === paused) return;
      paused = on;
      lastFrame = 0;
      if (on) pace.stop();
      else kick();
    },
    idle: () => !busy && !touch && !vel && !velX && !zoomBack && !settling && now() > activeUntil,
    wake,
    water(at) {
      waterAt = at;
      waterRev = -1;
      kick();
    },
    onFrame(fn) {
      hook = fn;
      kick();
    },
    tag(name) {
      if (inFrame) why.add(name), (tagged = true);
    },
    onDrawn(fn) {
      drawnHook = fn;
    },
    ready: (obj) => hold.ready(obj),
    stats: () => {
      const l = lights.stats();
      return {
        fps: stamps.length, cpu: [pctl(cpu, 0.5), pctl(cpu, 0.95)], gap: [pctl(gaps, 0.5), pctl(gaps, 0.95)],
        calls: renderer.info.render.calls, tris: renderer.info.render.triangles, sceneCalls, sceneTris, textures: renderer.info.memory.textures,
        geometries: renderer.info.memory.geometries, programs: renderer.info.programs?.length ?? 0, shadows: shadowsDrawn, compiles: hold.compiles(), linking: hold.size(), dpr: renderer.getPixelRatio(), frames, at: lastFrame, input: lastInput,
        loading: things.pending() + cards.pending(), camZ, zoom: zoomK, points: l.points, lamps: l.lamps, fx: effects.count(),
        fxShown: effects.shown(), why: [...why], full, fullWhy: { ...fullWhy }, fxWhy: { ...fxWhy }, paused, drawn: !noDraw, island
      };
    },
    dispose() {
      disposed = true;
      pickRT?.dispose();
      pickMat?.dispose();
      hold.dispose();
      pace.stop();
      if (wakeTimer) clearTimeout(wakeTimer);
      clearTimeout(fxTimer);
      document.removeEventListener('visibilitychange', onVis);
      unwatchGL();
      // every geometry, material and texture still in the scene (and once placed) let go of on this renderer: three's
      // listeners on each keep it, and one shared with the next island (a cached home's, bridge's or villager's model)
      // kept this whole renderer and its context alive, one more a room's round trip (~1 MB of heap each in Chromium)
      releaseAll([scene], unplaced);
      things.dispose();
      cards.dispose();
      effects.dispose();
      marks.dispose();
      lights.dispose();
      ground.dispose?.();
      for (const v of Object.values(sun.shadow)) if (v instanceof Texture) v.dispose();
      sun.shadow.map?.dispose();
      endRenderer(renderer);
    }
  };
}
