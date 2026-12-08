// The tent's catalogue (docs/design.md "The tent"): NH's furniture, rugs, wallpapers and floors converted by
// scripts/room-models.ts (items.json: each item's footprint in tiles, its height, its size on the wire; the files under
// static/room/). Item codes are NH's internal ids with a kind letter: `f…` furniture or a rug, `w…` a wallpaper, `g…`
// a floor. items.json holds the starter set and the ずかん's pieces (loose files: models/, wall/, floor/, icons/);
// more.json the rest of NH's catalogue (2026-11-10), packed (scripts/room-packs.ts: static/room/pack/, each file's
// place [pack, offset, bytes]; docs/world3d-assets.md "Room packs"); our own pieces (scripts/room-own.ts: `f9…`, NH's
// with a picture of ours) are loose in items.json. No three.js: the room's chunk and the picker read it.
import data from './items.json';
import morePacked from './more.json?packed';
import { staticUrl } from '#lib/staticUrl.ts';
import type { PackRef } from '#lib/packStore.ts';
import { roomPacks } from './roomPacks.ts';
import { tentCodes, tentNameKeys } from '#lib/packedKeys.ts';

interface ItemMeta {
  /** Footprint in tiles in its own facing: w across, d deep. */
  w: number;
  d: number;
  /** Height in model units (a tile is 10). */
  h: number;
  /** The model's size (KB) and its content hash (the URL's version): a loose one's (a packed one's are its pack's). */
  kb?: number;
  v?: string;
  /** The ずかん's id: a balloon can bring it (カタログ). */
  cat?: string;
  /** In the starter set (always in the picker). */
  starter?: 1;
  /** A rug: a layer of its own, under the furniture. */
  rug?: 1;
  /** It has an emissive map: lit at dusk and night. */
  lit?: 1;
  /** Its icon is NH's own (static/room/icons), not the ずかん's; or an art key: NH's same picture is that file (static/art/,
   *  an editor kind's: scripts/room-models.ts artTwin). */
  icon?: 1 | string;
  /** NH's surface (the ACNH spreadsheet's `surface`): small things stand on its top. */
  s?: 1;
  /** Its top, from its model (scripts/room-surfaces.ts): how high (model units), the rectangle it covers (its own
   *  frame, its middle at 0: x0, z0, x1, z1) and the tiles of its own footprint that hold a thing ([sx, sz]). */
  sy?: number;
  st?: [number, number, number, number];
  sl?: [number, number][];
  /** Small (NH's miscellaneous, any size that fits): may stand on a surface. */
  sm?: 1;
  /** NH's interaction: sat on (s: a chair, a sofa, a stool) or lain on (l: a bed), by n at once. */
  u?: 's' | 'l';
  n?: number;
  /** A light: a lamp, the lantern, the fireplace (a switch). */
  lt?: 1;
  /** A light's emitter, where its point light stands (model units, its own frame; scripts/room-models.ts emitters):
   *  NH's light locator (el), else the middle of its emissive map's lit texels. */
  e?: [number, number, number];
  el?: 1;
  /** On a wall (NH's wall-mounted things): w tiles across it, h high, its middle at its origin, out of the wall from its
   *  back. */
  wl?: 1;
  /** Hung from the ceiling (NH's ceiling decor): its model's origin at the top, hanging down h; a layer of its own. */
  cl?: 1;
  /** A gyroid (NH's はにわ): a tap sets it bobbing a while. */
  gy?: 1;
  /** A critter's tank (NH's fish, bug or sea creature put down indoors): the ずかん find, `kind:id`, that brings it. */
  cr?: string;
  /** An arch's way through (scripts/room-pass.ts from its model: #lib/pass.ts): the half-tile cells of its own
   *  footprint the walk goes through, under it; where it may stand is still its whole footprint. */
  pa?: [number, number][];
  /** Packed: its model's place in its pack. */
  pk?: PackRef;
}

/** more.json, its pack places slim on the wire (vite.config.ts packed-keys). */
const more = morePacked as unknown as { items: Record<string, ItemMeta>; walls: string[]; floors: string[]; tex: Record<string, PackRef>; icons: Record<string, PackRef> };

export const ITEMS: Readonly<Record<string, ItemMeta>> = { ...data.items, ...more.items } as unknown as Record<string, ItemMeta>;
export const WALLS: readonly string[] = [...data.walls, ...more.walls];
export const FLOORS: readonly string[] = [...data.floors, ...more.floors];
/** Every code, the items' then the wallpapers' and the floors' (the order hha.json ships in: vite.config.ts packed-keys). */
export const TENT_CODES: readonly string[] = tentCodes(data, more);
/** The names' keys in that order (i18n/tent.*.json's: vite.config.ts packed-keys). */
export const TENT_NAME_KEYS: readonly string[] = tentNameKeys(data, more);
/** The packed wallpapers' and floors' textures (a glow's as `<code>.e`) and the packed icons. */
const TEX: Record<string, PackRef> = more.tex;
const ICONS: Record<string, PackRef> = more.icons;
/** The tent's own look: the first wallpaper and floor. */
export const DEFAULT_WALL: string = data.wall;
export const DEFAULT_FLOOR: string = data.floor;

/** The starter set, in the script's order: furniture first, then the rugs. */
export const STARTER: readonly string[] = Object.keys(ITEMS).filter((c) => ITEMS[c].starter);

/** Every rug (NH's 209: free in もようがえ's ラグ, as the wallpapers and floors), the starter set's first. */
export const RUGS: readonly string[] = [...STARTER.filter((c) => ITEMS[c].rug), ...Object.keys(ITEMS).filter((c) => ITEMS[c].rug && !ITEMS[c].starter)];
const BY_CRITTER = new Map(Object.entries(ITEMS).flatMap(([c, m]) => (m.cr ? [[m.cr, c] as const] : [])));
/** A ずかん catch (`kind:id`: fish, bug, sea) → its tank's code, NH's critter put down indoors. */
const codeOfCatch = (key: string): string | null => BY_CRITTER.get(key) ?? null;

const BY_CAT = new Map(Object.entries(ITEMS).flatMap(([c, m]) => (m.cat ? [[m.cat, c] as const] : [])));
/** A ずかん catalogue id → the tent's code, when NH has a model of it. */
export const codeOfFind = (cat: string): string | null => BY_CAT.get(cat) ?? null;
/** A ずかん row's piece: a balloon find's (codeOfFind), a catch's tank (codeOfCatch); null: neither. */
export const codeOfFindRow = (f: { kind: string; id: string }): string | null =>
  f.kind === 'item' ? codeOfFind(f.id) : f.kind === 'fish' || f.kind === 'bug' || f.kind === 'sea' ? codeOfCatch(`${f.kind}:${f.id}`) : null;
/** Every gym piece NH has (the user, 2026-11-22: all of them ours from the start): its fitness theme's (the bike, the
 *  treadmill, the bench, the bags, the barbell, the kettlebell, the Ring-Con, the mats…), the gym's water, scale,
 *  locker, mirror and shower, and the boxing ring's corners and bell. もようがえ's ジム tab and filter. */
export const GYM: ReadonlySet<string> = new Set([
  'f287', 'f290', 'f1452', 'f1598', 'f4006', 'f4013', 'f7653', 'f7845', 'f4078', 'f7535', 'f13293', 'f13683', 'f14577',
  'f12386', 'f12387', 'f12388', 'f12389', 'f7800', 'f3960', 'f1232', 'f3307', 'f833', 'f12891', 'f4015', 'f7150', 'f7151',
  'f7152', 'f1456'
]);
/** Every camping piece NH has (the user, 2026-11-22: all of them ours from the start): the starter set's cot, lantern,
 *  sleeping bag, hammock, cooler and cookware, the outdoor furniture and kitchen, the barbecue and smoker, the fires,
 *  the kids' tent, the campsite sign, the campers' models and the aluminium mat. もようがえ's キャンプ tab and filter. */
export const CAMP: ReadonlySet<string> = new Set([
  'f4081', 'f1432', 'f1434', 'f1620', 'f3064', 'f889', 'f1433', 'f330', 'f1143', 'f2020', 'f3946', 'f3947', 'f3962',
  'f4100', 'f7526', 'f13637', 'f13638', 'f13680', 'f14055', 'f1082', 'f1430', 'f1429', 'f7788', 'f12374', 'f13249',
  'f343', 'f3697', 'f7838', 'f5970', 'f12372', 'f12373', 'f7356'
]);
/** Ours from the start besides the starter set (もようがえ's 最初から): the gym's and the camp's pieces. */
export const ALWAYS: readonly string[] = [...new Set([...GYM, ...CAMP])].filter((c) => !ITEMS[c]?.starter);
/** Our own pieces given outright (scripts/room-own.ts), each as a find of that day (ms, its start): もようがえ's 見つけた,
 *  新着 and NEW, no ずかん row nor record event (the user, 2026-11-22: the wedding sign straight into our finds; the 2026
 *  and 2027 arches). */
const DAY_1122 = Date.parse('2026-11-22T00:00:00+09:00');
export const GIFTS: readonly (readonly [code: string, at: number])[] = [['f90001', DAY_1122], ['f90002', DAY_1122], ['f90003', DAY_1122]];

/** An item's footprint (tiles: across, deep) turned to facing `f` (a quarter turn each). */
export function footprint(code: string, f: number): [number, number] {
  const m = ITEMS[code];
  if (!m) return [1, 1];
  return f % 2 ? [m.d, m.w] : [m.w, m.d];
}

/** A loose piece's model (items.json's: a packed one's bytes are `modelBytes`). */
export const modelUrl = (code: string): string => `${staticUrl(`room/models/${code}.glb`)}?v=${ITEMS[code]?.v ?? ''}`;

/** A packed piece's model, cut from its pack (null: not packed, or the pack can't be had). */
export const modelBytes = (code: string): Promise<ArrayBuffer | null> => (ITEMS[code]?.pk ? roomPacks.bytes(ITEMS[code].pk!) : Promise.resolve(null));
/** Object URLs of packed icons, made once and kept for the page's life (~2 KB each, the lists' <img>s share them). */
const blobs = new Map<string, Promise<string | null>>();
const blobOf = (ref: PackRef): Promise<string | null> =>
  roomPacks.bytes(ref).then((b) => (b ? URL.createObjectURL(new Blob([b], { type: 'image/webp' })) : null));
function blobUrl(ref: PackRef): Promise<string | null> {
  const k = ref.join(':');
  let p = blobs.get(k);
  if (!p) {
    p = blobOf(ref);
    blobs.set(k, p);
    void p.then((u) => u || blobs.delete(k));
  }
  return p;
}
/** A wallpaper's or a floor's picture (2 tiles wide and the wall's height; a floor 4 × 4 tiles), and its glow (lit in
 *  the dark: NH's emissive wallpapers and floors), null for none. A packed one's is an object URL of its own (up to
 *  100 KB): `freeTexUrl` it once its texture is in. */
export function texUrl(kind: 'wall' | 'floor', code: string): Promise<string | null> {
  return TEX[code] ? blobOf(TEX[code]) : Promise.resolve(staticUrl(`room/${kind}/${code}.webp`));
}
export const glowUrl = (code: string): Promise<string | null> => (TEX[`${code}.e`] ? blobOf(TEX[`${code}.e`]) : Promise.resolve(null));
/** A texUrl's or glowUrl's object URL let go (its texture loaded or failed; a file's URL: nothing to do). */
export const freeTexUrl = (u: string | null): void => void (u?.startsWith('blob:') && URL.revokeObjectURL(u));
/** Whether an icon is packed (its picture is `iconSrc`'s, not a URL of its own). */
export const iconPacked = (code: string): boolean => !!ICONS[code];
/** An item's or a surface's icon: NH's own, or the ずかん's (the same NH icon, already on the phone); a packed one's
 *  file isn't loose: `iconSrc`. */
export function iconUrl(code: string): string {
  const m = ITEMS[code];
  const path = typeof m?.icon === 'string' ? `art/${m.icon}.webp` : m && !m.icon && m.cat ? `art/finds/items/${m.cat}.webp` : `room/icons/${code}.webp`;
  return staticUrl(path);
}
/** Any icon's picture: its URL, or a packed one's object URL. */
export const iconSrc = (code: string): Promise<string | null> => (ICONS[code] ? blobUrl(ICONS[code]) : Promise.resolve(iconUrl(code)));
