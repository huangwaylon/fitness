// A `trails` share's trails (source.ts) for the friends' viewer (app/src/pub): the snapshot (contract/share.ts
// sharedTrailsOf) as the app's own screens read it, read-only. A guide trail is the bundle's (trails.ts), its track
// the static file; a registered hike its snapshot's figures and track (user.ts hikeTrail); the photos by the share's
// route (`picUrl`: the relay's sharePicPath). The build's own card pictures only for a guide trail with a credited
// photo (`photo`): the AllTrails ones are never shown off the app (contract/share.ts SHARE_GUIDE_FIELDS).
import type { HikeStatus } from '#lib/contract/hike.ts';
import type { SharedHike, SharedTrail, SharedTrailPic, SharePicSize } from '#lib/contract/share.ts';
import { trailOf } from '#lib/hiking/trails.ts';
import { hikeTrail } from '#lib/hiking/user.ts';
import type { Trail } from '#lib/hiking/types.ts';
import type { TrailPic, TrailSource } from './source.ts';

/** (the snapshot's newer fields, read when present: a hike's status and date, a trail's start) */
type HikeIn = SharedHike & { status?: HikeStatus; date?: string };
type TrailIn = SharedTrail & { start?: string };

export function shareTrailSource(shared: readonly SharedTrail[], picUrl: (key: string, n: number, s: SharePicSize) => string): TrailSource {
  const rows = (shared as readonly TrailIn[]).flatMap((s) => {
    const trail = 'guide' in s ? trailOf(s.guide) : hikeOf(s.key, s.hike);
    return trail ? [{ s, trail, pics: s.pics.map((p) => picOf(s.key, p, picUrl)) }] : [];
  });
  const bySlug = new Map(rows.map((r) => [r.trail.slug, r]));
  const trails = rows.map((r) => r.trail);
  return {
    ro: true,
    trails,
    trail: (slug) => (slug ? (bySlug.get(slug)?.trail ?? null) : null),
    ownTrack: (t) => {
      const s = bySlug.get(t.slug)?.s;
      return s && 'hike' in s ? s.hike.track : null;
    },
    pics: (slug) => bySlug.get(slug)?.pics ?? [],
    cover(t) {
      const r = bySlug.get(t.slug);
      if (!r) return null;
      const chosen = r.s.cover === null ? undefined : r.pics[r.s.cover];
      return chosen ?? (this.shipped(t) ? null : (r.pics[0] ?? null));
    },
    shipped: (t) => !t.user && !!t.photo,
    start: (slug) => bySlug.get(slug)?.s.start ?? null
  };
}

const picOf = (key: string, p: SharedTrailPic, url: (key: string, n: number, s: SharePicSize) => string): TrailPic =>
  ({ id: `${key}/${p.n}`, w: p.w, h: p.h, thumb: url(key, p.n, 'th'), full: url(key, p.n, 'full') });

/** A shared hike as a trail (its key the id: `u-u1`); its status `want` till the snapshot says. */
function hikeOf(key: string, h: HikeIn): Trail {
  return hikeTrail({ id: key, at: 0, name: h.name, area: h.area, status: h.status ?? 'want', src: 'manual', who: 'A',
    ...(h.date ? { date: h.date } : {}), ...(h.km !== undefined ? { km: h.km } : {}), ...(h.gainM !== undefined ? { gainM: h.gainM } : {}),
    ...(h.downM !== undefined ? { downM: h.downM } : {}), ...(h.time ? { time: h.time } : {}), ...(h.diff ? { diff: h.diff } : {}) }, h.track);
}
