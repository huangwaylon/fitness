<script lang="ts">
  // The friends' trail viewer (docs/sharing.md "The viewer"): the share the link's `#<token>` names, read live from the
  // relay (share.ts openShare; the token never stored). No token: 「リンクを確認してください」; an ended share (off,
  // expired, unknown): 「この共有は終了しました」; busy or offline: a retry. Then トレイル's list and 地図 tabs (TabBar), a trail's page over them; 日本語 / English
  // (LangSwitch: the visitor's own, this session). The map's chunk (MapLibre) loads on the 地図 tab's first showing.
  import { onMount } from 'svelte';
  import { i18n } from '#lib/i18n/index.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { pick } from '#lib/components/travel/text.ts';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import TabBar from '#lib/components/ui/TabBar.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';
  import LangSwitch, { startLang } from '#lib/components/share/LangSwitch.svelte';
  import { openShare, type Share, type ViewTrail } from './share.ts';
  import { P } from './strings.ts';
  import List from './List.svelte';
  import TrailPage from './TrailPage.svelte';

  type View = { k: 'loading' } | { k: 'bad' } | { k: 'gone' } | { k: 'busy' } | { k: 'offline' } | { k: 'ok'; share: Share };
  let view = $state.raw<View>({ k: 'loading' });
  let busy = $state(false);
  let tab = $state<'list' | 'map'>('list');
  let mapShown = $state(false);
  let open = $state.raw<ViewTrail | null>(null);
  const L = $derived(i18n.locale);

  async function read() {
    busy = true;
    const r = await openShare(location.hash);
    busy = false;
    view = typeof r === 'string' ? { k: r } : { k: 'ok', share: r };
  }
  onMount(() => {
    startLang();
    void read();
    // (another link pasted over this one)
    const again = () => ((open = null), (tab = 'list'), (view = { k: 'loading' }), void read());
    addEventListener('hashchange', again);
    return () => removeEventListener('hashchange', again);
  });

  const trails = $derived(view.k === 'ok' ? view.share.trails : []);
  /** The map's pins: the guide's trails and the registered hikes with a track (overview.ts pinsOf's rule). */
  const pinned = $derived(trails.filter((v) => !v.own || v.hasTrack).map((v) => v.trail));
  const bySlug = (slug: string) => trails.find((v) => v.trail.slug === slug) ?? null;
  /** トレイル's overview map (its own chunk, MapLibre a lazy one inside), without its bar. */
  const loadMap = () => import('#lib/components/hiking/TrailsMap.svelte');
  const pickTab = (id: 'list' | 'map') => ((tab = id), id === 'map' && (mapShown = true));
  const TABS = $derived([{ id: 'list' as const, label: pick(P.tabList, L), icon: 'list' as const }, { id: 'map' as const, label: pick(P.tabMap, L), icon: 'map' as const }]);
</script>

<svelte:head><title>{open ? `${pick(open.trail.name, L)} · ${pick(S.title, L)}` : pick(S.title, L)}</title></svelte:head>

{#if view.k === 'ok'}
  {@const v = view}
  <main class="app" data-pub="ok">
    <!-- (the switch on its own row, as on the messages': beside the title it pushed it off centre, 20–29 px at 375–393) -->
    <div class="top">
      <NavBar pad title={pick(S.title, L)} />
      <div class="lang ok"><LangSwitch /></div>
    </div>
    <div class="pane" id="pub-panel">
      <div class="tab" hidden={tab !== 'list'}><List share={v.share} onopen={(t) => (open = t)} /></div>
      {#if mapShown}
        {#await loadMap() then M}
          <div class="tab" hidden={tab !== 'map'}><M.default trails={pinned} bar={false} onopen={(t) => (open = bySlug(t.slug))} /></div>
        {/await}
      {/if}
    </div>
    <TabBar items={TABS} value={tab} label={pick(P.tabs, L)} attr="pub-tab" panel="pub-panel" onpick={pickTab} />
    {#if open}
      {#key open.key}<TrailPage v={open} share={v.share} onback={() => (open = null)} />{/key}
    {/if}
  </main>
{:else}
  <main class="app msg" data-pub={view.k}>
    <div class="lang"><LangSwitch /></div>
    <div class="state">
      {#if view.k === 'loading'}
        <p class="soft" aria-busy="true">{pick(P.loading, L)}</p>
      {:else if view.k === 'bad' || view.k === 'gone'}
        <div class="card pad gone" data-pub-check={view.k}>
          <span class="ic" aria-hidden="true"><Icon name="lock" size={28} /></span>
          <h1>{pick(view.k === 'gone' ? P.gone : P.check, L)}</h1>
        </div>
      {:else}
        <div class="card pad gone"><LoadError text={pick(view.k === 'busy' ? P.busy : P.offline, L)} {busy} onretry={read} data-pub-retry /></div>
      {/if}
    </div>
  </main>
{/if}

<style>
  :global(html), :global(body) { margin: 0; background: var(--bg); }
  .app { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--surface); }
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
  .gone :global(.load-error) { width: 100%; }
  .ic { color: var(--text-soft); }
  .soft { color: var(--text-soft); font-size: var(--fs-s); margin: 0; }
</style>
