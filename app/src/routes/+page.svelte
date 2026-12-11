<script lang="ts">
  // 島 Island: the scene full bleed under a light HUD, one cluster in the sky's top-right corner (Hud): the dumbbell
  // (けんこう), the bowl (ごはん) and NH's leaf, the door to everything else (「ベル」 → the island panel slides down on
  // ごほうび, today's ベル there; ずかん; せってい).
  // The day needs zero taps (the Watch and the Shortcut fill the trees);
  // ハイタッチ lives with the partner's villager: a tap on them and mine walks over for it (no card).
  // The app asks no daily questions: the band under the scene is しずえ's, and her dialogue box shows only when she has
  // news (the harvest). Tap the dumbbell → けんこう (the health popup); a tree → its popup; the partner → a high-five; the say button (bottom right) → the phrase picker.
  import { onDestroy } from 'svelte';
  import { lazyComponent } from '#lib/ui-state/lazyComponent.svelte.ts';
  import { anyLazySheetOpen } from '#lib/ui-state/lazySheet.svelte.ts';
  import { emit } from '#lib/ui-state/bus.svelte.ts';
  import Bubble from '#lib/components/characters/Bubble.svelte';
  import Hud from '#lib/components/island/Hud.svelte';
  import HudCoins from '#lib/components/island/HudCoins.svelte';
  import { week } from '#lib/store/week.svelte.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { t, hostLine } from '#lib/i18n/index.ts';
  import { birthdaysShown } from '#lib/world/birthday.ts';
  import { scenePreview } from '#lib/ui-state/preview.svelte.ts';
  import { localDateAt } from '#lib/time/dates.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import type { Who } from '#lib/types.ts';
  import { plantHint } from '#lib/components/island/farm.ts';
  import { farmOfState } from '#lib/model/farm.ts';
  import { freePlots } from '#lib/world/farmPlan.ts';
  import { layoutPlots } from '#lib/layout/field.ts';
  import { layout as layoutStore } from '#lib/store/layout.svelte.ts';
  import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import { LIVE_URL, liveRelay, pageVer } from '#lib/sync/live.ts';
  import { newerPeer } from '#lib/ui-state/peerVer.ts';
  import { villagerNameOf } from '#lib/ui-state/viewer.ts';
  import { mdOf, snowGround } from '#lib/ui-state/season.ts';
  import { islandDay } from '#lib/components/island/ambientClock.ts';
  import { hook } from '#lib/world/devHooks.ts';

  /** The scene, a chunk of its own (a quarter of the first load's JS): the HUD and the menu paint and answer taps
   *  without waiting for it to load and mount (index.html preloads it with the page: scripts/headers.ts). */
  const sceneC = lazyComponent(() => import('#lib/components/island/IslandScene.svelte'));
  const IslandScene = $derived(sceneC.get(true));

  let panelOpen = $state(false);
  let settingsOpen = $state(false);
  /** A full-height sheet is open: the island pauses under it, no coins fly. */
  const sheetOpen = $derived(panelOpen || settingsOpen || anyLazySheetOpen());
  /** しずえ's box's height while it shows: the island's say button (bottom right) stands over it. */
  let newsH = $state(0);

  const view = $derived(week.view);
  const me = $derived(view ? view.people[view.me] : null);

  /** Every timeout this page starts, cleared when it unmounts. */
  const timers = new Set<ReturnType<typeof setTimeout>>();
  function later(fn: () => void, ms: number): void {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }
  onDestroy(() => {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  });

  /** しずえ's first-time farm line (once a phone, FARM_HINT_MS): the first time I hold starts and a plot is empty. */
  const FARM_HINT_MS = 12_000;
  let farmHint = $state<'wait' | 'shown' | 'gone'>(readJson(localKV(), DEVICE.farmHint) ? 'gone' : 'wait');
  const canPlant = $derived.by(() => {
    const m = week.model;
    if (farmHint === 'gone' || !m) return false;
    return !!plantHint(m.state, m.me) && freePlots(layoutPlots(layoutStore.current), farmOfState(m.state)) > 0;
  });
  $effect(() => {
    if (farmHint !== 'wait' || !canPlant || ui.overlay) return;
    farmHint = 'shown';
    writeJson(localKV(), DEVICE.farmHint, 1);
    later(() => (farmHint = 'gone'), FARM_HINT_MS);
  });

  /** しずえ's first-time snowball line (once a phone, FARM_HINT_MS long): the first snowy day the island shows (not with
   *  the e2e's ambient life off: it would stand over their taps), with nothing of hers before it (the harvest, a
   *  birthday: her news shows one line, and a hint spent under another was never seen). */
  let snowHint = $state<'wait' | 'shown' | 'gone'>(readJson(localKV(), DEVICE.snowHint) ? 'gone' : 'wait');
  $effect(() => {
    if (snowHint !== 'wait' || !view || ui.overlay || farmHint === 'shown' || hook('idle') === 'none' || !snowGround(mdOf(islandDay()))) return;
    if (view.harvest || birthdaysShown(localDateAt(minuteNow().getTime()), scenePreview().event).length) return;
    snowHint = 'shown';
    writeJson(localKV(), DEVICE.snowHint, 1);
    later(() => (snowHint = 'gone'), FARM_HINT_MS);
  });

  /** しずえ's news, or null (then she stays away and the island is HUD-light): the harvest, a birthday, the farm's
   *  first-time line. Before my 受け取る！
   *  「収穫の時間ですよ！」, after it 「あとは うめさんの ばんですよ！」 until they collect theirs. */
  const news = $derived.by((): string | null => {
    const h = view?.harvest;
    if (!view) return null;
    // one of our birthdays (world/birthday.ts): 「うめさん、おたんじょうび おめでとう！」 (the harvest still comes first)
    const born = h ? [] : birthdaysShown(localDateAt(minuteNow().getTime()), scenePreview().event);
    if (born.length) return hostLine('birthday', { name: view.people[born[0]].villagerName });
    if (!h) return farmHint === 'shown' && canPlant ? hostLine('farm_hint') : snowHint === 'shown' ? hostLine('snow_hint') : null;
    return h.confirmedBy.includes(view.me) ? hostLine('harvest_waiting', { name: view.people[view.partner].villagerName }) : hostLine('harvest_ready');
  });

  /** Whose villager name (the guest's too). */
  const nameOf = (w: Who) => (view ? villagerNameOf(view, w) : '');

  // A tap on another's villager (IslandScene: in place, sent over the relay): the banner, and (the partner) both hop (R4).
  function sendHighFive(who: Who) {
    if (!view) return;
    toasts.show(t('island.highfiveSent', { name: nameOf(who) }), 1800, { person: who, reaction: 'encouraging' });
    if (who === (view.viewer === 'G' ? 'A' : view.partner)) emit('highfive-sent');
  }

  // A failed save (the store's toast, by its code, not its wording) → my villager looks sheepish (R17).
  $effect(() => {
    if (toasts.current?.code === 'save-failed') emit('sync-error');
  });

  // My partner's high-five reached this phone (IslandScene: the relay's, live or held while I was away; once each):
  // the banner with their villager, but not over the harvest: it waits until that closes, and not over another
  // banner: one at a time.
  let gotFive = $state<Who | null>(null);
  $effect(() => {
    const v = week.view, from = gotFive;
    if (!from || !v || ui.overlay || toasts.current) return;
    gotFive = null;
    later(() => toasts.show(t('island.highfiveGot', { name: nameOf(from) }), 3200, { person: from, reaction: 'love' }), 700);
  });
  // The guest's villager came ashore on my island (its app opened): a banner, NH's 「○○が あそびに きたよ！」
  function guestArrived(name: string) {
    if (!ui.overlay) toasts.show(t('guest.arrived', { name }), 2800, { person: 'G', reaction: 'joy' });
  }

  // Someone here on a newer app than mine (ui-state/peerVer.ts: what they do may show wrong here): a banner, once a
  // session; the deploy is taken at the next safe moment (ui-state/update.svelte.ts). The live app's relay only (the demo's has none).
  let toldNewer = false;
  $effect(() => {
    if (week.demo || !LIVE_URL) return;
    return liveRelay().onStatus((st) => {
      const w = toldNewer ? null : newerPeer(pageVer(), st.peers);
      if (!w || ui.overlay || toasts.current) return;
      toldNewer = true;
      toasts.show(t('island.partnerNewer', { name: nameOf(w) }), 4000, { person: w, reaction: 'encouraging' });
    });
  });
</script>

{#if view && me}
  <main class="island" class:covered={ui.overlay} style:--news-lift={news && newsH ? `calc(${newsH}px + var(--gap) + 4px)` : null}>
    <h1 class="sr-only">{t('app.name')}</h1>
    <!-- DOM order = focus / VoiceOver order = the visual order: the heading, today's ベル, the health button beside it, the scene (trees,
         villagers), then しずえ's box at the bottom. All are absolutely placed, so the order costs no layout; the stacking
         comes from the --z-* scale (tokens.css). -->
    <Hud today={view.wallet.today} balance={view.wallet.balance} bind:panelOpen bind:settingsOpen {later} />
    <!-- (covered till the scene is in: the coins fly from its fruit) -->
    <HudCoins {view} covered={sheetOpen || ui.overlay || !IslandScene} {later} />
    <div class="top">
      {#if IslandScene}<IslandScene {view} onhighfive={sendHighFive} onhighfivegot={(who) => (gotFive = who)} onguest={guestArrived} paused={sheetOpen} />{/if}
    </div>
    <!-- しずえ's box, when she has news, floats over the sea at the bottom, so nothing in the scene moves when she speaks. -->
    {#if news}<div class="news" bind:clientHeight={newsH}><Bubble text={news} host={false} /></div>{/if}
  </main>
{/if}

<style>
  /* The island is centred in the visible ocean, from the horizon down to the bottom of the screen (above the home
     indicator), never under the HUD: IslandScene centres it between the horizon and --island-bottom, and keeps
     the horizon under --hud-bottom (the HUD row's lip, tokens.css). */
  .island {
    --hud-bottom: calc(var(--hud-top) + var(--hit) + var(--lip-h));
    --island-bottom: var(--safe-bottom);
    --scene-h: var(--vh-fill);
    position: relative; max-width: var(--col); margin: 0 auto; height: var(--vh-fill); overflow: hidden;
  }
  .top { position: absolute; inset: 0; overflow: hidden; }
  /* Under the harvest only the island shows through the tint: no HUD, no dialogue. */
  .covered :global(.ribbon-wrap), .covered .news { visibility: hidden; }
  /* しずえ's box: over the sea at the bottom, the column's width, above the home indicator */
  .news {
    position: absolute; z-index: var(--z-dock); left: calc(var(--side) + var(--safe-left)); right: calc(var(--side) + var(--safe-right));
    bottom: calc(var(--pad-bottom) + var(--gap));
  }
  .news :global(.bubble) { margin-bottom: 0; }
</style>
