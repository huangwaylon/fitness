<script lang="ts">
  // The friends' viewer (https://umeway.github.io/#<token>, docs/sharing.md "The viewer"): the share the link's token
  // names, read live from the relay once the page is visible (shareRead.ts: a preview or a prerender that never shows
  // isn't a visit; the token never stored), drawn by its kind: `trips`, the app's trips pages (trips/TripsShare: the
  // list, each trip's guide from the bundle with the snapshot's 持ち物 and notes); `trails`, トレイル's list and 地図 tabs
  // and a trail's page. Its states, one paper card each: expired (with the date), unusable (no token, another kind's,
  // a turned-off link and an unknown one alike: no oracle), busy, offline (もう一度). 日本語 / English (LangSwitch).
  import { onMount } from 'svelte';
  import './i18n/link.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { sharedTripsOf, tokenFromHash, type SharedTrips } from '#lib/contract/share.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { pick } from '#lib/components/travel/text.ts';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import TabBar from '#lib/components/ui/TabBar.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import LangSwitch, { startLang } from './LangSwitch.svelte';
  import { shareRead } from './shareRead.ts';
  import { trailsShare, type Share, type ViewTrail } from './share.ts';
  import { untilDate } from '#lib/components/share/until.ts';
  import { P } from './strings.ts';
  import TripsShare from './trips/TripsShare.svelte';
  import List from './List.svelte';
  import TrailPage from './TrailPage.svelte';

  type View =
    | { k: 'loading' }
    | { k: 'trips'; data: SharedTrips; exp: string }
    | { k: 'trails'; share: Share }
    | { k: 'gone'; why: 'off' | 'expired'; exp?: string }
    | { k: 'busy' }
    | { k: 'offline' };
  let view = $state.raw<View>({ k: 'loading' });
  let busy = $state(false);
  const now = $derived(minuteNow().getTime());
  const L = $derived(i18n.locale);

  let token: string | null = null;
  async function read() {
    if (!token) return void (view = { k: 'gone', why: 'off' });
    busy = true;
    const r = await shareRead(token, ['trips', 'trails']);
    busy = false;
    if (r.ok && r.kind === 'trips') view = { k: 'trips', data: sharedTripsOf(r.data), exp: r.exp };
    else if (r.ok && r.kind === 'trails') view = { k: 'trails', share: trailsShare(token, r.data) };
    else if (r.ok) view = { k: 'gone', why: 'off' };
    else if (r.error === 'gone') view = { k: 'gone', why: r.why, ...(r.exp ? { exp: r.exp } : {}) };
    else view = { k: r.error };
  }

  function start() {
    token = tokenFromHash(location.hash);
    ((open = null), (tab = 'list'), (mapShown = false), (view = { k: 'loading' }));
    void read();
  }
  onMount(() => {
    startLang();
    // (another link pasted over this one)
    addEventListener('hashchange', start);
    const off = () => removeEventListener('hashchange', start);
    // (once visible: Safari's prerender and a tab opened in the background read nothing until they are shown)
    if (document.visibilityState === 'visible') return (start(), off);
    const shown = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', shown);
      start();
    };
    document.addEventListener('visibilitychange', shown);
    return () => (off(), document.removeEventListener('visibilitychange', shown));
  });

  // a trails share: the list and 地図 tabs, a trail's page over them
  let tab = $state<'list' | 'map'>('list');
  let mapShown = $state(false);
  let open = $state.raw<ViewTrail | null>(null);
  const trails = $derived(view.k === 'trails' ? view.share.trails : []);
  /** The map's pins: the guide's trails and the registered hikes with a track (overview.ts pinsOf's rule). */
  const pinned = $derived(trails.filter((v) => !v.own || v.hasTrack).map((v) => v.trail));
  const bySlug = (slug: string) => trails.find((v) => v.trail.slug === slug) ?? null;
  /** トレイル's overview map (its own chunk, MapLibre a lazy one inside), without its bar. */
  const loadMap = () => import('#lib/components/hiking/TrailsMap.svelte');
  const pickTab = (id: 'list' | 'map') => ((tab = id), id === 'map' && (mapShown = true));
  const TABS = $derived([{ id: 'list' as const, label: pick(P.tabList, L), icon: 'list' as const }, { id: 'map' as const, label: pick(P.tabMap, L), icon: 'map' as const }]);
  const title = $derived(view.k === 'trips' ? `${t('travel.title')} · ${t('link.title')}` : view.k === 'trails' ? (open ? `${pick(open.trail.name, L)} · ${pick(S.title, L)}` : pick(S.title, L)) : t('link.title'));
</script>

<svelte:head><title>{title}</title></svelte:head>

{#if view.k === 'trips'}
  <main class="app sheet-copy" data-pub="trips"><TripsShare data={view.data} exp={view.exp} {now} /></main>
{:else if view.k === 'trails'}
  {@const v = view}
  <main class="app" data-pub="trails">
    <!-- (the switch on its own row, as on the messages': beside the title it pushed it off centre, 20–29 px at 375–393) -->
    <div class="top">
      <NavBar pad title={pick(S.title, L)} />
      <div class="lang ok"><LangSwitch /></div>
    </div>
    <div class="pane" id="pub-panel">
      <div class="tab" hidden={tab !== 'list'}><List share={v.share} onopen={(x) => (open = x)} /></div>
      {#if mapShown}
        {#await loadMap() then M}
          <div class="tab" hidden={tab !== 'map'}><M.default trails={pinned} bar={false} onopen={(x) => (open = bySlug(x.slug))} /></div>
        {/await}
      {/if}
    </div>
    <TabBar items={TABS} value={tab} label={pick(P.tabs, L)} attr="pub-tab" panel="pub-panel" onpick={pickTab} />
    {#if open}
      {#key open.key}<TrailPage v={open} share={v.share} onback={() => (open = null)} />{/key}
    {/if}
  </main>
{:else}
  <main class="app msg sheet-copy" data-pub={view.k}>
    <div class="lang"><LangSwitch /></div>
    <div class="state">
      {#if view.k === 'loading'}
        <p class="soft" aria-busy="true"><Phrases text={t('link.loading')} /></p>
      {:else if view.k === 'gone'}
        <div class="card pad gone" data-pub-gone={view.why}>
          <span class="ic" aria-hidden="true"><Icon name="lock" size={28} /></span>
          <h1>{t(view.why === 'expired' ? 'link.expired' : 'link.off')}</h1>
          {#if view.why === 'expired' && view.exp}<p>{t('link.expiredOn', { date: untilDate(view.exp, L) })}</p>{/if}
          <p class="soft"><Phrases text={t('link.offSub')} /></p>
        </div>
      {:else}
        <div class="card pad gone" data-pub-gone={view.k}>
          <LoadError text={t(view.k === 'busy' ? 'link.busy' : 'link.offline')} {busy} onretry={read} data-pub-retry />
        </div>
      {/if}
    </div>
  </main>
{/if}

<style>
  :global(html), :global(body) { margin: 0; background: var(--bg); }
  .app { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--surface); }
  .app[data-pub='trips'] { position: static; min-height: var(--vh-page); display: block; }
  .top { flex: none; background: var(--surface); }
  .pane { position: relative; flex: 1; min-height: 0; }
  .tab { position: absolute; inset: 0; }
  .tab[hidden] { display: none; }
  .msg { background: var(--bg); }
  .lang { display: flex; justify-content: flex-end; padding: calc(var(--ui-top) + 8px) calc(12px + var(--safe-right)) 0 12px; }
  .lang.ok { padding-top: 0; padding-bottom: 6px; }
  .state { flex: 1; display: grid; place-items: center; padding: 16px calc(16px + var(--safe-right)) calc(var(--safe-bottom) + 48px) calc(16px + var(--safe-left)); }
  .gone { width: min(360px, 100%); display: grid; justify-items: center; gap: 8px; text-align: center; padding: 22px 18px; }
  .gone h1 { margin: 0; font-size: var(--fs-talk); }
  .gone p { margin: 0; }
  .gone :global(.load-error) { width: 100%; }
  .ic { color: var(--text-soft); }
  .soft { color: var(--text-soft); font-size: var(--fs-s); margin: 0; }
</style>
