<script lang="ts">
  // The app's shell around every route but the bare pages (routes/+layout.svelte loads it lazily, so 共有リンク's and
  // ジム's first load never holds the week, the world, the sound, the log nor the harvest): the week's states, the
  // harvest, the toasts, the deploy's updates, the sound, the log.
  import { routeOf } from '#lib/ui-state/paths.ts';
  import { onMount, type Snippet } from 'svelte';
  import type { HarvestView } from '#lib/types.ts';
  import { page } from '$app/state';
  import Sprites from '#lib/components/ui/Sprites.svelte';
  import Bubble from '#lib/components/characters/Bubble.svelte';
  import ToastHost, { bindBanner } from '#lib/components/ui/ToastHost.svelte';
  import { bindPersonFace } from '#lib/components/ui/Toast.svelte';
  import PersonFace from '#lib/components/characters/PersonFace.svelte';
  import Host from '#lib/components/characters/Host.svelte';
  import OfficialArt from '#lib/components/characters/OfficialArt.svelte';
  import NavButton from '#lib/components/ui/NavButton.svelte';
  import { bindIslandKit } from '#lib/components/ui/islandKit.svelte.ts';
  import { bindHostVillagers } from '#lib/components/characters/hostWho.ts';
  // (a room's chrome hidden for a screenshot: the toasts too)
  import { shot } from '#lib/components/rooms/shot.svelte.ts';
  import NookScreen from '#lib/components/ui/NookScreen.svelte';
  import { week } from '#lib/store/week.svelte.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import { startTheme } from '#lib/ui-state/theme.svelte.ts';
  import { startWeather } from '#lib/components/island/weatherNow.svelte.ts';
  import { startViewport } from '#lib/ui-state/viewport.ts';
  import { doorTransition } from '#lib/ui-state/doorTransition.ts';
  import { lazy } from '#lib/ui-state/reload.ts';
  import { replaceUrl, trackLeaves } from '#lib/ui-state/leave.ts';
  import { afterLaunch, isRoom, registerLate, releaseWorker, roomLeft } from '#lib/ui-state/swLate.ts';
  import { opensIsland } from '#lib/ui-state/boot.ts';
  import { musicNow, startSound } from '#lib/sound/sound.svelte.ts';
  import { acked, bindStage, hear, hush, request, stage } from '#lib/sound/stage.svelte.ts';
  import { hooksOn } from '#lib/ui-state/preview.ts';
  import { bindLook } from '#lib/ui-state/preview.svelte.ts';
  import { setSeasonLook } from '#lib/store/actions.ts';
  import { world } from '#lib/store/world.svelte.ts';
  import { startTaps } from '#lib/sound/taps.ts';
  import { startExactTaps } from '#lib/ui-state/exactTaps.ts';
  import { startModality } from '#lib/components/ui/modality.ts';
  import { count, startLog } from '#lib/sync/log.ts';
  import { logUrl } from '#lib/sync/transport.ts';
  import { queued } from '#lib/sync/queue.ts';
  import { version } from '$app/env';
  import type { Updates } from '#lib/ui-state/update.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  // (the island's own strings: a bare page's first load has only the main catalog's few)
  import '#lib/i18n/island.ts';

  let { children }: { children: Snippet } = $props();

  const route = $derived(routeOf(page.url.pathname));
  const onPair = $derived(route.startsWith('/pair'));
  const pageKind = $derived(route.startsWith('/tent') ? 'tent' : 'island');
  // (a room left: its files' resource timings let go)
  let roomWas = false;
  $effect(() => {
    const room = isRoom(route);
    if (roomWas && !room) roomLeft();
    roomWas = room;
  });

  let laterFor = $state<string | null>(null);
  /** The harvest being finished: kept through the end card even after confirming drops it from the view. */
  let kept = $state<HarvestView | null>(null);
  const harvest = $derived(kept ?? week.view?.harvest ?? null);
  const showHarvest = $derived(
    !onPair && !page.error && !!week.view && !!harvest && (!!kept || (!harvest.confirmedBy.includes(week.view.viewer) && laterFor !== harvest.weekKey))
  );
  // Pages hold their toasts while the harvest is up.
  ui.bindOverlay(() => showHarvest);
  /** The overlay is loaded the first time a harvest opens (Sunday evening), not on every route. */
  const loadHarvest = lazy(() => import('#lib/components/sheets/HarvestOverlay.svelte'));
  let Harvest = $state<typeof import('#lib/components/sheets/HarvestOverlay.svelte').default | null>(null);
  // Loaded in script, so the page goes inert only once the overlay can show; a failed load (and no reload) leaves the
  // island usable and treats it as あとで, instead of an inert page with nothing on it.
  $effect(() => {
    if (!showHarvest || Harvest) return;
    const wk = harvest?.weekKey ?? null;
    loadHarvest().then((m) => (Harvest = m.default), () => (laterFor = wk));
  });

  // the service worker once the island is up (ui-state/swLate.ts); a screen with no island coming releases it
  $effect(() => {
    if (week.status === 'unconfigured' || (!week.view && week.status === 'error')) releaseWorker();
  });

  // the log's coarse usage: which routes are opened (sync/log.ts `use`)
  $effect(() => {
    count(`route:${route.split('/')[1] || 'island'}`);
  });

  // 英語すごろく's online games heard on every screen once the week's in (an invitation comes wherever the phone is: the
  // banner in ToastHost's slot, bound here so the kit imports no feature), its small part fetched then; the banner's
  // own chunk out of the first load (an invitation can't come before the week and the live socket are in)
  void import('#lib/sugoroku/components/InviteBanner.svelte').then((m) => bindBanner(m.default), () => {});
  // a person's toast: their look or villager (bound here, so the bare pages' toasts load neither)
  bindPersonFace(PersonFace);
  // the toasts' and the state screens' しずえ, Tom Nook, reactions and ✕ (bound here, so a bare page's first load has none)
  bindIslandKit({ Host, OfficialArt, NavButton });
  // the island's host follows the players' villagers (characters/hostWho.ts: bound here, so <Host> needs no store)
  bindHostVillagers(() => {
    const people = week.view?.people;
    return people ? [people.A?.villager, people.B?.villager] : [];
  });
  let sgListening = false;
  $effect(() => {
    if (!week.view || onPair || sgListening) return;
    sgListening = true;
    void import('#lib/sugoroku/online.svelte.ts').then((m) => m.listen(true)).catch(() => {});
  });

  // 島 ⇄ テント: NH's door, a black iris on the door we go through.
  doorTransition();
  // which entry a room or a route leaves back to (ui-state/leave.ts)
  trackLeaves();

  onMount(() => {
    registerLate(route === '/' && opensIsland());
    // A new deploy (Kit checks _app/version.json when the app comes back to the front): taken at a safe moment once the
    // new build's service worker controls the page (ui-state/update.svelte.ts startUpdates: off the first load). Vite's
    // preload errors heard from now on: the ones before its chunk is in kept for it (a chunk lost meanwhile counts).
    let updates: Updates | undefined, gone = false;
    const early: Event[] = [];
    const onStale = (e: Event) => (updates ? updates.stale(e) : void early.push(e));
    addEventListener('vite:preloadError', onStale);
    void import('#lib/ui-state/update.svelte.ts').then((m) => {
      if (gone) return;
      const u = (updates = m.startUpdates({ open: () => onPair || showHarvest || ui.sheets.length > 0, route: () => route }));
      early.splice(0).forEach((e) => u.stale(e));
    }, () => {});
    // the island's look (設定 → 季節) is the record's: every phone's scene follows it
    bindLook({ read: () => week.model?.state.seasonLook, write: (look) => void setSeasonLook(look) });
    const stopTheme = startTheme();
    const stopWeather = startWeather();
    week.init();
    if (!routeOf(location.pathname).startsWith('/pair')) week.refresh();
    // (one of two visibilitychange listeners: this one, added now, runs before startUpdates's, added once its chunk is
    // in; neither waits on the other: the week's background read puts nothing in hand (update's inUse) and the
    // update's return reads nothing of the week)
    const onVisible = () => document.visibilityState === 'visible' && !routeOf(location.pathname).startsWith('/pair') && week.refresh({ background: true });
    document.addEventListener('visibilitychange', onVisible);
    // the boot watchdog's reload (ui-state/bootWatch.ts) came at `?shell=cache`: the param goes (the log counts it)
    const rescued = new URLSearchParams(location.search).get('shell') === 'cache';
    if (rescued) {
      const q = location.search.replace(/([?&])shell=cache(&|$)/, (_, a: string, b: string) => (b ? a : '')).replace(/^\?$/, '');
      void replaceUrl(location.pathname + q + location.hash);
    }
    const stopViewport = startViewport();
    // a touch's click where the finger was, over the island and in the rooms (no snapping onto a door nearby)
    const stopExactTaps = startExactTaps();
    // Sound (all off by default): unlocks on the first tap, muffles the music under a sheet, the panel or the harvest.
    // (the hour's music fetched ahead once the island's models are in, 8 s at most: never beside them)
    const stopSound = startSound({ muffled: () => ui.sheets.length > 0 || showHarvest, launched: afterLaunch(8000) });
    // the shared music stages (K.K., the stereos: sound/stage.svelte.ts) over the shared world's relay; the e2e's look
    bindStage({ send: (i) => i.kind === 'music' && world.tell(i), serverNow: () => world.serverNow(), me: () => world.me });
    const offStage = [world.hear((m) => m.kind === 'music' && hear(m)), world.onAck(acked)];
    if (week.demo || hooksOn(new URLSearchParams(location.search))) window.__music = { now: musicNow, stage: () => $state.snapshot(stage), request, hush };
    // every tap's sound (data-sfx) and the "can't" boop (aria-disabled): after startSound, so its unlock runs first
    const stopTaps = startTaps();
    // no focus ring after a touch (focus is still restored for keyboard and VoiceOver users)
    const stopModality = startModality();
    // the log (sync/log.ts, docs/ops/observability.md): errors, the lifecycle, the island's load and frames
    const stopLog = startLog({
      build: version, url: logUrl(), demo: !!week.demo, route: () => routeOf(location.pathname), rescued,
      ready: () => !!document.querySelector('canvas[data-w3d][data-loaded]'),
      readyOn: (changed) => {
        const mo = new MutationObserver(changed);
        mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-loaded'] });
        return () => mo.disconnect();
      },
      queue: () => {
        const q = queued();
        return { n: q.length, ageMs: q.length ? Date.now() - Math.min(...q.map((e) => e.queuedAt)) : 0 };
      }
    });
    return () => {
      stopLog();
      stopModality();
      stopTaps();
      stopSound();
      offStage.forEach((f) => f());
      stopViewport();
      stopExactTaps();
      stopTheme();
      stopWeather();
      document.removeEventListener('visibilitychange', onVisible);
      gone = true;
      removeEventListener('vite:preloadError', onStale);
      updates?.stop();
    };
  });
</script>

<Sprites />

<!-- The harvest is a real modal, so everything behind it is inert. -->
<div class="page" data-page={onPair ? 'pair' : pageKind} inert={showHarvest && !!Harvest}>
{#if week.status === 'unconfigured'}
  <NookScreen><h1><span lang="ja">{t('state.notSetUp', undefined, 'ja')}</span><small lang="en">{t('state.notSetUp', undefined, 'en')}</small></h1></NookScreen>
{:else if onPair}
  {@render children()}
{:else if !week.view && week.status === 'error'}
  <NookScreen>
    <Bubble text={t('state.error')} host={false} name={t('host.nook')} />
    <button type="button" class="btn" data-sfx="sync" onclick={() => week.refresh()}>{t('state.retry')}</button>
  </NookScreen>
{:else if !week.view}
  <NookScreen busy><p>{t('state.loading')}</p></NookScreen>
{:else}
  {@render children()}
{/if}
</div>

{#if showHarvest && week.view && harvest && Harvest}
  <Harvest view={week.view} {harvest} onlater={() => (laterFor = harvest.weekKey)}
    onkeep={() => (kept = $state.snapshot(harvest))} ondone={() => (kept = null)} />
{/if}

<!-- The banner inside the open sheet when there is one (Sheet.svelte): outside a modal dialog it would be inert. This
     host stays mounted (its live region there before any banner), drawing it while no sheet is up. -->
{#if !shot.bare}<ToastHost active={!showHarvest && !ui.sheets.length} />{/if}

<style>
  .page { min-height: var(--vh-page); background: var(--bg); }
  /* 島: the island floats in the flat map sea, which runs on under the dialogue box and the action. */
  .page[data-page='island'] { background: var(--sea-flat); }
  .page[data-page='tent'] { background: #2a1f17; }
  /* the state screens (ui/NookScreen) but loading's, and a route's error: on the tan panel, not the sea (the soft ink
     line is only 2.1:1 on the sea blue) */
  .page[data-page='island']:has(> :global(.nook-screen:not([aria-busy]))) { background: var(--bg); }
</style>
