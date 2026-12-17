<script lang="ts">
  // トレイル's screens (docs/hiking.md "Screens") on a source (source.ts): the app's sheet (HikingSheet) or a share's
  // page (the friends' viewer, read-only). Two tabs at the list's level (TabBar: リスト, 地図: TrailsMap, every trail's
  // pin; made on its first showing, then kept hidden, never rebuilt; hidden under a trail's view). The list stays
  // mounted under a trail's view (its scroll and chips kept for ‹); ✕ (`onclose`: none, no ✕) from either level. The bar's
  // tools the same on both tabs (共有, ＋: the app's; `trailing`: the viewer's language, on the list's level only).
  // escape(): a trail's sheet folds to its peek, on 地図 a pin's card closes (true: done).
  import { untrack, type Snippet } from 'svelte';
  import TrailList from './TrailList.svelte';
  import TrailsMap from './TrailsMap.svelte';
  import TabBar from '../ui/TabBar.svelte';
  import KeptPane from '../ui/KeptPane.svelte';
  import ToolButton from '../ui/ToolButton.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import TrailView from './TrailView.svelte';
  import type { HikeSrc } from '#lib/contract/hike.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { provideSource, type TrailSource } from './source.ts';
  import { NavLevels } from '#lib/ui-state/levels.svelte.ts';

  interface Props {
    source: TrailSource;
    /** The trail shown (its slug), or null: the list. */
    slug?: string | null;
    onclose?: () => void;
    /** ＋'s way picked, a hike's 編集 (the app's form: never on a read-only source). */
    onadd?: (src: HikeSrc) => void;
    onedit?: (id: string) => void;
    /** Under the list's title bar. */
    bar?: Snippet;
    /** Before ✕ on the list's level (the viewer's language; not on a trail's page). */
    trailing?: Snippet;
  }
  let { source, slug = $bindable(null), onclose, onadd, onedit, bar, trailing }: Props = $props();
  // (the source is fixed for the screens' life: set once)
  provideSource(untrack(() => source));
  const sel = $derived(source.trail(slug));
  /** A trail over the list (ui-state/levels: ‹ focuses the row or the pin's card that opened it, a push the trail's
   *  title). `slug` stays the one truth outside (the sheet's ask, the viewer's history entry, a saved hike): the levels
   *  follow it. */
  let root: HTMLElement | undefined = $state();
  // (no shared scroller: each level, the list and a trail, scrolls in its own pane and keeps its own scroll)
  const levels = new NavLevels<string>({ scroller: () => null, root: () => root });
  $effect.pre(() => {
    const s = slug;
    untrack(() => {
      if (s === levels.top) return;
      if (s === null) levels.backTo(0);
      else if (levels.top) levels.swap(s);
      else levels.go(s);
    });
  });
  const open = (t: { slug: string }, from: string) => (levels.go(t.slug, from), (slug = t.slug));
  const back = () => (levels.back(), (slug = levels.top));
  let view: { escape(): boolean } | undefined = $state();
  let overview: { escape(): boolean } | undefined = $state();
  /** The list's level's tab (the map made once first shown: KeptPane). */
  let tab = $state<'list' | 'map'>('list');
  let mapMade = $state(false);
  /** 地図 made (its MapLibre map lives till the screens go: HikingSheet lets them go at the close then). */
  export const mapped = (): boolean => mapMade;
  const pickTab = (id: 'list' | 'map') => (tab = id);
  const tabs = $derived([
    { id: 'list' as const, label: pick(S.tabList, i18n.locale), icon: 'list' as const },
    { id: 'map' as const, label: pick(S.tabMap, i18n.locale), icon: 'map' as const }
  ]);
  const app = untrack(() => source.app);
  const L = $derived(i18n.locale);
  let adding = $state(false);
  const ADD: { id: HikeSrc; label: keyof typeof S; icon: 'link' | 'file' | 'edit' }[] = [
    { id: 'yamap', label: 'srcYamap', icon: 'link' }, { id: 'gpx', label: 'srcGpx', icon: 'file' }, { id: 'manual', label: 'srcManual', icon: 'edit' }
  ];
  export const escape = (): boolean => !!(sel ? view?.escape() : tab === 'map' && overview?.escape());
</script>

{#snippet tools()}
  {#if app?.share}<ToolButton icon="share" sfx="open" label={pick(S.share, L)} data-trail-share onclick={app.share} />{/if}
  {#if app}<ToolButton icon="plus" popup sfx="open" label={pick(S.add, L)} data-hike-add onclick={() => (adding = true)} />{/if}
  {@render trailing?.()}
{/snippet}

<div class="hk sheet-copy kit" bind:this={root} lang={i18n.locale} data-hiking data-level={sel ? 'trail' : 'list'} data-ro={!source.app || undefined}>
  <div class="pane">
    <TrailList hidden={!!sel || tab !== 'list'} onopen={(t) => open(t, `button[data-trail="${t.slug}"], [data-trail="${t.slug}"] .hit`)} {onclose} tools={app || trailing ? tools : null} {bar} />
    <KeptPane shown={tab === 'map' && !sel} bind:made={mapMade}><TrailsMap bind:this={overview} trails={source.trails} onopen={(t) => open(t, '[data-trail-float] [data-trail-open]')} {onclose} tools={app || trailing ? tools : null} /></KeptPane>
  </div>
  <div class="tabs" hidden={!!sel}><TabBar items={tabs} value={tab} label={pick(S.tabs, i18n.locale)} attr="hike-tab" onpick={pickTab} /></div>
  {#if sel}
    {#key sel.slug}<TrailView bind:this={view} trail={sel} onback={back} backTo={pick(S.title, L)} {onclose} {onedit} onremoved={() => (slug = null)} />{/key}
  {/if}
</div>

{#if app}
  <ActionSheet
    bind:open={adding}
    name="hike-add"
    title={pick(S.add, L)}
    groups={[ADD.map((a) => ({ id: a.id, label: pick(S[a.label], L), icon: a.icon, hook: `add-${a.id}` }))]}
    onpick={(id) => onadd?.(id as HikeSrc)}
  />
{/if}

<style>
  /* the info sheets' scope and copy (ui/Sheet.svelte dialog.full: the kit's sizes, tags, body text, Japanese breaking
     between any two characters) on the screens themselves: the viewer's page has no dialog round them (there the tips
     ran off their card, unbroken, the plan's tags bare) */
  .hk { position: relative; flex: 1; min-height: 0; height: 100%; overflow: hidden; display: flex; flex-direction: column; font: 400 var(--fs-body)/1.45 var(--font-body); font-variant-numeric: tabular-nums; }
  .pane { position: relative; flex: 1; min-height: 0; }
  .tabs { flex: none; display: flex; flex-direction: column; }
  .tabs[hidden] { display: none; }
</style>
