<script lang="ts">
  // The Bank tab (DeskApp.svelte, its own chunk; docs/finance.md "The desktop"): the member's own statement, every line
  // kept with its status (shared with its entry's split, personal, not spending, pending), filtered by status (Not
  // shared, personal and not spending, by default; or the lines an import just left out), months and words; a month's
  // totals by status and category beside my share of the shared (its own month picker, named so). View only, as Entries
  // is: in Edit a line (its
  // Change to…) or the ticked lines are included as shared (80 : 20 · 100 : 0 · 50 : 50 or another split; a line a past
  // entry was deleted from may have it back), made personal, not spending or pending again: one group each (bankTab.ts),
  // on ⌘Z's stack. A line linked to a settlement or to the other's entry is only unlinked (bankTab.ts ownsEntry). The
  // owner's alone: the record never sends another's lines (contract/finSlot.ts FIN_AUDIENCE).
  import type { FinBank } from '#lib/contract/finBank.ts';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { Batch } from './batches.ts';
  import { bankMonths, bankRows, DONE, filterRows, linesSet, ownsEntry, pick as pickSet, STATUS_WORD as WORD, statusText, type BankRow, type BankSet, type StatusFilter } from './bankTab.ts';
  import { splitText, SPLIT_PRESETS } from './labels.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { newEntryId } from '../source.ts';
  import { idFor } from './batchKind.ts';
  import Icon from '../../ui/Icon.svelte';
  import type { FinRules } from '#lib/contract/finRules.ts';
  import { rulesToPending } from '#lib/finance/import/commit.ts';
  import { IMPORT_SPLIT } from '#lib/finance/import/types.ts';
  import CatPicker from './CatPicker.svelte';
  import { catOf, notACat } from './catPick.ts';

  interface Props {
    bank: ReadonlyMap<string, FinBank>;
    ledger: Ledger;
    me: PersonId;
    send: (b: Batch) => Promise<{ ok: boolean; error?: string }>;
    onshow: (e: FinEntry) => void;
    say: (t: string) => void;
    /** An import's lines left out (BankImport's "See them in Bank"): shown as "Not shared in this import" when `at` moves. */
    focus: { keys: readonly string[]; at: number } | null;
    /** This member's import rules (Apply rules to pending) and the members' names (the stage's transfers). */
    rules: FinRules | null;
    names: Record<PersonId, string>;
  }
  let { bank, ledger, me, send, onshow, say, focus, rules, names }: Props = $props();

  const STATUS: [StatusFilter, string][] = [['excluded', 'Not shared'], ['all', 'All lines'], ['shared', 'Shared'], ['personal', 'Personal'], ['notspend', 'Not spending'], ['pending', 'Pending']];
  let status = $state<StatusFilter>('excluded');
  let from = $state('');
  let to = $state('');
  let q = $state('');
  let runKeys = $state.raw<ReadonlySet<string>>(new Set());
  let seenFocus = 0;
  $effect(() => {
    if (!focus || focus.at === seenFocus) return;
    seenFocus = focus.at;
    runKeys = new Set(focus.keys);
    [status, from, to, q] = ['run', '', '', ''];
  });

  let editMode = $state(false);
  const rows = $derived(bankRows(bank.values(), ledger.all, me));
  const lines = $derived(filterRows(rows, { status, from, to, q, keys: runKeys }));
  const linesYen = $derived(lines.reduce((s, r) => s - r.b.yen, 0));
  const months = $derived(bankMonths(rows, ledger.entries, me));
  const monthList = $derived(months.map((m) => m.month));
  let month = $state<string | null>(null);
  const shownMonth = $derived(months.find((m) => m.month === month) ?? months[0] ?? null);

  let top = $state(0);
  let height = $state(600);
  const { first, last } = $derived(rowWindow(top, height, lines.length, ROW_H));
  const shown = $derived(lines.slice(first, last));

  // ---- the ticked lines (Edit) ----
  let ticked = $state.raw(new Set<string>());
  const tickedRows = $derived(lines.filter((r) => ticked.has(r.b.id)));
  const tick = (id: string, on: boolean): void => void (ticked = on ? new Set([...ticked, id]) : new Set([...ticked].filter((k) => k !== id)));
  const allTicked = $derived(lines.length > 0 && tickedRows.length === lines.length);
  let bulkPct = $state('');
  let bulkCat = $state('');
  let relink = $state(true);
  const canRelink = $derived(tickedRows.some((r) => r.past));
  function toggleEdit(): void {
    editMode = !editMode;
    ticked = new Set();
    custom = null;
  }

  let busy = $state(false);
  async function change(rs: readonly BankRow[], set: BankSet, label: string): Promise<void> {
    if (busy) return;
    const batches = linesSet(rs, set, me, Date.now(), newEntryId, () => idFor('bank'), label);
    if (!batches.length) return say('Nothing to change');
    busy = true;
    for (const b of batches) {
      const r = await send(b);
      if (!r.ok) {
        busy = false;
        return say(`Couldn’t change the lines (${r.error ?? ''})`);
      }
    }
    busy = false;
    ticked = new Set();
  }

  // ---- Apply rules to pending: the pending lines a rule decides, previewed, one group (lib/finance/import/commit.ts) ----
  let askRules = $state(false);
  const ruleCtx = $derived({ me, names, share: IMPORT_SPLIT, bank, all: ledger.all, templates: ledger.templates, config: ledger.config, rules });
  const rulePlan = $derived(editMode && rules ? rulesToPending(ruleCtx, Date.now(), newEntryId, 'preview') : null);
  const ruleN = $derived(rulePlan ? rulePlan.shared + rulePlan.personal + rulePlan.notSpend : 0);
  async function applyRules(): Promise<void> {
    askRules = false;
    const plan = rulesToPending(ruleCtx, Date.now(), newEntryId, idFor('bank'));
    if (!plan.batch || busy) return say('Nothing to change');
    busy = true;
    const r = await send(plan.batch);
    busy = false;
    say(r.ok ? `Rules applied to ${plan.shared + plan.personal + plan.notSpend} pending lines` : `Couldn’t apply the rules (${r.error ?? ''})`);
  }

  // ---- a line's Change to… (and another split, typed) ----
  let custom = $state<{ id: string; value: string } | null>(null);
  function pick(r: BankRow, v: string): void {
    const set = pickSet(r, v);
    if (set === 'custom') custom = { id: r.b.id, value: '' };
    else if (set) void change([r], set, DONE[set.k]);
  }
  function bulk(set: BankSet): void {
    void change(tickedRows, set, DONE[set.k]);
  }
  function customKeys(ev: KeyboardEvent, r: BankRow): void {
    if (ev.key === 'Escape') return void (custom = null);
    if (ev.key !== 'Enter' || !custom) return;
    const ps = percentBp(custom.value);
    if (ps === null) return say('A split is the payer’s %: 0 to 100');
    custom = null;
    void change([r], { k: 'shared', ps }, DONE.shared);
  }
  const setCat = (r: BankRow, cat: string) => (cat === r.cat ? undefined : change([r], { k: 'personal', cat }, 'Category'));
  /** The ticked made personal, with the bulk bar's category (Settings' only: catPick.ts). */
  function bulkPersonal(): void {
    const cat = catOf(bulkCat, ledger.config.cats);
    if (cat === null) return say(notACat(bulkCat.trim()));
    bulk({ k: 'personal', ...(cat ? { cat } : {}) });
  }

  const signed = (y: number): string => (y > 0 ? `+${yen(y)}` : yen(y));
  const empty = $derived(!rows.length ? 'No bank lines yet: import a statement' : status === 'excluded' ? 'No lines not shared' : 'No lines here');
  const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  /** A month as the totals' heading names it: "November 2026". */
  const monthName = (m: string): string => `${MONTH_LONG[Number(m.slice(5)) - 1] ?? m} ${m.slice(0, 4)}`;
  /** Why a line's change only unlinks it (its entry a settlement or the other's: never deleted from here). */
  const unlinkWhy = (r: BankRow): string | undefined => (r.e && !ownsEntry(r.e, me) ? `Its ${r.e.k === 's' ? 'settlement' : `${names[r.e.payer]}’s entry`} stays as it is: a change only unlinks this line` : undefined);
</script>

<div class="bank" data-desk-bank>
  <div class="bar">
    <label>Status <select bind:value={status} data-bank-status>
      {#each STATUS as [k, w] (k)}<option value={k}>{w}</option>{/each}
      {#if runKeys.size}<option value="run">Not shared in this import</option>{/if}
    </select></label>
    <label>From <select bind:value={from} data-bank-from><option value="">Earliest</option>{#each [...monthList].reverse() as m (m)}<option value={m}>{m}</option>{/each}</select></label>
    <label>To <select bind:value={to} data-bank-to><option value="">Latest</option>{#each monthList as m (m)}<option value={m}>{m}</option>{/each}</select></label>
    <input class="q" type="search" bind:value={q} placeholder="Search memos" aria-label="Search memos" data-bank-q />
    <span class="soft" data-bank-count={lines.length}>{lines.length} {lines.length === 1 ? 'line' : 'lines'} · {yen(linesYen)}</span>
    {#if ruleN}<button type="button" disabled={busy} onclick={() => (askRules = true)} data-bank-apply-rules={ruleN}>Apply rules to pending ({ruleN})</button>{/if}
    <button type="button" class="edit" aria-pressed={editMode} onclick={toggleEdit} data-bank-edit><Icon name="edit" size={14} stroke={2} />{editMode ? 'Done editing' : 'Edit'}</button>
  </div>
  {#if askRules && rulePlan && ruleN}
    <div class="bar" data-bank-rules-preview>
      <span>{rulePlan.shared} shared · {rulePlan.personal} personal · {rulePlan.notSpend} not spending{rulePlan.over ? ` · ${rulePlan.over} left for another time` : ''}: one change, ⌘Z undoes it</span>
      <button type="button" class="primary" onclick={() => void applyRules()} data-bank-rules-yes>Apply</button>
      <button type="button" onclick={() => (askRules = false)} data-bank-rules-no>Cancel</button>
    </div>
  {/if}
  {#if editMode && tickedRows.length}
    <div class="bulk" data-bank-bulk={tickedRows.length}>
      <strong>{tickedRows.length} ticked:</strong>
      <span class="grp" role="group" aria-label="Include as shared (payer : other)">Shared
        {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" disabled={busy} onclick={() => bulk({ k: 'shared', ps: bp, relink })} data-bank-bulk-preset={bp}>{splitText(bp)}</button>{/each}
        <input class="pct" inputmode="decimal" bind:value={bulkPct} placeholder="%" aria-label="Another split (the payer’s %)"
          onkeydown={(e) => { const ps = percentBp(bulkPct); if (e.key === 'Enter' && ps !== null) bulk({ k: 'shared', ps, relink }); }} data-bank-bulk-pct />
        {#if canRelink}<label class="row"><input type="checkbox" bind:checked={relink} data-bank-relink /> Relink deleted entries</label>{/if}</span>
      <span class="grp"><button type="button" class="mini" disabled={busy} onclick={bulkPersonal} data-bank-bulk-personal>Personal</button>
        <CatPicker class="catin" cats={ledger.config.cats} bind:value={bulkCat} label="Category for Personal" placeholder="Category…" data-bank-bulk-cat /></span>
      <button type="button" class="mini" disabled={busy} onclick={() => bulk({ k: 'notspend' })} data-bank-bulk-notspend>Not spending</button>
      <button type="button" class="mini" disabled={busy} onclick={() => bulk({ k: 'pending' })} data-bank-bulk-pending>Back to pending</button>
    </div>
  {/if}
  <div class="split">
    <div class="grid" class:editing={editMode} role="grid" aria-label="Bank lines" aria-rowcount={lines.length} style:--row-h="{ROW_H}px" bind:clientHeight={height} onscroll={(e) => (top = e.currentTarget.scrollTop)} data-bank-grid data-rows={lines.length}>
      <div class="tr head" role="row">
        {#if editMode}<span class="th" role="columnheader"><input type="checkbox" checked={allTicked} aria-label="Tick every line shown" onchange={(e) => (ticked = e.currentTarget.checked ? new Set(lines.map((r) => r.b.id)) : new Set())} data-bank-tick-all /></span>{/if}
        <span class="th" role="columnheader">Date</span><span class="th" role="columnheader">Memo</span><span class="th num" role="columnheader">Amount</span>
        <span class="th" role="columnheader">Status</span><span class="th" role="columnheader">Category</span><span class="th" role="columnheader"></span>
      </div>
      <div class="space" style:height="{lines.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
        {#each shown as r (r.b.id)}
          <div class="tr" class:on={ticked.has(r.b.id)} role="row" data-bank-line={r.b.id} data-status={r.status} data-what={r.what} data-unlinks={unlinkWhy(r) ? '' : null}>
            {#if editMode}<span class="td" role="gridcell"><input type="checkbox" checked={ticked.has(r.b.id)} aria-label="Tick {r.b.d} {r.label}" onchange={(e) => tick(r.b.id, e.currentTarget.checked)} data-bank-tick /></span>{/if}
            <span class="td" role="gridcell">{r.b.d}</span>
            <span class="td" role="gridcell" title={r.b.memo} data-bank-memo>{r.label || '(no memo)'}</span>
            <span class="td num" role="gridcell">{signed(r.b.yen)}</span>
            <span class="td" role="gridcell" title={r.b.note} data-bank-what>{statusText(r)}{#if r.b.note}<span class="soft" data-bank-note> · {r.b.note}</span>{/if}</span>
            <span class="td" role="gridcell">
              {#if r.status === 'personal' && editMode}
                <CatPicker class="catin" cats={ledger.config.cats} value={r.cat} keep={r.cat} label="Category" onpick={(cat) => void setCat(r, cat)} data-bank-cat />
              {:else}<span class:soft={!r.cat}>{r.cat || (r.status === 'personal' ? 'Uncategorized' : '')}</span>{/if}
            </span>
            <span class="td acts" role="gridcell">
              {#if editMode && custom?.id === r.b.id}
                <input class="pct" inputmode="decimal" bind:value={custom.value} placeholder="payer %" aria-label="Split (the payer’s %)" onkeydown={(ev) => customKeys(ev, r)} onblur={() => (custom = null)} {@attach (el: HTMLInputElement) => el.focus()} data-bank-pct />
              {:else if editMode}
                <select value="" aria-label="Change {r.b.d} {r.label} to" title={unlinkWhy(r)} disabled={busy} onchange={(ev) => { const v = ev.currentTarget.value; ev.currentTarget.value = ''; pick(r, v); }} data-bank-set>
                  <option value="" disabled>Change to…</option>
                  {#if r.past && r.status !== 'shared'}<option value="relink">Shared: relink its deleted entry ({splitText(r.past.ps)})</option>{/if}
                  {#each SPLIT_PRESETS as bp (bp)}<option value="s:{bp}" disabled={r.e?.k === 'x' && r.e.ps === bp}>Shared {splitText(bp)}{r.past && r.status !== 'shared' ? ', a new entry' : ''}</option>{/each}
                  <option value="custom">Shared, another split…</option>
                  <option value="p" disabled={r.status === 'personal'}>Personal</option>
                  <option value="n" disabled={r.status === 'notspend'}>Not spending</option>
                  <option value="pending" disabled={r.status === 'pending'}>Back to pending</option>
                </select>
              {/if}
              {#if r.e}<button type="button" class="mini" title="Open its entry’s History" onclick={() => onshow(r.e!)} data-bank-show>Show</button>{/if}
            </span>
          </div>
        {/each}
      </div>
      {#if !lines.length}<p class="empty" data-bank-empty>{empty}</p>{/if}
    </div>
    <aside class="totals" data-bank-totals>
      {#if shownMonth}
        <h2 data-bank-totals-month={shownMonth.month}>{monthName(shownMonth.month)} totals</h2>
        <label>Month <select value={shownMonth.month} onchange={(e) => (month = e.currentTarget.value)} data-bank-month>{#each months as m (m.month)}<option value={m.month}>{m.month}</option>{/each}</select></label>
        <h3>Lines by status</h3>
        <dl>
          {#each ['shared', 'personal', 'notspend', 'pending'] as const as k (k)}
            <dt>{WORD[k]} <span class="soft">{shownMonth.by[k].n}</span></dt><dd data-bank-by={k} data-yen={shownMonth.by[k].yen}>{yen(shownMonth.by[k].yen)}</dd>
          {/each}
        </dl>
        <h3>My spending</h3>
        <dl>
          <dt>Personal (net of refunds)</dt><dd data-bank-personal={shownMonth.personal}>{yen(shownMonth.personal)}</dd>
          <dt>My share of shared</dt><dd data-bank-shared={shownMonth.shared}>{yen(shownMonth.shared)}</dd>
          <dt>Together</dt><dd>{yen(shownMonth.personal + shownMonth.shared)}</dd>
        </dl>
        <h3>Personal by category</h3>
        <ul>{#each shownMonth.byCat as [c, v] (c)}<li data-bank-bycat={c}><span>{c || 'Uncategorized'}</span><span>{yen(v)}</span></li>{:else}<li class="soft">None</li>{/each}</ul>
        <h3>Shared by category</h3>
        <ul>{#each shownMonth.sharedByCat as [c, v] (c)}<li data-bank-sharedcat={c}><span>{c || 'Uncategorized'}</span><span>{yen(v)}</span></li>{:else}<li class="soft">None</li>{/each}</ul>
      {:else}<p class="soft">Nothing yet.</p>{/if}
    </aside>
  </div>
</div>

<style>
  .bank { flex: 1; min-height: 0; display: flex; flex-direction: column; font-size: 13px; }
  .bar, .bulk { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; padding: 6px 16px; border-bottom: 1px solid var(--line); color: var(--ink-2); }
  .bar label, .row { display: inline-flex; align-items: center; gap: 6px; }
  .bar .edit { margin-left: auto; }
  .q { width: 180px; }
  .bulk { background: var(--accent-wash); color: var(--ink); }
  .bulk strong { font-weight: 600; }
  .grp { display: inline-flex; align-items: center; gap: 4px; }
  .pct { width: 72px; }
  .soft { color: var(--ink-2); }
  .split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 280px; }
  .grid { --cols: 96px minmax(200px, 2fr) 96px minmax(130px, 0.9fr) minmax(110px, 0.8fr) 250px; overflow: auto; min-height: 0; background: var(--f-surface); }
  .grid.editing { --cols: 32px 96px minmax(180px, 2fr) 96px minmax(130px, 0.9fr) minmax(110px, 0.8fr) 250px; }
  .tr { display: grid; grid-template-columns: var(--cols); height: var(--row-h); box-sizing: border-box; min-width: min-content; }
  .tr.on { background: var(--accent-wash); }
  .head { position: sticky; top: 0; z-index: 1; background: var(--bg); }
  .space { box-sizing: border-box; }
  .th, .td { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 0 6px; display: flex; align-items: center; gap: 4px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .th { font-weight: 600; color: var(--ink-2); }
  .num { justify-content: flex-end; font-variant-numeric: tabular-nums; }
  .td :global(input.catin) { width: 100%; height: 24px; }
  .bulk :global(input.catin) { width: 120px; }
  .acts select { height: 24px; min-height: 0; flex: 1; min-width: 0; }
  .mini { height: 22px; padding: 0 6px; font-size: 13px; flex: none; }
  .empty { margin: 32px auto; text-align: center; color: var(--ink-3); }
  input[type='checkbox'] { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }
  .totals { border-left: 1px solid var(--line); padding: 12px 16px; display: grid; align-content: start; gap: 8px; background: var(--bg); overflow: auto; }
  .totals dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; margin: 0; }
  .totals dt { color: var(--ink-2); }
  .totals dd { margin: 0; font-weight: 600; text-align: right; font-variant-numeric: tabular-nums; }
  .totals h2 { margin: 0; font-size: 15px; font-weight: 600; color: var(--ink); }
  .totals h3 { margin: 4px 0 0; font-size: 13px; font-weight: 600; }
  .totals ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .totals li { display: flex; justify-content: space-between; gap: 8px; }
</style>
