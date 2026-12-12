// The worker's caps and evictors: each store's bound (bytes, count, how long kept) and which entries go when it's past
// it (least recently used first; a file's older version, a slice of an unused pack); pure.
import { isMusic, ENGLISH_BANK, ENGLISH_SHARD, isPlacePic } from './paths.ts';

const isKK = (path: string): boolean => path.includes('/audio/kk/');
type AudioClass = 'music' | 'kk' | 'sfx';
const KEEP: Record<AudioClass, number> = { music: 3, kk: 2, sfx: 8 };
const classOf = (url: string): AudioClass => {
  const p = new URL(url, 'https://x/').pathname;
  return isMusic(p) ? 'music' : isKK(p) ? 'kk' : 'sfx';
};

/** Least recently used first out: `keys` in use order (oldest first: a hit is re-put at the end); which to delete so
 *  each class keeps at most its KEEP. */
export function lruEvict(keys: readonly string[]): string[] {
  return (Object.keys(KEEP) as AudioClass[]).flatMap((c) => {
    const of = keys.filter((k) => classOf(k) === c);
    return of.slice(0, Math.max(0, of.length - KEEP[c]));
  });
}

/** A hit that isn't its class's most recent yet (only then is it re-put to mark it used: not on every hit). */
export const staleUse = (keys: readonly string[], url: string): boolean => keys.filter((k) => classOf(k) === classOf(url)).at(-1) !== url;

/** The room cache's bound: its bytes past this, the least recently used go (the players' parts alone are ~23 MB in
 *  their packs, the villagers' models ~29 MB). 100 MB since 2026-11-13 (the user's call, review 11-13 N3): at 40 MB a
 *  phone sat at its cap and the shop's and museum's packs went after 3 days unused; both phones' origins are persisted
 *  (not evicted under storage pressure), a 39 GB quota. */
export const ROOM_CAP_BYTES = 100_000_000;
/** And by count: the phones held ~1,600 files of ~22 KB (38 MB, far under the bytes) on 2026-11-21, a third of the
 *  origin's entries, every model, texture and icon ever shown (a cold worker's first cache read grows with them:
 *  SHELLS_KEPT); what was used within ROOM_KEEP_MS is never let go for it. */
export const ROOM_CAP_N = 1000;
/** What was used within this is never evicted for the bound (what the island, the tent and the museum show now). */
export const ROOM_KEEP_MS = 3 * 24 * 3600_000;
/** The room cache's own index (beside its files, under this path in the scope): each URL's bytes and last use. */
export const ROOM_INDEX = '__room-index';
export type RoomIndex = Record<string, [bytes: number, usedAt: number]>;

/** A pack's slice (`?s=<from>-<to>`), as an older worker kept them: never asked for again (a pack is fetched whole),
 *  let go at once. */
const isSlice = (u: string): boolean => new URL(u, 'https://x/').searchParams.has('s');

/** A pack unused this long goes whatever the bound (room/pack/, room/player/: `<group>.<hash>.pak`, so a repack's
 *  new names left the old packs behind, never asked for again, up to ~35 MB a phone till the bound; a pack still in
 *  use but not asked for this long is 64 KB to 1.2 MB fetched again). */
export const PAK_UNUSED_MS = 7 * 24 * 3600_000;
/** Any other room file unused this long goes whatever the bound (a visitor's model, a tray's icons seen once): fetched
 *  again at its next use. */
export const ROOM_UNUSED_MS = 14 * 24 * 3600_000;

/** Which of the room cache's entries go (`index` in any order): a file's older versions (the same path under another
 *  `?v=`, used less recently: a re-converted model, never asked for again), a pack's old slices, a pack unused for
 *  PAK_UNUSED_MS and any other file unused for ROOM_UNUSED_MS, then, while the rest is over `cap` bytes or `maxN`
 *  files, the least recently used, never one used within `keepMs`. Offline (`online` false) only the bytes' bound
 *  and the stale versions: a file let go then can't be had again till the network is back (the museum, the shop). */
export function roomEvict(index: RoomIndex, now: number, cap = ROOM_CAP_BYTES, keepMs = ROOM_KEEP_MS, maxN = ROOM_CAP_N, online = true): string[] {
  const urls = Object.keys(index);
  const pathOf = (u: string) => new URL(u, 'https://x/').pathname;
  const newest = new Map<string, string>();
  for (const u of urls) {
    const p = pathOf(u), n = newest.get(p);
    if (!isSlice(u) && (!n || index[u][1] >= index[n][1])) newest.set(p, u);
  }
  const unused = (u: string) => online && now - index[u][1] > (pathOf(u).endsWith('.pak') ? PAK_UNUSED_MS : ROOM_UNUSED_MS);
  const gone = urls.filter((u) => newest.get(pathOf(u)) !== u || unused(u));
  return [...gone, ...bytesEvict(without(index, gone), now, cap, keepMs, online ? maxN : Infinity)];
}
/** The banks kept (the library's 400: ~14 MB stored): past it, the first stored go (the deck's files aren't counted: one each). */
const ENGLISH_KEEP = 400;
/** Which files go (`keys` in the order stored): a clip's (or a deck file's) older versions once a newer one is stored,
 *  then the first banks stored past `keep`. */
export function englishEvict(keys: readonly string[], keep = ENGLISH_KEEP): string[] {
  const idOf = (u: string) => {
    const path = new URL(u, 'https://x/').pathname, c = ENGLISH_BANK.exec(path)?.[1];
    return c ? `c/${c}` : `p/${ENGLISH_SHARD.exec(path)?.[1]}`;
  };
  const last = new Map(keys.map((k, i) => [idOf(k), i]));
  const older = keys.filter((k, i) => last.get(idOf(k)) !== i);
  const rest = keys.filter((k, i) => last.get(idOf(k)) === i && idOf(k).startsWith('c/'));
  return [...older, ...rest.slice(0, Math.max(0, rest.length - keep))];
}
/** The pictures' bound (of ~75 MB of sheets in all, 2026-11-10): past it the least recently used sheets go (never
 *  index.json; index.ts boundedCache). */
export const FOOD_IMG_CAP_BYTES = 40_000_000;
/** And by count (the origin's entries: SHELLS_KEPT; ~75 KB a sheet, the phones held 50-110 on 2026-11-20). */
export const FOOD_IMG_CAP_N = 300;
/** Which of the picture cache's sheets go: bytesEvict over the sheets alone (index.json is never let go). */
export const foodImgEvict = (index: RoomIndex, now: number, cap = FOOD_IMG_CAP_BYTES, maxN = FOOD_IMG_CAP_N): string[] =>
  bytesEvict(Object.fromEntries(Object.entries(index).filter(([u]) => {
    const url = new URL(u, 'https://x/');
    return url.pathname.endsWith('.webp') || isPlacePic(url);
  })), now, cap, 0, maxN);
/** The on-use art cache's bound (index.ts VILLAGERS: the villagers' renders and icons, the critters, the finds, the
 *  ground's textures, the decor's pictures; static/art is ~23 MB with more villagers than anyone sees): past it the least
 *  recently used go, never one used within ART_KEEP_MS (what the island shows now). Before 2026-11-10 it was unbounded,
 *  and renamed art stayed for good. */
export const ART_CAP_BYTES = 30_000_000;
/** And by count (~9 KB a file: the phones held ~500-650, 4.4-6 MB, on 2026-11-20; the island shows ~150-250). */
export const ART_CAP_N = 500;
export const ART_KEEP_MS = 24 * 3600_000;
/** The ずかん's icon packs and their index (static/art/finds/pack/<name>.<hash>.pak|json: lib/artPack/artPack.ts): a name's
 *  file under another hash (a repack) never asked for again. */
const ART_PACK = /\/art\/finds\/pack\/([\w-]+)\.[0-9a-f]{8}\.(?:pak|json)$/;
/** Which of the art cache's entries go (`index` in any order): a pack (or the packs' index) whose name has a newer hash
 *  used since, at once; then, while the rest is over `cap`, the least recently used, never one used within `keepMs`. */
export function artEvict(index: RoomIndex, now: number, cap = ART_CAP_BYTES, keepMs = ART_KEEP_MS, maxN = ART_CAP_N): string[] {
  const nameOf = (u: string) => ART_PACK.exec(new URL(u, 'https://x/').pathname)?.[1];
  const newest = new Map<string, string>();
  for (const u of Object.keys(index)) {
    const n = nameOf(u), m = n && newest.get(n);
    if (n && (!m || index[u][1] >= index[m][1])) newest.set(n, u);
  }
  const gone = Object.keys(index).filter((u) => {
    const n = nameOf(u);
    return n !== undefined && newest.get(n) !== u;
  });
  return [...gone, ...bytesEvict(without(index, gone), now, cap, keepMs, maxN)];
}
/** 保存した場所's Google photos' own bound (placePic store): ~45 KB each on the phones (storage.use 11-24), so the count
 *  binds first; 300 = 30 cards' 10 photos. IndexedDB, not the Cache
 *  API, so no origin entry count to mind (blobCache.ts). */
export const PLACE_PIC_CAP_BYTES = 40_000_000;
export const PLACE_PIC_CAP_N = 300;
/** Which place photos go: past either bound, the least recently used. */
export const placePicEvict = (index: RoomIndex, now: number, cap = PLACE_PIC_CAP_BYTES, maxN = PLACE_PIC_CAP_N): string[] => bytesEvict(index, now, cap, 0, maxN);
export const OWN_PHOTO_MAX = 300;
/** Which own pictures go: past OWN_PHOTO_MAX, the least recently used. */
export function ownPhotoEvict(index: RoomIndex, max = OWN_PHOTO_MAX): string[] {
  const urls = Object.keys(index).sort((a, b) => index[a][1] - index[b][1]);
  return urls.slice(0, Math.max(0, urls.length - max));
}
/** The guides' photos (isGuidePhoto) once seen: a store that outlives builds (blobCache.ts `photos`), revalidated in
 *  the background. All the guides' photos are ~3.7 MB: the bound is for what a new trip adds. */
export const PHOTO_CAP_BYTES = 20_000_000;
/** A seen photo is served from the cache and checked again in the background once it is older than this. */
export const PHOTO_FRESH_MS = 24 * 3600_000;
/** The maps' tiles once seen (OpenFreeMap's vector tiles, USGS's and GSI's raster topo; blobCache.ts `tiles`): only
 *  what a map drew. */
export const TILE_CAP_BYTES = 30_000_000;
/** And by count (the origin's entries: SHELLS_KEPT; ~20-60 KB a tile; 800 and 60 MB till 2026-11-21, when a phone held
 *  498, 23 MB): a trail's or a city's few views; a trip or a trail kept whole offline is a saved area, never bounded. */
export const TILE_CAP_N = 300;
/** Tiles change seldom (OpenFreeMap rebuilds weekly, the topo maps yearly): a seen one is refetched past this. */
export const TILE_FRESH_MS = 14 * 24 * 3600_000;
/** `index` less the URLs `gone`. */
const without = (index: RoomIndex, gone: readonly string[]): RoomIndex => {
  const rest = { ...index };
  for (const u of gone) delete rest[u];
  return rest;
};

/**
 * A bounded cache's entries (any order: [bytes, last use]) to delete so the rest is within `cap` bytes and `maxN`
 * entries: the least recently used first, never one used within `keepMs`. Every bounded cache's evictor ends in it,
 * after its own stale rule:
 *
 * | cache | cap | kept (used within) | stale at once |
 * |---|---|---|---|
 * | room (models, packs) | ROOM_CAP_BYTES 100 MB, ROOM_CAP_N 1,000 | ROOM_KEEP_MS 3 d: the island, tent and museum now | a path's older `?v=`, a pack's slices, a pack unused PAK_UNUSED_MS 7 d, any other file ROOM_UNUSED_MS 14 d |
 * | art (on use) | ART_CAP_BYTES 30 MB, ART_CAP_N 500 | ART_KEEP_MS 24 h: what the island shows now | a ずかん pack's older hash (artEvict) |
 * | food-img (sheets) | FOOD_IMG_CAP_BYTES 40 MB, FOOD_IMG_CAP_N 300 | 0 | the sheets a new index no longer names (foodImgStale) |
 * | placePic (Google photos) | PLACE_PIC_CAP_BYTES 40 MB, PLACE_PIC_CAP_N 300 | 0 | — |
 * | photos, tiles | PHOTO_CAP_BYTES 20 MB, TILE_CAP_BYTES 30 MB, TILE_CAP_N 300 | 0 | refetched past PHOTO_FRESH_MS 24 h / TILE_FRESH_MS 14 d |
 */
export function bytesEvict(index: RoomIndex, now: number, cap: number, keepMs = 0, maxN = Infinity): string[] {
  let total = 0, n = 0;
  for (const u in index) (total += index[u][0]), n++;
  const out: string[] = [];
  for (const u of Object.keys(index).filter((u) => now - index[u][1] > keepMs).sort((a, b) => index[a][1] - index[b][1])) {
    if (total <= cap && n <= maxN) break;
    out.push(u);
    total -= index[u][0];
    n--;
  }
  return out;
}
