<script lang="ts">
  // お金's own app (/money/, docs/finance.md "The /money app"): the home screen's お金, bare (no island, no app shell): a
  // title bar (お金, ＋), MoneyView over its own money (standalone.svelte.ts), and under 記録 「この端末を外す」. Before a
  // key: the pairing (a one-time code from the island's ホームに追加, or the key pasted); the guest's: メンバー専用.
  import Phrases from '../ui/Phrases.svelte';
  import { onMount } from 'svelte';
  import '#lib/i18n/money.ts';
  import NavBar from '../ui/NavBar.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import Sheet from '../ui/Sheet.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import MoneyView from './MoneyView.svelte';
  import { standaloneMoney as money } from './standalone.svelte.ts';
  import { registerMoneySw } from '#lib/ui-state/moneySw.ts';
  import { t } from '#lib/i18n/index.ts';

  let view: MoneyView | undefined = $state();
  let asking = $state(false);

  onMount(() => {
    void money.start();
    void registerMoneySw();
  });
</script>

<svelte:head><title>{t('fin.title')}</title></svelte:head>

{#snippet add()}<NavButton kind="tool" icon="plus" popup sfx="open" label={t('fin.add')} data-fin-add onclick={() => view?.add()} />{/snippet}
{#snippet extra()}
  <button type="button" class="prow" data-fin-unpair aria-haspopup="dialog" data-sfx="tick" onclick={() => (asking = true)}>
    <span class="prl">{t('fin.unpair')}</span>
  </button>
{/snippet}

<main class="money-app sheet-copy kit" data-money-app={money.state}>
  {#if money.state === 'ready'}
    <NavBar title={t('fin.title')} trailing={add} pad />
    <MoneyView bind:this={view} src={money} {extra} />
  {:else if money.state === 'guest'}
    <NavBar title={t('fin.title')} pad />
    <div class="center" data-fin-members>
      <p class="card pad msg"><b>{t('fin.members')}</b><span>{t('fin.membersSub')}</span></p>
    </div>
  {:else if money.state === 'pair'}
    <NavBar title={t('fin.title')} pad />
    <!-- (its own chunk: a paired phone never loads it; the worker precaches it, scripts/headers.ts) -->
    <Lazy load={() => import('./MoneyPair.svelte')}>{#snippet children(MoneyPair)}<MoneyPair />{/snippet}</Lazy>
  {/if}
</main>

<Sheet bind:open={asking} name="money.unpair" confirm={{ verb: t('fin.unpairVerb'), danger: true, focusNo: true, onyes: () => ((asking = false), void money.unpair()) }}>
  <p class="ask"><Phrases text={t('fin.unpairAsk')} /></p>
</Sheet>

<style>
  .money-app {
    min-height: var(--vh-page); height: var(--vh-page); display: flex; flex-direction: column; background: var(--surface);
    font: 400 var(--fs-body)/1.45 var(--font-body); font-variant-numeric: tabular-nums;
  }
  .money-app > :global(.navbar) { flex: none; }
  .money-app > :global(.mv) { padding: 0 var(--safe-right) 0 var(--safe-left); }
  .center { flex: 1; display: grid; place-items: center; padding: 0 calc(var(--side) + var(--safe-right)) var(--safe-bottom) calc(var(--side) + var(--safe-left)); }
  .msg { margin: 0; display: grid; gap: 6px; text-align: center; font: 700 var(--fs-body)/1.4 var(--font-ui); }
  .msg b { font-size: var(--fs-talk); }
  .msg span { color: var(--text-soft); font-size: var(--fs-s); }
  .ask { margin: 0; padding: 4px 0 8px; text-align: center; font: 700 var(--fs-talk)/1.4 var(--font-ui); }
</style>
