// The tent's floor plan (docs/design.md "The tent"), pure: NH's main room fully expanded, 8 × 8 tiles of 10 model
// units (RoomMdlFloor8x8: −40…40 across and deep, tiles 0–7), the door in the middle of the front edge; every other
// size (contract/tent.ts ROOM_SIZES: NH's 6 × 6 house and 4 × 4 tent within it, 10 × 10 and the long room, 8 × 16,
// round it) is a rectangle of those tiles against the same front wall, centred across it (Bounds: the larger ones'
// tiles past 0–7, −1 or −8), so a piece's tiles never change with the size (the long room deep, not wide: on a phone
// held upright it frames at the 8 × 8's tile size, a 16-wide one at half). What
// may stand where (a piece on its whole tiles, inside the room, off the door's tiles, not over another piece; a rug
// under the furniture, never over another rug; a ceiling piece over them, hung on the ceiling's tiles, never over
// another ceiling piece) and how a villager walks (A* on a half-tile grid round the furniture,
// the corners pulled straight).
import { footprint, ITEMS } from './items.ts';
import { ROOM_DEFAULT, ROOM_DIMS, ROOM_SIZES, type RoomSize } from '#lib/contract/tent.ts';
import { fitsOn as topFits, kidTiles as topTiles, onTop as topPoint, slotsOf as topSlots, type Top } from '#lib/surface.ts';
import { gridPath, pullStraight } from '../rooms/gridPath.ts';
import { cellsOf as passCells } from '#lib/pass.ts';

/** The 8 × 8's tiles across and deep (the room every size is placed by: its front wall, its middle across). */
export const ROOM = 8;
/** A tile's side (model units). */
export const TILE = 10;
/** The 8 × 8's half extent (model units): its x and z run −HALF…HALF, z toward the camera (the door's side); tile
 *  (x, z)'s back-left corner is at (−HALF + x·TILE, −HALF + z·TILE) in every size. */
export const HALF = (ROOM * TILE) / 2;
/** The door's tiles (the front row's middle two): kept clear, the way in and out. */
export const DOOR_TILES: readonly (readonly [number, number])[] = [[3, ROOM - 1], [4, ROOM - 1]];
/** Where a villager comes in (just inside the door) and how far from the walls it keeps (model units). */
export const DOOR_IN: readonly [number, number] = [0, HALF - 6];
const WALL_PAD = 3;

/** A room of size `n` in the 8 × 8's tiles: x0 ≤ x < x1, z0 ≤ z < z1 (the front row, z 7, always). */
export interface Bounds {
  n: RoomSize;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
export function boundsOf(n: RoomSize): Bounds {
  const [w, d] = ROOM_DIMS[n], x0 = (ROOM - w) / 2;
  return { n, x0, x1: x0 + w, z0: ROOM - d, z1: ROOM };
}
/** The 8 × 8 (a room with no size: every room before 2026-11-09). */
export const FULL = boundsOf(ROOM_DEFAULT);
/** Every size's tiles together (the walk grid's extent). */
export const ALL: Omit<Bounds, 'n'> = ((bs) => ({ x0: Math.min(...bs.map((b) => b.x0)), x1: Math.max(...bs.map((b) => b.x1)), z0: Math.min(...bs.map((b) => b.z0)), z1: Math.max(...bs.map((b) => b.z1)) }))(ROOM_SIZES.map(boundsOf));
/** A room's tiles across and deep. */
export const dimsOf = (b: Bounds): [number, number] => [b.x1 - b.x0, b.z1 - b.z0];
/** The longest wall's tiles (a wall thing's search along one). */
export const SPAN_MAX = Math.max(ALL.x1 - ALL.x0, ALL.z1 - ALL.z0);
/** The room's floor in model units: [x0, x1, z0, z1]. */
export const rectOf = (b: Bounds): [number, number, number, number] => [-HALF + b.x0 * TILE, -HALF + b.x1 * TILE, -HALF + b.z0 * TILE, -HALF + b.z1 * TILE];
/** The tiles along wall `f` (its spot's x: from the 8 × 8's wall's left end as one faces it) that this room's wall
 *  spans: the back and front ones its x tiles, the left one (its left end at the front) 8 − z1…8 − z0, the right one
 *  its z (the long room's left wall 0…16, its right −8…8). */
export function wallSpan(f: number, b: Bounds): [number, number] {
  return f === 1 ? [ROOM - b.z1, ROOM - b.z0] : f === 2 ? [b.z0, b.z1] : [b.x0, b.x1];
}
/** Where wall `f`'s middle is along it (model units from the 8 × 8's wall's left end): its spots' u less this
 *  is across from the wall's own middle. */
export const wallMid = (f: number, b: Bounds): number => ((wallSpan(f, b)[0] + wallSpan(f, b)[1]) / 2) * TILE;

export type Facing = 0 | 1 | 2 | 3;
/** A piece in the room: its item, its footprint's back-left tile (x across, z deep, after turning) and its facing. */
export interface Spot {
  id?: string;
  item: string;
  x: number;
  z: number;
  f: Facing;
  /** On this piece's surface (then x and z are its slot there, f its facing on it). */
  on?: string;
}

export type Why = 'out' | 'door' | 'taken' | 'rug' | 'top';

/** The tiles a piece covers. */
export function tilesOf(s: Spot): [number, number][] {
  const [w, d] = footprint(s.item, s.f);
  const out: [number, number][] = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) out.push([s.x + i, s.z + j]);
  return out;
}

/** A piece's centre in model units (x, z). */
export function centreOf(s: Pick<Spot, 'item' | 'x' | 'z' | 'f'>): [number, number] {
  const [w, d] = footprint(s.item, s.f);
  return [-HALF + (s.x + w / 2) * TILE, -HALF + (s.z + d / 2) * TILE];
}

/** The footprint's back-left tile that puts a piece's centre nearest model point (px, pz), inside the room. */
export function snapTo(item: string, f: Facing, px: number, pz: number, b: Bounds = FULL): [number, number] {
  const [w, d] = footprint(item, f);
  const x = Math.round((px + HALF) / TILE - w / 2), z = Math.round((pz + HALF) / TILE - d / 2);
  // (+ 0: never −0, a rounding's near the larger rooms' tile 0)
  return [Math.min(b.x1 - w, Math.max(b.x0, x)) + 0, Math.min(b.z1 - d, Math.max(b.z0, z)) + 0];
}

const isRug = (item: string) => !!ITEMS[item]?.rug;
/** Hung from the ceiling (NH's ceiling decor): on the ceiling's tiles, over the floor's. */
export const isCeiling = (item: string): boolean => !!ITEMS[item]?.cl;
/** A piece's layer: the floor's furniture, the rugs under it, the ceiling's over it (each only meets its own). */
const layerOf = (item: string): number => (isCeiling(item) ? 2 : isRug(item) ? 1 : 0);
/** NH's surface: small things stand on its top. */
export const isSurface = (item: string): boolean => !!ITEMS[item]?.s && !ITEMS[item]?.rug && !ITEMS[item]?.cl;
/** On a wall (NH's wall-mounted things): its spot is the wall's (x across it, z its height step, f which wall). */
export const isWallItem = (item: string): boolean => !!ITEMS[item]?.wl;
/** The walls: 0 the back, 1 the left, 2 the right, 3 the front (the door's). */
const WALLS_N = 4;
/** A wall's height steps (model units): a wall thing's bottom at WALL_FOOT + z × WALL_STEP. */
/** The room's walls' height (model units). */
export const WALL_H = 40;
const WALL_FOOT = 2, WALL_STEP = 5;
/** The highest step a wall thing of height h may take (its top under the wall's). */
export const wallSteps = (item: string): number => Math.max(0, Math.floor((WALL_H - 1 - WALL_FOOT - (ITEMS[item]?.h ?? 5)) / WALL_STEP));
/** A wall thing's middle on its wall: across (model units from the wall's left end, as one faces it) and up. */
export function wallSpot(s: Pick<Spot, 'item' | 'x' | 'z'>): [number, number] {
  const m = ITEMS[s.item], w = m?.w ?? 1, h = m?.h ?? 5;
  return [(s.x + w / 2) * TILE, WALL_FOOT + s.z * WALL_STEP + h / 2];
}
/** The step and tile that put a wall thing's middle nearest (u across, y up) on its wall. */
export function wallSnap(item: string, u: number, y: number, wall = 0, b: Bounds = FULL): [number, number] {
  const m = ITEMS[item], w = m?.w ?? 1, h = m?.h ?? 5, [lo, hi] = wallSpan(wall, b);
  const x = Math.round(u / TILE - w / 2), z = Math.round((y - h / 2 - WALL_FOOT) / WALL_STEP);
  return [Math.min(hi - w, Math.max(lo, x)) + 0, Math.min(wallSteps(item), Math.max(0, z)) + 0];
}
/** Why a wall thing can't hang there (null: it can): off the wall, over the door, over another wall thing. */
export function wallWhy(others: readonly Spot[], s: Spot, b: Bounds = FULL): Why | null {
  const m = ITEMS[s.item], w = m?.w ?? 1, h = m?.h ?? 5;
  if (s.f < 0 || s.f >= WALLS_N) return 'out';
  const [lo, hi] = wallSpan(s.f, b);
  if (s.x < lo || s.x + w > hi || s.z < 0 || s.z > wallSteps(s.item)) return 'out';
  const y0 = WALL_FOOT + s.z * WALL_STEP, y1 = y0 + h;
  // the front wall's door: tiles 3–4, three tiles high
  if (s.f === 3 && s.x < 5 && s.x + w > 3 && y0 < 30) return 'door';
  for (const o of others) {
    if ((s.id && o.id === s.id) || !isWallItem(o.item) || o.f !== s.f) continue;
    const ow = ITEMS[o.item]?.w ?? 1, oy0 = WALL_FOOT + o.z * WALL_STEP, oy1 = oy0 + (ITEMS[o.item]?.h ?? 5);
    if (s.x < o.x + ow && o.x < s.x + w && y0 < oy1 && oy0 < y1) return 'taken';
  }
  return null;
}

/** A small thing that may stand on a surface: NH's miscellaneous (a 2 × 1 one, a 50-inch TV, on two tiles of it). */
export const isSmall = (item: string): boolean => !!ITEMS[item]?.sm && !ITEMS[item]?.wl && !ITEMS[item]?.rug && !ITEMS[item]?.cl;

// ---- surfaces: a small thing's slot on a piece is a tile of the piece's own (unturned) footprint (a bigger one's:
//      its back-left tile there); its facing there is relative to the piece's ----

/** A surface's top: its height (its model's top, not its bounds: scripts/room-surfaces.ts). */
export const topY = (item: string): number => ITEMS[item]?.sy ?? ITEMS[item]?.h ?? 0;
/** A piece's top as the shared rules read it (lib/surface.ts). */
const topOf = (item: string): Top => {
  const m = ITEMS[item];
  return { w: m?.w ?? 1, d: m?.d ?? 1, sy: topY(item), ...(m?.st ? { st: m.st } : {}), ...(m?.sl ? { sl: m.sl } : {}) };
};
/** The tiles of a surface's own footprint that hold a thing (all of them, for a piece with no top found). */
export const slotsOf = (item: string): [number, number][] => (ITEMS[item] ? topSlots(topOf(item)) : []);
/** The tiles (the parent's own) a small thing on slot (sx, sz), facing rf there, covers. */
const kidTiles = (item: string, sx: number, sz: number, rf: number): [number, number][] => topTiles(...footprint(item, rf), sx, sz);
/** Whether a small thing fits on `parent`'s top at slot (sx, sz) facing rf: every tile it covers holds a thing. */
export const fitsOn = (parent: string, item: string, sx: number, sz: number, rf: number): boolean => !!ITEMS[parent] && topFits(topOf(parent), ...footprint(item, rf), sx, sz);
/** Where a small thing on `parent` stands in the parent's own frame: its middle (x, z, model units, the parent's middle
 *  at 0; on its tiles, kept on the top's rectangle) and how high. */
export const onTop = (parent: string, kid: { item: string; x: number; z: number; f: number }): [number, number, number] =>
  topPoint(topOf(parent), ...footprint(kid.item, kid.f), kid.x, kid.z);

/** A point in a piece's own frame (model units, its spot at 0) as an offset in the room's: turned as the room turns the
 *  piece (pieces.ts placeRoot: rotation.y = f·90°; a wall thing, in its wall's frame, at f 0) and scaled by `s` (the
 *  room's pieces stand at their model size: 1). */
export function toRoom(local: readonly [number, number, number], f: number, s = 1): [number, number, number] {
  const t = (((f % 4) + 4) % 4) * (Math.PI / 2), c = Math.round(Math.cos(t)), n = Math.round(Math.sin(t));
  const [x, y, z] = local;
  return [(x * c + z * n) * s || 0, y * s, (z * c - x * n) * s || 0];
}
/** A light's emitter (items.json e: where its point light stands) off its spot, in the room's frame at facing `f`. */
export const emitterOf = (item: string, f: number): [number, number, number] => toRoom(ITEMS[item]?.e ?? [0, (ITEMS[item]?.h ?? 8) / 2, 0], f);

/** The room tile of slot (sx, sz) on `parent` (as it stands, turned). */
export function slotToTile(parent: Spot, sx: number, sz: number): [number, number] {
  const m = ITEMS[parent.item], w = m?.w ?? 1, d = m?.d ?? 1;
  const [W, D] = footprint(parent.item, parent.f);
  const lx = sx + 0.5 - w / 2, lz = sz + 0.5 - d / 2, a = (parent.f * Math.PI) / 2;
  const rx = lx * Math.cos(a) + lz * Math.sin(a), rz = -lx * Math.sin(a) + lz * Math.cos(a);
  return [Math.floor(parent.x + W / 2 + rx + 1e-6), Math.floor(parent.z + D / 2 + rz + 1e-6)];
}
/** The slot on `parent` over room tile (tx, tz), or null off its footprint. */
export function tileToSlot(parent: Spot, tx: number, tz: number): [number, number] | null {
  const m = ITEMS[parent.item], w = m?.w ?? 1, d = m?.d ?? 1;
  for (let sx = 0; sx < w; sx++) for (let sz = 0; sz < d; sz++) {
    const [x, z] = slotToTile(parent, sx, sz);
    if (x === tx && z === tz) return [sx, sz];
  }
  return null;
}
/** A piece as the room shows it: where it stands (a room tile), its facing in the room and how high (a surface's top);
 *  a thing on a top, its middle there too (model units: on the top's rectangle, not always its tiles' middle). */
export interface Resolved extends Spot {
  id: string;
  y: number;
  at?: [number, number];
}
/** A small thing on `parent` (as it stands in the room) at slot (x, z), facing f there: its back-left room tile, its
 *  facing in the room, its middle (model units) and how high. */
export function kidSpot(parent: Spot, kid: { item: string; x: number; z: number; f: number }): { x: number; z: number; f: Facing; y: number; at: [number, number] } {
  const tiles = kidTiles(kid.item, kid.x, kid.z, kid.f).map(([sx, sz]) => slotToTile(parent, sx, sz));
  const [lx, y, lz] = onTop(parent.item, kid);
  const a = (parent.f * Math.PI) / 2, [pcx, pcz] = centreOf(parent);
  return {
    x: Math.min(...tiles.map((t) => t[0])), z: Math.min(...tiles.map((t) => t[1])), f: ((parent.f + kid.f) % 4) as Facing, y,
    at: [pcx + lx * Math.cos(a) + lz * Math.sin(a), pcz - lx * Math.sin(a) + lz * Math.cos(a)]
  };
}
/**
 * The room from its pieces: a small thing on a surface where that piece now stands (turned with it, at its top); one
 * whose piece is gone (a race: one of us put the table away as the other put a lamp on it) stands on the floor at its
 * slot's tile, the same on both phones.
 */
export function resolve(list: readonly (Spot & { id: string })[]): Resolved[] {
  const byId = new Map(list.map((p) => [p.id, p]));
  return list.map((p) => {
    const par = p.on ? byId.get(p.on) : undefined;
    if (!p.on) return { ...p, y: 0 };
    if (!par || par.on || !isSurface(par.item)) return { ...p, on: undefined, y: 0 };
    return { ...p, ...kidSpot(par, p) };
  });
}
/** The floor piece with a surface over room tile (tx, tz) (not `except`), if any. */
export function surfaceAt(spots: readonly Spot[], tx: number, tz: number, except?: string): Spot | null {
  for (const s of spots) {
    if (s.on || (except && s.id === except) || !isSurface(s.item) || isWallItem(s.item)) continue;
    if (tilesOf(s).some(([x, z]) => x === tx && z === tz)) return s;
  }
  return null;
}
/** Whether a small thing `item` at slot (sx, sz) on `parent` (its id), facing rf there, would cover a tile another
 *  small thing there covers (stored spots: `on` with their slots). */
export function slotTaken(spots: readonly Spot[], parent: string, sx: number, sz: number, except?: string, item?: string, rf = 0): boolean {
  const mine = new Set((item ? kidTiles(item, sx, sz, rf) : [[sx, sz] as [number, number]]).map(([x, z]) => x * 64 + z));
  return spots.some((s) => s.on === parent && (!except || s.id !== except) && kidTiles(s.item, s.x, s.z, s.f).some(([x, z]) => mine.has(x * 64 + z)));
}

/** Why a piece can't stand there (null: it can). `others`: what stands in the room (the piece itself, by id, left out). */
export function placeWhy(others: readonly Spot[], s: Spot, b: Bounds = FULL): Why | null {
  const [w, d] = footprint(s.item, s.f);
  if (s.x < b.x0 || s.z < b.z0 || s.x + w > b.x1 || s.z + d > b.z1) return 'out';
  const mine = tilesOf(s);
  const rug = isRug(s.item), layer = layerOf(s.item);
  // (the door's tiles are the way in: a rug or a ceiling piece over them is no matter)
  if (!layer && mine.some(([x, z]) => DOOR_TILES.some(([dx, dz]) => dx === x && dz === z))) return 'door';
  const key = (x: number, z: number) => (x - ALL.x0) * 64 + z - ALL.z0;
  const at = new Set(mine.map(([x, z]) => key(x, z)));
  for (const o of others) {
    if ((s.id && o.id === s.id) || o.on || isWallItem(o.item) || layerOf(o.item) !== layer) continue;
    if (tilesOf(o).some(([x, z]) => at.has(key(x, z)))) return rug ? 'rug' : 'taken';
  }
  return null;
}

/** Whether a piece there would stand on one of the villagers at `who` (model points; a rug or a ceiling piece never). */
export function onVillager(s: Spot, who: readonly (readonly [number, number])[]): boolean {
  if (isRug(s.item) || isCeiling(s.item)) return false;
  const [w, d] = footprint(s.item, s.f), x0 = -HALF + s.x * TILE, z0 = -HALF + s.z * TILE;
  return who.some(([x, z]) => x > x0 - 2 && x < x0 + w * TILE + 2 && z > z0 - 2 && z < z0 + d * TILE + 2);
}

/** The free spot nearest (px, pz) for a new piece (null: the room has none), turned `f`, off the villagers at `who`. */
export function nearestFree(others: readonly Spot[], item: string, f: Facing, px: number, pz: number, b: Bounds = FULL, who: readonly (readonly [number, number])[] = []): [number, number] | null {
  const [w, d] = footprint(item, f);
  let best: [number, number] | null = null, bd = Infinity;
  for (let x = b.x0; x + w <= b.x1; x++) for (let z = b.z0; z + d <= b.z1; z++) {
    if (placeWhy(others, { item, x, z, f }, b) || onVillager({ item, x, z, f }, who)) continue;
    const [cx, cz] = centreOf({ item, x, z, f });
    const dd = (cx - px) ** 2 + (cz - pz) ** 2;
    if (dd < bd) (bd = dd), (best = [x, z]);
  }
  return best;
}

// ---- walking ---------------------------------------------------------------------------------------------------------

/** The walk grid: half tiles over every size's tiles (ALL), cell (0, 0) at ALL's back-left; N across, M deep. */
const CELL = TILE / 2;
const N = (ALL.x1 - ALL.x0) * 2, M = (ALL.z1 - ALL.z0) * 2;
/** ALL's back-left corner (model units). */
const GX = -HALF + ALL.x0 * TILE, GZ = -HALF + ALL.z0 * TILE;
export type Pt = readonly [number, number];

/** The half tiles a piece stands in for the walk ([x, z]: twice its room tiles): its footprint's, but an arch's way
 *  through (items.json pa: #lib/pass.ts; the walk goes under it). */
export function walkCells(s: Spot): [number, number][] {
  const pa = ITEMS[s.item]?.pa;
  if (!pa) return tilesOf(s).flatMap(([x, z]) => [[x * 2, z * 2], [x * 2 + 1, z * 2], [x * 2, z * 2 + 1], [x * 2 + 1, z * 2 + 1]] as [number, number][]);
  const m = ITEMS[s.item], [w, d] = footprint(s.item, s.f);
  return passCells(m.w, m.d, s.f, pa).filter((c) => !c.pass).map((c) => [Math.floor((s.x + w / 2 + c.x) * 2), Math.floor((s.z + d / 2 + c.z) * 2)]);
}
/** Whether model point (px, pz) is under a piece's way through (a floor tap there walks: it isn't the piece). */
export function underArch(s: Spot, px: number, pz: number): boolean {
  if (!ITEMS[s.item]?.pa) return false;
  const hx = Math.floor(((px + HALF) / TILE) * 2), hz = Math.floor(((pz + HALF) / TILE) * 2);
  const [w, d] = footprint(s.item, s.f);
  if (hx < s.x * 2 || hz < s.z * 2 || hx >= (s.x + w) * 2 || hz >= (s.z + d) * 2) return false;
  return !walkCells(s).some(([x, z]) => x === hx && z === hz);
}

/** Which half-tile cells are blocked (furniture, not rugs; and outside this room). */
export function blocked(spots: readonly Spot[], room: Bounds = FULL): Uint8Array {
  const b = new Uint8Array(N * M);
  const [cx0, cx1, cz0, cz1] = [(room.x0 - ALL.x0) * 2, (room.x1 - ALL.x0) * 2, (room.z0 - ALL.z0) * 2, (room.z1 - ALL.z0) * 2];
  for (let cx = 0; cx < N; cx++) for (let cz = 0; cz < M; cz++)
    if (cx < cx0 || cx >= cx1 || cz < cz0 || cz >= cz1) b[cx * M + cz] = 1;
  for (const s of spots) {
    if (isRug(s.item) || s.on || isWallItem(s.item) || isCeiling(s.item)) continue;
    for (const [x, z] of walkCells(s)) {
      const cx = x - ALL.x0 * 2, cz = z - ALL.z0 * 2;
      if (cx >= 0 && cz >= 0 && cx < N && cz < M) b[cx * M + cz] = 1;
    }
  }
  return b;
}
const cellOf = (p: Pt): [number, number] => [
  Math.min(N - 1, Math.max(0, Math.floor((p[0] - GX) / CELL))),
  Math.min(M - 1, Math.max(0, Math.floor((p[1] - GZ) / CELL)))
];
const mid = (c: readonly [number, number]): [number, number] => [GX + (c[0] + 0.5) * CELL, GZ + (c[1] + 0.5) * CELL];
/** A point kept inside the room, off the walls. */
export const clampIn = (p: Pt, b: Bounds = FULL): [number, number] => {
  const [x0, x1, z0, z1] = rectOf(b);
  return [Math.min(x1 - WALL_PAD, Math.max(x0 + WALL_PAD, p[0])), Math.min(z1 - WALL_PAD, Math.max(z0 + WALL_PAD, p[1]))];
};
/** Whether one can stand at `p` (a step off a seat or a bed): on this room's floor off its walls, and no piece (but a
 *  rug) under the walker's width there. */
export function standable(spots: readonly Spot[], p: Pt, b: Bounds = FULL): boolean {
  const [x0, x1, z0, z1] = rectOf(b);
  if (p[0] < x0 + WALL_PAD || p[0] > x1 - WALL_PAD || p[1] < z0 + WALL_PAD || p[1] > z1 - WALL_PAD) return false;
  const bl = blocked(spots, b);
  return [[0, 0], [-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]].every(([dx, dz]) => {
    const [cx, cz] = cellOf([p[0] + dx, p[1] + dz]);
    return !bl[cx * M + cz];
  });
}
/** Whether a model point is on this room's floor. */
export const onFloor = (p: Pt, b: Bounds = FULL): boolean => {
  const [x0, x1, z0, z1] = rectOf(b);
  return p[0] >= x0 && p[0] <= x1 && p[1] >= z0 && p[1] <= z1;
};
/** The pieces a room of these bounds can't hold where they stand (a shrink's: TentEdit keeps it from leaving one
 *  outside): on the floor past its edge, on a wall past its span; a thing on a top goes with its piece. */
export function outside(spots: readonly Spot[], b: Bounds): Spot[] {
  return spots.filter((s) => {
    if (s.on) return false;
    if (isWallItem(s.item)) {
      const [lo, hi] = wallSpan(s.f, b);
      return s.x < lo || s.x + (ITEMS[s.item]?.w ?? 1) > hi;
    }
    const [w, d] = footprint(s.item, s.f);
    return s.x < b.x0 || s.z < b.z0 || s.x + w > b.x1 || s.z + d > b.z1;
  });
}

/** Whether the segment a → b crosses no blocked cell (sampled every quarter cell). */
function clear(b: Uint8Array, a: Pt, c: Pt): boolean {
  const n = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / (CELL / 4));
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0;
    // the walker's width: a little either side of the line
    for (const o of [-1.2, 0, 1.2]) {
      const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const [x, z] = cellOf([a[0] + dx * t + (-dz / l) * o, a[1] + dz * t + (dx / l) * o]);
      if (b[x * M + z]) return false;
    }
  }
  return true;
}

/**
 * The way from `from` to `to` round the furniture: the points after `from` (the last is where it ends: `to`, or the
 * nearest reachable point to it when `to` is under a piece or walled off), [] when it's there already. A* over the
 * half-tile cells (8 ways, no corner cutting), then the corners pulled straight where the line is clear.
 */
export function walkPath(spots: readonly Spot[], from: Pt, to: Pt, room: Bounds = FULL): Pt[] {
  const b = blocked(spots, room);
  const goal = clampIn(to, room), g = cellOf(goal);
  const { cells, reached } = gridPath({ cols: N, rows: M, free: (i, j) => !b[i * M + j] }, cellOf(from), g);
  const last = cells.at(-1) ?? cellOf(from);
  const end: Pt = reached && !b[g[0] * M + g[1]] ? goal : mid(reached ? g : last);
  const pts: Pt[] = [...cells.slice(0, -1).map(mid), end];
  if (!cells.length && Math.hypot(end[0] - from[0], end[1] - from[1]) < 0.5) return [];
  return pullStraight(from, pts, (p, q) => clear(b, p, q));
}
