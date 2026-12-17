<script module lang="ts">
  import type AllDaysMap from './whole/AllDaysMap.svelte';
  import type CampList from './CampList.svelte';

  export type Tab = 'days' | 'map' | 'prep' | 'pack';
  /** 地図's map and 準備's campsites, through Lazy: the app's already in its chunk (`ready`: a chunk of their own offline
   *  would be a load error where the map's offline note goes), the viewer's each its own chunk (`import()`). */
  export interface Parts {
    map: () => Promise<{ default: typeof AllDaysMap }>;
    camps: () => Promise<{ default: typeof CampList }>;
  }
</script>

<script lang="ts">
  // A trip on the unified kit (docs/design.md §Trips, level 2), the app's and the friends' viewer's alike (src/pub/trips
  // TripShare): its pages under one TabBar, 日程 · 地図 (AllDaysMap: the whole trip; a trip without a map says so there) ·
  // 準備 · 持ち物 (`pack`: the app's PackList on its store, the viewer's on the share's snapshot), the title bar (‹ the
  // place, ✕ where there is one) over them all. 日程 is every day on one page (Itinerary: a
  // boarding pass a day, the line we're heading to lit during the trip, the page opening on it); 準備 the logistics
  // cards (PrepCard; `prepTop` over them: the viewer's notes), a trip's campsites (Okinawa's: CampList) and the guide's
  // foot. 日程 and 地図 hand each other a day and a stop (lib/travel/itinerary.ts MapTabProps): 地図 opens on the day
  // being read (the stub at the top), 地図で見る on a stop opens it on that stop, and the map's 日程で見る comes back to
  // the stop's line, opened. Back on 日程 from another page, it is where it was left. `tab` is the sheet's (kept while
  // the app runs). Its private values not in yet (`note` null: offline, or the viewer's never), a line says so, or
  // `foot` does (the viewer's, under 日程 and 準備: given whether any is locked). `places`: the saved places' layer on
  // 地図 (the app's alone: the viewer's visitor isn't our user); `readOnly` (the viewer's): 地図 for reference, no locate
  // button.
  import { tick, untrack, type Snippet } from 'svelte';
  import type { Trip } from '#lib/travel/types.ts';
  import { itinerary, type MapTabProps, guideLocale } from '#lib/travel/itinerary.ts';
  import { privateKeys } from '#lib/travel/tokens.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import NavBar from '../ui/NavBar.svelte';
  import TabBar from '../ui/TabBar.svelte';
  import Icon, { type IconName } from '../ui/Icon.svelte';
  import KeptPane from '../ui/KeptPane.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import Itinerary from './Itinerary.svelte';
  import PrepCard from './PrepCard.svelte';
  import type { PlacesLayer } from '../map/places/layer.svelte.ts';
  import Txt from './Txt.svelte';
  import { pick } from '#lib/i18n/pair.ts';
  import { todayDay } from './when.ts';

  interface Props {
    trip: Trip;
    now: number;
    tab?: Tab;
    /** The trip note's private values (null: none to show). */
    note: Record<string, string> | null;
    /** 持ち物's page. */
    pack: Snippet;
    parts: Parts;
    onback: () => void;
    onclose?: () => void;
    /** ‹'s name (旅行), and whether it shows (0: popped, on its way out). */
    backTo?: string;
    depth?: number;
    /** Over 準備's cards (a 準備 page even with nothing else in it). */
    prepTop?: Snippet;
    /** Under 日程 and 準備, given whether any value is locked (then the top line is left to it). */
    foot?: Snippet<[boolean]>;
    /** 地図's saved places (the app's). */
    places?: (path: () => [number, number][] | null) => PlacesLayer;
    readOnly?: boolean;
    /** A hike day's トレイル (its trail pushed over this level). */
    ontrail?: (slug: string) => void;
    [data: `data-${string}`]: unknown;
  }
  let { trip, now, tab = $bindable('days'), note, pack, parts, onback, onclose, backTo, depth = 1, prepTop, foot, places, readOnly = false, ontrail, ...rest }: Props = $props();

  const locked = $derived(note === null && privateKeys(JSON.stringify(trip)).length > 0);
  const title = $derived(pick(trip.title, i18n.locale));
  const hasMap = $derived(trip.places.length > 0);
  const hasPrep = $derived(trip.logistics.length > 0 || !!trip.camps?.length || !!trip.foot || !!prepTop);
  const items = $derived<{ id: Tab; label: string; icon: IconName }[]>([
    { id: 'days', label: t('travel.tab.days'), icon: 'calendar' },
    { id: 'map', label: t('travel.tab.map'), icon: 'map' },
    ...(hasPrep ? [{ id: 'prep' as const, label: t('travel.prep'), icon: 'clipboard' as const }] : []),
    { id: 'pack', label: t('travel.tab.pack'), icon: 'backpack' }
  ]);
  const tabName = $derived(items.find((x) => x.id === tab)?.label ?? '');

  let scroller: HTMLElement | undefined = $state();
  let list: ReturnType<typeof Itinerary> | undefined = $state();
  /** The day at the top of 日程 (today's, during the trip, till it scrolls). */
  let viewDay = $state(untrack(() => todayDay(trip, now) ?? trip.days[0]?.n ?? 1));
  /** 日程's scroll when another page was picked (null: not left yet; it opens on the lit line). */
  let daysTop = $state<number | null>(null);

  /** What 地図 shows (MapTabProps): the day, the stop, and the way back to 日程. The map is made the first time 地図
   *  shows and kept (KeptPane: hidden on the other pages, never rebuilt), between the title bar and the tab bar. */
  let mapDay = $state<number | null>(untrack(() => viewDay));
  let mapStop = $state<string | null>(null);
  let mapMade = $state(false);
  const itin = $derived(itinerary(trip, i18n.locale));
  const mapProps: MapTabProps = $derived({
    trip,
    itinerary: itin,
    day: mapDay,
    stop: mapStop,
    onday: (d) => (mapDay = d),
    onlist: (id) => void toList(id)
  });

  function leave(id: Tab) {
    if (tab === 'days' && id !== 'days' && scroller) daysTop = scroller.scrollTop;
    // (the stop handed over is spent once 地図 is left: 地図で見る on the same stop again rings it again)
    if (tab === 'map' && id !== 'map') mapStop = null;
    tab = id;
  }
  /** Another page; 地図 on the day being read, 日程 where it was left, the others from their top. */
  function pickTab(id: Tab) {
    if (id === tab) return;
    if (id === 'map') ((mapDay = viewDay), (mapStop = null));
    leave(id);
    if (id !== 'days') void tick().then(() => scroller?.scrollTo({ top: 0 }));
  }
  /** 地図で見る: 地図 on the stop. */
  function toMap(id: string, day: number) {
    mapDay = day;
    mapStop = id;
    leave('map');
  }
  /** 日程で見る (the map's): 日程, scrolled to the stop's line, opened. */
  async function toList(id: string) {
    leave('days');
    await tick();
    list?.show(id);
  }

  let pane: { escape(): boolean } | undefined = $state();
  /** Esc: 地図's stop card closes (true), else the sheet's own Esc. */
  export const escape = (): boolean => tab === 'map' && !!pane?.escape();
  /** Its map made (the sheet keeps no map once closed: TravelSheet's `keep`). */
  export const mapped = (): boolean => mapMade;
</script>

<div class="trip" {...rest} data-pane-tab={tab}>
  <div class="hd">
    <NavBar pad title={tab === 'days' ? title : `${title} · ${tabName}`} {depth} {backTo} closes={onclose ? t('travel.title') : undefined} {onback} {onclose} />
  </div>

  <div class="mid">
    <div class="scroll sheet-scroll" class:map={tab === 'map'} bind:this={scroller}>
      {#if locked && !foot}<p class="hint" data-locked-hint><Icon name="lock" size={14} /> {t('travel.locked')}</p>{/if}

      <div class="pane" data-pane={tab}>
        {#if tab === 'days'}
          <Itinerary bind:this={list} bind:viewDay {trip} {note} {now} {scroller} at={daysTop} onmap={hasMap ? toMap : null} {ontrail} />
          {@render foot?.(locked)}
        {:else if tab === 'prep'}
          <div class="cards" data-prep>
            {@render prepTop?.()}
            {#each trip.logistics as c (c.id)}<PrepCard card={c} {note} />{/each}
          </div>
          {#if trip.camps?.length}
            <h2 class="sh">{t('travel.tab.camps')}</h2>
            <Lazy load={parts.camps}>{#snippet children(Camps)}<Camps {trip} {note} />{/snippet}</Lazy>
          {/if}
          {#if trip.foot}<p class="foot guide"><Txt l={trip.foot} {note} /></p>{/if}
          {@render foot?.(locked)}
        {:else if tab === 'pack'}
          {@render pack()}
        {/if}
      </div>
    </div>

    <KeptPane shown={tab === 'map'} bind:made={mapMade}>
      <Lazy load={parts.map}>
        {#snippet children(Whole)}<Whole bind:this={pane} {...mapProps} active={tab === 'map'} locale={guideLocale(trip, i18n.locale)} {note} {places} {readOnly} />{/snippet}
      </Lazy>
    </KeptPane>
  </div>
  <TabBar {items} value={tab} label={t('travel.tabs')} attr="trip-tab" onpick={pickTab} />
</div>

<style>
  .trip { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
  .hd { flex: none; position: relative; z-index: 6; background: var(--surface); box-shadow: 0 var(--lip-s) 0 var(--lip); }
  .scroll { padding-bottom: 24px; }
  .scroll.map { padding-bottom: 0; }
  .hint { margin: 8px 16px 0; display: flex; align-items: center; gap: 6px; font-size: var(--fs-s); color: var(--text-soft); }
  .pane { display: grid; grid-template-columns: minmax(0, 1fr); }
  .pane[data-pane='prep'], .pane[data-pane='pack'] { padding: 6px 12px 0; }
  .cards { display: grid; gap: 8px; }
  .sh { margin: 18px 4px 8px; font: 700 var(--fs-body)/1.3 var(--font-ui); }
  .foot { margin: 14px 4px 0; font-size: var(--fs-s); color: var(--text-soft); }
  .mid { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
</style>
