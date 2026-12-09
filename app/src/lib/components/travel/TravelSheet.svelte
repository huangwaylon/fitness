<script module lang="ts">
  /** The trip on now was jumped into this session (only the first opening does). */
  let jumped = false;
  /** 地図's saved places (the app's alone: the viewer never makes the layer, so never loads the places' store). */
  const placesOf = (path: () => [number, number][] | null) => new PlacesLayer(path);
  /** 地図's map and 準備's campsites in this chunk (TripView Parts: offline, the map's own note, never a load error). */
  const parts: Parts = { map: async () => ({ default: AllDaysMap }), camps: async () => ({ default: CampList }) };
</script>

<script lang="ts">
  // りょこう's sheet (docs/design.md §Trips), its own chunk with its strings: a full sheet on the unified kit
  // (docs/design.md "Unified kit"). Two levels: the trips (TripList, from the small trips/meta.ts: no guide loads
  // for it), and a trip (TripView: its hero, its pages, its tab bar), its guide loaded when it is opened (each its own
  // chunk; offline before it is cached, 読み込めませんでした and もう一度).
  // The list's own tabs (a tablist, as ボット's): 旅 (TripList: これから and これまで) and 設定 (TravelSettings: km | mi).
  // It opens on the tab last shown this app session (DEVICE.travelTab, sessionStorage), else 旅.
  // The list has a share disc (NavBar) → 共有 (shares/: every share's page, over this sheet; a new one starts on 旅行).
  // The levels (ui-state/levels.svelte.ts: ‹ back where it was, the push and pop motion): a trip over the list, and a
  // hike day's trail over its trip (hiking/TrailLevel.svelte, its own chunk: ‹ back to the day, ✕ the sheet). The
  // session's first opening goes straight into the trip on now; any other, back where it was left (the trip and its
  // page, while the app runs). The island is paused under it (open.svelte.ts → the page's `paused`). Kept mounted between openings (Sheet's
  // `keep`: a reopening at once, where it was left, its scroll too), but for a trip on now (built again: today's day,
  // the row that is now in view) and a trip whose 地図 was opened (a closed sheet holds no MapLibre map: let go at the
  // close, whichever page it closes on; while open, 地図 stays made across the pages: TripView).
  import { untrack } from 'svelte';
  import '#lib/i18n/travel.ts';
  import Sheet from '../ui/Sheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import TabBar from '../ui/TabBar.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import TripList from './TripList.svelte';
  import TravelSettings from './TravelSettings.svelte';
  import TripView, { type Parts, type Tab } from './TripView.svelte';
  import AllDaysMap from './whole/AllDaysMap.svelte';
  import CampList from './CampList.svelte';
  import PackList from './PackList.svelte';
  import OfficialArt from '../characters/OfficialArt.svelte';
  import { packing } from './packing.svelte.ts';
  import { PlacesLayer } from '../map/places/layer.svelte.ts';
  import NavButton from '../ui/NavButton.svelte';
  import { openShares } from '../shares/open.svelte.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import type { Trip, TripId } from '#lib/travel/types.ts';
  import { loadTrip } from '#lib/travel/trips/index.ts';
  import { TRIP_META } from '#lib/travel/trips/meta.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { phaseOf } from './when.ts';
  import { DEVICE, sessionKV } from '#lib/sync/storage.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  const now = $derived(minuteNow().getTime());

  type Level = { k: 'trip'; id: TripId } | { k: 'trail'; slug: string };
  let el: HTMLElement | undefined = $state();
  const tripTitle = (id: TripId) => pick(TRIP_META.find((m) => m.id === id)?.title, i18n.locale);
  /** The levels over the list (kept from one opening to the next): a trip, and over it a hike day's trail. */
  const levels: NavLevels<Level> = new NavLevels<Level>({
    // (the trail's view keeps its own scroll: the trip under it untouched)
    scroller: () => (levels.top?.k === 'trail' ? null : el?.querySelector<HTMLElement>('.lvl .sheet-scroll')),
    root: () => el,
    title: (l) => (!l ? t('travel.title') : l.k === 'trip' ? tripTitle(l.id) : '')
  });
  /** The trip open (null: the list), the trail over it (null: none), and each trip's page. */
  const sel = $derived(levels.stack.find((l): l is Extract<Level, { k: 'trip' }> => l.k === 'trip')?.id ?? null);
  const trailSlug = $derived(levels.top?.k === 'trail' ? levels.top.slug : null);
  let tabs = $state<Partial<Record<TripId, Tab>>>({});
  /** The guides loaded so far, and the one that failed (offline before its chunk was cached). */
  let guides = $state.raw<Partial<Record<TripId, Trip>>>({});
  let failed = $state<TripId | null>(null);
  /** The trip shown, the trail over it (Esc: a map's place card first). */
  let view: { escape(): boolean; mapped(): boolean } | undefined = $state();
  let trailView: { escape(): boolean } | undefined = $state();
  /** The trail level's chunk (loaded on the first トレイル tap). */
  let trailLevel: Promise<typeof import('../hiking/TrailLevel.svelte')> | null = $state.raw(null);
  function openTrail(slug: string) {
    trailLevel ??= import('../hiking/TrailLevel.svelte');
    levels.go({ k: 'trail', slug }, `[data-trail-open="${slug}"]`);
  }
  const trip = $derived(sel ? (guides[sel] ?? null) : null);
  const meta = $derived(sel ? TRIP_META.find((m) => m.id === sel) : undefined);

  type ListTab = 'trips' | 'settings';
  const LIST_TABS: readonly ListTab[] = ['trips', 'settings'];
  const ICONS = { trips: 'plane-takeoff', settings: 'gear' } as const;
  const kv = sessionKV();
  const kept = kv?.getItem(DEVICE.travelTab);
  /** The list's tab: the one kept this session, else 旅. */
  let ltab = $state<ListTab>(LIST_TABS.find((x) => x === kept) ?? 'trips');
  const items = $derived(LIST_TABS.map((id) => ({ id, label: t(`travel.tab.${id}`), icon: ICONS[id] })));
  function pickTab(id: ListTab) {
    ltab = id;
    try {
      kv?.setItem(DEVICE.travelTab, id);
    } catch {
      /* this opening only */
    }
  }

  function load(id: TripId) {
    failed = null;
    if (guides[id]) return;
    loadTrip(id).then(
      (g) => (guides = { ...guides, [id]: g }),
      () => {
        if (sel === id) failed = id;
      }
    );
  }
  function show(id: TripId) {
    load(id);
    levels.go({ k: 'trip', id }, `[data-trip="${id}"]`);
  }

  /** An opening: the session's first straight into the trip on now (at once), else where it was left. */
  function opening() {
    const on = jumped ? undefined : TRIP_META.find((m) => phaseOf(m, now).k === 'now');
    jumped = true;
    if (on) {
      levels.reset();
      show(on.id);
      levels.dir = 'none';
      fresh++;
    } else if (sel) load(sel);
  }
  /** Bumped by an opening onto the trip on now: its level built afresh. */
  let fresh = $state(0);
  /** Kept at the close unless the trip shown has made its map (TripView mapped) or a trail is over it: a closed sheet
   *  holds no MapLibre map. Read off the live level alone: a popped trip sliding out, its map with it, never counts (its
   *  map goes with its outro, the sheet closed or not; a flag it cleared as it went raced the close and the next trip). */
  const keep = $derived(!(sel && view?.mapped()) && !trailSlug);

  function back() {
    failed = null;
    levels.back();
  }
  const close = () => (open = false);

  // Where it opens.
  $effect(() => {
    if (open) untrack(opening);
  });
</script>

{#snippet shareDisc()}<NavButton kind="tool" icon="share" label={t('travel.shareOpen')} sfx="open" data-share-disc onclick={() => openShares('trips', true)} />{/snippet}

<Sheet bind:open tunes label={t('travel.title')} variant="full" timed="travel" {keep} ondismiss={() => !(trailSlug ? trailView?.escape() : trip && view?.escape())}>
  <div class="tv" bind:this={el} data-travel data-level={trailSlug ? 'trail' : sel ? 'trip' : 'list'}>
    {#key `${sel}|${fresh}`}
      <div class="lvl" class:under={!!trailSlug} in:levelMotion={levels} out:levelMotion={levels} inert={!!trailSlug}>
        {#if !sel}
          <div class="top"><NavBar pad title={t('travel.title')} closes={t('travel.title')} onclose={close} trailing={week.view ? shareDisc : null} /></div>
          <div class="panel" id="travel-panel" role="tabpanel" aria-labelledby="travel-tab-{ltab}" data-travel-panel={ltab}>
            {#if ltab === 'settings'}
              <div class="sheet-scroll"><TravelSettings /></div>
            {:else}
              <TripList trips={TRIP_META} {now} onopen={show} />
            {/if}
          </div>
          <TabBar {items} value={ltab} label={t('travel.listTabs')} attr="travel-tab" panel="travel-panel" onpick={pickTab} />
        {:else if trip}
          <!-- (its id held: a popped trip's view fading out still reads its page) -->
          {@const id = trip.id}
          <TripView bind:this={view} {trip} {now} note={packing.note(id)} {parts} places={placesOf} onback={back} onclose={close} depth={Math.min(levels.depth, 1)} backTo={t('travel.title')} ontrail={openTrail}
            bind:tab={() => tabs[id] ?? 'days', (v) => (tabs[id] = v)} data-trip-view={id}>
            {#snippet pack()}<PackList {trip} store={packing} Art={OfficialArt} />{/snippet}
          </TripView>
        {:else}
          <div class="top"><NavBar pad title={pick(meta?.title, i18n.locale)} depth={1} backTo={t('travel.title')} closes={t('travel.title')} onback={back} onclose={close} /></div>
          <div class="scroll sheet-scroll" data-trip-view={sel}>
            {#if failed === sel}
              <LoadError text={t('common.loadFailed')} onretry={() => load(sel!)} data-travel-failed />
            {:else}
              <p class="center" aria-busy="true">{t('travel.loading')}</p>
            {/if}
          </div>
        {/if}
      </div>
    {/key}
    {#if trailSlug && trailLevel && sel}
      <div class="trail" in:levelMotion={levels} out:levelMotion={levels}>
        {#await trailLevel then m}
          <m.default bind:this={trailView} slug={trailSlug} backTo={tripTitle(sel)} onback={() => levels.back()} onclose={close} />
        {:catch}
          <div class="top"><NavBar pad depth={1} backTo={tripTitle(sel)} onback={() => levels.back()} onclose={close} /></div>
          <LoadError text={t('common.loadFailed')} onretry={() => (trailLevel = import('../hiking/TrailLevel.svelte'))} />
        {/await}
      </div>
    {/if}
  </div>
</Sheet>

<style>
  .tv { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* (the motion: levelMotion, pushed in from the right, popped out to it) */
  .lvl { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* a hike day's trail over its trip (the trip kept under it, unseen and inert: its map and scroll as left) */
  .lvl.under { visibility: hidden; }
  .trail { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--surface); }
  .top { flex: none; background-color: var(--surface); }
  .panel { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .center { flex: 1; min-height: 60%; display: grid; place-content: center; justify-items: center; gap: 12px; margin: 0; color: var(--text-soft); }
  /* guide text: Japanese breaks only between its words (Txt's <wbr>s), a word too long for the line anywhere */
  .tv :global(.guide) { word-break: keep-all; line-break: strict; overflow-wrap: anywhere; text-wrap: pretty; }
</style>
