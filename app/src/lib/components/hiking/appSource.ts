// The app's trails (source.ts): the bundle's guide (trails.ts) and the record's hikes (hikes.svelte.ts), their photos
// (photos.svelte.ts) and start times, and the app's own parts: ＋/共有, the writes, offline save, saved places, the
// packing note. Imported by HikingSheet alone (the friends' viewer never bundles it).
import type { HikePicView } from '#lib/contract/hikePic.ts';
import { TRAILS, trailOf } from '#lib/hiking/trails.ts';
import { userIdOf } from '#lib/hiking/user.ts';
import { S } from '#lib/hiking/strings.ts';
import { i18n } from '#lib/i18n/index.ts';
import { areas } from '#lib/offline/areas.svelte.ts';
import { week } from '#lib/store/week.svelte.ts';
import { UNDO_MS, undoBanner } from '#lib/ui-state/toast.svelte.ts';
import SaveButton from '../offline/SaveButton.svelte';
import PlaceFloat from '../places/PlaceFloat.svelte';
import { PlacesLayer } from '../map/places/layer.svelte.ts';
import { openShares } from '../shares/open.svelte.ts';
import { packing } from '../travel/packing.svelte.ts';
import { pick } from '../travel/text.ts';
import { hikes } from './hikes.svelte.ts';
import { drainHikePhotos, photos } from './photos.svelte.ts';
import type { AppParts, TrailPic, TrailSource } from './source.ts';

const picOf = (p: HikePicView): TrailPic => ({ id: p.id, w: p.w, h: p.h, thumb: photos.thumb(p), full: photos.full(p), who: p.who });
const L = () => i18n.locale;

const app: AppParts = {
  get share() {
    return week.view ? () => openShares('trails', true) : null;
  },
  setStart: (slug, hm) => hikes.setStart(slug, hm),
  removeHike(id) {
    const r = hikes.removeHeld(id, UNDO_MS);
    undoBanner(pick(S.removed, L()), r);
    return r.ok;
  },
  note: () => packing.note('hiking'),
  saved: (slug) => ['saved', 'partial', 'saving'].includes(areas.state(`trail-${slug}`).k),
  SaveButton,
  places: (path) => new PlacesLayer(path),
  PlaceFloat,
  photos: {
    get me() {
      return photos.me;
    },
    resume() {
      void photos.restore();
      void drainHikePhotos();
    },
    add: (slug, files) => photos.add(slug, files),
    setCover: (slug, id) => photos.setCover(slug, id),
    remove(slug, id) {
      const p = photos.of(slug).find((x) => x.id === id);
      if (p) undoBanner(pick(S.photoRemoved, L()), photos.removeHeld(p, UNDO_MS));
    }
  }
};

export const appSource: TrailSource = {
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
  start: (slug) => hikes.start(slug),
  app
};
