// トレイル's photos on this phone (docs/hiking.md "Photos"): the record's `hike_pic` rows folded by its rules
// (contract/hikePic.ts hikePicBookOf: queued ones shown at once), by trail, the card's photo (`hike_cover`, else the
// default: coverPic), and my changes, each an event sent at once (queued offline). A photo's two pictures (photo.ts)
// wait in HIKE_PHOTO_PENDING (offline too: sync/picQueue.ts) till `POST /himg` takes them (drainHikePhotos: as a photo
// is added, as a trail opens, back online), drawn from their bytes on this phone meanwhile (object URLs); everyone else reads the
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
import { picQueue } from '#lib/sync/picQueue.ts';
import { count } from '#lib/sync/log.ts';
import { HIKE_PHOTO_PENDING } from '../../../service-worker/paths.ts';

const EMPTY: readonly HikePicEntry[] = [];
const NO_COVERS: readonly HikeCoverOp[] = [];
const NONE: readonly HikePicView[] = [];
const bySlug = foldOnce((rows: readonly HikePicEntry[]) => hikePicsBySlug(hikePicBookOf(rows)));
const coversOf = foldOnce(hikeCoversOf);

// (taken: the relay has it, so its object URL is let go: `photos` is made below, read only once a drain runs)
const queue = picQueue({ cache: HIKE_PHOTO_PENDING, route: '/himg', fail: 'act:hike.photo.fail.upload', answerMs: 30_000, taken: async (url) => photos.taken(url) });
/** A picture's URL on the relay ('' in a build with no relay). */
const relayPic = queue.url;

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
      // (not kept on this phone, storage full: no op naming it, the photo never to reach the relay)
      if (!(await queue.keep(ph.img, ph.full))) return { added, why: 'photo' };
      // (the full kept, its thumbnail not: the full let go too, never uploaded for nothing, review X-05)
      if (ph.thId !== ph.img && !(await queue.keep(ph.thId, ph.th))) return void (await queue.forget(ph.img)), { added, why: 'photo' };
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

  /** A picture the relay has now: its object URL let go (a hike's photos pinned ~1 MB each for the app's life), the
   *  relay's copy shown from here on. */
  taken(url: string): void {
    const id = /\/([0-9a-f]{32})$/.exec(url)?.[1], u = id ? this.#local.get(id) : undefined;
    if (!id || !u) return;
    const next = new Map(this.#local);
    next.delete(id);
    this.#local = next;
    URL.revokeObjectURL(u);
  }

  #show(pairs: [string, Blob][]): void {
    const next = new Map(this.#local);
    for (const [id, b] of pairs) if (!next.has(id)) next.set(id, URL.createObjectURL(b));
    this.#local = next;
  }
  /** The pictures still waiting from an earlier visit, drawn from their bytes (once a page). */
  #seen = false;
  async restore(): Promise<void> {
    if (this.#seen) return;
    this.#seen = true;
    const pairs = await queue.waiting();
    if (pairs.length) this.#show(pairs);
  }
}

/** トレイル's photos: one per phone. */
export const photos = new Photos();

/** The pictures waiting, each to `POST /himg` (sync/picQueue.ts). */
export const drainHikePhotos = queue.drain;
