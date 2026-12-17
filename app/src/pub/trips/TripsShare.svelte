<script lang="ts">
  // The whole trips page as a `trips` share's friend sees it (the viewer, docs/sharing.md "The viewer"): the trips list
  // as the app groups it (TripList: これからの旅, これまで, from the small meta), a trip tapped → its pages (TripShare,
  // its guide loaded from the bundle, 持ち物 and the note's free values from the relay's snapshot), ‹ back to the list.
  // The language (LangSwitch) in the list's title bar, where the app's ✕ is (the list's only, not a trip's page). No tab bar on the list, as the app's: its ⚙
  // (設定: km | mi, offline maps) is this phone's own settings, and the viewer keeps nothing.
  // Read-only: no packing store, no sync.
  import { untrack } from 'svelte';
  import type { Trip, TripId } from '#lib/travel/types.ts';
  import { NavLevels } from '#lib/ui-state/levels.svelte.ts';
  import type { SharedTrips } from '#lib/contract/share.ts';
  import { loadTrip } from '#lib/travel/trips/index.ts';
  import { TRIP_META } from '#lib/travel/trips/meta.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import TripList from '#lib/components/travel/TripList.svelte';
  import LangSwitch from '../LangSwitch.svelte';
  import TripShare from './TripShare.svelte';
  import { untilDate } from '#lib/i18n/format.ts';

  /** `sel`: the trip open (its level: App.svelte keeps it a history entry, so the system's back is ‹). */
  let { data, now, exp, sel = $bindable(null) }: { data: SharedTrips; now: number; exp: string; sel?: TripId | null } = $props();

  let trip = $state.raw<Trip | null>(null);
  let failed = $state(false);
  /** The trip over the list (ui-state/levels: the list's scroll kept, ‹ focuses the trip that opened it, a push the
   *  trip's title). `sel` stays the one truth (App's history entry: the system's back and forward): the levels follow it. */
  let root: HTMLElement | undefined = $state();
  const levels = new NavLevels<TripId>({ scroller: () => root?.querySelector('[data-trip-list]'), root: () => root });
  const opener = (id: TripId) => `[data-trip="${id}"]`;
  $effect.pre(() => {
    const id = sel;
    untrack(() => {
      if (id === levels.top) return;
      if (id === null) levels.backTo(0);
      else if (levels.top) levels.swap(id);
      else levels.go(id, opener(id));
    });
  });
  const show = (id: TripId) => (levels.go(id, opener(id)), (sel = id));
  const back = () => (levels.back(), (sel = levels.top));
  async function load(id: TripId) {
    failed = false;
    trip = null;
    try {
      const g = await loadTrip(id);
      if (sel === id) trip = g;
    } catch {
      if (sel === id) failed = true;
    }
  }
  // (the trip's guide loaded as its level opens: a tap, or the system's forward)
  $effect(() => {
    const id = sel;
    untrack(() => (id ? trip?.id !== id && void load(id) : (trip = null)));
  });
</script>

{#snippet lang()}<LangSwitch />{/snippet}
{#snippet foot()}<footer class="foot" data-share-foot><p><Phrases text={t('link.foot', { date: untilDate(exp, i18n.locale) })} /></p></footer>{/snippet}

<div class="lv" bind:this={root}>
{#if sel && trip}
  <TripShare {trip} {now} {exp} shared={data[trip.id] ?? { pack: [], notes: [] }} onback={back} />
{:else}
  <div class="trips" data-share-trips data-level={sel ? 'loading' : 'list'}>
    <!-- (the language where the app's list has its ✕: the title bar's trailing control, the title still centred) -->
    <div class="hd"><NavBar pad title={t('travel.title')} onback={sel ? back : null} trailing={sel ? undefined : lang} /></div>
    {#if sel}
      <div class="state">
        {#if failed}<LoadError text={t('link.offline')} onretry={() => void load(sel!)} data-share-retry />{:else}<p class="soft" aria-busy="true"><Phrases text={t('link.loading')} /></p>{/if}
      </div>
    {:else}
      <TripList trips={TRIP_META} {now} onopen={show} {foot} />
    {/if}
  </div>
{/if}
</div>

<style>
  .lv { display: contents; }
  .trips { height: var(--vh-fill); display: flex; flex-direction: column; background: var(--surface); }
  .hd { flex: none; background: var(--surface); }
  /* (no tab bar under it: the list's end clears the home indicator) */
  .trips :global([data-trip-list]) { flex: 1; min-height: 0; padding-bottom: calc(24px + var(--safe-bottom)); }
  .state { flex: 1; display: grid; place-items: center; padding: 16px; }
  .soft { color: var(--text-soft); font-size: var(--fs-s); margin: 0; }
  /* the list's last line, in its scroll (TripList's foot): the list's own end padding below it */
  .foot { padding: 16px 4px 0; font-size: var(--fs-s); color: var(--text-soft); text-align: center; }
  .foot p { margin: 0; }
</style>
