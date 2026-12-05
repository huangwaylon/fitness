<script lang="ts">
  // The Personal tab (DeskApp.svelte, its own chunk; docs/finance.md "The desktop"): the member's own bank lines decided
  // personal (All lines: every line with what it is), a month's personal spending by category beside the member's share
  // of the shared, a line's category changed in Edit, a line switched personal ↔ shared (one group each: personal.ts).
  // The member's alone: the record never sends another's lines (contract/finSlot.ts FIN_AUDIENCE).
  import type { FinBank } from '#lib/contract/finBank.ts';
  import { bankMeaning } from '#lib/contract/finBank.ts';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { Batch } from './batches.ts';
  import { personalMonths, toPersonal, toShared, withCat } from './personal.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { newEntryId } from '../source.ts';
  import { idFor } from './batchKind.ts';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    bank: ReadonlyMap<string, FinBank>;
    ledger: Ledger;
    me: PersonId;
    send: (b: Batch) => Promise<{ ok: boolean; error?: string }>;
    onshow: (e: FinEntry) => void;
  }
  let { bank, ledger, me, send, onshow }: Props = $props();

  let all = $state(false);
  let editMode = $state(false);
  const lines = $derived([...bank.values()].filter((b) => b.gone === undefined && (all || b.v === 'p')).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.id < b.id ? -1 : 1)));
  const months = $derived(personalMonths(bank.values(), ledger.entries, me));
  let month = $state<string | null>(null);
  const shownMonth = $derived(months.find((m) => m.month === month) ?? months[0] ?? null);
  const WORD = { shared: 'Shared', refund: 'Shared (refund)', settle: 'Settlement', personal: 'Personal', notspend: 'Not spending', pending: 'Pending' } as const;

  let top = $state(0);
  let height = $state(600);
  const { first, last } = $derived(rowWindow(top, height, lines.length, ROW_H));
  const shown = $derived(lines.slice(first, last));

  async function go(label: string, ops: Batch['ops']): Promise<void> {
    await send({ id: idFor('personal'), label, ops });
  }
  const makeShared = (b: FinBank) => go('Made shared', toShared(b, me, ledger.config, newEntryId()));
  const makePersonal = (b: FinBank, e: FinEntry) => go('Made personal', toPersonal(b, e, Date.now()));
  const setCat = (b: FinBank, cat: string) => (cat.trim() === (b.cat ?? '') ? undefined : go('Category', withCat(b, cat)));
</script>

<div class="personal" data-desk-personal>
  <div class="bar">
    <label class="row"><input type="checkbox" bind:checked={all} data-personal-all /> All lines</label>
    <span class="soft">{lines.length} {lines.length === 1 ? 'line' : 'lines'}</span>
    <button type="button" aria-pressed={editMode} onclick={() => (editMode = !editMode)} data-personal-edit><Icon name="edit" size={14} stroke={2} />{editMode ? 'Done editing' : 'Edit'}</button>
  </div>
  <div class="split">
    <div class="grid" role="grid" aria-label="Bank lines" aria-rowcount={lines.length} style:--row-h="{ROW_H}px" bind:clientHeight={height} onscroll={(e) => (top = e.currentTarget.scrollTop)} data-personal-grid data-rows={lines.length}>
      <div class="tr head" role="row">
        <span class="th" role="columnheader">Date</span><span class="th" role="columnheader">Memo</span><span class="th num" role="columnheader">Amount</span>
        <span class="th" role="columnheader">Category</span>{#if all}<span class="th" role="columnheader">What it is</span>{/if}<span class="th" role="columnheader"></span>
      </div>
      <div class="space" style:height="{lines.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
        {#each shown as b (b.id)}
          {@const e = b.x ? ledger.all.get(b.x) : undefined}
          {@const what = bankMeaning(b, e)}
          <div class="tr" role="row" data-personal-line={b.id} data-what={what}>
            <span class="td" role="gridcell">{b.d}</span>
            <span class="td" role="gridcell" title={b.memo}>{b.memo || '(no memo)'}</span>
            <span class="td num" role="gridcell">{b.yen > 0 ? `+${yen(b.yen)}` : yen(b.yen)}</span>
            <span class="td" role="gridcell">
              {#if b.v === 'p' && editMode}
                <input class="catin" list="personal-cats" value={b.cat ?? ''} aria-label="Category" onchange={(ev) => void setCat(b, ev.currentTarget.value)} data-personal-cat />
              {:else}<span class:soft={!(b.cat ?? e?.cat)}>{b.v === 'p' ? b.cat || 'Uncategorized' : (e?.cat ?? '')}</span>{/if}
            </span>
            {#if all}<span class="td" role="gridcell" data-personal-what>{WORD[what]}</span>{/if}
            <span class="td acts" role="gridcell">
              {#if b.v === 'p'}<button type="button" class="mini" onclick={() => void makeShared(b)} data-personal-share>Make shared</button>
              {:else if e && e.k === 'x' && e.del === undefined}
                <button type="button" class="mini" onclick={() => void makePersonal(b, e)} data-personal-mine>Make personal</button>
                <button type="button" class="mini" onclick={() => onshow(e)}>Show</button>
              {/if}
            </span>
          </div>
        {/each}
      </div>
      {#if !lines.length}<p class="empty">{all ? 'No bank lines yet: import a statement' : 'No personal lines'}</p>{/if}
    </div>
    <aside class="totals" data-personal-totals>
      {#if shownMonth}
        <label>Month <select value={shownMonth.month} onchange={(e) => (month = e.currentTarget.value)} data-personal-month>{#each months as m (m.month)}<option value={m.month}>{m.month}</option>{/each}</select></label>
        <dl>
          <dt>Personal</dt><dd data-personal-total={shownMonth.personal}>{yen(shownMonth.personal)}</dd>
          <dt>My share of shared</dt><dd data-personal-shared={shownMonth.shared}>{yen(shownMonth.shared)}</dd>
          <dt>Together</dt><dd>{yen(shownMonth.personal + shownMonth.shared)}</dd>
        </dl>
        <h3>Personal by category</h3>
        <ul>{#each shownMonth.byCat as [c, v] (c)}<li data-personal-bycat={c}><span>{c || 'Uncategorized'}</span><span>{yen(v)}</span></li>{/each}</ul>
      {:else}<p class="soft">Nothing yet.</p>{/if}
    </aside>
  </div>
  <datalist id="personal-cats">{#each ledger.config.cats as c (c)}<option value={c}></option>{/each}</datalist>
</div>

<style>
  .personal { flex: 1; min-height: 0; display: flex; flex-direction: column; font-size: 13px; }
  .bar { display: flex; align-items: center; gap: 6px 14px; padding: 6px 16px; border-bottom: 1px solid var(--line); color: var(--ink-2); }
  .row { display: inline-flex; align-items: center; gap: 6px; }
  .soft { color: var(--ink-2); }
  .split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 280px; }
  .grid { --cols: 96px minmax(200px, 2fr) 96px minmax(120px, 1fr) minmax(100px, 0.8fr) 190px; overflow: auto; min-height: 0; }
  .grid:not(:has([data-personal-what])) { --cols: 96px minmax(200px, 2fr) 96px minmax(120px, 1fr) 190px; }
  .tr { display: grid; grid-template-columns: var(--cols); height: var(--row-h); box-sizing: border-box; min-width: min-content; }
  .head { position: sticky; top: 0; z-index: 1; background: var(--bg); }
  .space { box-sizing: border-box; }
  .th, .td { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 0 6px; display: flex; align-items: center; gap: 4px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .th { font-weight: 600; color: var(--ink-2); }
  .num { justify-content: flex-end; }
  .catin { width: 100%; height: 24px; }
  .mini { height: 22px; padding: 0 6px; font-size: 13px; }
  .empty { margin: 32px auto; text-align: center; color: var(--ink-3); }
  .totals { border-left: 1px solid var(--line); padding: 12px 16px; display: grid; align-content: start; gap: 10px; background: var(--bg); }
  .totals dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; margin: 0; }
  .totals dt { color: var(--ink-2); }
  .totals dd { margin: 0; font-weight: 600; text-align: right; }
  .totals h3 { margin: 4px 0 0; font-size: 13px; font-weight: 600; }
  .totals ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .totals li { display: flex; justify-content: space-between; gap: 8px; }
</style>
