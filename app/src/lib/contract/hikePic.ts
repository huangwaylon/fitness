// トレイル's own photos (docs/hiking.md "Photos", docs/backend.md#events `hike_pic`, `hike_cover`): pictures anyone adds
// to a trail (a guide trail's slug, or a registered hike's `u-<id>`), seen by all three (the guest too: contract/guest.ts),
// and the one a trail's card shows. The bytes are the relay's (relay/src/img.ts, the `hike_img` table, `/himg/<id>`):
// a full picture (long edge at most HPIC_FULL_PX) and a thumb (HPIC_THUMB_PX), each named by the first 128 bits of its
// SHA-256, made on the phone (components/hiking/photo.ts: no Exif, no location).
// - `hike_pic` `{id, at, slug, img, th, w, h}` (`w`, `h`: the full picture's size), a removal `{id, at, rm: true}`. One
//   slot an id (HikePicBook): a photo is never edited (a second set is a retry: acknowledged), only its sender removes
//   it (`forbidden` else), a removal is final; at most HPIC_MAX standing a person.
// - `hike_cover` `{slug, pic}`: the card's photo, a `hike_pic` id of that slug, or null back to the default (the
//   shipped photo; a trail with none, its oldest photo). One slot a slug: the latest to arrive wins (as `hike_start`).
// Shared by the record (relay/src/store.ts), the model (model/state.ts) and the sheet; pure and dependency-free.
import type { Who } from '../types.ts';
import { AHEAD_MS, isInt, isMs, newOpId, only } from './ops.ts';
import { Book, foldOnce, type Queued, type Verdict } from './book.ts';
import { HIKE_SLUG } from './hikeStart.ts';

type Rec = Record<string, unknown>;

/** The full picture's long edge at most, the thumb's (the list's card band and row; the sheet's strip). @public (components/hiking/photo.ts) */
export const HPIC_FULL_PX = 1600;
/** @public (components/hiking/photo.ts) */
export const HPIC_THUMB_PX = 640;
/** A person's photos standing at most (a removal's row uncounted): one past them is refused (`hike_pic full`). */
export const HPIC_MAX = 300;

const ID = /^p[0-9a-z]{6,24}$/;
/** A picture's id on the relay: 32 lower-case hex. @public (relay/src/img.ts) */
export const HPIC_IMG = /^[0-9a-f]{32}$/;
const isPicId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const isImg = (v: unknown): v is string => typeof v === 'string' && HPIC_IMG.test(v);
const isSlug = (v: unknown): v is string => typeof v === 'string' && HIKE_SLUG.test(v);

/** A new photo's id. */
export const newPicId = (at: number): string => newOpId('p', at);

type PicSet = { id: string; at: number; slug: string; img: string; th: string; w: number; h: number; rm?: undefined };
type PicRm = { id: string; at: number; rm: true };
export type HikePicOp = PicSet | PicRm;
export type HikePicRow = { type: 'hike_pic'; who: Who; op: HikePicOp };

/** A `hike_pic`'s data, its known keys only, each well-formed, or null. `now`: the record's clock (an `at` more than a
 *  day past it is refused); omitted, no bound. */
export function hikePicOf(d: Rec, now?: number): HikePicOp | null {
  if (!isPicId(d.id) || !isMs(d.at) || (now !== undefined && d.at > now + AHEAD_MS)) return null;
  if (d.rm !== undefined) return d.rm === true && only(d, ['id', 'at', 'rm']) ? { id: d.id, at: d.at, rm: true } : null;
  if (!only(d, ['id', 'at', 'slug', 'img', 'th', 'w', 'h']) || !isSlug(d.slug) || !isImg(d.img) || !isImg(d.th)) return null;
  if (!isInt(d.w, 1, HPIC_FULL_PX) || !isInt(d.h, 1, HPIC_FULL_PX)) return null;
  return { id: d.id, at: d.at, slug: d.slug, img: d.img, th: d.th, w: d.w, h: d.h };
}

export const hikePicRowOf = (type: string, d: Rec, who: Who): HikePicRow | null => {
  if (type !== 'hike_pic') return null;
  const op = hikePicOf(d);
  return op ? { type, who, op } : null;
};

/** The slot a `hike_pic` row fills: its id's. */
export const hikePicSlot = (d: Rec): string | null => (isPicId(d.id) ? `hike_pic|${d.id}` : null);

export type HikePicVerdict = Verdict<HikePicRow, 'full' | 'forbidden'>;

/** The photos as the record holds them (each id's latest row). */
export class HikePicBook extends Book<HikePicRow, 'full' | 'forbidden'> {
  protected slotOf(r: HikePicRow): string {
    return `hike_pic|${r.op.id}`;
  }
  protected countOf(r: HikePicRow): string | null {
    return r.op.rm ? null : `n|${r.who}`;
  }

  /** `n`: the sender's standing photos when the book doesn't hold them all (the record's kept count). */
  accept(r: HikePicRow, n = this.count(`n|${r.who}`)): HikePicVerdict {
    const held = this.rows.get(this.slotOf(r)) ?? null;
    // a removal is final; a photo is never edited (a set again is a retry)
    if (held?.op.rm || (held && !r.op.rm)) return { v: 'stale' };
    if (r.op.rm) {
      if (!held) return { v: 'stale' };
      // only its sender takes a photo away
      return held.who === r.who ? { v: 'append', row: r, drop: [] } : { v: 'forbidden' };
    }
    return n >= HPIC_MAX ? { v: 'full' } : { v: 'append', row: r, drop: [] };
  }
}

export type HikePicEntry = Queued<HikePicRow>;
const hikePicFold = (rows: Iterable<HikePicEntry>): HikePicBook => new HikePicBook().fold(rows);
/** A model's list folded, once per list. */
export const hikePicBookOf = foldOnce(hikePicFold);

/** A standing photo as the sheet shows it: its op and who added it. */
export type HikePicView = PicSet & { who: Who };

/** The standing photos, by trail, each trail's oldest first. */
export function hikePicsBySlug(book: HikePicBook): Map<string, HikePicView[]> {
  const out = new Map<string, HikePicView[]>();
  for (const r of book.rows.values()) {
    if (r.op.rm) continue;
    const v: HikePicView = { ...r.op, who: r.who };
    const l = out.get(v.slug);
    if (l) l.push(v);
    else out.set(v.slug, [v]);
  }
  for (const l of out.values()) l.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return out;
}

/** Every picture a standing photo names (its full one and its thumb): the relay's sweep keeps these (img.ts). */
export function hikePicImgs(book: HikePicBook): Set<string> {
  const out = new Set<string>();
  for (const r of book.rows.values()) if (!r.op.rm) (out.add(r.op.img), out.add(r.op.th));
  return out;
}

// ---------------------------------------------------------------- the card's photo

export interface HikeCoverOp { slug: string; pic: string | null }

/** A `hike_cover`'s data, its two keys only, or null. */
export function hikeCoverOf(d: Rec): HikeCoverOp | null {
  if (!only(d, ['slug', 'pic']) || !isSlug(d.slug)) return null;
  return d.pic === null || isPicId(d.pic) ? { slug: d.slug, pic: d.pic } : null;
}

/** Its record slot: its slug's. */
export const hikeCoverSlot = (d: Rec): string | null => (isSlug(d.slug) ? `hike_cover|${d.slug}` : null);

/** Each slug's chosen photo from the model's rows in server order (the last of a slug wins; a null one, none). */
export function hikeCoversOf(rows: readonly HikeCoverOp[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) {
    if (r.pic === null) m.delete(r.slug);
    else m.set(r.slug, r.pic);
  }
  return m;
}

/** The photo a trail's card shows, or null for its shipped one: the chosen photo while it stands on this trail; else,
 *  for a trail with no shipped photo, its oldest (the app's photos, and a share's: hiking/shareSource.ts). */
export function coverPic<P extends { id: string }>(pics: readonly P[] | undefined, chosen: string | undefined, shipped: boolean): P | null {
  const p = chosen ? pics?.find((x) => x.id === chosen) : undefined;
  return p ?? (shipped ? null : (pics?.[0] ?? null));
}
