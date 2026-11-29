// The tent engine's public shapes (engine.ts createTent; its screens: TentRoom.svelte, TentEdit.svelte, the shop's
// ShopRoom.svelte, rooms/roomLife.ts): what the room is asked to draw, and what it answers.
import type { Bounds, Facing, Pt, Spot } from './grid.ts';
import type { Person3 } from '../person3d/person3d.ts';
import type { Anchor } from '../villager3d/seats3d.ts';
import type { Act, Spark } from './toggles.ts';
import type { Move } from './pieceFx.ts';
import type { Once } from '../villager3d/poses-stand.ts';
import type { Uses } from './uses.ts';
import type { gazeOf } from '../rooms/lookAt.ts';
import type { RoomEngine } from '../rooms/roomCore.ts';
import type { furniture } from './models.ts';

/** Whose villager (the guest's too: docs/design.md "The guest"). */
export type Who = 'A' | 'B' | 'G';
/** Who stands in the room: a person's villager, or one of the place's own characters (`n:<id>`: the shop's twins). */
export type Actor = Who | `n:${string}`;
/**
 * A building's own inside drawn in the room's place (the shop: shop/plan.ts): NH's model of it, its parts by side so
 * the cutaway takes the walls between the camera and the room (`side`: which wall a triangle's middle belongs to, or
 * null: the floor and what stands on it), the floor's rect (where the camera frames and the eye keeps to), its walls'
 * height, and its door in the front wall (the doormat inside it; the first person's closed door in it).
 */
export interface Shell {
  url: string;
  rect: [x0: number, x1: number, z0: number, z1: number];
  h: number;
  /** The front wall's plane (z) and the door's middle (x) and width in it. */
  front: number;
  door: [x: number, w: number];
  /** A wall's side (0 back, 1 left, 2 right) for a point of the model over the floor, or null. */
  side(x: number, y: number, z: number): 0 | 1 | 2 | null;
  /** Too wide for a phone held upright at the whole room's framing: the default view this near (× the whole room's
   *  distance), its middle following the followed villager within these bounds (model units). */
  follow?: { k: number; x: [number, number]; z: [number, number] };
}
export interface Look {
  /** The render's URL and its aspect (width / height). */
  url: string;
  aspect: number;
  /** The render looks toward the viewer's right as drawn; never mirror it (a logo on the outfit). */
  looksRight: boolean;
  noMirror: boolean;
  /** Its 3D model (person3d: the villager's, when NH has one, or the human player's): drawn instead of the render. */
  person?: Person3;
  /** Its render never drawn, only its tap area (a human player: not its villager's picture while its model loads). */
  cardless?: boolean;
}
export type Hit = { kind: 'piece'; id: string } | { kind: 'villager'; who: Who } | { kind: 'npc'; id: string } | { kind: 'door' } | { kind: 'floor'; x: number; z: number };
export interface Placed extends Spot {
  id: string;
  /** How high it stands (a surface's top: a small thing on a table), and its middle there (model units). */
  y?: number;
  at?: readonly [number, number];
  /** A light's switch (1 on, 0 off; none: on, as it came); a switched piece's too (toggles.ts onOf), a screen's
   *  channel. */
  l?: 0 | 1;
  ch?: number;
}
/** A villager sitting or lying: where (model units), how high, and the piece's front (it faces that way). */
export interface Pose {
  at: Pt;
  y: number;
  lie: boolean;
  front: Pt;
  /** Its model's own seat (villager3d/seats3d.ts): a 3D villager sits or lies on it there (villager3d sitAt). */
  a?: Anchor;
  /** The piece's id (a lid shuts over who lies in it: lid.ts). */
  id?: string;
}
export interface Ghost {
  item: string;
  x: number;
  z: number;
  f: Facing;
  ok: boolean;
  /** On a surface: how high, and its middle there (model units). */
  y?: number;
  at?: readonly [number, number];
  /** What stands on it (a table carried with its things): each one's slot and facing on it. */
  kids?: readonly { item: string; x: number; z: number; f: Facing }[];
}

export interface Tent extends RoomEngine<Actor> {
  surfaces(wall: string, floor: string): void;
  /** The room's size (grid.ts Bounds: its floor, walls and the camera's framing fitted to it). */
  size(b: Bounds): void;
  /** These pieces' footprints glow red a moment (what a shrink would leave outside). */
  warn(list: readonly Spot[]): void;
  /** What stands in the room (by id: new ones load and pop in, gone ones go, moved ones move). */
  pieces(list: readonly Placed[]): void;
  /** Hide these pieces where they stand (the one I'm moving, the ones the partner holds). */
  hide(ids: readonly string[]): void;
  /** What the partner holds, where their finger has it (model units, the piece's middle): lifted, eased there. */
  held(list: readonly { id: string; item: string; x: number; z: number; f: Facing }[]): void;
  /** The piece under client px, a rug too (the edit mode's pick), furniture first. */
  pick(cx: number, cy: number): string | null;
  /** The wall under client px and where on it (across from its left end, up; model units). */
  wallAt(cx: number, cy: number): { wall: number; u: number; y: number } | null;
  ghost(g: Ghost | null): void;
  /** Whether client px is on what I hold: `on` its drawn shape, `near` it (its bounds on screen grown by `slop` px), or
   *  not (null). */
  onHeld(cx: number, cy: number, slop: number): 'on' | 'near' | null;
  /** What I hold shakes its head (a tap on another piece while holding it). */
  nudge(): void;
  /** A footprint flashes red there a moment (a tap where what I hold can't go: it stays where it was). */
  flash(g: Omit<Ghost, 'ok' | 'kids'> | null): void;
  /** The point (model units) on the top of a surface under client px (not `except`, not a thing on a top), or null. */
  surfacePoint(cx: number, cy: number, except?: string): [number, number] | null;
  /** The edit mode's grid on the floor. */
  grid(on: boolean): void;
  /** A piece jiggles where it stands (a tap). */
  bump(id: string): void;
  /** A piece's one-off move (pieceFx.ts: a door, a toy's, an instrument played). */
  react(id: string, move: Move): void;
  /** A villager plays an instrument (toggles.ts PLAY_MS; playPose.ts), the piece `id` bobbing with ♪ over it; or looks
   *  itself over in a mirror, tosses something into a bin (the bin gulping it); a walk ends it. */
  play(who: Who, fam: Act, id: string): void;
  /** The test hook's: what a villager plays now (null: nothing). */
  playing(who: Who): Act | null;
  /** A flourish over a piece (toggles.ts Spark: confetti, bubbles, twinkles, ♪), one at a time. */
  spark(id: string, kind: Spark): void;
  /** The test hook's: the flourish showing (null: none). */
  sparking(): Spark | null;
  /** The test hook's: a piece's one-off move now (null: none). */
  reaction(id: string): Move | null;
  /** A villager's one-off at a piece stood at (poses-stand.ts ACTS: a drink, a photo, a call, a dart, a shot, a kick;
   *  standFx.ts what flies), this phone's; a walk ends it. */
  act(who: Who, a: Once, id: string): void;
  /** The test hook's: a villager's one-off now (null: none), and what's in its hands and shown at a piece (standFx.ts). */
  acting(who: Who): Once | null;
  stand(who: Who, id?: string): { prop: string | null; held: boolean; fx: string[] };
  /** The test hook's: a switched piece as drawn (null: not one, or its model not in). */
  fx(id: string): { on: boolean; moving: boolean; glow: number } | null;
  /** NH's room light switch (off: the room's own light goes down). */
  room(on: boolean): void;
  /** A villager sits or lies (null: it stands where it is). */
  pose(who: Who, p: Pose | null): void;
  /** One of the place's own characters (the shop's twins): NH's model (`m.id`'s, at `m.url`) standing at `at`, turned
   *  to the camera as the villagers are; a tap on it is `{kind: 'npc', id}`. Null: gone. */
  npc(id: string, m: { id: string; url: string } | null, at?: Pt): void;
  /** Where a piece's top is (model units: its middle, over its height), or null: not in the room. */
  pieceTop(id: string): [number, number, number] | null;
  /** Whose villager the camera follows in a building's inside (Shell `follow`), from where it is now (or from `at`:
   *  where it's about to walk to, the camera still till it walks). */
  follow(who: Actor | null, at?: readonly [number, number]): void;
  villager(who: Who, look: Look | null): void;
  /** The test hook's: a 3D villager's state, the box its skinned meshes fill now (bones applied) relative to its group's
   *  spot, that spot and its head bone (room units), or null (no model, or a card). */
  v3(who: Who): { gaze: ReturnType<typeof gazeOf>; state: string; box: [number[], number[]]; at: number[]; head: number[] | null; yaw: number } | null;
  /** Put a villager at a point, facing left (-1) or right (1). */
  put(who: Who, p: Pt, face?: number): void;
  /** Ms till `who` gets up (a lid opening over it first: lid.ts), 0 when nothing holds it. */
  upIn(who: Who): number;
  /** The test hook's: how shut a piece's lid is (0 open … 1 shut), null with none. */
  lid(id: string): number | null;
  /** The test hook's: what a piece used moves of itself now (tent/uses.ts state), null when nothing; whether a villager is
   *  hidden in a stall. */
  use(id: string): ReturnType<Uses['state']>;
  hidden(who: Who): boolean;
  /** The first-person view (docs/design.md "First person"): the camera at `who`'s eyes (null: the room's camera), a
   *  short glide there (`snap`: at once); its body hidden from it. Local only: nothing is sent. */
  firstPerson(who: Who | null, snap?: boolean): void;
  /** Where the floor's middle and the usable band's middle are on screen (client px). */
  centre(): { at: [number, number]; band: [number, number] };
  /** What a tap at client px hits, in front first. */
  hit(cx: number, cy: number): Hit | null;
  /** The floor point under client px (model units), or null off the floor. */
  floorAt(cx: number, cy: number): [number, number] | null;
  /** Pieces still loading. */
  loading(): number;
  /** Frames drawn, and the last frame's draw calls and triangles (the e2e's budget); `queued`: a frame is asked for
   *  (something moves: a walk, a camera glide, a model popping in); `mem`: the GPU's geometries, textures and programs. */
  stats(): { frames: number; shadows: number; calls: number; tris: number; dpr: number; cost: number[]; queued: boolean; mem: [number, number, number]; models: ReturnType<typeof furniture.stats>; lamps: number[]; lampsWanted: number; moving: number; gap: number };
  /** The perf probe's (e2e/room-size-perf.spec.ts): ms a frame, the scene drawn `n` times back to back as it stands
   *  and the GPU drained (a 1 px read) once after; `shadows`: the shadow map drawn again each time too. */
  drawMs(n: number, shadows?: boolean): number;
}
