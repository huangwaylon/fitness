// A `trails` share's trails (source.ts) for the friends' viewer (app/src/pub): the snapshot (contract/share.ts
// sharedTrailsOf) as the app's own screens read it, read-only. A guide trail is the bundle's (trails.ts), its track
// the static file; a registered hike its snapshot's figures and track (user.ts hikeTrail); the photos by the share's
// route (`picUrl`: the relay's sharePicPath). A guide trail's card shows the build's own picture as in the app (the
// user's call 12-08: the same UI; those files are public on the app's site already).
import type { SharedHike, SharedTrail, SharedTrailPic, SharePicSize } from '#lib/contract/share.ts';
import { trailOf } from '#lib/hiking/trails.ts';
import { hikeTrail } from '#lib/hiking/user.ts';
import type { Trail } from '#lib/hiking/types.ts';
import { coverPic } from '#lib/contract/hikePic.ts';
import { shipsPic, type TrailPic, type TrailSource } from './source.ts';

export function shareTrailSource(shared: readonly SharedTrail[], picUrl: (key: string, n: number, s: SharePicSize) => string): TrailSource {
  const rows = shared.flatMap((s) => {
    const trail = 'guide' in s ? trailOf(s.guide) : hikeOf(s.key, s.hike);
    return trail ? [{ s, trail, pics: s.pics.map((p) => picOf(s.key, p, picUrl)) }] : [];
  });
  const bySlug = new Map(rows.map((r) => [r.trail.slug, r]));
  const trails = rows.map((r) => r.trail);
  return {
    trails,
    trail: (slug) => (slug ? (bySlug.get(slug)?.trail ?? null) : null),
    ownTrack: (t) => {
      const s = bySlug.get(t.slug)?.s;
      return s && 'hike' in s ? s.hike.track : null;
    },
    pics: (slug) => bySlug.get(slug)?.pics ?? [],
    cover(t) {
      const r = bySlug.get(t.slug);
      return r ? coverPic(r.pics, r.s.cover === null ? undefined : picId(r.s.key, r.s.cover), shipsPic(t)) : null;
    },
    start: (slug) => bySlug.get(slug)?.s.start ?? null
  };
}

/** A shared photo's id: its trail's key and its `n` (`u1/0`). */
const picId = (key: string, n: number): string => `${key}/${n}`;
const picOf = (key: string, p: SharedTrailPic, url: (key: string, n: number, s: SharePicSize) => string): TrailPic =>
  ({ id: picId(key, p.n), w: p.w, h: p.h, thumb: url(key, p.n, 'th'), full: url(key, p.n, 'full') });

/** A shared hike as a trail (its key the id: `u-u1`). */
function hikeOf(key: string, h: SharedHike): Trail {
  return hikeTrail({ id: key, at: 0, name: h.name, area: h.area, status: h.status, src: 'manual', who: 'A',
    ...(h.date ? { date: h.date } : {}), ...(h.km !== undefined ? { km: h.km } : {}), ...(h.gainM !== undefined ? { gainM: h.gainM } : {}),
    ...(h.downM !== undefined ? { downM: h.downM } : {}), ...(h.time ? { time: h.time } : {}), ...(h.diff ? { diff: h.diff } : {}) }, h.track);
}
