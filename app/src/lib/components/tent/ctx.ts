// What the tent engine's modules share (engine.ts wires them round one of these): the renderer, the scene and its
// camera, the room's shape (its size, floor and walls), what stands in it (the pieces, the villagers), where the
// camera looks from, the light, and the frame's flags. Plain fields, read and set by the modules (each a function of
// it: lighting.ts, roomShell.ts, pieces.ts, editing.ts, effects.ts, walkers.ts, camera.ts, picking.ts, loop.ts).
import type { Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Bounds } from './grid.ts';
import type { Lid } from './lid.ts';
import type { Act } from './toggles.ts';
import type { PieceFx, Reaction } from './pieceFx.ts';
import type { Once } from '../villager3d/poses-stand.ts';
import type { Villager3D } from '../villager3d/villager3d.ts';
import type { Insets, Walk } from '../rooms/view.ts';
import type { FirstPerson } from '../rooms/firstPerson.ts';
import { VILLAGER_H } from '../rooms/view.ts';
import type { Actor, Placed, Pose, Shell, Who } from './types.ts';
import type { RoomLook } from '../rooms/roomCore.ts';

export { WALL_H } from './grid.ts';
/** A card's eyes (a render has no bones), and a piece taller than this stands in the eye's way. */
export const EYE_H = VILLAGER_H * 0.7;
export const now = () => performance.now();

export interface Wall {
  g: Group;
  /** Its outward normal (x, z): cut away when the camera is out on that side. */
  n: [number, number];
}

/** A piece in the room as drawn. */
export interface Live {
  spot: Placed;
  root: Group;
  body: Object3D | null;
  pop: number;
  bump: number;
  on: boolean | null;
  lit: MeshLambertMaterial[];
  /** A lamp's glow (0 off … 1 on), faded to its switch (-1: not yet shown, set at once). */
  glow: number;
  /** Its lid's hinge (lid.ts) and its motion. */
  lid: { pivot: Object3D; run: Lid } | null;
  /** A switched piece's drawing (pieceFx.ts), its one-off move, and whether its body was moved last frame. */
  fx: PieceFx | null;
  re: Reaction | null;
  moved: boolean;
}

/** A look with a render: the tent's walkers draw nobody without one (the card is the tap area). */
export type CardLook = RoomLook & { card: NonNullable<RoomLook['card']> };
/** A villager in the room: its render's card (or its 3D model), where it is and what it does. */
export interface Walker {
  look: CardLook;
  card: Mesh;
  mat: MeshBasicMaterial;
  shadow: Mesh;
  pos: [number, number];
  /** -1 left, 1 right. */
  face: number;
  path: Walk | null;
  hop: number;
  /** Sitting or lying (a walk stands it up). */
  pose: Pose | null;
  /** The render's alpha, small (a tap hits the villager, not the clear around it). */
  alpha: { w: number; h: number; a: Uint8ClampedArray } | null;
  /** Its 3D model once loaded (the card then only its tap area, undrawn), where it was last frame, its heading. */
  v3: Villager3D | null;
  was: [number, number];
  yaw: number;
  /** Posed in the last frame (one more pose once it stops: settled). */
  posing: boolean;
  /** Where it last went or turned to (a yaw: its forward (sin, cos)): the first person's view starts looking there. */
  heading: number;
  /** Getting up then (now's clock: a lid opens over it first), still lying till then; 0 not held. */
  upAt: number;
  /** Playing an instrument (toggles.ts PLAY_MS): its pose held on the model (playPose.ts) till then. */
  play?: { fam: Act; t0: number; ms: number; id: string } | null;
  /** The last play begun, kept past its own end till a walk or the next play (a look in the mirror over by itself, or
   *  put down first: TentRoom's すがた reads it, whenever its timer comes). */
  played?: Act | null;
  /** Facing its `heading` till then (face's holdMs: a look into a wardrobe), not the camera. */
  lookTill?: number;
  /** A one-off at a piece stood at (poses-stand.ts ACTS), its pose held on the model till its end. */
  act?: { a: Once; id: string; t0: number } | null;
}

export interface Ctx {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  /** The e2e's logic mode (testMode.ts): every frame runs, nothing is drawn. */
  readonly noDraw: boolean;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** A building's inside drawn in the room's place (the shop), or null: the tent's own room. */
  readonly sh: Shell | null;
  /** A piece's model (the room's use of `furniture`: models.ts). */
  readonly model: (code: string) => Promise<GLTF | null>;
  /** A frame wanted (loop.ts: at the next display frame, at most FPS a second). */
  readonly invalidate: () => void;
  disposed: boolean;
  /** The shadow map to draw again at the next frame (a piece came, went or moved; a wall cut away). */
  shadowsDirty: boolean;
  /** The room's size, its floor's rect in model units (x0, x1, z0, z1), its width and depth (model units). */
  bounds: Bounds;
  floorRect: readonly [number, number, number, number];
  Lx: number;
  Lz: number;
  /** The walls' height (a building's own: its model's). */
  readonly wallH: number;
  /** Back, left, right, front (roomShell.ts). */
  readonly walls: Wall[];
  readonly live: Map<string, Live>;
  readonly villagers: Map<Actor, Walker>;
  /** What the camera turns round (the floor's middle, or a followed villager's way). */
  readonly target: Vector3;
  /** The camera's heading as it is now (the view's az, or the eyes' in the first person) and how far the cards lean
   *  back toward it (none at the eyes): what turns to face the camera turns by these. */
  az: number;
  lean: number;
  /** 0 day … 1 night; NH's room light switch. */
  nightN: number;
  roomOn: boolean;
  /** The first-person view (rooms/firstPerson.ts) and whose eyes it's at. */
  readonly fp: FirstPerson;
  fpWho: Who | null;
  insets: Insets;
  /** The camera moved since the last frame (the 3D villagers are posed while it does). `lookCam`: their heads turned
   *  to it (rooms/lookAt.ts; never at the eyes). */
  cameraMoving: boolean;
  lookCam: boolean;
  /** Who's hidden in a toilet stall (its door shut behind them: tent/uses.ts). */
  readonly stalled: Set<string>;
}

export const midX = (c: Ctx) => (c.floorRect[0] + c.floorRect[1]) / 2;
export const midZ = (c: Ctx) => (c.floorRect[2] + c.floorRect[3]) / 2;
