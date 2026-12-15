// マイ食品's own pictures (docs/food-data.md "Pictures": `food_custom` `img`, the relay's /img/<id>): the live custom
// foods' (Food.svelte setCustomPics, as they fold), so imgOf (images.ts) finds a custom food's picture as it finds a
// sheet's cell (the whole 384 px file; cells.ts draws it), for every row, the amount, FoodPhoto and a recipe's plate. A
// deleted food or picture is gone from here, so its rows fall back to the tile. The photo cache (service worker:
// OWN_PHOTO_CACHE) is pruned to what a live food names. A photo just made (FoodCustom's) is drawn from its bytes at once
// and waits in OWN_PHOTO_PENDING (offline too: the service worker serves it) till `POST /img` takes it (sync/picQueue.ts;
// drainPhotos: at its ほぞん, as ごはん opens, back online), then moves to the cache.
import { picQueue } from '#lib/sync/picQueue.ts';
import { primeCell } from '#lib/food/cells.ts';
import { OWN_PHOTO_CACHE, OWN_PHOTO_PENDING } from '../../../service-worker/paths.ts';
import { ownPics, type FoodImg } from '#lib/food/images.ts';

/** The pictures' size (the relay takes only this: relay/src/img.ts). */
export const OWN_PX = 384;
/** A custom food's picture as the record names it (CustomOp `img`, `ig`). */
type Pic = { img: string; ig: boolean };
let pics = $state.raw(new Map<string, Pic>());

const queue = picQueue({
  cache: OWN_PHOTO_PENDING, route: '/img', fail: 'act:food.photo.fail.upload', answerMs: 20_000,
  taken: (url, b) => caches.open(OWN_PHOTO_CACHE).then((c) => c.put(url, new Response(b, { headers: { 'content-type': b.type } })))
});
/** A picture's URL (the relay's), '' in a build with no relay. */
const ownPicUrl = queue.url;

/** The live custom foods (all of them, once the record is in): their pictures, by food id `custom:<id>`. */
export function setCustomPics(cs: readonly { id: string; img?: string; ig?: true }[]): void {
  const next = new Map<string, Pic>();
  for (const c of cs) if (c.img) next.set(`custom:${c.id}`, { img: c.img, ig: c.ig === true });
  if (next.size === pics.size && [...next].every(([k, v]) => pics.get(k)?.img === v.img && pics.get(k)?.ig === v.ig)) return;
  // (to none from some: the last one's food deleted, its photo pruned too; none from the start, nothing: the record not in yet)
  const had = pics.size;
  pics = next;
  if (next.size || had) prune();
}

/** A custom food's picture as a cell (the whole file), or null. */
function customPic(id: string): FoodImg | null {
  const p = pics.get(id);
  const url = p ? ownPicUrl(p.img) : '';
  return url ? { url, x: 0, y: 0, size: OWN_PX } : null;
}

ownPics(customPic);

/** A picture by its id as a cell (the editor's, before its food is saved), or null. */
export function picCell(img: string): FoodImg | null {
  const url = ownPicUrl(img);
  return url ? { url, x: 0, y: 0, size: OWN_PX } : null;
}

/** Whether a food's picture is its owner's photo (no イメージ badge, no 「生成」 line); an illustration (`ig`) is not. */
export const isOwnPhoto = (id: string): boolean => pics.get(id)?.ig === false;

let pruning: ReturnType<typeof setTimeout> | undefined;
/** The cached pictures no live custom food names, deleted a moment after the foods change. */
function prune(): void {
  if (typeof caches === 'undefined') return;
  clearTimeout(pruning);
  pruning = setTimeout(async () => {
    const named = new Set([...pics.values()].map((p) => ownPicUrl(p.img)));
    try {
      const c = await caches.open(OWN_PHOTO_CACHE);
      for (const k of await c.keys()) if (/\/img\/[0-9a-f]{32}$/.test(k.url) && !named.has(k.url)) await c.delete(k);
    } catch {
      /* (a private window's caches: nothing kept to prune) */
    }
  }, 2000);
}

/** A photo made here, kept till the relay has it, drawn from its bytes meanwhile. */
export async function keepPhoto(img: string, b: Blob): Promise<boolean> {
  const url = ownPicUrl(img);
  if (!url) return false;
  primeCell(url, b);
  return queue.keep(img, b);
}

/** The photos waiting, each to `POST /img` (taken: into the cache). */
export const drainPhotos = queue.drain;
