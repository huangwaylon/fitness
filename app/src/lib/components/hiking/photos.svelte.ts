// トレイル's photos on this phone (docs/hiking.md "Photos"): the record's `hike_pic` rows folded by its rules
// (contract/hikePic.ts hikePicBookOf: queued ones shown at once), by trail, the card's photo (`hike_cover`, else the
// default: coverPic), and my changes, each an event sent at once (queued offline). A photo's two pictures (lib/hiking/
// photo.ts) wait in HIKE_PHOTO_PENDING (offline too) till `POST /himg` takes them (drain: as a photo is added, as a
// trail opens, back online), drawn from their bytes on this phone meanwhile (object URLs); everyone else reads the
// relay's `/himg/<id>` (a capability, a year's private cache). Only its sender removes a photo, held for 取り消す
// (a removal is final on the record).
//   photos.of(slug) / cover(slug, shipped) / chosen(slug)   a trail's photos (oldest first), its card's, its choice
//   photos.add(slug, files) / removeHeld(id, ms) / setCover(slug, id | null)
//   photos.full(p) / thumb(p)                                a photo's pictures' URLs
import { coverPic, hikeCoversOf, hikePicBookOf, hikePicsBySlug, newPicId, type HikeCoverOp, type HikePicEntry, type HikePicView } from '#lib/contract/hikePic.ts';
import { foldOnce } from '#lib/contract/book.ts';
import { makeHikePhoto } from './photo.ts';
import type { SendResult } from '#lib/store/backend.ts';
import { week } from '#lib/store/week.svelte.ts';
import { opClock } from '#lib/store/world.svelte.ts';
import { relayUrl } from '#lib/sync/transport.ts';
import { getKey } from '#lib/sync/storage.ts';
import { count } from '#lib/sync/log.ts';
import { keyed } from '#lib/keyed.ts';
import { HIKE_PHOTO_PENDING } from '../../../service-worker/caches.ts';

const EMPTY: readonly HikePicEntry[] = [];
const NO_COVERS: readonly HikeCoverOp[] = [];
const NONE: readonly HikePicView[] = [];
const bySlug = foldOnce((rows: readonly HikePicEntry[]) => hikePicsBySlug(hikePicBookOf(rows)));
const coversOf = foldOnce(hikeCoversOf);

/** A picture's URL on the relay ('' in a build with no relay). */
const relayPic = (id: string): string => relayUrl(`/himg/${id}`);

/** Why an add stopped: not paired yet, a picture that wouldn't decode or encode, or the send refused. */
type AddWhy = 'ready' | 'photo' | 'send';

class Photos {
  #last = 0;
  /** The pictures made here and not on the relay yet: their object URLs, by id. */
  #local = $state.raw(new Map<string, string>());

  get #book() {
    return week.model?.state.hikePic ?? EMPTY;
  }
  get ready(): boolean {
    return !!week.view?.viewer;
  }
  /** Who I am (a photo's 削除 is its sender's alone). */
  get me(): string | null {
    return week.view?.viewer ?? null;
  }

  /** A trail's standing photos, oldest first. */
  of(slug: string): readonly HikePicView[] {
    return bySlug(this.#book).get(slug) ?? NONE;
  }
  /** The photo chosen for a trail's card (its id), or null: the default. */
  chosen(slug: string): string | null {
    return coversOf(week.model?.state.hikeCovers ?? NO_COVERS).get(slug) ?? null;
  }
  /** The photo a trail's card shows, or null for its shipped one (`shipped`: it has one). */
  cover(slug: string, shipped: boolean): HikePicView | null {
    return coverPic(bySlug(this.#book).get(slug), this.chosen(slug) ?? undefined, shipped);
  }
  full(p: HikePicView): string {
    return this.#local.get(p.img) ?? relayPic(p.img);
  }
  thumb(p: HikePicView): string {
    return this.#local.get(p.th) ?? relayPic(p.th);
  }

  #now(): number {
    return (this.#last = opClock(this.#last));
  }

  /** Photos added to a trail, each made, kept till the relay has it, its op sent: how many went, or why the rest didn't. */
  async add(slug: string, files: readonly Blob[]): Promise<{ added: number; why?: AddWhy }> {
    if (!this.ready) return { added: 0, why: 'ready' };
    let added = 0;
    for (const f of files) {
      const ph = await makeHikePhoto(f);
      if (!ph) {
        count('act:hike.photo.fail.make');
        return { added, why: 'photo' };
      }
      await keep(ph.img, ph.full);
      if (ph.thId !== ph.img) await keep(ph.thId, ph.th);
      this.#show([[ph.img, ph.full], [ph.thId, ph.th]]);
      const at = this.#now();
      if (!week.send('hike_pic', { id: newPicId(at), at, slug, img: ph.img, th: ph.thId, w: ph.w, h: ph.h }).ok) return { added, why: 'send' };
      added++;
    }
    void drainHikePhotos();
    return { added };
  }
  /** A photo gone (mine only), sent after `holdMs` (the banner's 取り消す takes it back meanwhile). */
  removeHeld(p: HikePicView, holdMs: number): SendResult {
    if (!this.ready || p.who !== this.me) return { ok: false };
    return week.send('hike_pic', { id: p.id, at: this.#now(), rm: true }, holdMs > 0 ? { holdMs } : {});
  }
  /** A trail's card photo chosen, or null back to the default: false when not sent. */
  setCover(slug: string, pic: string | null): boolean {
    return this.ready && week.send('hike_cover', { slug, pic }).ok;
  }

  #show(pairs: [string, Blob][]): void {
    const next = new Map(this.#local);
    for (const [id, b] of pairs) if (!next.has(id)) next.set(id, URL.createObjectURL(b));
    this.#local = next;
  }
  /** The pictures still waiting from an earlier visit, drawn from their bytes (once a page). */
  #seen = false;
  async restore(): Promise<void> {
    if (this.#seen || typeof caches === 'undefined') return;
    this.#seen = true;
    const pending = await caches.open(HIKE_PHOTO_PENDING).catch(() => null);
    const pairs: [string, Blob][] = [];
    for (const req of (await pending?.keys()) ?? []) {
      const id = idOf(req.url), res = id ? await pending!.match(req) : undefined;
      if (id && res) pairs.push([id, await res.blob()]);
    }
    if (pairs.length) this.#show(pairs);
  }
}

/** トレイル's photos: one per phone. */
export const photos = new Photos();

const idOf = (url: string): string | null => /\/himg\/([0-9a-f]{32})$/.exec(url)?.[1] ?? null;

/** A picture kept till the relay has it. */
async function keep(id: string, b: Blob): Promise<void> {
  const url = relayPic(id);
  if (!url || typeof caches === 'undefined') return;
  await caches.open(HIKE_PHOTO_PENDING).then((c) => c.put(url, new Response(b, { headers: { 'content-type': b.type } }))).catch(() => {});
}

let draining: Promise<void> | null = null;
/** The pictures waiting, each to `POST /himg` (taken or held already: let go here; refused: let go, counted; else kept
 *  for the next try). One run at a time. */
export function drainHikePhotos(): Promise<void> {
  return (draining ??= drain().finally(() => (draining = null)));
}
async function drain(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const key = getKey();
  if (!key) return;
  const pending = await caches.open(HIKE_PHOTO_PENDING).catch(() => null);
  for (const req of (await pending?.keys()) ?? []) {
    const id = idOf(req.url);
    const res = id ? await pending!.match(req) : undefined;
    if (!id || !res) continue;
    const b = await res.blob();
    const r = await keyed(relayUrl(`/himg?id=${id}`), key, { method: 'POST', headers: { 'Content-Type': b.type }, body: await b.arrayBuffer() }, 30_000);
    if (r.ok) await pending!.delete(req);
    else if (r.res && r.res.status >= 400 && r.res.status < 500 && r.res.status !== 429) {
      await pending!.delete(req);
      count('act:hike.photo.fail.upload');
    } else return; // (offline, the relay's trouble, the day's cap: next time)
  }
}
