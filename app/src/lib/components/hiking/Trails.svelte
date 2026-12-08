<script lang="ts">
  // トレイル's screens (docs/hiking.md "Screens") on a source (source.ts): the app's sheet (HikingSheet) or a share's
  // page (the friends' viewer, read-only). Two tabs at the list's level (TabBar: リスト, 地図: TrailsMap, every trail's
  // pin; made on its first showing, then kept hidden, never rebuilt; hidden under a trail's view). The list stays
  // mounted under a trail's view (its scroll and chips kept for ‹); ✕ (`onclose`: none, no ✕) from either level.
  // escape(): a trail's sheet folds to its peek, on 地図 a pin's card closes (true: done).
  import { untrack, type Snippet } from 'svelte';
  import TrailList from './TrailList.svelte';
  import TrailsMap from './TrailsMap.svelte';
  import TabBar from '../ui/TabBar.svelte';
  import TrailView from './TrailView.svelte';
  import type { HikeSrc } from '#lib/contract/hike.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { pick } from '../travel/text.ts';
  import { provideSource, type TrailSource } from './source.ts';

  interface Props {
    source: TrailSource;
    /** The trail shown (its slug), or null: the list. */
    slug?: string | null;
    onclose?: () => void;
    /** ＋'s way picked, a hike's 編集 (the app's form: never on a read-only source). */
    onadd?: (src: HikeSrc) => void;
    onedit?: (id: string) => void;
    /** Under the list's title bar (the viewer's language row). */
    bar?: Snippet;
  }
  let { source, slug = $bindable(null), onclose, onadd, onedit, bar }: Props = $props();
  // (the source is fixed for the screens' life: set once)
  provideSource(untrack(() => source));
  const sel = $derived(source.trail(slug));
  let view: { escape(): boolean } | undefined = $state();
  let overview: { escape(): boolean } | undefined = $state();
  /** The list's level's tab; the map made once first shown. */
  let tab = $state<'list' | 'map'>('list');
  let mapMade = $state(false);
  const pickTab = (id: 'list' | 'map') => ((tab = id), id === 'map' && (mapMade = true));
  const tabs = $derived([
    { id: 'list' as const, label: pick(S.tabList, i18n.locale), icon: 'list' as const },
    { id: 'map' as const, label: pick(S.tabMap, i18n.locale), icon: 'map' as const }
  ]);
  export const escape = (): boolean => !!(sel ? view?.escape() : tab === 'map' && overview?.escape());
</script>

<div class="hk sheet-copy kit" lang={i18n.locale} data-hiking data-level={sel ? 'trail' : 'list'} data-ro={!source.app || undefined}>
  <div class="pane">
    <TrailList hidden={!!sel || tab !== 'list'} onopen={(t) => (slug = t.slug)} {onclose} {onadd} {bar} />
    {#if mapMade}
      <div class="whole" class:on={tab === 'map' && !sel} inert={tab !== 'map' || !!sel}><TrailsMap bind:this={overview} trails={source.trails} onopen={(t) => (slug = t.slug)} {onclose} /></div>
    {/if}
  </div>
  <div class="tabs" hidden={!!sel}><TabBar items={tabs} value={tab} label={pick(S.tabs, i18n.locale)} attr="hike-tab" onpick={pickTab} /></div>
  {#if sel}
    {#key sel.slug}<TrailView bind:this={view} trail={sel} onback={() => (slug = null)} {onclose} {onedit} onremoved={() => (slug = null)} />{/key}
  {/if}
</div>

<style>
  /* the info sheets' scope and copy (ui/Sheet.svelte dialog.full: the kit's sizes, tags, body text, Japanese breaking
     between any two characters) on the screens themselves: the viewer's page has no dialog round them (there the tips
     ran off their card, unbroken, the plan's tags bare) */
  .hk { position: relative; flex: 1; min-height: 0; height: 100%; overflow: hidden; display: flex; flex-direction: column; font: 400 var(--fs-body)/1.45 var(--font-body); font-variant-numeric: tabular-nums; }
  .pane { position: relative; flex: 1; min-height: 0; }
  .tabs { flex: none; display: flex; flex-direction: column; }
  .tabs[hidden] { display: none; }
  /* 地図's host: kept once made, hidden (never display: none: the map keeps its size) on リスト */
  .whole { position: absolute; inset: 0; z-index: 3; visibility: hidden; pointer-events: none; }
  .whole.on { visibility: visible; pointer-events: auto; }
</style>
