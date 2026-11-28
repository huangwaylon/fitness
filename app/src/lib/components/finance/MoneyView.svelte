<script lang="ts">
  // お金's one screen, the island's sheet's and the /money app's alike (docs/finance.md): the balance (all time, 精算),
  // the month switcher, and the month's 記録 · 定期 · グラフ (the bottom tab bar); ＋ (the caller's title bar: add()) and
  // a row open the entry form. `extra`: the caller's rows under 記録 (ホームに追加, この端末を外す).
  import Phrases from '../ui/Phrases.svelte';
  // (the entry form: its own chunk, fetched a moment after the mount, the first paint without it; the /money app's
  // worker precaches it, scripts/headers.ts)
  import { onMount, untrack, type Snippet } from 'svelte';
  import TabBar from '../ui/TabBar.svelte';
  import type { IconName } from '../ui/Icon.svelte';
  import BalanceCard from './BalanceCard.svelte';
  import MonthStrip from './MonthStrip.svelte';
  import EntryList from './EntryList.svelte';
  import RecurList from './RecurList.svelte';
  import CategoryChart from './CategoryChart.svelte';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { balanceOf, monthFigures, monthsPresent } from '#lib/finance/balance.ts';
  import { t } from '#lib/i18n/index.ts';
  import { newEntryId, removeEntry, restoreEntry, saveEntry, type MoneySource } from './source.ts';
  import { draftOf, draftOfRecurring, monthRange, newDraft, recurRows, settleDraft, type Draft, type RecurRow } from './view.ts';

  let { src, extra }: { src: MoneySource; extra?: Snippet } = $props();

  type Tab = 'log' | 'recur' | 'chart';
  let tab = $state<Tab>('log');
  const thisMonth = $derived(src.today.slice(0, 7));
  let month = $state(untrack(() => src.today.slice(0, 7)));
  let body: HTMLElement | undefined = $state();
  let form = $state<{ open: boolean; n: number; draft: Draft; id: string; editing: FinEntry | null }>({ open: false, n: 0, draft: untrack(() => newDraft(src.me, src.today)), id: '', editing: null });

  const ledger = $derived(src.ledger);
  const balance = $derived(balanceOf(ledger.entries));
  const range = $derived(monthRange(monthsPresent(ledger.entries), thisMonth));
  const figures = $derived(monthFigures(ledger.entries, month));
  const recur = $derived(recurRows(ledger.templates, ledger.all, month, ledger.config));
  const TABS = $derived<{ id: Tab; label: string; icon: IconName }[]>([
    { id: 'log', label: t('fin.tab.log'), icon: 'list' },
    { id: 'recur', label: t('fin.tab.recur'), icon: 'rotate' },
    { id: 'chart', label: t('fin.tab.chart'), icon: 'activity' }
  ]);

  /** The form's component, once its chunk is in. */
  let Form = $state<typeof import('./EntryForm.svelte').default | null>(null);
  const loadForm = () => import('./EntryForm.svelte').then((m) => (Form = m.default));
  onMount(() => {
    const t = setTimeout(() => void loadForm().catch(() => {}), 1200);
    return () => clearTimeout(t);
  });

  function edit(draft: Draft, id: string, editing: FinEntry | null) {
    void loadForm().then(() => (form = { open: true, n: form.n + 1, draft, id, editing }), () => {});
  }
  /** ＋: a new expense, dated today (or the month on screen's last day, a past month's). */
  export function add() {
    const day = month === thisMonth ? src.today : `${month}-01`;
    edit(newDraft(src.me, day), newEntryId(), null);
  }
  function pickTab(id: Tab) {
    tab = id;
    body?.scrollTo({ top: 0 });
  }
  const onrecord = (e: FinEntry) => void saveEntry(src, e);
  const onopen = (r: RecurRow) => r.draft && edit(draftOfRecurring(r.draft), r.draft.id, null);
</script>

<div class="mv">
  <div class="mv-body sheet-scroll" bind:this={body} data-money data-tab={tab}>
    <BalanceCard {balance} names={src.names} onsettle={() => edit(settleDraft(balance, src.me, src.today), newEntryId(), null)} />
    <MonthStrip {month} first={range.first} last={range.last} spend={figures.total} onpick={(m) => (month = m)} />
    {#if src.offline}<p class="off" role="status" data-fin-offline><Phrases text={t('fin.offline')} /></p>{/if}
    {#if tab === 'log'}
      <EntryList entries={ledger.entries} {month} me={src.me} names={src.names} pending={src.pending}
        onedit={(e) => edit(draftOf(e), e.id, e)} onrestore={(e) => void restoreEntry(src, e)} />
      {#if extra}<div class="extra">{@render extra()}</div>{/if}
    {:else if tab === 'recur'}
      <RecurList rows={recur} names={src.names} {onrecord} {onopen} />
    {:else}
      <CategoryChart byCat={figures.byCat} />
    {/if}
  </div>
  <TabBar items={TABS} value={tab} label={t('fin.tabs')} attr="fin-tab" onpick={pickTab} />
</div>

{#key form.n}
  {#if form.n && Form}
    <Form bind:open={form.open} draft={form.draft} id={form.id} editing={form.editing} config={ledger.config} names={src.names}
      onsave={(e) => void saveEntry(src, e)} onremove={(e) => removeEntry(src, e)} />
  {/if}
{/key}

<style>
  .mv { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .mv-body { display: flex; flex-direction: column; gap: 10px; padding: 0 var(--side) 24px; }
  .mv-body > :global(*) { flex: none; }
  .off { margin: 0; padding: 6px 12px; border-radius: var(--r-pill); background: var(--c-sunk); font: 700 var(--fs-s)/1.3 var(--font-ui); text-align: center; }
  .extra { display: grid; gap: 10px; margin-top: 14px; }
</style>
