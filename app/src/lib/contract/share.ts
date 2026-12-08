// 共有 (docs/sharing.md; trips' docs/travel.md "Sharing"): a link a member makes so someone without a key sees one
// part of ours read-only, until it expires or is turned off. Shared by the relay (relay/src/share.ts: the tables, the
// API, `POST /share`, `GET /share/p/…`) and the app (the 共有 page, the visitor's pages). A kind is a registry entry
// (SHARE_KINDS: its refs, the record tables its snapshot may read, its fields) and a public view. Every kind is served
// by the relay per visit (`POST /share`, visits counted): `trips` to the app's /s, `trails` (the owner's picked
// `items`) to the friends' site (https://umeway.github.io/trails/), its photos by `GET /share/p/…` (sharePicPath). Pure.
import { isRec } from './guards.ts';
import { HIKE_DIFF, type HikeDiff } from './hike.ts';
import type { TrackFile } from './hikeTrack.ts';
import { packList, packOpOf, PackBook, tripNoteOf, PACK_NAME, type L, type PackCat, type PackSeed } from './pack.ts';
import { cleanLine } from './text.ts';
import { idLikeRuns, LOCK, redactPrivate } from './private.ts';

/** The trips a `trip` link may name (travel/types.ts TripId: trips.test pins them equal). */
export const SHARE_TRIP_REFS = ['okinawa', 'seattle', 'nz', 'zao'] as const;
export type ShareTripRef = (typeof SHARE_TRIP_REFS)[number];
/** A `trips` link's one ref: the whole trips page. */
export const SHARE_TRIPS_REF = 'all';
/** A `trails` share's one ref: the trails (which ones: its `items`). @public (the 共有 page) */
export const SHARE_TRAILS_REF = 'all';

/** The trip note's keys the guides name as `{p:key}` (trips.test pins them equal): private values, never shared (each
 *  stays 🔒 on the page). The note's other keys are free text, shared redacted (redactPrivate). */
export const SHARE_PRIVATE_NOTE_KEYS: Record<ShareTripRef, readonly string[]> = {
  okinawa: ['flightRef', 'ticket', 'carRef', 'onboardingUrl', 'traveller1'],
  seattle: [],
  nz: ['flightRef', 'expediaRef', 'traveller1', 'traveller2'],
  zao: []
};
/** A note key that names something private whatever the guides say (a booking, a ticket, a name, a link…): never
 *  shared either. */
const PRIVATE_KEY = /ref|ticket|pass|travel|name|url|link|mail|phone|tel|conf|pnr|book|itin|card|member|addr|birth|code|pin|id$/i;

/** What a kind's snapshot may read of the record, through a narrowed reader (the relay's queries, by slot or by these
 *  event types only), never an SQL handle: a trip's packing rows and its note (`pack`, `trip_note`); a registered
 *  hike, its track, a trail photo, a trail's chosen cover (`hike`, `hike_trk`, `hike_pic`, `hike_cover`). */
type ShareRead = 'pack' | 'trip_note' | 'hike' | 'hike_trk' | 'hike_pic' | 'hike_cover';
export interface ShareSource {
  /** A trip's packing rows and note as the record holds them (each slot's latest). */
  pack(trip: string): PackBook;
  /** A registered hike standing (its `hike` row's op), or null (none, removed). */
  hike(id: string): ShareHikeIn | null;
  /** A registered hike's track (`hike_trk`), or null. */
  track(id: string): TrackFile | null;
  /** A trail photo standing (its `hike_pic` op: slug, full picture, thumb, size), or null (none, removed). */
  pic(id: string): { slug: string; img: string; th: string; w: number; h: number } | null;
  /** Every photo standing on a trail (anyone's), oldest first. */
  trailPics(slug: string): SharePicIn[];
  /** A trail's chosen cover (`hike_cover`'s `pic`: a `hike_pic` id), or null (the default). */
  cover(slug: string): string | null;
}
/** A trail photo as the source hands it: its `hike_pic` id, trail, full picture, thumb and size. @public (relay/src/share.ts) */
export interface SharePicIn { id: string; slug: string; img: string; th: string; w: number; h: number }
/** A registered hike as the source hands it (contract/hike.ts HikeOp's set: the builder takes what it may). */
interface ShareHikeIn { name: string; area: string; km?: number; gainM?: number; downM?: number; time?: string; diff?: HikeDiff; [k: string]: unknown }

/** A kind's rules: the refs it may name, what of the record its snapshot may read (none: the builder gets no source),
 *  the snapshot's fields (anything else is dropped), its size at most (its JSON's characters), the builder (`trails`'
 *  from its share's `items`), and a kind's items as kept (none: the kind has no items; null: refused). */
interface ShareKindDef {
  refs: readonly string[];
  reads: readonly ShareRead[];
  fields: readonly string[];
  max: number;
  snapshot: (src: ShareSource, items: ShareItems) => Record<string, unknown>;
  items?: (v: unknown) => ShareItems | null;
}

/** The kinds' refs alone: what a visitor's page checks a reply by (readReplyOf), apart from the builders (SHARE_KINDS:
 *  the relay's), so /s never loads the snapshot code. */
const SHARE_KIND_RULES = {
  trip: { refs: SHARE_TRIP_REFS },
  trips: { refs: [SHARE_TRIPS_REF] },
  trails: { refs: [SHARE_TRAILS_REF] }
} as const satisfies Record<string, Pick<ShareKindDef, 'refs'>>;

/** The kinds. `trip` (one trip, v1: still read, no longer made): its guide is in the app's bundle, its snapshot empty,
 *  never the note or the packing list. `trips` (the whole trips page, 2026-11-20): every trip's guide from the bundle,
 *  and from the record its packing list and its note's free values, redacted (sharedTrips). `trails` (2026-12-08):
 *  the trails the owner picked, each with its photos (sharedTrails). */
export const SHARE_KINDS = {
  trip: { ...SHARE_KIND_RULES.trip, reads: [], fields: [], max: 20_000, snapshot: () => ({}) },
  trips: { ...SHARE_KIND_RULES.trips, reads: ['pack', 'trip_note'], fields: ['trips'], max: 200_000, snapshot: (src: ShareSource) => ({ trips: sharedTrips(src) }) },
  trails: {
    ...SHARE_KIND_RULES.trails, reads: ['hike', 'hike_trk', 'hike_pic', 'hike_cover'], fields: ['trails'], max: 2_000_000,
    snapshot: (src: ShareSource, items: ShareItems) => ({ trails: sharedTrails(src, items) }), items: (v: unknown) => shareTrailItemsOf(v)
  }
} as const satisfies Record<keyof typeof SHARE_KIND_RULES, ShareKindDef>;
export type ShareKind = keyof typeof SHARE_KIND_RULES;
/** The kinds a member can make now (share_make): a `trip` link is only read and managed. @public (relay/src/share.ts) */
export const SHARE_MAKE_KINDS: readonly ShareKind[] = ['trips', 'trails'];

/** @public (relay/src/share.ts) */
export const isShareKind = (v: unknown): v is ShareKind => typeof v === 'string' && Object.hasOwn(SHARE_KIND_RULES, v);
/** Whether `ref` is one `kind` may name. */
export const isShareRef = (kind: ShareKind, ref: unknown): ref is string => typeof ref === 'string' && (SHARE_KIND_RULES[kind].refs as readonly string[]).includes(ref);
/** A kind's items as kept (its own check: anything else, or a kind without items, null). @public (relay/src/share.ts) */
export function shareItemsOf(kind: ShareKind, v: unknown): ShareItems | null {
  const def: ShareKindDef = SHARE_KINDS[kind];
  return def.items ? def.items(v) : null;
}

/** No source: a kind that reads nothing gets this, and any read throws. */
const none = (): never => {
  throw new Error('this kind reads nothing');
};
const NO_SOURCE: ShareSource = { pack: none, hike: none, track: none, pic: none, trailPics: none, cover: none };

/** A kind's snapshot: the builder's (`trails`' from its share's `items`), its whitelisted fields only; null when past
 *  the kind's `max` (never served). */
export function shareSnapshot(kind: ShareKind, src: ShareSource = NO_SOURCE, items: ShareItems = []): Record<string, unknown> | null {
  const def: ShareKindDef = SHARE_KINDS[kind];
  const raw = def.snapshot(def.reads.length ? src : NO_SOURCE, items);
  const out: Record<string, unknown> = {};
  for (const f of def.fields) if (Object.hasOwn(raw, f)) out[f] = raw[f];
  return JSON.stringify(out).length <= def.max ? out : null;
}

// ---------------------------------------------------------------- the `trips` kind's data

/** A packing op as a stranger gets it: an id's state (no `by`, no time, no ticks) or its removal. */
type SharedPackOp =
  | { id: string; rm: true }
  | { id: string; kind: 'cat'; ord: number; name: L; icon: string }
  | { id: string; kind: 'item'; cat: string; ord: number; name: L; note?: L };
/** A trip as the snapshot has it: the record's packing ops over the bundle's seed, and its note's free values. */
export interface SharedTrip { pack: SharedPackOp[]; notes: string[] }
export type SharedTrips = Partial<Record<ShareTripRef, SharedTrip>>;

const PACK_NOTE_MAX = 120;
const NOTE_MAX = 500;
/** A text redacted and cut to `max` after; null (withheld: fail closed) when not a string, or when an ID-like run is
 *  still in it. */
function redacted(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const x = cleanLine(redactPrivate(v), max);
  return idLikeRuns(x).length ? null : x;
}
/** A text pair redacted (each side), null when a side is withheld or nothing is left. */
function redactL(l: L, max: number): L | null {
  const out: L = {};
  for (const k of ['ja', 'en'] as const) {
    if (l[k] === undefined) continue;
    const v = redacted(l[k], max);
    if (v === null) return null;
    if (v) out[k] = v;
  }
  return out.ja || out.en ? out : null;
}
/** A category's icon as shared: a guide icon's name only (an emoji is someone's pick, and none is needed). */
const ICON_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const isNewPackId = (id: string): boolean => id.startsWith('_');
/** The time a shared op is read back with (it has none: any valid one; the ops' slots never meet). */
const SHARED_AT = 1e12;

/** Every trip's shared data, field by field from the record's rows (never an op's data spread): everyone's packing
 *  ops (no `by`, time or ticks), names and notes redacted; the note's
 *  values whose keys aren't private (SHARE_PRIVATE_NOTE_KEYS, PRIVATE_KEY), redacted, in their keys' order. */
export function sharedTrips(src: ShareSource): SharedTrips {
  const out: SharedTrips = {};
  for (const trip of SHARE_TRIP_REFS) {
    const book = src.pack(trip);
    const pack: SharedPackOp[] = [];
    for (const r of book.rows.values()) {
      if (r.type !== 'pack' || r.op.trip !== trip) continue;
      const op = r.op;
      if (op.rm) {
        pack.push({ id: op.id, rm: true });
        continue;
      }
      const name = redactL(op.name, PACK_NAME);
      if (!name) continue;
      if (op.kind === 'cat') pack.push({ id: op.id, kind: 'cat', ord: op.ord, name, icon: op.icon && ICON_NAME.test(op.icon) ? op.icon : 'shopping-bag' });
      else if (op.cat) {
        const note = op.note ? redactL(op.note, PACK_NOTE_MAX) : null;
        pack.push({ id: op.id, kind: 'item', cat: op.cat, ord: op.ord, name, ...(note ? { note } : {}) });
      }
    }
    const note = tripNoteOf(trip, book) ?? {};
    const notes: string[] = [];
    for (const k of Object.keys(note).sort()) {
      if (SHARE_PRIVATE_NOTE_KEYS[trip].includes(k) || PRIVATE_KEY.test(k)) continue;
      const x = redacted(note[k], NOTE_MAX);
      if (x?.replaceAll(LOCK, '').trim()) notes.push(x);
    }
    if (pack.length || notes.length) out[trip] = { pack, notes };
  }
  return out;
}

/** A `trips` snapshot as the page reads it: each trip's ops checked as the record would (packOpOf), its notes strings;
 *  anything else dropped. */
export function sharedTripsOf(data: unknown): SharedTrips {
  const out: SharedTrips = {};
  const trips = isRec(data) && isRec(data.trips) ? data.trips : {};
  for (const trip of SHARE_TRIP_REFS) {
    const t = trips[trip];
    if (!isRec(t)) continue;
    const pack: SharedPackOp[] = [];
    for (const o of Array.isArray(t.pack) ? t.pack : []) {
      if (!isRec(o) || typeof o.id !== 'string' || 'by' in o || 'at' in o || 'trip' in o) continue;
      const op = packOpOf('pack', { ...o, trip, at: SHARED_AT, ...(isNewPackId(o.id) && o.rm === undefined ? { by: 'A' } : {}) });
      if (!op) continue;
      if (op.rm) pack.push({ id: op.id, rm: true });
      else if (op.kind === 'cat') pack.push({ id: op.id, kind: 'cat', ord: op.ord, name: op.name, icon: op.icon ?? 'shopping-bag' });
      else if (op.cat) pack.push({ id: op.id, kind: 'item', cat: op.cat, ord: op.ord, name: op.name, ...(op.note ? { note: op.note } : {}) });
    }
    const notes = (Array.isArray(t.notes) ? t.notes : []).filter((x): x is string => typeof x === 'string' && x.length <= NOTE_MAX * 2);
    out[trip] = { pack, notes };
  }
  return out;
}

/** A shared trip's packing list: the bundle's seed with the shared ops over it (contract/pack.ts packList; no ticks). */
export function sharedPackList(trip: ShareTripRef, seed: PackSeed | null | undefined, shared: SharedTrip | undefined): PackCat[] {
  const book = new PackBook();
  for (const o of shared?.pack ?? []) {
    const d = { ...o, trip, at: SHARED_AT, ...('rm' in o || !isNewPackId(o.id) ? {} : { by: 'A' }) };
    const op = packOpOf('pack', d);
    if (op) book.put({ type: 'pack', who: 'A', op });
  }
  return packList(trip, seed, book);
}

// ---------------------------------------------------------------- the `trails` kind

/** The guide's trails (lib/hiking/slugs.ts TRAIL_SLUGS: share.test pins them equal). */
export const SHARE_GUIDE_SLUGS = ['lake-22', 'snow-lake', 'lake-valhalla', 'talapus-lake', 'mount-pilchuck', 'bridal-veil', 'skyline-loop', 'enchantments', 'fuji-yoshida', 'kinpu-odarumi', 'utsukushigahara', 'akagi-kurobi', 'akigawa-shiroyama', 'ono-yama'] as const;
/** @public (the viewer) */
export type ShareGuideSlug = (typeof SHARE_GUIDE_SLUGS)[number];
const isGuideSlug = (v: unknown): v is ShareGuideSlug => (SHARE_GUIDE_SLUGS as readonly unknown[]).includes(v);
/** A registered hike's slug (lib/hiking/user.ts userSlug: `u-<its id>`, contract/hike.ts's id). */
const USER_SLUG = /^u-(h[0-9a-z]{6,24})$/;
/** A trail photo's id (contract/hikePic.ts `hike_pic` `id`). */
const PIC_ID = /^p[0-9a-z]{6,24}$/;
/** A picture on the relay (contract/hikePic.ts `img`, `th`: hike_img's ids). */
const IMG_ID = /^[0-9a-f]{32}$/;

/** A `trails` share's trails at most, a trail's photos picked at most, and the share's in all. @public (the 共有 page) */
export const SHARE_TRAILS_MAX = 30;
/** @public (the 共有 page) */
export const SHARE_TRAIL_PICS_MAX = 60;
/** @public (the 共有 page) */
export const SHARE_PICS_MAX = 300;

/** A trail the owner picked: its slug (a guide trail's, or a registered hike's `u-<id>`) and, from the first version
 *  (2026-12-08, still read), the photos picked one by one (`hike_pic` ids, in the order shown; empty: no photos) with
 *  the one its card shows (one of `pics`). Without `pics` (the 共有 page's since 2026-12-08's second look): every photo
 *  standing on the trail, anyone's, when read (sharedTrails). */
export interface ShareTrailItem { slug: string; pics?: string[]; cover?: string }
/** A share's items (`trails`': its trails, in the order shown). */
export type ShareItems = ShareTrailItem[];

/** A `trails` share's items as kept: an array of at most SHARE_TRAILS_MAX trails, each `{slug, pics?, cover?}` only, a
 *  slug once, a photo once in the share, at most SHARE_TRAIL_PICS_MAX a trail and SHARE_PICS_MAX in all, the cover one
 *  of its trail's picks; else null (refused whole). An empty list is a share of nothing (yet). */
export function shareTrailItemsOf(v: unknown): ShareTrailItem[] | null {
  if (!Array.isArray(v) || v.length > SHARE_TRAILS_MAX) return null;
  const slugs = new Set<string>(), pics = new Set<string>(), out: ShareTrailItem[] = [];
  for (const x of v as unknown[]) {
    if (!isRec(x) || Object.keys(x).some((k) => k !== 'slug' && k !== 'pics' && k !== 'cover')) return null;
    const { slug, pics: ps, cover } = x;
    if (typeof slug !== 'string' || !(isGuideSlug(slug) || USER_SLUG.test(slug)) || slugs.has(slug)) return null;
    slugs.add(slug);
    if (ps === undefined) {
      if (cover !== undefined) return null;
      out.push({ slug });
      continue;
    }
    if (!Array.isArray(ps) || ps.length > SHARE_TRAIL_PICS_MAX) return null;
    for (const p of ps as unknown[]) {
      if (typeof p !== 'string' || !PIC_ID.test(p) || pics.has(p)) return null;
      pics.add(p);
    }
    if (cover !== undefined && !(ps as unknown[]).includes(cover)) return null;
    out.push({ slug, pics: [...(ps as string[])], ...(cover !== undefined ? { cover: cover as string } : {}) });
  }
  return pics.size <= SHARE_PICS_MAX ? out : null;
}

/** A guide trail's fields the viewer may show from the build (lib/hiking/types.ts Trail): its write-up and figures.
 *  Never `plan` (its `{p:}` values: the link, the party, who planned it; and its date), never `walked` (its date). The
 *  shipped photos are AllTrails users' and never shown; `photo` (a Wikimedia Commons one's credit) only with it.
 *  @public (the viewer) */
export const SHARE_GUIDE_FIELDS = ['slug', 'name', 'area', 'lengthKm', 'gainM', 'diff', 'route', 'time', 'season', 'dogs', 'permit', 'center', 'summary', 'description', 'tips', 'tiles', 'photo'] as const;

/** A trail's photo as shared: its place among the trail's photos (`n`, from 0: its picture is
 *  `GET <relay>/share/p/<token>/<trail key>/<n>?s=th|full`, sharePicPath; never the `hike_pic` id, which carries its time,
 *  nor the picture's) and the full picture's size. @public (the viewer) */
export interface SharedTrailPic { n: number; w: number; h: number }
/** A registered hike as shared: its name, area, figures and track only (never its notes, YAMAP `ref`, source, status,
 *  who, date or start time). @public (the viewer) */
export interface SharedHike { name: string; area: string; km?: number; gainM?: number; downM?: number; time?: string; diff?: HikeDiff; track: TrackFile | null }
/** A trail as shared: `key` (a guide trail's slug, or `u1`, `u2`… a registered hike's place among the share's: never
 *  its id, which carries its time), the guide's slug (its public fields the build's: SHARE_GUIDE_FIELDS) or the hike's
 *  own, its photos, and the cover (one's `n`; null: the default, the guide's shipped photo, else the first). */
export type SharedTrail =
  | { key: string; guide: ShareGuideSlug; pics: SharedTrailPic[]; cover: number | null }
  | { key: string; hike: SharedHike; pics: SharedTrailPic[]; cover: number | null };

const isDim = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 10_000;
const HM = /^[0-9]{1,2}:[0-5][0-9]$/;
const isNumIn = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
const HIKE_TEXT = 60;

/** A hike's figures, field by field (the builder's and the reader's). */
function hikeOf(h: Record<string, unknown>, track: TrackFile | null): SharedHike | null {
  if (typeof h.name !== 'string' || typeof h.area !== 'string') return null;
  const out: SharedHike = { name: cleanLine(h.name, HIKE_TEXT), area: cleanLine(h.area, HIKE_TEXT), track };
  for (const k of ['km', 'gainM', 'downM'] as const) if (isNumIn(h[k], 100_000)) out[k] = h[k] as number;
  if (typeof h.time === 'string' && HM.test(h.time)) out.time = h.time;
  if (typeof h.diff === 'string' && (HIKE_DIFF as readonly string[]).includes(h.diff)) out.diff = h.diff as HikeDiff;
  return out.name ? out : null;
}

/** A track, field by field (contract/hikeTrack.ts TrackFile), or null. */
function trackOf(v: unknown): TrackFile | null {
  if (!isRec(v) || v.v !== 1 || !isNumIn(v.len, 1e7) || !Array.isArray(v.pts) || !Array.isArray(v.wpts)) return null;
  const pts: TrackFile['pts'] = [];
  for (const p of v.pts as unknown[]) {
    if (!Array.isArray(p) || p.length !== 3 || !isNumIn(p[0], 180) || !isNumIn(p[1], 90) || !isNumIn(p[2], 10_000)) return null;
    pts.push([p[0], p[1], p[2]]);
  }
  const wpts: TrackFile['wpts'] = [];
  for (const w of v.wpts as unknown[]) if (isRec(w) && isNumIn(w.lon, 180) && isNumIn(w.lat, 90) && typeof w.name === 'string') wpts.push({ lon: w.lon, lat: w.lat, name: cleanLine(w.name, HIKE_TEXT) });
  return pts.length >= 2 ? { v: 1, len: v.len, pts, wpts } : null;
}

/** A shared photo's pictures on the relay (hike_img's ids: the full one and its thumb), by trail key, by `n`: what
 *  `GET /share/p/…` serves (relay/src/share.ts), never in a reply. @public (relay/src/share.ts) */
export type SharedTrailFiles = Map<string, { img: string; th: string }[]>;

/** The `trails` snapshot from the record and its photos' pictures: each picked trail still there (a registered hike
 *  removed: left out), field by field (never an op spread); its photos: an item's `pics` each still standing on that
 *  trail (else left out), or without `pics` every photo standing on it, oldest first, the first SHARE_TRAIL_PICS_MAX
 *  while the share's SHARE_PICS_MAX lasts; the cover the share's pick, else the trail's chosen cover when it is among
 *  them, else none. @public (relay/src/share.ts) */
export function sharedTrailsBuild(src: ShareSource, items: ShareItems): { trails: SharedTrail[]; files: SharedTrailFiles } {
  const trails: SharedTrail[] = [], files: SharedTrailFiles = new Map();
  let u = 0, total = 0;
  for (const it of items) {
    const pics: SharedTrailPic[] = [], got: { img: string; th: string }[] = [], nOf = new Map<string, number>();
    const cands: SharePicIn[] = it.pics
      ? it.pics.flatMap((id) => {
        const p = src.pic(id);
        return p ? [{ ...p, id }] : [];
      })
      : src.trailPics(it.slug).slice(0, Math.max(0, Math.min(SHARE_TRAIL_PICS_MAX, SHARE_PICS_MAX - total)));
    for (const p of cands) {
      if (p.slug !== it.slug || !IMG_ID.test(p.img) || !IMG_ID.test(p.th) || !isDim(p.w) || !isDim(p.h)) continue;
      nOf.set(p.id, pics.length);
      pics.push({ n: pics.length, w: p.w, h: p.h });
      got.push({ img: p.img, th: p.th });
    }
    total += pics.length;
    const chosen = src.cover(it.slug);
    const cover = (it.cover ? nOf.get(it.cover) : undefined) ?? (chosen ? nOf.get(chosen) : undefined) ?? null;
    let key: string | null = null;
    if (isGuideSlug(it.slug)) {
      trails.push({ key: (key = it.slug), guide: it.slug, pics, cover });
    } else {
      const id = USER_SLUG.exec(it.slug)?.[1];
      const h = id ? src.hike(id) : null;
      const hike = id && h ? hikeOf(h, trackOf(src.track(id))) : null;
      if (hike) trails.push({ key: (key = `u${++u}`), hike, pics, cover });
    }
    if (key) files.set(key, got);
  }
  return { trails, files };
}
/** The `trails` snapshot (sharedTrailsBuild's, without the pictures). */
export const sharedTrails = (src: ShareSource, items: ShareItems): SharedTrail[] => sharedTrailsBuild(src, items).trails;

/** A trail's key as shared (a guide slug, or `u1`…). */
const TRAIL_KEY = /^(?:[a-z0-9][a-z0-9-]{0,47}|u[1-9][0-9]{0,2})$/;
const isPicN = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < SHARE_TRAIL_PICS_MAX;

/** A `trails` snapshot as the viewer reads it: each trail checked field by field, anything else dropped (a trail that
 *  isn't one, a photo that isn't one, an unknown field). @public (the viewer) */
export function sharedTrailsOf(data: unknown): SharedTrail[] {
  const out: SharedTrail[] = [];
  for (const t of isRec(data) && Array.isArray(data.trails) ? (data.trails as unknown[]) : []) {
    if (!isRec(t) || typeof t.key !== 'string' || !TRAIL_KEY.test(t.key)) continue;
    const pics = (Array.isArray(t.pics) ? (t.pics as unknown[]) : [])
      .filter((p): p is SharedTrailPic => isRec(p) && isPicN(p.n) && isDim(p.w) && isDim(p.h))
      .map((p) => ({ n: p.n, w: p.w, h: p.h }));
    const cover = isPicN(t.cover) && pics.some((p) => p.n === t.cover) ? t.cover : null;
    if (isGuideSlug(t.guide) && t.key === t.guide) {
      out.push({ key: t.key, guide: t.guide, pics, cover });
      continue;
    }
    const hike = isRec(t.hike) && /^u/.test(t.key) ? hikeOf(t.hike, trackOf(t.hike.track)) : null;
    if (hike) out.push({ key: t.key, hike, pics, cover });
  }
  return out;
}

/** A shared photo's size: `th` the thumb (the list), `full` the full picture (a tap). */
export type SharePicSize = 'th' | 'full';
/** A shared photo's path on the relay (its origin before it): `/share/p/<token>/<trail key>/<n>?s=th|full`. Served
 *  only while the share is live and the photo is in its snapshot; `private, max-age=86400`. @public (the viewer) */
export const sharePicPath = (token: string, key: string, n: number, s: SharePicSize): string => `/share/p/${token}/${key}/${n}?s=${s}`;
/** A `/share/p/…` request as the relay reads it (its path and `s`), or null when it isn't one. @public (relay/src/share.ts) */
export function sharePicOf(path: string, s: string | null): { t: string; key: string; n: number; s: SharePicSize } | null {
  const m = /^\/share\/p\/([A-Za-z0-9_-]{22})\/([a-z0-9-]{1,48})\/(0|[1-9][0-9]{0,2})$/.exec(path);
  if (!m || !TRAIL_KEY.test(m[2]) || (s !== 'th' && s !== 'full')) return null;
  const n = Number(m[3]);
  return isPicN(n) ? { t: m[1], key: m[2], n, s } : null;
}

// ---------------------------------------------------------------- the token and the id

/** The link's token: 16 random bytes as base64url (22 characters, 128 bits), made on the relay. */
const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
export const isShareToken = (v: unknown): v is string => typeof v === 'string' && SHARE_TOKEN_RE.test(v);
/** The link's management id (the app's list, the log never): 8 random bytes as hex. */
const SHARE_ID_RE = /^[0-9a-f]{16}$/;
/** @public (relay/src/share.ts) */
export const isShareId = (v: unknown): v is string => typeof v === 'string' && SHARE_ID_RE.test(v);

type Rand = (b: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
const getRandom: Rand = (b) => crypto.getRandomValues(b);

/** A new token (`rand`: crypto.getRandomValues; the tests' own). */
export function newShareToken(rand: Rand = getRandom): string {
  return b64url(rand(new Uint8Array(16)));
}
const b64url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A new management id. */
export function newShareId(rand: Rand = getRandom): string {
  return Array.from(rand(new Uint8Array(8)), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** The token in a page's fragment (`#<token>`), or null. */
export const tokenFromHash = (hash: string): string | null => {
  const t = hash.replace(/^#/, '');
  return isShareToken(t) ? t : null;
};

// ---------------------------------------------------------------- the lifecycle

/** The expiry presets in days (1週間 · 1か月 · 3か月 · 1年); no 無期限: a renewal is one tap. */
export const SHARE_PRESETS = [7, 30, 90, 365] as const;
export type SharePreset = (typeof SHARE_PRESETS)[number];
export const SHARE_DEFAULT_DAYS: SharePreset = 365;
/** @public (relay/src/share.ts) */
export const isSharePreset = (v: unknown): v is SharePreset => (SHARE_PRESETS as readonly unknown[]).includes(v);
const DAY_MS = 86_400_000;
/** A link's expiry `days` from `now` (a preset: at most a year from now, whenever it is set). */
export const shareExp = (now: number, days: SharePreset): string => new Date(now + days * DAY_MS).toISOString();

/** Live links at most a ref, and in all; a label's characters at most. @public (relay/src/share.ts) */
export const SHARE_LIVE_PER_REF = 20;
/** @public (relay/src/share.ts) */
export const SHARE_LIVE_MAX = 100;
/** @public (relay/src/share.ts) */
export const SHARE_LABEL_MAX = 40;
/** A link's visits kept (the oldest dropped; its counters untouched), and shown. @public (relay/src/share.ts) */
export const SHARE_VISITS_KEPT = 500;
/** @public (relay/src/share.ts) */
export const SHARE_VISITS_SHOWN = 50;
/** An ended link (off or expired) is deleted with its visits this long after it ended (the 03:00 sweep). @public (relay/src/share.ts) */
export const SHARE_ENDED_KEEP_MS = 90 * DAY_MS;
/** A repeat open by the same visitor within this isn't a visit (a reload). @public (relay/src/share.ts) */
export const SHARE_REPEAT_MS = 30 * 60_000;

/** A label as kept: trimmed, control characters out, at most SHARE_LABEL_MAX characters ('' none). */
export const shareLabel = (v: unknown): string => (typeof v === 'string' ? [...v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()].slice(0, SHARE_LABEL_MAX).join('') : '');

/** Where a link is: `live`, `expired` (past its `exp`) or `off` (turned off). */
export type ShareState = 'live' | 'expired' | 'off';
export const shareState = (r: { exp: string; off: string | null }, now: number): ShareState => (r.off ? 'off' : Date.parse(r.exp) <= now ? 'expired' : 'live');
/** When a link ended (null: live). */
export const shareEnded = (r: { exp: string; off: string | null }, now: number): string | null => (r.off ? r.off : Date.parse(r.exp) <= now ? r.exp : null);

// ---------------------------------------------------------------- the visitor

/** A visitor's device class (from the User-Agent, nothing finer; an iPad on desktop Safari says Mac). */
export type ShareDev = 'iphone' | 'ipad' | 'android' | 'mac' | 'windows' | 'other';
export function devOf(ua: string): ShareDev {
  if (/iPhone|iPod/.test(ua)) return 'iphone';
  if (/iPad/.test(ua)) return 'ipad';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/Windows/.test(ua)) return 'windows';
  return 'other';
}

/** The link previewers and crawlers (never counted: a preview fetches `/s` only, and one that runs the page says so). */
const BOT_UA = /bot|crawl|spider|preview|facebookexternalhit|Slackbot|Twitterbot|Discordbot|WhatsApp|TelegramBot|LinkedInBot|Applebot|Line\//i;
export const isBotUa = (ua: string): boolean => !ua || BOT_UA.test(ua);

// ---------------------------------------------------------------- the API's shapes

/** The share actions (`/api`, anyone's key). @public (relay/src/share.ts) */
export const SHARE_ACTIONS = ['share_list', 'share_make', 'share_set', 'share_visits'] as const;
/** @public (relay/src/share.ts) */
export type ShareAction = (typeof SHARE_ACTIONS)[number];
/** @public (relay/src/share.ts) */
export const isShareAction = (v: unknown): v is ShareAction => (SHARE_ACTIONS as readonly unknown[]).includes(v);

/** The share actions' bodies: `share_list {kind?, ref?}` (neither: every share of every kind, the 共有 page's),
 *  `share_make {kind, ref, days, label?, items?}` (`items`: a `trails` share's, required; any other kind's, never),
 *  `share_set {id, days?, label?, off?, items?}` (`items`: a `trails` share's only), `share_visits {id}`. Each answers
 *  `{ok, rows, today}` (ShareToday) / `{ok, row}` (share_visits `{ok, row, visits}`). */
/** A link as its owners see it (`share_list`, `share_make`, `share_set`). `by`: who made it (A or B); `first`, `last`: its
 *  first and last visit. A `trails` share's `items`; another kind has none. @public (relay/src/share.ts) */
export interface ShareRow {
  id: string;
  token: string;
  kind: ShareKind;
  ref: string;
  label: string;
  by: string;
  at: string;
  exp: string;
  off: string | null;
  views: number;
  uniq: number;
  first: string | null;
  last: string | null;
  items?: ShareItems;
}
/** `share_list`'s `today`: the friends' reads this Tokyo day (`POST /share` and `GET /share/p/…` together) and the
 *  day's budget (SHARE_DAY_MAX; past it every share answers `busy` until the day turns). @public (relay/src/share.ts) */
export interface ShareToday { n: number; max: number }
/** The friends' reads a Tokyo day at most, every share's together, and one share's. @public (relay/src/share.ts) */
export const SHARE_DAY_MAX = 5_000;
/** @public (relay/src/share.ts) */
export const SHARE_LINK_DAY_MAX = 1_000;
/** A visit as its owners see it: when, the device class, the country (Cloudflare's, '' unknown), the day's first for
 *  this visitor. @public (relay/src/share.ts) */
export interface ShareVisit { at: string; dev: ShareDev; cc: string; fresh: boolean }

/** `POST /share`'s body (text/plain JSON): the token, and `self` when the phone opening it is paired (ours: not a visit). @public (relay/src/share.ts) */
export const SHARE_READ_MAX = 256;
/** Its answer (200): the link's kind, ref, expiry and snapshot (`trips`: `{trips: SharedTrips}`; `trails`: `{trails:
 *  SharedTrail[]}`, sharedTrailsOf); or `gone` (`off` for a turned-off link and an unknown token alike: no oracle;
 *  `expired` with its date), or `busy` (429 a visitor's minute, 503 the gate or the day's budget: SHARE_DAY_MAX, one
 *  link's SHARE_LINK_DAY_MAX). */
export type ShareReadReply =
  | { ok: true; kind: ShareKind; ref: string; exp: string; data: Record<string, unknown> }
  | { ok: false; error: 'gone'; why: 'expired' | 'off'; exp?: string }
  | { ok: false; error: 'busy' };

/** A reply of `POST /share` as the page reads it (anything else: null). */
export function readReplyOf(x: unknown): ShareReadReply | null {
  if (!isRec(x)) return null;
  if (x.ok === true) {
    if (!isShareKind(x.kind) || !isShareRef(x.kind, x.ref) || typeof x.exp !== 'string' || !isRec(x.data)) return null;
    return { ok: true, kind: x.kind, ref: x.ref, exp: x.exp, data: x.data };
  }
  if (x.error === 'busy') return { ok: false, error: 'busy' };
  if (x.error === 'gone' && (x.why === 'expired' || x.why === 'off')) return { ok: false, error: 'gone', why: x.why, ...(typeof x.exp === 'string' ? { exp: x.exp } : {}) };
  return null;
}
