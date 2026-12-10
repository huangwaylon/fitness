// The island's sheets' chunks: each loaded once (ui-state/reload.ts lazy), by its first opening
// or ahead of it: the one a HUD button is touched down for, and at a quiet moment once the island is in and the
// service worker controls the page (its caches serve them, offline too: never a failed fetch Safari would keep for the
// page's life) this phone's most opened (ui-state/featureUse.ts: DECISIONS L4), not every sheet: a feature the phone
// never opens is never fetched (the rare ones aren't precached: vite.config.ts feature-names). けんこう's chunk holds
// ごはん's code; ごはん's data (kalori's, the products') is fetched ahead only on a phone that opens ごはん.
import { isChunkError, lazy } from '#lib/ui-state/reload.ts';
import { chunkUnreachable } from '#lib/ui-state/lazySheet.svelte.ts';
import { chunkSheet } from '#lib/sync/log.ts';
import { chunksServed } from '#lib/ui-state/swLate.ts';
import { travelSheet } from '../travel/open.svelte.ts';
import { weddingSheet } from '../wedding/open.svelte.ts';
import { moneySheet } from '../finance/open.svelte.ts';
import { sharesSheet } from '../shares/open.svelte.ts';
import { calendarSheet } from '../calendar/open.svelte.ts';
import { todoSheet } from '../todo/open.svelte.ts';
import { hikingSheet } from '../hiking/open.svelte.ts';
import { placesSheet } from '../places/open.svelte.ts';
import { kenkou } from '../health/open.svelte.ts';
import { prefetchBots } from '../bots/open.svelte.ts';
import { english } from '#lib/english/open.svelte.ts';
import { week } from '#lib/store/week.svelte.ts';
import { topUses } from '#lib/ui-state/featureUse.ts';
import { preloadCode } from '$app/navigation';

export const loadPanel = lazy(() => import('../panel/IslandPanel.svelte'));
export const loadSettings = lazy(() => import('../panel/SettingsSheet.svelte'));

/** Each sheet's chunk, the menu's order no more (prefetchSheets: the phone's own most opened). */
const CHUNKS = {
  // (and ごはん's next opening made ready: the day's pictures, food/prime.ts)
  health: () => Promise.all([kenkou.prefetch(), import('../food/prime.ts').then((m) => m.primeFood())]),
  english: () => english.prefetch(),
  hiking: () => hikingSheet.prefetch(),
  // (demo mode has no ボット: never fetched)
  bots: prefetchBots,
  settings: () => loadSettings(true),
  panel: () => loadPanel(true),
  travel: () => travelSheet.prefetch(),
  todo: () => todoSheet.prefetch(),
  wedding: () => weddingSheet.prefetch(),
  // (a member's: the guest has no tile)
  money: () => (week.guest ? Promise.resolve() : moneySheet.prefetch()),
  // (and the list's copy read in: the first open's rows at once, no fetch till then)
  places: () => Promise.all([placesSheet.prefetch(), import('#lib/places/store.svelte.ts').then((m) => m.places.prime())]),
  // (ずかん's levels in 設定: kiroku/ZukanLevel)
  zukan: () => import('../kiroku/ZukanLevel.svelte'),
  shares: () => sharesSheet.prefetch(),
  calendar: () => calendarSheet.prefetch()
} satisfies Record<string, () => Promise<unknown>>;
export type SheetChunk = keyof typeof CHUNKS;

/** The sheets whose chunks are kept on first use, not precached (service-worker/caches.ts carried): offline, maybe
 *  not here yet, and a failed fetch Safari keeps. */
const CARRIED: ReadonlySet<SheetChunk> = new Set(['wedding', 'money', 'places', 'calendar']);

/** That sheet's chunk on its way (a HUD button touched down), a failure the tap's to report (its chunk.fail named by
 *  the sheet: Safari's names no file). Offline only from the worker's caches, and never a carried one's. */
export function prefetchSheet(k: SheetChunk): Promise<unknown> {
  if (typeof navigator !== 'undefined' && !navigator.onLine && (chunkUnreachable() || CARRIED.has(k))) return Promise.resolve();
  // (お金's under 'other': a log sheet's name is the relay's list, contract/log.ts)
  return CHUNKS[k]().catch((e: unknown) => void (isChunkError(e) && chunkSheet(k === 'money' || k === 'shares' || k === 'calendar' ? 'other' : k)));
}

/** A quiet moment: an idle callback, or (Safari has none) just after a frame. */
const idle = (f: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 1500 }) : requestAnimationFrame(() => setTimeout(f, 0)));
let started = false;

/** What a phone's most used feature makes ready, by its usage id (featureUse.ts): a sheet's chunk, ごはん's data too,
 *  the shop's page and room engine (precached: its models are the room cache's already, a visit's). */
const AHEAD: Record<string, () => Promise<unknown>> = {
  ...Object.fromEntries((Object.keys(CHUNKS) as SheetChunk[]).map((k) => [k, () => prefetchSheet(k)])),
  food: () => Promise.all([prefetchSheet('health'), import('#lib/food/load.ts').then((m) => m.fetchFoodAhead(['kalori', 'off']))]),
  shop: () => Promise.all([preloadCode('/shop'), import('../tent/engine.ts')])
};
/** Always made ready: the menu's own two, small and every phone's. */
const ALWAYS: readonly SheetChunk[] = ['panel', 'settings'];

/** A quiet moment once the worker's caches serve the chunks (swLate.ts chunksServed: a warm launch's at the island's
 *  models in; Hud: on the island only): the menu's own, then this phone's TOP_N most opened features of the last
 *  days, one a quiet moment; none with Save-Data on but the menu's own. A failure is the next tap's to report. */
export function prefetchSheets(): void {
  if (started) return;
  started = true;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  const order = [...ALWAYS.map((k) => () => prefetchSheet(k)), ...(saveData ? [] : topUses(Object.keys(AHEAD).filter((k) => !ALWAYS.includes(k as SheetChunk))).map((k) => AHEAD[k]))];
  const step = (i: number) => {
    if (i >= order.length) return;
    // (hidden: the phone put away; on the next show)
    if (document.hidden) return void addEventListener('visibilitychange', () => idle(() => step(i)), { once: true });
    void order[i]().catch(() => {}).then(() => idle(() => step(i + 1)));
  };
  void chunksServed().then((on) => on && idle(() => step(0)));
}
