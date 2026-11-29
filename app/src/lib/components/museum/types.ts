// The museum engine's shapes (engine.ts createMuseum): who's drawn, what a tap hits, an exhibit (aquarium.ts, garden.ts,
// fossilWing.ts, gallery.ts, curator.ts, crowd3d.ts…), the kit each is built with, and the engine's own face (the
// screen's: MuseumRoom.svelte), and what its parts share (Ctx). Types only.
import type { Group, Mesh, MeshLambertMaterial, Object3D, PerspectiveCamera, Scene, Sphere, Texture, WebGLRenderer } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Person3 } from '../person3d/person3d.ts';
import type { Anchor } from '../villager3d/seats3d.ts';
import type { RoomEngine } from '../rooms/roomCore.ts';
import type { FirstPerson } from '../rooms/firstPerson.ts';
import type { Nav, Pt, Rect, RoomId, Wing } from './plan.ts';
import type { Look as Light } from './look.ts';
import type { CARD, Card, Pool } from './bake.ts';
import type { CamTune } from './camera.ts';
import type { Px } from './hud.ts';

export type Who = 'A' | 'B' | 'G';
/** Who draws a person: its model, and for a villager with none (villagers.json none) its render, drawn as a card. */
export type Look = Person3 & { card?: { url: string; aspect: number } };
export type Hit = { kind: 'villager'; who: Who } | { kind: 'visitor'; id: string } | { kind: 'creature'; id: string } | { kind: 'seat'; id: string } | { kind: 'door' } | { kind: 'floor'; x: number; z: number };

/** One room's exhibits (aquarium.ts, garden.ts): its group, what stands on the floor (the walk keeps off it), its frame
 *  (t ms; `seen`: whether a sphere is in the camera's view: what isn't rests), whether something on screen moved (the
 *  ambient rate), the creature nearest client px (its id, its distance in px). */
export interface Exhibit {
  group: Group;
  /** The room it's drawn in (the engine draws a room's own only). */
  room: RoomId;
  blocks: readonly Rect[];
  /** Its light pools on the room's floor (bake.ts: baked into the floor's lightMap with the room's). */
  pools?: readonly Pool[];
  /** What one sits on (the aquarium's benches: seats.ts): its id, its box on the floor (`h` tall). The walk keeps off
   *  it; a tap on it is the seat's; a seated villager's eye may be over it. */
  seats?: readonly (Rect & { id: string; h: number })[];
  /** Its picks are people (the visitors: crowd3d.ts), not creatures: a tap's after the players', before the creatures. */
  people?: boolean;
  /** Framed after every other exhibit (it reads their places this frame: the NEW tags). */
  late?: boolean;
  /** What stands up in its room and may hide my villager (the gallery's panels, their paintings with them): `rect` its
   *  floor, `h` its height, `objs` what fades. Faded out while it hides my villager, as the cutaway fades a wall. */
  screens?: readonly Screen[];
  frame(t: number, dt: number, seen: (s: Sphere) => boolean): boolean;
  /** How long (ms) from t till a still face of its next changes (a blink: villager3d nextBlink), Infinity none: the
   *  hall at rest draws a frame only then. */
  nextBlink?(t: number): number;
  pick(project: (x: number, y: number, z: number) => [number, number] | null, cx: number, cy: number): { id: string; d: number } | null;
  /** A creature's world point (the card and the e2e), or null. */
  where(id: string): [number, number, number] | null;
  /** The species on show (ids). */
  shown(): string[];
  night(n: number): void;
  /** Its fading materials dithered (alphaHash) or solid again: the warm-up compiles their fading program up front, so a
   *  fade (the hour's fish) never compiles one mid-frame. Only those not fading now. */
  dither?(on: boolean): void;
  dispose(): void;
}
export interface Screen {
  rect: Rect;
  h: number;
  objs: readonly Object3D[];
  /** Its foot, shown while it's faded (a cut wall's kick plate): where it stands still reads. */
  foot?: Object3D;
}
/** What an exhibit is built with: the textures and models the museum loads, its lights' warmth. */
export interface Kit {
  tex(name: string, repeat?: [number, number]): Texture;
  /** One of the museum's models (models.json; a pack's member: its node, the pack fetched whole once). */
  model(name: string): Promise<GLTF | null>;
  /** A prop placed by its own bounds (models.json): its middle over (x, z), its foot on the floor, turned, scaled;
   *  `origin`: by NH's own origin instead (a fossil's piece, an artwork: where NH's furniture stands). */
  prop(name: string, x: number, z: number, o?: { yaw?: number; s?: number; y?: number; parent?: Object3D; origin?: boolean }): Group;
  /** A catch's model (static/room/world3d/critters/<kind>/<id>.glb). */
  critter(kind: 'fish' | 'bugs' | 'sea', id: string): Promise<GLTF | null>;
  /** One of the island's models (static/room/world3d/<name>.glb: an oak, a palm, a clump of NH's flowers), and its bounds. */
  island(name: string): Promise<GLTF | null>;
  islandBounds(name: string): { min: number[]; max: number[] } | null;
  /** `layer`: a decal's on the floor (decal): a layer over what lies under it. */
  lambert(o: { color?: number; map?: Texture | null; transparent?: boolean; opacity?: number; layer?: number }): MeshLambertMaterial;
  /** Wash, halo or glow-lip cards (bake.ts cardsMesh: one mesh, one draw; `cards(k)` its strength, the look's). Its
   *  material the caller's to dispose with the mesh's geometry. */
  cards(kind: keyof typeof CARD, cards: readonly Card[]): { mesh: Mesh; cards(k: number): void };
  invalidate(): void;
  /** A model added outside the loads above (a visitor's): its programs compiled ahead (the warm-up). */
  warm(): void;
  noDraw: boolean;
}

export interface Museum extends RoomEngine {
  villager(who: Who, look: Look | null): void;
  /** Whether `who` is drawn as its card (a villager with no model: its render, standing), its picture in. */
  card(who: Who): boolean;
  put(who: Who, p: Pt, yaw?: number): void;
  /** A villager sits on a seat (its anchor: villager3d sitAt; it stands at the anchor's step, `from`, where it gets up
   *  and walks off from), or gets up there (null). A walk or a put gets it up too. */
  sit(who: Who, a: Anchor | null): void;
  /** Its seat (sitting down or seated), or null. */
  seated(who: Who): Anchor | null;
  /** Whose villager the camera follows (mine). */
  follow(who: Who): void;
  /** The first-person view (docs/design.md "First person"): the camera at the followed villager's eyes (on), a short
   *  glide there (`snap`: at once); its body hidden from it, the walls all standing, the ceilings on. Local only. */
  firstPerson(on: boolean, snap?: boolean): void;
  /** The wings' exhibits (each built once its data is in: MuseumRoom), and one taken down (rebuilt with new finds). */
  exhibit(e: Exhibit): void;
  drop(e: Exhibit): void;
  exhibits(): readonly Exhibit[];
  hit(cx: number, cy: number): Hit | null;
  /** The walk grid (the floors less what stands on them). */
  nav(): Nav;
  /** Which walls the cutaway takes away (WALLS' order: 1 cut, 0 standing; the e2e). */
  walls(): string;
  /** The room's screens (the gallery's panels) faded out: 1 out, 0 standing, in their exhibits' order (the e2e). */
  screensCut(): string;
  /** The room drawn (only it: the one my villager is in). */
  room(): RoomId;
  /** Told when a doorway's dip starts (its colour) and ends (null): the screen fades to it and back; the room changes
   *  inside it. */
  onDip(fn: ((color: string | null) => void) | null): void;
  /** The wings with a find of the last day: the hall's plaques to them get a gold dot. */
  newWings(ws: ReadonlySet<Wing>): void;
  /** The hall's plaques with a dot (their wings: the e2e's). */
  dotted(): Wing[];
  /** The room drawn's doorways on the screen (client px): the room beyond, its floor line, its plaques' corners; its
   *  floor's middle and the way into this room (model units). The e2e's and the greeting's (kept off the plaques). */
  doorways(): { to: RoomId; line: [Px, Px]; plaques: Px[][]; at: Pt; inward: Pt }[];
  /** The room's look retuned (look.ts), or its camera (camera.ts: viewW for this room, the wings' all at once; pitch
   *  in degrees for every room): the dev hook's, the Simulator's tuning. */
  tune(over: Partial<Light> & CamTune): void;
  kit: Kit;
  stats(): { frames: number; draws: number; calls: number; tris: number; dpr: number; cost: number[]; queued: boolean; ambient: number; loading: number; warming: boolean; mem: [number, number, number] };
}

/** What the engine's parts (kit.ts, lighting.ts, shell.ts, walls.ts, bakeFloors.ts, walkers.ts, cutaway.ts, taps.ts,
 *  warm.ts) share, made once by createMuseum: its scene, camera and renderer, the first person, what's disposed with
 *  it, the exhibits up (the engine's list, read as it is), a frame asked for, a warm-up asked for, whether it's still
 *  up, the room drawn, whose villager the camera follows. */
export interface Ctx {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  fp: FirstPerson;
  noDraw: boolean;
  disposables: { dispose(): void }[];
  exhibits: readonly Exhibit[];
  invalidate(): void;
  warmSoon(): void;
  alive(): boolean;
  room(): RoomId;
  followed(): Who;
}
