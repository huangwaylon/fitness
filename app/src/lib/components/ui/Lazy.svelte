<script lang="ts" generics="C">
  // A part of a sheet in its own chunk, the one way to await a dynamic import in markup: the import goes through reload.ts
  // `lazy`, so a chunk a deploy removed reloads the page into the newer build; one that still fails (offline, or the
  // running build is the deployed one) says so in its place with もう一度 instead of leaving the slot blank. もう一度
  // asks for it again; failing again online, it reloads the page (reload.ts reloadOnRepeat `module`:
  // WebKit keeps a failed module import for the page's life). Nothing while it loads. Use: <Lazy load={() => import('./X.svelte')}>{#snippet children(X)}<X />{/snippet}</Lazy>
  // `floating`: a whole sheet's (the HUD's): its failure is lazySheet's, the island's toast with もう一度 (it goes by
  // itself), nothing left over the island.
  // `bar` (a level or a tab of a full sheet in its own chunk: a trip's guide, すごろく's tab): while it loads and once it
  // failed, the title bar it will have (the caller's NavBar: its title, ‹ and ✕), so the way back or out is there at
  // once. (A snippet: this, on お金's first load, imports no NavBar.)
  import type { Snippet } from 'svelte';
  import { lazy, reloadOnRepeat } from '#lib/ui-state/reload.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import LoadError from './LoadError.svelte';

  let { load, children, floating = false, bar }: { load: () => Promise<{ default: C }>; children: Snippet<[C]>; floating?: boolean; bar?: Snippet } = $props();
  const get = lazy(() => load());
  /** もう一度's taps: each asks again (lazy forgets a failed load). */
  let tries = $state(0);
  /** The loaded component, or `failed` (its LoadError shown); null while it loads. State set from the promise, not an
   *  `{#await}`: Svelte's await block keeps the batch it started in, and one mounted with a page (a route's body) kept
   *  the navigation's, whose old values held the page before it (the island and its WebGL context, in the museum). */
  let got = $state.raw<{ C: C } | 'failed' | null>(null);
  $effect(() => {
    const n = tries;
    let live = true;
    got = null;
    get().then(
      (m) => live && (got = { C: m.default }),
      async () => {
        if (await reloadOnRepeat(n, { module: true })) return;
        if (floating) toasts.show(t(navigator.onLine ? 'common.loadFailed' : 'panel.sheetOffline'), 6000, { action: { label: t('state.retry'), run: () => tries++ } });
        if (live) got = 'failed';
      }
    );
    return () => (live = false);
  });
</script>

{#if got === 'failed'}
  {#if !floating}
    {@render bar?.()}
    <div class="failed" class:barred={!!bar}><LoadError text={t('common.loadFailed')} onretry={() => tries++} data-lazy-failed /></div>
  {/if}
{:else if got}
  {@render children(got.C)}
{:else if bar}
  <div data-lazy-loading>{@render bar()}</div>
{/if}

<style>
  .failed { margin: 16px 0; }
  .failed.barred { margin: 16px var(--side); }
</style>
