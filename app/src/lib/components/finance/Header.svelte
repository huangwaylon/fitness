<script lang="ts">
  // The sticky band: the all-time balance from the viewer's side (or 精算ずみ), its aria-label the whole sentence; ＋
  // (支出を追加, in reach however far the list scrolls: the big button stays the list's first thing), ↻, ⚙, and in the
  // island its ✕, hidden while a sheet is up.
  import Phrases from '../ui/Phrases.svelte';
  import type { Balance } from '#lib/finance/balance.ts';
  import type { Snippet } from 'svelte';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinIcon from './FinIcon.svelte';
  import { formatYen } from '#lib/finance/money.ts';
  import type { Names } from './view.ts';

  interface Props {
    balance: Balance;
    names: Names;
    me: PersonId;
    busy: boolean;
    onrefresh: () => void;
    /** ＋: 支出を追加 (MoneyView's openAdd: the keyboard primed in the tap, as the big button's). */
    onadd: () => void;
    onsettings: () => void;
    /** The island's ✕ (MoneySheet's own icon button; the /money app has none). */
    close?: Snippet | null;
    /** A sheet of the page is up (its own ✕ closes it): the island's ✕ hidden and inert, its place kept. */
    covered?: boolean;
  }
  let { balance, names, me, busy, onrefresh, onadd, onsettings, close = null, covered = false }: Props = $props();

  const yen = new Intl.NumberFormat('ja', { style: 'currency', currency: 'JPY', minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const owe = $derived(balance.debtor === me);
  const vars = $derived(balance.debtor && balance.creditor ? { name: names[owe ? balance.creditor : balance.debtor], amount: formatYen(balance.amt) } : null);
  const parts = $derived(balance.amt ? yen.formatToParts(balance.amt) : []);
</script>

<header class="app__header" data-fin-balance={balance.net}>
  <div class="balance">
    {#if !vars}
      <h1 class="balance__settled" data-fin-say={t('fin.settled')}><span class="balance__dot" aria-hidden="true"></span>{t('fin.settled')}</h1>
    {:else}
      {@const say = owe ? t('fin.youOweAmount', vars) : t('fin.owesYouAmount', vars)}
      <h1 class="balance__amount tnum" aria-label={say} data-fin-say={say}>
        {#each parts as p, i (i)}{#if p.type === 'currency'}<span class="balance__symbol">¥</span>{:else}{p.value}{/if}{/each}
      </h1>
      <p class="balance__direction" aria-hidden="true"><Phrases text={owe ? t('fin.youOwe', vars) : t('fin.owesYou', vars)} /></p>
    {/if}
  </div>
  <div class="header-actions">
    <button type="button" class="fbtn fbtn--icon" aria-label={t('fin.addExpense')} aria-haspopup="dialog" data-fin-add-bar data-sfx="open" onclick={onadd}><FinIcon name="plus" /></button>
    <button type="button" class="fbtn fbtn--icon" disabled={busy} aria-label={t('fin.refresh')} data-fin-refresh data-sfx="tick" onclick={onrefresh}>
      {#if busy}<span class="spin" aria-hidden="true"></span>{:else}<FinIcon name="refresh" />{/if}
    </button>
    <button type="button" class="fbtn fbtn--icon" aria-label={t('fin.settings')} aria-haspopup="dialog" data-fin-settings data-sfx="open" onclick={onsettings}><FinIcon name="gear" /></button>
    {#if close}<span class="island-close" class:covered inert={covered}>{@render close()}</span>{/if}
  </div>
</header>

<style>
  .fbtn .spin { width: 1rem; height: 1rem; }
  .island-close { display: contents; }
  .island-close.covered { visibility: hidden; }
</style>
