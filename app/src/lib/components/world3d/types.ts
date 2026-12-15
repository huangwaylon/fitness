// What the 3D island's own modules (mirror3, pick3d, things3) read of the island's camera (island/camera.svelte.ts
// World): the engine's projection, the view, a frame asked for. Here, so they needn't import the island's camera.
import type { At } from './engine.ts';
import type { Block } from './fishLine.ts';
import type { Tap3 } from './things3.ts';

/** The 3D island's camera (world3d/engine.ts): every world point is placed through it. Px are from the scene's top-left. */
export interface Proj3 {
  /** A world point `lift` units above the ground under it: where it is on screen, the px a unit across there (an upright
   *  thing's scale), how much an upright `model` is foreshortened there (its height's px over k), the ground's
   *  foreshortening (a flat mark's), its distance from the camera, and whether it's in front of the horizon. */
  at(x: number, z: number, lift: number, out?: At): At;
  /** A model instance's silhouette on screen (px from the scene's top-left: its outline's points), or null (none built,
   *  or some of it behind the camera). */
  outline?(id: string): readonly (readonly [number, number])[] | null;
  /** The ground under a screen point, or null in the sky. */
  ground(sx: number, sy: number): { x: number; z: number } | null;
  /** The ground's height where feet stand at (x, z) (world y): `at`'s lift is above it. */
  feet?(x: number, z: number): number;
  /** What stands in a long line's or a throw's way on the island now (fishLine.ts blocksOf), and the ground's height for
   *  one (the water's surface over water). */
  blocks?(): readonly Block[];
  over?(x: number, z: number): number;
  /** The ground's height a thing's `lift` is over (world y: a pond's bed under water). */
  height?(x: number, z: number): number;
  /** The horizon's height on screen (px from the top). */
  horizon(): number;
  /** At my eyes (the island's first person, past half its glide): what's tapped goes by its depth, mine is no target. */
  eyes?(): boolean;
  /** My villager's feet (world x, z): where reach is measured from at my eyes (pick3d REACH). */
  mine?(): readonly [number, number] | null;
  /** At my eyes, whether what's drawn at canvas px (sx, sy) is within reach (REACH on the ground from my feet; the sky
   *  never); nothing drawn (the logic tier), by tap area `tap`'s own place (pick3d reachOf), else null: can't tell. */
  inReach?(sx: number, sy: number, tap?: Tap3 | null): boolean | null;
  /** Where my eyes look (a villager's yaw, three's: forward (sin, cos)) while at them, else null (the stick's way). */
  eyesYaw?(): number | null;
  /** The view depth (u) of what's drawn at canvas px (sx, sy): Infinity where nothing is (the sky), null where it can't
   *  tell (nothing drawn). */
  depthAt?(sx: number, sy: number): number | null;
  /** Bumped on every camera move. */
  rev(): number;
  /** The camera moving fast under a gesture (a drag, a pinch, a fast fling: engine.ts rushing): a touch landing on it
   *  only stops it (world3d/pick3d.ts). */
  rushing?(): boolean;
  /** Ask for a frame (the engine runs the World's step in it, then draws). */
  kick(): void;
  /** No frame pending. */
  idle(): boolean;
  /** Drawing paused (a sheet over the island): the World's own clock holds too. */
  paused?(): boolean;
  /** The bulletin board's (docs/board.md "The 3D hooks"): dolly and zoom to look at a rect face-on (its middle x, z on
   *  the ground, y above it, w × h u), framed in the screen between `top` and `bottom` px and filling `fill` of it, over `ms` (600):
   *  the user's one exception to "x centred, nothing but the finger moves the camera"; the finger does nothing while
   *  focused; called again it re-frames from where it is. unfocus() goes back to exactly the view the first focus left. */
  focus?(f: { x: number; z: number; y: number; w: number; h: number; yaw?: number; top?: number; bottom?: number; fill?: number }, ms?: number): Promise<void>;
  unfocus?(ms?: number): Promise<void>;
  /** A three.js object riding on a model instance by its id (the board's face plane with its CanvasTexture), in that
   *  model's own units, placed, turned, scaled and bent with it; null takes it off. */
  attach?(id: string, obj: object | null): void;
}

/** The island's camera as world3d reads it (island/camera.svelte.ts World). */
export interface World3 {
  /** The 3D projection (null till the engine is up). */
  readonly three: Proj3 | null;
  /** The screen (px) and the zoom (`s`) it's placed in: its size, the horizon's height, its offset on the page. */
  readonly view: { readonly s: number; readonly vw: number; readonly vh: number; readonly horizon: number; readonly left: number; readonly top: number };
  /** Ask for a frame. */
  kick(): void;
}
