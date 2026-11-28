<script lang="ts">
  // お金's own app (/money/, docs/finance.md "The /money app"): the home screen's お金, bare (no island, no app shell): the
  // old app's screen (MoneyView, no ✕) over its own money (standalone.svelte.ts); its 設定 holds ホームに追加 (a code
  // for another phone) and この端末を外す. Before a key: the pairing (a one-time code from 設定 → ホームに追加, or the
  // key pasted); the guest's: メンバー専用.
  import { onMount } from 'svelte';
  import '#lib/i18n/money.ts';
  import Lazy from '../ui/Lazy.svelte';
  import MoneyView from './MoneyView.svelte';
  import { standaloneMoney as money } from './standalone.svelte.ts';
  import { registerMoneySw } from '#lib/ui-state/moneySw.ts';
  import { t } from '#lib/i18n/index.ts';

  onMount(() => {
    void money.start();
    void registerMoneySw();
  });
</script>

<svelte:head><title>{t('fin.title')}</title></svelte:head>

<main class="money-app sheet-copy kit" data-money-app={money.state}>
  {#if money.state === 'ready'}
    <MoneyView src={money} onunpair={() => void money.unpair()} />
  {:else if money.state === 'guest'}
    <div class="center" data-fin-members>
      <p class="card pad msg"><b>{t('fin.members')}</b><span>{t('fin.membersSub')}</span></p>
    </div>
  {:else if money.state === 'pair'}
    <!-- (its own chunk: a paired phone never loads it; the worker precaches it, scripts/headers.ts) -->
    <Lazy load={() => import('./MoneyPair.svelte')}>{#snippet children(MoneyPair)}<MoneyPair />{/snippet}</Lazy>
  {/if}
</main>

<style>
  .money-app {
    --fin-top: var(--safe-top);
    min-height: var(--vh-page); height: var(--vh-page); display: flex; flex-direction: column; background: #f7f5f2; /* the old app's ground (fin.css --bg; the manifest's) */
    font: 400 var(--fs-body)/1.45 var(--font-body);
  }
  .money-app > :global(.mv) { padding: 0 var(--safe-right) 0 var(--safe-left); }
  .center { flex: 1; display: grid; place-items: center; padding: var(--safe-top) calc(var(--side) + var(--safe-right)) var(--safe-bottom) calc(var(--side) + var(--safe-left)); }
  .msg { margin: 0; display: grid; gap: 6px; text-align: center; font: 600 var(--fs-body)/1.5 var(--font-body); }
  .msg b { font-size: 1.125rem; font-weight: 600; }
  .msg span { color: var(--text-soft); font-size: var(--fs-s); }
</style>
