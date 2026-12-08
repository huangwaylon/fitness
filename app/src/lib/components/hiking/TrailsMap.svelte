<script lang="ts">
  // トレイル's 地図 tab (docs/hiking.md "Screens" › 地図): every trail on one map, MapLibre on the trip map's basemap
  // (OpenFreeMap: overview/engine.ts, its own lazy chunk, kept by the service worker once drawn, with the tiles seen),
  // one pin a trail (lib/hiking/overview.ts pinsOf: the guide's fourteen and the registered hikes with a track). It opens
  // framed on Japan (Tokyo and the six); the camera moves only by hand or by the 日本 · アメリカ switch's tap (the
  // switch's pressed one is where the map's centre is). A pin's tap shows its floating card (TrailFloat); the card's tap
  // opens the trail (`onopen`, as a list row). The pins need no network: offline, or the tiles not coming, they draw on
  // the land's colour under the maps' one note (MapStatus). Under mapStub() (the e2e's logic tier) no map is made: a stub
  // with a button a pin. Mounted on the tab's first showing and kept (hidden: never rebuilt). `window.__trailsMap`
  // (testHooks) is the specs' view. `bar` false: no NavBar of its own (the friends' viewer's 地図 tab, src/pub/App.svelte,
  // under the viewer's own).
  import { onMount, type Snippet } from 'svelte';
  import NavBar from '../ui/NavBar.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import MapStatus from '../map/MapStatus.svelte';
  import TrailFloat from './TrailFloat.svelte';
  import { lazy } from '#lib/ui-state/reload.ts';
  import { mapStub } from '#lib/ui-state/testMode.ts';
  import { online } from '#lib/ui-state/online.svelte.ts';
  import { mapLoader } from '../map/cached.ts';
  import type { MapMode } from '../map/types.ts';
  import type { Engine } from './overview/engine.ts';
  import { PIN_FILL } from './overview/style.ts';
  import { NOOK } from '../map/theme.ts';
  import { FRAMES, frameAt, frameBox, pinsOf, type Frame } from '#lib/hiking/overview.ts';
  import type { Trail } from '#lib/hiking/types.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import '#lib/i18n/sheets.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { pick } from '../travel/text.ts';

  let { trails, onopen, onclose, bar = true, tools = null }: { trails: readonly Trail[]; onopen: (t: Trail) => void; onclose?: () => void; bar?: boolean; tools?: Snippet | null } = $props();
  const L = $derived(i18n.locale);
  const today = $derived(dayKey(minuteNow()));
  const pins = $derived(pinsOf(trails, today));

  const loadEngine = lazy(() => import('./overview/engine.ts'));
  let el: HTMLDivElement | undefined = $state();
  let mode = $state<MapMode>(mapStub() ? 'stub' : 'loading');
  let engine = $state.raw<Engine | null>(null);
  let tiled = $state(false);
  /** The framing the map's centre is in (the switch's pressed one): Japan's at first. */
  let at = $state<Frame | null>('jp');
  let sel = $state<string | null>(null);
  const selTrail = $derived(sel ? (trails.find((x) => x.slug === sel) ?? null) : null);
  /** The switch's height (the map's top pad: a framing fits under it). */
  let barH = $state(56);

  /** Esc: the card closes first (true: done). */
  export const escape = (): boolean => (sel ? ((sel = null), true) : false);

  function frame(f: Frame) {
    sel = null;
    at = f;
    engine?.frame(frameBox(f, pins));
  }

  const map = mapLoader(loadEngine, ({ createEngine }) => {
    if (!el) return;
    engine = createEngine(el, { locale: L, box: frameBox('jp', pins), top: barH }, {
      mode: (m) => (mode = m),
      tile: () => (tiled = true),
      select: (slug) => (sel = slug),
      miss: () => (sel = null),
      center: (lon, lat) => (at = frameAt(lon, lat))
    });
  }, { set: (m) => (mode = m), failed: () => mode === 'failed' });

  $effect(() => {
    const p = pins;
    engine?.setPins(p);
  });
  $effect(() => {
    const s = selTrail;
    engine?.setSelected(s ? { slug: s.slug, name: pick(s.name, L) } : null);
  });
  $effect(() => {
    const top = barH;
    engine?.setTop(top);
  });
  $effect(() => {
    const l = L;
    engine?.setLocale(l);
  });

  onMount(() => {
    const stop = map.start(mode === 'stub', '__trailsMap', {
      state: () => ({ mode, sel, at, ...engine?.state() })
    });
    return () => {
      stop();
      engine?.destroy();
      engine = null;
    };
  });

  const items = $derived(FRAMES.map((f) => ({ id: f, label: pick(f === 'jp' ? S.regionJp : S.frameUs, L) })));
  /** The stub's pins, Japan's first then America's (as the framing would show them). */
  const stubPins = $derived([...pins].sort((a, b) => b.lon - a.lon));
</script>

<section class="ov" data-trails-map>
  {#if bar}<div class="top"><NavBar pad title={pick(S.title, L)} closes={pick(S.title, L)} trailing={tools} {onclose} /></div>{/if}
  <div class="pane map-attrib" data-mode={mode} data-at={at ?? ''} role="application" aria-label={pick(S.overviewAria, L)} style:--peek="0px" style:background={NOOK.land}>
    {#if mode === 'stub'}
      <!-- (a tap on the stub's ground: an empty map's) -->
      <div class="stub" data-map-stub role="presentation" data-sfx="none" onclick={(e) => e.target === e.currentTarget && (sel = null)}>
        {#each stubPins as p (p.slug)}
          <button type="button" class="sp" data-trail-pin={p.slug} data-status={p.status} aria-pressed={sel === p.slug} style:--f={PIN_FILL[p.status]} data-sfx="tick"
            aria-label={pick(trails.find((x) => x.slug === p.slug)!.name, L)} onclick={() => (sel = p.slug)}></button>
        {/each}
      </div>
    {:else}
      <div class="gl" bind:this={el}></div>
    {/if}
    <div class="frames" bind:offsetHeight={barH}>
      <Segmented {items} value={at ?? ('' as Frame)} label={pick(S.frameBar, L)} attr="frame" size="s" onpick={frame} />
    </div>
    <MapStatus failed={mode === 'failed'} note={mode === 'offline' || (mode === 'stub' && !online.current) ? 'offline' : null} offlineText={t('offline.mapRoute')}
      loading={(mode === 'loading' || mode === 'ready') && !tiled} top="{barH + 4}px" onretry={map.draw} />
    {#if selTrail}
      {#key selTrail.slug}<TrailFloat trail={selTrail} onopen={() => onopen(selTrail)} onclose={() => (sel = null)} />{/key}
    {/if}
  </div>
</section>

<style>
  .ov { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--surface); }
  .top { flex: none; background-color: var(--surface); }
  .pane { position: relative; flex: 1; min-height: 0; isolation: isolate; overflow: hidden; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .gl { position: absolute; inset: 0; }
  .frames { position: absolute; z-index: 540; top: 0; left: calc(10px + var(--safe-left)); padding: 8px 0; pointer-events: none; }
  .frames :global(.seg) { pointer-events: auto; }
  .stub { position: absolute; inset: 0; padding: 64px 16px; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 8px; }
  .sp { width: 28px; height: 28px; padding: 0; border-radius: 50%; border: 3px solid var(--c-cream); background: var(--f); box-shadow: 0 0 0 2px var(--c-edge); }
  .sp[aria-pressed='true'] { outline: 4px solid var(--c-yuzu); }
</style>
