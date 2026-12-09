// Client-rendered PWA: the browser computes the week from the record's snapshot (lib/model).
import { loadEnglish, setLocale } from '#lib/i18n/index.ts';
import { DEVICE, clearRetired, deviceLocale, getKey, keptMoneyLocale, localKV, readJson } from '#lib/sync/storage.ts';
import { isBare, isMoney, routeOf } from '#lib/ui-state/paths.ts';
import { resolve } from '$app/paths';
import type { LayoutLoad } from './$types';
import { quiet } from '#lib/quiet.ts';
import { updated } from '$app/state';
import { watchClaims } from '#lib/ui-state/claims.ts';

// the app has started: the boot watchdog stands down (ui-state/bootWatch.ts, inline in index.html)
(globalThis as { __islandStarted?: () => void }).__islandStarted?.();
// a newer worker's claim asks Kit for the deployed version from now on, not from the layout's mount (ui-state/claims.ts)
watchClaims(() => updated.check());
// the keys of what's gone, off this phone (sync/storage.ts RETIRED); a hike's place kept past its 12 h (components/hiking/resume.ts)
clearRetired();
// (and its notification closed: components/hiking/map/notify.ts; both imported only with a hike kept: no first-load bytes)
if (readJson(localKV(), DEVICE.hikeNow) !== null) void import('#lib/components/hiking/resume.ts').then(({ dropOldHike }) => {
  if (dropOldHike()) void import('#lib/components/hiking/map/notify.ts').then((m) => new m.HikeNote().end());
}, () => {});

export const ssr = false;
export const prerender = false;

/** A phone last shown in English (/money: お金 in English) loads its strings before the first paint (no flash of
 *  Japanese). On the island, the 3D island's chunk (three.js and its scene) is asked for now, while the page reads the
 *  week from IndexedDB (the island scene imports it only once the week is in: the same import, already on its way), and
 *  its ground's fields; only when this launch opens the island (ui-state/boot.ts: the demo or a paired phone, not one
 *  going to /pair). */
export const load: LayoutLoad = async ({ url, untrack }) => {
  // a paired phone's record from IndexedDB now, while the page's chunks load and the layout mounts (store/live.ts
  // reads the same promise: its first paint comes off the cache read already done, not one started at the mount; the
  // IndexedDB read itself began in hooks.client.ts: sync/cacheEarly.ts)
  // (imported here, not statically: the bare pages' first load holds no record; index.html modulepreloads it)
  if (getKey() && !isBare(routeOf(untrack(() => url.pathname)))) void import('#lib/sync/cache.ts').then((m) => m.loadCache(), () => {});
  // (boot.ts imported here, not statically: it reads the pairing and the record's URL, none of a bare page's first load)
  if (untrack(() => url.pathname) === resolve('/')) void import('#lib/ui-state/boot.ts').then(({ opensIsland }) => {
    if (!opensIsland()) return;
    void import('#lib/components/world3d/Island3D.svelte').catch(() => {});
    // the layout's distance fields in a worker meanwhile (the layout is in localStorage: at hand now), so the 3D
    // island finds them built as it mounts (layout/fieldsPrime.ts: one job, the mount's own call shares it, or starts
    // it if it runs first)
    void Promise.all([import('#lib/store/layout.svelte.ts'), import('#lib/layout/fieldsPrime.ts')]).then(([{ layout }, { primeFields }]) => primeFields(layout.current), () => {});
    // and NH's ground textures (world3d/groundTex.ts): in as the ground is built, its bands baked once, with them
    void import('#lib/components/world3d/groundTex.ts').then(({ primeGround }) => primeGround(), () => {});
  }, () => {});
  // (/money's in お金's own language, not the island's: components/finance/lang.svelte.ts, which keeps it at the phone
  // view's first read; the desk's English its own, keeping nothing)
  if ((isMoney(routeOf(untrack(() => url.pathname))) ? (keptMoneyLocale() ?? deviceLocale()) : deviceLocale()) !== 'en') return;
  // (the island's strings first (the shell imports them too: the same chunk), so their English is in the catalog's load;
  // /money's own, お金's, for its English first frame)
  const route = routeOf(untrack(() => url.pathname));
  if (!isBare(route)) await quiet(import('#lib/i18n/island.ts'), 'i18n.island');
  else if (isMoney(route)) await quiet(import('#lib/i18n/money.ts'), 'i18n.money');
  await quiet(loadEnglish(), 'i18n.en');
  setLocale('en');
};
