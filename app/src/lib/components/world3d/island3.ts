// The 3D island's shapes (engine.ts createIsland's): what it stands on (the ground), its options, its stats and its
// interface (Island3D drives it, the World projects through it). Types only.
import type { Color, Fog, Mesh, Object3D, PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import type { Things } from './things.ts';
import type { ZoomEnds } from './islandCam.ts';
import type { Cards } from './cards.ts';
import type { FxKind, FxOpts } from './effects.ts';
import type { MarkState } from './biteMark.ts';
import type { LampSpot } from './lights.ts';
import type { Inst } from './objects.ts';
import type { BootWait } from './boot.ts';

export type Tod = 'day' | 'dusk' | 'night';

/** A world point on screen (engine at(); camera.svelte.ts Proj3's). */
export interface At { sx: number; sy: number; k: number; up: number; ground: number; depth: number; visible: boolean }

/** @public */
export interface Land {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  r: number;
}
/** @public The ground the island stands on (the layout's: terrain.ts buildGround): its own meshes (the land, the cliffs
 *  and all its water), added once and bent here. */
export interface BuiltGround {
  group: Object3D;
  heightAt(x: number, z: number): number;
  /** Where a walker's feet are (a bridge's deck); the ground's height if absent. */
  feet?(x: number, z: number): number;
  land: Land;
  /** Its bands (a row of chunks across the island), culled with the camera. */
  chunks?(): readonly { z0: number; z1: number; meshes: Mesh[] }[];
  /** A frame's camera (each draw, not each pose: Island3D's fitEnds solves through a hundred): the bands in its reach
   *  given targets and every bake due done (terrain.ts near), before the culling. */
  near?(camZ: number): void;
  /** Called in each frame (its water's time, a paint stroke's rebuild): true while it moves (frames at the full rate),
   *  'ambient' while only its ambience does (its water: the ambient rate), false when still. */
  update?(t: number): Want;
  /** A lost context back: what it baked on the GPU baked again. */
  restore?(): void;
  /** The light now (the time of day's, the weather's): the hemisphere's sky and the sun's colour × intensity, the sun's
   *  height (terrain.ts: the deep seabed's flat colour). */
  light?(sky: Color, sun: Color, up: number): void;
  dispose?(): void;
}
/** What a frame's part wants next: true something moves (the full rate), 'ambient' only its ambience (the ambient rate),
 *  false nothing. */
export type Want = boolean | 'ambient';

export interface Options {
  dpr: number;
  shadows: boolean;
  /** Frames a second while only the ambience moves (the water, the fall, a flicker): 0 none (it holds still). */
  ambient: number;
  /** The models' textures from their KTX2 (ktx2.ts; default on): off, their WebPs (`?ktx2=0`, an A/B). */
  ktx2?: boolean;
}
interface Stats {
  fps: number;
  /** CPU per frame (ms: the World's step, three's work and the GL calls) and the interval between frames drawn. */
  cpu: [number, number];
  gap: [number, number];
  /** The last frame's draw calls and triangles (with the shadow map's, when it redrew), and the last frame's without a
   *  shadow redraw (the scene alone: perf.rest). */
  calls: number;
  tris: number;
  sceneCalls: number;
  sceneTris: number;
  textures: number;
  geometries: number;
  /** The GPU programs compiled (three's). */
  programs: number;
  /** The shadow map's redraws so far. */
  shadows: number;
  /** The scene's compiles ahead (programs: hold), and materials linking now. */
  compiles: number;
  linking: number;
  dpr: number;
  frames: number;
  /** The last frame's time (performance.now's clock: what the scene moved to; a sampler's own may be a tick off). */
  at: number;
  /** The last finger's (or wheel's) time on the camera. */
  input: number;
  loading: number;
  camZ: number;
  zoom: number;
  points: number;
  lamps: number;
  /** The flourishes playing (effects.ts). */
  fx: number;
  /** How many flourishes' parts (not the ambience's) have come on so far (a short one may be over when it's read). */
  fxShown: number;
  /** What wanted the last frame (`~`: its ambience only), and whether the island is paused. */
  why: string[];
  /** The frames drawn at the full rate so far (another asked for at once), and what asked for them, each name's count
   *  (`touch` a finger, `active` a change's while; perf.rest's top three). */
  full: number;
  fullWhy: Readonly<Record<string, number>>;
  /** Of those `fx` asked for, the flourish's kind that did, each's count (perf.rest's `fx1`). */
  fxWhy: Readonly<Record<string, number>>;
  paused: boolean;
  /** False in the e2e's logic mode (testMode.ts drawOff): the frames run, nothing is drawn. */
  drawn: boolean;
  /** The ground has been on screen (a frame drew it, not held back by the warm-up; the logic mode's first frame). */
  island: boolean;
}

export interface Island3 {
  resize(): void;
  /** What stands on the island (a full list: only what changed rebuilds). */
  place(list: readonly Inst[]): Promise<void>;
  things: Things;
  cards: Cards;
  /** Extra lights beside the models' (a decoration's lamp, a Halloween lantern). */
  glows(list: readonly LampSpot[]): void;
  /** The time of day, and a wet day's darkening (0 … 1) and its colour; `spooky`: Halloween night's purple and
   *  orange grade. */
  tod(t: Tod, wet?: number, fog?: string, spooky?: boolean): void;
  // ---- the finger ----
  /** Scroll by a drag of `dy` client px (down: toward まえ). */
  pan(dy: number, dx?: number): void;
  /** Zoom by a factor, about a screen point (the pinch's middle: the ground there stays put). */
  zoom(f: number, sy?: number, sx?: number): void;
  /** A release's fling (px/ms). */
  fling(vy: number, vx?: number): void;
  touching(on: boolean): void;
  /** The camera moving fast under a gesture: a finger's drag or pinch, or a fling faster than RUSH_V. The DOM's tap
   *  areas may lag it meanwhile (the World places only what shows), and a touch landing on a fast fling only stops it. */
  rushing(): boolean;
  /** The camera (the e2e, the way back from the tent). */
  view(): { camZ: number; zoom: number; pitch: number; camX: number };
  /** `free`: past the ends if need be (the e2e's camera, at world.ts's old stops: the ends widen to take it); `x` the
   *  camera's x (clamped: centred at the default zoom). */
  go(camZ: number, zoom?: number, free?: boolean, x?: number): void;
  /** How far the camera's x may be from the middle at this zoom (u): 0 at the default or wider. */
  xRoom(zoom?: number): number;
  /** The zoom's range (the widest: the land's width; the default; fully in). */
  zoomRange(): { min: number; def: number; max: number };
  /** The ends at the zoom now. */
  limits(): { min: number; max: number };
  /** The test hook's (docs/ops/testing.md): what's drawn now with a NaN in its bounds, or reaching far off the island
   *  (`reach` u past the ground's plan): a stray vertex (a quantized mesh baked wrong) draws a line across the screen. */
  strays(reach?: number): { name: string; box: number[] }[];
  /** The test hook's: drawn materials whose blending writes the canvas's alpha with light (three's additive, subtractive,
   *  multiply): over the transparent sky they draw a box (bend.ts glow()). */
  alphaBlends(): string[];
  /** Frame one thing (the bulletin board: the user's one exception to "nothing but the finger moves the camera"): the
   *  camera eases to it over `ms` (600), centred on it, `zoom` (2.2) and `pitch` (degrees, 30) its own; the finger does
   *  nothing until restore(), which eases back to exactly where the camera was. */
  focusOn(target: { x: number; z: number; lift?: number }, o?: { zoom?: number; pitch?: number; ms?: number }): Promise<void>;
  /** The bulletin board's focus (docs/board.md): a rect (its middle x, z on the ground, y up, w × h u) framed face-on
   *  in the screen above `bottom` px, filling `fill` of it; called again while focused it re-frames from where it is. */
  frame(f: { x: number; z: number; y: number; w: number; h: number; yaw?: number; top?: number; bottom?: number; fill?: number }, ms?: number): Promise<void>;
  restore(ms?: number): Promise<void>;
  /** A flourish in the world (effects.ts): a tap's dust, a splash, sparkles, a 「！」. */
  fx(kind: FxKind, x: number, z: number, lift?: number, o?: FxOpts): void;
  /** The bite's 「！」 over a villager's head (biteMark.ts: `at` its anchor, three's space, set each frame it's held;
   *  null pops it out), and as last drawn (the e2e's). */
  bite(slot: string, at: Vector3 | null): void;
  biteState(slot: string): MarkState | null;
  /** A built model of the scene's own stood on the island (a home, a bridge, stairs: world3d/home.ts, structure.ts),
   *  its origin on the ground at (x, z) (or at `y`), turned by `yaw`, bent with the island, casting shadows; again
   *  with the same id replaces it, null takes it away. */
  placeGroup(id: string, obj: Object3D | null, at?: { x: number; z: number; yaw?: number; y?: number }): void;
  /** The ids of the groups placed (the e2e's). */
  placedGroups(): string[];
  /** Something of the scene's own in the world (a fishing line), bent with the island; its removal returned. */
  add(obj: Object3D): () => void;
  /** Every flourish's model loaded and on the GPU ahead of its first use (effects.ts warm): once, after the island loads. */
  warmFx(): Promise<void>;
  fxWarmed(): boolean;
  /** How many flourishes play (with this ambient tag). */
  fxCount(tag?: string): number;
  /** The ids of the lamps lit now (the e2e's: a model's id, a stand-in's `s:` prefixed). */
  lamps(): string[];
  /** Its renderer (a still through it, into a render target: the players' portraits, person3d). */
  renderer(): WebGLRenderer;
  /** The launch's programs linked ahead (progCache.ts): how many were made, how many of them a material took by the
   *  island whole, and when the launch's programs were last all linked (performance.now(); 0: never one waiting). */
  progStats(): { progPre: number; progHit: number; linkedAt: number };
  /** The camera's ends for this screen at a few zooms, read between (the scene fits them: islandCam.ts fitZoomEnds). */
  setLimits(ends: readonly ZoomEnds[]): void;
  // ---- the projection (the World's Proj3; px from the canvas's top-left) ----
  /** (`out`: written into and returned, no object a call: the camera's hot path) */
  at(x: number, z: number, lift: number, out?: At): At;
  /** An instance's silhouette on screen (its outline's points, bent, as px from the canvas's top-left; null: no such
   *  model built, or some of it behind the camera). One array reused: valid till the next call. */
  outline(id: string): readonly (readonly [number, number])[] | null;
  groundAt(sx: number, sy: number): { x: number; z: number } | null;
  /** The view depth (u) of what's drawn at canvas px (sx, sy): Infinity where nothing is (the sky), null where it can't
   *  tell (nothing drawn). One pixel of the scene's depth, rendered on a tap (the first person's pick). */
  depthAt(sx: number, sy: number): number | null;
  /** The world point (x, z) drawn at canvas px (sx, sy) by its depth; 'sky' where nothing is, null where it can't tell. */
  surfaceAt(sx: number, sy: number): { x: number; z: number } | 'sky' | null;
  horizon(): number;
  /** The island's first person (islandEyes.ts, a lazy chunk; null: none): it takes the camera toward my eyes. */
  setEyes(h: EyesHook | null): void;
  rev(): number;
  /** A frame. `added` false: nothing new in the scene, only moved (the World's kicks: what it changes reaches the scene
   *  through the things, the cards and the flourishes, which say when they add), so the frame looks for no new
   *  material in all of it (hold). */
  kick(added?: boolean): void;
  /** Nothing moving (the ambience may still run at its rate). */
  idle(): boolean;
  /** One frame `ms` from now (a still villager's next blink): the soonest asked for wins; nothing else is drawn for it. */
  wake(ms: number): void;
  /** Where the island's water is (the sea, a river, a pond: true at a world x, z): its ambience (the ground's water
   *  moving) is drawn only while some of it is on screen. Again when the water changes (a layout's edit). */
  water(at: ((x: number, z: number) => boolean) | null): void;
  /** No frames at all while paused (a sheet over the island); a frame at once when it ends. */
  pause(on: boolean): void;
  /** Paused (pause()). */
  isPaused(): boolean;
  /** The camera at rest: no finger, fling, spring back, settle or focus move under way (whatever else moves), and its
   *  last move framed (the DOM's tap areas placed for it: a tap now lands on what the picture shows). */
  camStill(): boolean;
  /** Called in every frame before it draws: true wants another at the full rate (something moves), 'ambient' at the
   *  ambient rate. */
  onFrame(fn: ((t: number) => Want) | null): void;
  /** In onFrame's hook: what of the scene wanted the full rate (perf.rest's names: contract/log.ts LOG_FULL_WHY). */
  tag(name: string): void;
  /** After each frame drawn: its start and end (ms) and what held some of it back (programs linking, models or cards
   *  loading), null: it was whole (the launch's clock, boot.ts); `island`: the ground has been on screen (stats). */
  onDrawn(fn: ((t0: number, t1: number, wait: BootWait, island: boolean) => void) | null): void;
  /** Whether `obj` is drawn as it is (none of its materials new or held back by the warm-up: hold), or waits. */
  ready(obj: Object3D): boolean;
  options(o: Partial<Options>): void;
  stats(): Stats;
  dispose(): void;
}

/** What the island's first person (islandEyes.ts) does in the engine's camera step: `blend` 0 (the island's camera) …
 *  1 (at the eyes); `aim` takes the posed camera toward the eyes and sets the bend and the fog, returning what follows
 *  the eyes this frame (null: at the island's camera); `step` eases it (true: a frame wanted, the camera aimed again). */
export interface EyesHook {
  blend(): number;
  aim(camera: PerspectiveCamera, fog: Fog, camZ: number, camX: number): EyesView | null;
  step(t: number, dt: number): boolean;
}
/** The frame's first-person view: its blend `k` (eased), the bend's pivot (world z), where the ground's bands are baked
 *  and kept (world z, ± far u: alone once `inside`, else besides the island's), the sky's horizon at the eyes (px from
 *  the top: the island's eased to it by k). */
export interface EyesView { k: number; pivot: number; z: number; far: number; inside: boolean; horizon: number }
/** The first person's view for the sky (Island3D oneyes): the blend (0 the island's camera, 1 the eyes), where the head
 *  looks (a villager's yaw: forward (sin, cos) in three's x, z, so π faces the world's +z, into the island; pitch up +;
 *  radians), the lens as drawn (vertical, degrees), the horizon (px down the scene, onhorizon's) and the canvas' full
 *  size (CSS px: the camera's view). */
export interface EyesSky { mix: number; yaw: number; pitch: number; fovY: number; horizonPx: number; w: number; h: number }
