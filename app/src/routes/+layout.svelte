<script lang="ts">
  import { asset } from '$app/paths';
  import { isBare, isMoney, routeOf } from '#lib/ui-state/paths.ts';
  // Fredoka (numbers): the latin woff2 only (no hebrew / latin-ext subsets, no .woff fallbacks).
  import '#lib/styles/fredoka.css';
  // Zen Maru Gothic: kana, 常用 and the app's other kanji, a file each a weight (scripts/font-subsets.ts).
  import '#lib/styles/fonts.css';
  import '#lib/styles/tokens.css';
  import '#lib/styles/theme.css';
  import { onMount, type Snippet } from 'svelte';
  import { page } from '$app/state';
  import Sprites from '#lib/components/ui/Sprites.svelte';
  import ToastHost from '#lib/components/ui/ToastHost.svelte';
  import { shot } from '#lib/components/rooms/shot.svelte.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import { startViewport } from '#lib/ui-state/viewport.ts';
  import { startModality } from '#lib/components/ui/modality.ts';
  import { t } from '#lib/i18n/index.ts';

  let { children }: { children: Snippet } = $props();

  const route = $derived(routeOf(page.url.pathname));
  /** The LINE menu's ジム (routes/gym) or お金's app (routes/money): bare, a phone without the app's key (no sync, no
   *  room, no sound, no log, no service worker), so the app's shell (./AppShell.svelte: the week, the world, the sound,
   *  the log, the harvest) is never loaded for it: a stranger's first load is the page's own chunks. index.html
   *  modulepreloads the shell (scripts/headers.ts), so the island's import of it is no wave of its own. */
  const bare = $derived(isBare(route));
  /** お金's own app (routes/money): its own name and icon for Add to Home Screen (its manifest: money/index.html's). */
  const money = $derived(isMoney(route));
  let Shell = $state<typeof import('./AppShell.svelte').default | null>(null);
  let asked = false;
  $effect(() => {
    if (bare || asked) return;
    asked = true;
    // a chunk not fetched: a stale build, reloaded once (ui-state/reload.ts, imported only then: it holds the log)
    void import('./AppShell.svelte').then((m) => (Shell = m.default), (e: unknown) => import('#lib/ui-state/reload.ts').then((r) => {
      if (r.isChunkError(e)) void r.reloadUnlessLeaving();
    }));
  });

  // (no scene theme here: the page is the paper, its theme-color the head's, never the island's sky)
  onMount(() => {
    if (!isBare(routeOf(location.pathname))) return;
    const stops = [startViewport(), startModality()];
    return () => stops.forEach((f) => f());
  });
</script>

<svelte:head>
  <!-- (a bare page names itself: ジム, お金; お金's ground is finance/skeleton.ts FIN_GROUND, written out here and below:
       that module is the `fin` feature chunk's, never the root layout's) -->
  {#if !bare}<title>{t('app.name')}</title>{/if}
  <meta name="theme-color" content={money ? '#f7f5f2' : '#FFF9E3'} />
  <meta name="mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content={money ? 'お金' : 'しまの貯金箱'} />
  <link rel="apple-touch-icon" href={asset(money ? 'money/icon-180.png' : 'icons/apple-touch-icon-180.png')} />
</svelte:head>

{#if bare}
  {#if !money}<Sprites />{/if}
  <div class="page" data-page={route === '/gym' ? 'gym' : money ? 'money' : 'share'}>{@render children()}</div>
  <!-- Inside the open sheet when there is one (Sheet.svelte): outside a modal dialog it would be inert. -->
  {#if !ui.sheets.length && !shot.bare}<ToastHost />{/if}
{:else if Shell}
  <Shell {children} />
{/if}

<style>
  .page { min-height: var(--vh-page); background: var(--bg); }
  /* お金's ground under everything (its band's colour: what iOS's top-edge tint is made from, an overscroll's edge),
     never the island's paper; money/index.html's first frame has the same (finance/skeleton.ts) */
  :global(:is(html, body):has(.page[data-page='money'])), .page[data-page='money'] { background: #f7f5f2; }
</style>
