// The viewer's data (docs/sharing.md "The viewer"): the share a link's `#<token>` names, read live from the relay
// (`POST /share`, sync/shareRead.ts: never cached, the token never in a URL), its `trails` snapshot (contract/share.ts
// sharedTrailsOf) as the pages draw it. A guide trail's content, track and Wikimedia photo come from this build
// (lib/hiking/trails.ts: only SHARE_GUIDE_FIELDS, never its plan or YAMAP record; never the AllTrails pictures), a
// registered hike's from the snapshot; the photos are the relay's share-scoped route (sharePicPath).
//   const s = await openShare(location.hash); s.trails, await s.track(t), s.photo(t, 0, 'th')
import { SHARE_GUIDE_FIELDS, sharePicPath, sharedTrailsOf, tokenFromHash, type SharedHike } from '#lib/contract/share.ts';
import { shareRead } from '#lib/sync/shareRead.ts';
import { relayUrl } from '#lib/sync/transport.ts';
import { TRAILS } from '#lib/hiking/trails.ts';
import { diffOf, gainOf, guideTime, routeOf } from '#lib/hiking/user.ts';
import type { L, TrackFile, Trail } from '#lib/hiking/types.ts';

/** A guide trail's fields a friend sees: the contract's, its Wikimedia credit apart (guidePhoto). */
const GUIDE_FIELDS = SHARE_GUIDE_FIELDS.filter((k) => k !== 'photo') as Exclude<(typeof SHARE_GUIDE_FIELDS)[number], 'photo'>[];

/** The guide's tracks and the four YAMAP trails' Wikimedia pictures (their square and band), files of this build. */
const TRACKS = import.meta.glob<string>('../../static/hiking/tracks/*.json', { query: '?url', import: 'default', eager: true });
const PICS = import.meta.glob<string>('../../static/hiking/{thumbs,bands}/{utsukushigahara,akagi-kurobi,akigawa-shiroyama,ono-yama}.webp', { query: '?url', import: 'default', eager: true });
const fileOf = (files: Record<string, string>, dir: string, slug: string, ext: string): string | null => files[`../../static/hiking/${dir}/${slug}.${ext}`] ?? null;

interface ViewPhoto { n: number; w: number; h: number }

/** A trail as the pages draw it: the guide's Trail shape (stats.ts, AccessBadges, TrailsMap), and what only a friend's
 *  page has. */
export interface ViewTrail {
  /** The snapshot's key (a guide slug, or `u1`…): the photo route's. */
  key: string;
  trail: Trail;
  /** A registered hike's (no write-up, no access; its descent). */
  own?: { downM?: number };
  hasTrack: boolean;
  photos: ViewPhoto[];
  /** The card's photo: an index into photos. */
  cover?: number;
  /** A guide trail's Wikimedia photo, with its credit. */
  guidePhoto?: { thumb: string; band: string } & NonNullable<Trail['photo']>;
  /** Whose the guide trail's course is (the credit line). */
  via?: 'alltrails' | 'yamap';
  /** A registered hike's track, from the snapshot. */
  ownTrack?: TrackFile;
}

export interface Share {
  trails: ViewTrail[];
  track(t: ViewTrail): Promise<TrackFile | null>;
  /** A photo's URL on the relay (its thumb, 640 px, or its full picture). */
  photo(t: ViewTrail, i: number, size: 'th' | 'full'): string;
}

const NONE: L = { ja: '', en: '' };
/** A text with a private value's token in it (`{p:key}`) is never shown. */
const clean = (l: L | undefined): L => (l && !Object.values(l).some((s) => typeof s === 'string' && s.includes('{p:')) ? { ja: l.ja ?? '', en: l.en ?? '' } : NONE);

/** A guide trail's GUIDE_FIELDS only, or null: not in this build. */
export function guideTrail(slug: string, guide: readonly Trail[] = TRAILS): Trail | null {
  const g = guide.find((x) => x.slug === slug);
  if (!g) return null;
  const f = Object.fromEntries(GUIDE_FIELDS.map((k) => [k, g[k]])) as Pick<Trail, (typeof GUIDE_FIELDS)[number]>;
  return { ...f, name: clean(f.name), area: clean(f.area), permit: clean(f.permit), summary: clean(f.summary), description: clean(f.description), tips: f.tips.map(clean).filter((x) => x.ja || x.en) };
}

/** A registered hike as the guide's Trail (lib/hiking/user.ts hikeTrail's rules), from its shared figures only. */
export function hikeTrail(key: string, h: SharedHike): Trail {
  const t = h.track;
  const lengthKm = h.km ?? (t ? Math.round(t.len / 100) / 10 : 0);
  const gainM = h.gainM ?? (t ? gainOf(t) : 0);
  let lat = 35.681, lon = 139.767;
  if (t) ((lat = t.pts.reduce((a, p) => a + p[1], 0) / t.pts.length), (lon = t.pts.reduce((a, p) => a + p[0], 0) / t.pts.length));
  const both = (s: string): L => ({ ja: s, en: s });
  return {
    slug: key, name: both(h.name), area: both(h.area), lengthKm, gainM, diff: h.diff ?? diffOf(lengthKm, gainM), route: t ? routeOf(t) : 'out', time: guideTime(h.time),
    season: '', dogs: 'leashed', permit: NONE, center: { lat, lon }, summary: NONE, description: NONE, tips: [],
    tiles: lat >= 20 && lat <= 46 && lon >= 122 && lon <= 154 ? 'jp' : 'us'
  };
}

/** A snapshot's trails as the pages draw them (a guide slug this build hasn't: left out). */
export function viewTrails(data: unknown, guide: readonly Trail[] = TRAILS): ViewTrail[] {
  const out: ViewTrail[] = [];
  for (const s of sharedTrailsOf(data)) {
    const photos = s.pics.map((p) => ({ n: p.n, w: p.w, h: p.h }));
    const cover = s.cover === null ? undefined : photos.findIndex((p) => p.n === s.cover);
    const base = { key: s.key, photos, ...(cover !== undefined && cover >= 0 ? { cover } : {}) };
    if ('guide' in s) {
      const trail = guideTrail(s.guide, guide);
      if (!trail) continue;
      const g = guide.find((x) => x.slug === s.guide)!;
      const thumb = fileOf(PICS, 'thumbs', g.slug, 'webp'), band = fileOf(PICS, 'bands', g.slug, 'webp');
      out.push({
        ...base, trail, hasTrack: !!fileOf(TRACKS, 'tracks', g.slug, 'json'), via: g.photo ? 'yamap' : 'alltrails',
        ...(g.photo && thumb && band ? { guidePhoto: { thumb, band, ...g.photo } } : {})
      });
    } else {
      out.push({ ...base, trail: hikeTrail(s.key, s.hike), own: s.hike.downM === undefined ? {} : { downM: s.hike.downM }, hasTrack: !!s.hike.track, ...(s.hike.track ? { ownTrack: s.hike.track } : {}) });
    }
  }
  return out;
}

/** The share the link's fragment names, or why not: `bad` (no token, or not a trails share's), `gone` (off, expired or
 *  unknown alike), `busy`, `offline`. The viewer's one way in. */
export async function openShare(hash: string): Promise<Share | 'bad' | 'gone' | 'busy' | 'offline'> {
  const token = tokenFromHash(hash);
  if (!token) return 'bad';
  const r = await shareRead(token, false);
  if (!r.ok) return r.error;
  if (r.kind !== 'trails') return 'bad';
  return {
    trails: viewTrails(r.data),
    async track(t) {
      if (t.ownTrack) return t.ownTrack;
      const url = fileOf(TRACKS, 'tracks', t.trail.slug, 'json');
      try {
        const res = url ? await fetch(url) : null;
        const x = res?.ok ? ((await res.json()) as TrackFile) : null;
        return x && x.v === 1 && Array.isArray(x.pts) && x.pts.length > 1 ? x : null;
      } catch {
        return null;
      }
    },
    photo: (t, i, size) => relayUrl(sharePicPath(token, t.key, t.photos[i].n, size))
  };
}
