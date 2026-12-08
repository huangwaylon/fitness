// The app's trails (source.ts): the bundle's guide (trails.ts) and the record's hikes (hikes.svelte.ts), their photos
// (photos.svelte.ts) and start times, as the screens read them; the writes stay on those stores.
import type { HikePicView } from '#lib/contract/hikePic.ts';
import { TRAILS, trailOf } from '#lib/hiking/trails.ts';
import { userIdOf } from '#lib/hiking/user.ts';
import { hikes } from './hikes.svelte.ts';
import { photos } from './photos.svelte.ts';
import type { TrailPic, TrailSource } from './source.ts';

const picOf = (p: HikePicView): TrailPic => ({ id: p.id, w: p.w, h: p.h, thumb: photos.thumb(p), full: photos.full(p), who: p.who });

export const appSource: TrailSource = {
  ro: false,
  get trails() {
    return [...TRAILS, ...hikes.trails];
  },
  trail: (slug) => (userIdOf(slug) ? hikes.trail(slug) : trailOf(slug)),
  ownTrack: (t) => (t.user ? hikes.track(t.user.id) : null),
  pics: (slug) => photos.of(slug).map(picOf),
  cover(t) {
    const p = photos.cover(t.slug, !t.user);
    return p ? picOf(p) : null;
  },
  shipped: (t) => !t.user,
  start: (slug) => hikes.start(slug)
};
