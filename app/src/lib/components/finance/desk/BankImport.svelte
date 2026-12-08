<script lang="ts">
  // 取り込み of a bank statement (ImportPanel.svelte's: its lines, format and account; docs/finance.md "The desk's
  // import"): the member's own lines keyed, chained and staged against their stored lines (lib/finance/import/: prepared once
  // per file and record read, each edit applied over it). A person goes through the lines to review (new, pending,
  // differs): Include on is shared (a new entry, a refund for money in, or the entry a suggestion links: a settlement,
  // a recurring month, a look-alike), off is personal (not spending for money in); nothing is on till a person turns it
  // on (a suggestion readies the line: its tick, or Accept, takes it). A click or Space toggles, ↑/↓ move, Shift-click
  // a range, keys 1-3 a split preset (the line included too). A decided line whose entry bears the bank's old name of
  // the shop takes the new (ticked; unticked keeps it). Lines decided before and unchanged send nothing; the commit is
  // one run (batchKind.ts `run`), a line never split, and Undo import puts the whole run back. After it, its lines
  // excluded open in the Bank tab (`onexcluded`). The member's rules (contract/finRules.ts) set a line's default after
  // the specific links (ticked at a split, or left out); a row's Make a rule adds one from it (RuleForm.svelte), first.
  // Nothing ever sets a new entry's memo but a person: it is the line's (memoDesc).
  import { tick } from 'svelte';
  import { finSplit, type FinEntry } from '#lib/contract/finance.ts';
  import { ACCOUNTS, type AcctId } from '#lib/contract/bankKey.ts';
  import type { Source } from '#lib/contract/sources/index.ts';
  import type { StatementLine } from '#lib/contract/statement.ts';
  import type { FinBank } from '#lib/contract/finBank.ts';
  import { memoParts } from '#lib/contract/bankMemo.ts';
  import { describeRule, rulesWith, type FinRules, type RuleBody } from '#lib/contract/finRules.ts';
  import RuleForm from './RuleForm.svelte';
  import CatPicker from './CatPicker.svelte';
  import { catOf } from './catPick.ts';
  import { draftFromLine, type RuleDraft } from './rules.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import { otherOf } from '#lib/finance/split.ts';
  import type { PersonId } from '#lib/types.ts';
  import Sheet from '../../ui/Sheet.svelte';
  import { BATCH_MAX, undoRun, type Batch } from './batches.ts';
  import { idFor } from './batchKind.ts';
  import { apply, inLineView, isIncluded, isOffer, isReviewable } from '#lib/finance/import/apply.ts';
  import { importRun } from '#lib/finance/import/commit.ts';
  import { prepared } from '#lib/finance/import/prepare.ts';
  import type { LineEdit, LineView, StagedLine } from '#lib/finance/import/types.ts';
  import { balanceLine, splitText, SPLIT_PRESETS } from './labels.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { newEntryId } from '../source.ts';
  import { shareText } from '../entryDraft.ts';
  import { localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import type { FinLogRow } from '#lib/contract/finance.ts';
  import { bulkOver, EVENTS_MAX, type RowsToday } from '#lib/contract/api.ts';
  import './import.css';

  interface Props {
    /** The statement's lines, oldest first and keyed (contract/statement.ts). */
    lines: StatementLine[];
    /** The file's format (its traits: order, balances, whole days). */
    source: Pick<Source, 'balance' | 'wholeDays'>;
    /** The account picked (ImportPanel: those of the file's format). */
    acct: AcctId;
    /** Whether its statements list every line (ACCOUNTS `complete`): else nothing is marked missing. */
    complete: boolean;
    ledger: Ledger;
    bank: ReadonlyMap<string, FinBank>;
    names: Record<PersonId, string>;
    me: PersonId;
    /** The import's default split (the payer's share). */
    share: number;
    send: (b: Batch) => Promise<{ ok: boolean; error?: string }>;
    /** A run's fin_log rows (`finlog {run}`), every page. */
    readRun: (run: string) => Promise<FinLogRow[] | { error: string }>;
    current: (type: 'fin_e' | 'fin_b', id: string) => Record<string, unknown> | null;
    onshow: (e: FinEntry) => void;
    say: (t: string) => void;
    /** The lines a commit left out (personal, not spending): shown in the Bank tab. */
    onexcluded: (keys: string[]) => void;
    /** This member's import rules (each a line's default: import/suggest.ts), and a change to them (Make a rule). */
    rules: FinRules | null;
    onrules: (next: FinRules, label?: string) => void;
    /** Today's rows written (deskStore.svelte.ts rowsToday): the confirm warns near the bulk guard. */
    rowsToday?: () => Promise<RowsToday | null>;
  }
  let { lines, source, acct, complete, ledger, bank, names, me, share, send, readRun, current, onshow, say, onexcluded, rules, onrules, rowsToday }: Props = $props();

  /** The last run sent from this computer (Undo import, after a reload too). */
  const RUN_KEY = 'island.money.lastRun';
  const other = $derived(otherOf(me));
  let edits = $state.raw(new Map<string, LineEdit>());
  // (prepared once per file and record read: an edit only applies)
  const prep = $derived(prepared(ledger, lines, { me, acct, names, share, bank, all: ledger.all, templates: ledger.templates, config: ledger.config, src: source, complete, rules }));
  const res = $derived(apply(prep, edits, ledger.entries));
  const staged = $derived(res.lines);
  const sums = $derived(res.sums);
  const byKey = $derived(new Map(staged.map((l) => [l.key, l])));
  const chain = $derived(prep.chain);
  const stateN = $derived(staged.reduce((m, l) => m.set(l.state, (m.get(l.state) ?? 0) + 1), new Map<string, number>()));
  const summary = $derived(
    [['new', 'new'], ['pending', 'pending'], ['differs', 'differ'], ['decided', 'decided'], ['missing', 'missing'], ['bad', 'can’t import']]
      .filter(([k]) => stateN.get(k)).map(([k, w]) => `${stateN.get(k)} ${w}`).join(' · ')
  );
  /** A month's coverage: in this file with new lines, in it and all stored, stored only, or none (a gap). */
  const cover = (c: { file: number; fresh: number; stored: number }): string => (c.fresh ? 'new' : c.file ? 'file' : c.stored ? 'kept' : 'gap');
  const COVER_WORDS: Record<string, string> = { new: 'lines new in this file', file: 'in this file, all stored', kept: 'stored, not in this file', gap: 'no lines anywhere' };

  let view = $state<LineView>('new');
  let keep = $state.raw(new Set<string>());
  const VIEWS: [LineView, string][] = [['new', 'To review'], ['in', 'Included'], ['off', 'Personal'], ['done', 'Decided'], ['renamed', 'Renamed by the bank'], ['missing', 'Missing'], ['bad', 'Can’t import']];
  const counts = $derived(Object.fromEntries(VIEWS.map(([v]) => [v, staged.filter((l) => inLineView(l, v)).length])) as Record<LineView, number>);
  const visible = $derived(staged.filter((l) => inLineView(l, view) || keep.has(l.key)));
  function setView(v: LineView): void {
    view = v;
    keep = new Set();
    cursor = 0;
    anchor = null;
  }
  let top = $state(0);
  let height = $state(600);
  let grid = $state<HTMLElement | null>(null);
  const { first, last } = $derived(rowWindow(top, height, visible.length, ROW_H));
  const shown = $derived(visible.slice(first, last));
  const cats = $derived(ledger.config.cats);

  function patch(keys: Iterable<string>, of: (k: string) => LineEdit): void {
    const next = new Map(edits);
    for (const k of keys) next.set(k, { ...next.get(k), ...of(k) });
    edits = next;
  }
  function setInc(keys: readonly string[], on: boolean): void {
    const ok = keys.filter((k) => { const l = byKey.get(k); return l && isReviewable(l); });
    if (!ok.length) return;
    patch(ok, () => ({ included: on }));
    keep = new Set([...keep, ...ok]);
  }
  function preset(l: StagedLine, ps: number): void {
    if (!isReviewable(l)) return;
    patch([l.key], () => ({ ps, included: true, ...(l.act.k === 'link' ? { act: { k: 'new' as const } } : {}) }));
    keep = new Set([...keep, l.key]);
  }
  /** A new entry instead of the suggested link (or back to it). */
  const asNew = (l: StagedLine): void => patch([l.key], () => ({ act: { k: 'new' }, included: true }));
  /** A differs line's old entry: linked again (its new act dropped), or deleted on commit (or kept after all). */
  const relink = (l: StagedLine): void => void (l.old && patch([l.key], () => ({ act: { k: 'link', id: l.old!.id }, included: true, old: undefined })));
  const delOld = (l: StagedLine, on: boolean): void => patch([l.key], () => ({ old: on ? 'del' : undefined }));
  const included = $derived(staged.filter(isIncluded));
  /** A decided line's entry renamed as the bank now names the shop (or kept as it was). */
  const setRename = (l: StagedLine, on: boolean): void => patch([l.key], () => ({ rename: on }));

  // ---- the review: a click or Space toggles, ↑/↓ move, Shift-click a range ----
  let cursor = $state(0);
  let anchor: number | null = null;
  function toggle(pos: number, range = false): void {
    const l = visible[pos];
    if (!l || !isReviewable(l)) return;
    const on = !l.included;
    if (range && anchor !== null) {
      const [a, b] = anchor < pos ? [anchor, pos] : [pos, anchor];
      setInc(visible.slice(a, b + 1).map((x) => x.key), on);
    } else setInc([l.key], on);
    anchor = pos;
    cursor = pos;
  }
  function rowClick(ev: MouseEvent, pos: number): void {
    if ((ev.target as HTMLElement).closest('button, select, input:not([data-imp-inc]), a, [data-imp-edit]')) return;
    if (ev.detail > 1) return;
    if (ev.shiftKey) document.getSelection()?.removeAllRanges();
    toggle(pos, ev.shiftKey);
  }
  async function focusRow(pos: number): Promise<void> {
    if (!visible.length) return;
    cursor = Math.max(0, Math.min(visible.length - 1, pos));
    if (grid) {
      const y = cursor * ROW_H;
      if (y < grid.scrollTop) grid.scrollTop = y;
      else if (y + 2 * ROW_H > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + 2 * ROW_H - grid.clientHeight;
      top = grid.scrollTop;
    }
    await tick();
    grid?.querySelector<HTMLElement>(`[data-imp-pos="${cursor}"]`)?.focus({ preventScroll: true });
  }
  function gridKeys(ev: KeyboardEvent): void {
    if (editing || (ev.target as HTMLElement).closest('input, select, textarea') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const l = visible[cursor];
    const key = ['1', '2', '3'].indexOf(ev.key);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') (ev.preventDefault(), void focusRow(cursor + (ev.key === 'ArrowDown' ? 1 : -1)));
    else if (ev.key === 'Home' || ev.key === 'End') (ev.preventDefault(), void focusRow(ev.key === 'Home' ? 0 : visible.length - 1));
    else if (ev.key === ' ' && !(ev.target as HTMLElement).closest('button')) (ev.preventDefault(), toggle(cursor, ev.shiftKey));
    else if (key >= 0 && l && isReviewable(l) && l.act.k !== 'settle') (ev.preventDefault(), preset(l, SPLIT_PRESETS[key]));
    else if ((ev.key === 'Enter' || ev.key === 'F2') && l && isReviewable(l) && !(ev.target as HTMLElement).closest('button')) (ev.preventDefault(), startEdit(l, 'desc'));
  }

  // ---- a cell edited in place: the new entry's memo, split or category ----
  type Col = 'desc' | 'ps' | 'cat';
  let editing = $state<{ key: string; col: Col; value: string } | null>(null);
  function startEdit(l: StagedLine, col: Col): void {
    editing = { key: l.key, col, value: col === 'ps' ? shareText(l.entry.ps) : l.entry[col] };
  }
  function commitEdit(): void {
    if (!editing) return;
    const { key, col, value } = editing;
    editing = null;
    if (col === 'ps') {
      const ps = percentBp(value);
      if (ps !== null) patch([key], () => ({ ps }));
    } else patch([key], () => ({ [col]: value }));
    void focusRow(cursor);
  }
  function editKeys(ev: KeyboardEvent): void {
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter') (ev.preventDefault(), ev.stopPropagation(), commitEdit());
    else if (ev.key === 'Escape') (ev.preventDefault(), ev.stopPropagation(), (editing = null), void focusRow(cursor));
  }
  const focus = (el: HTMLInputElement) => (el.focus(), el.select());

  // ---- the included lines' bulk set ----
  let bulkShare = $state('');
  let bulkCat = $state('');
  const bulk = (p: LineEdit): void => patch(included.filter((l) => l.act.k !== 'link' && l.act.k !== 'settle').map((l) => l.key), () => p);

  // ---- the commit, and Undo import ----
  let asking = $state(false);
  let sending = $state(false);
  let lastRun = $state(readJson<string>(localKV(), RUN_KEY));
  /** The last commit's lines left out (personal, not spending), for the Bank tab. */
  let excluded = $state.raw<string[]>([]);
  const plan = $derived(asking ? importRun(staged, acct, me, Date.now(), newEntryId, idFor('run')) : []);
  const ops = $derived(plan.reduce((n, b) => n + b.ops.length, 0));
  /** Today's rows written, asked as the confirm opens (contract/api.ts bulkOver: the estimate, ROWS_PER_OP an op). */
  let rowsNow = $state.raw<RowsToday | null>(null);
  $effect(() => {
    if (asking && rowsToday) void rowsToday().then((r) => (rowsNow = r), () => (rowsNow = null));
  });
  /** Whether anything would be sent (a re-drop of a statement decided: nothing), none waiting on an old entry. */
  const toSend = $derived(sums.writes > 0 && !sums.unresolved);
  async function commit(): Promise<void> {
    const batches = plan;
    asking = false;
    if (!batches.length) return;
    sending = true;
    const run = batches[0].id.replace(/-\d+$/, '');
    for (const [i, b] of batches.entries()) {
      const r = await send(b);
      if (!r.ok) {
        sending = false;
        return say(`Couldn’t send ${b.label} (${r.error ?? ''})${i ? `: ${i} of ${batches.length} parts in` : ''}`);
      }
    }
    sending = false;
    excluded = batches.flatMap((b) => b.ops.filter((o) => o.type === 'fin_b' && o.after.v !== undefined).map((o) => String(o.after.id)));
    edits = new Map();
    keep = new Set();
    lastRun = run;
    writeJson(localKV(), RUN_KEY, run);
    say('Imported (Undo import puts it all back)');
  }
  async function undoImport(): Promise<void> {
    if (!lastRun) return;
    const rows = await readRun(lastRun);
    if ('error' in rows) return say(`Couldn’t read the import (${rows.error})`);
    const inv = undoRun(rows, current, Date.now(), () => idFor('undo'));
    for (const b of inv.batches) {
      const r = await send(b);
      if (!r.ok) return say(`Couldn’t undo the import (${r.error ?? ''})`);
    }
    say(`Import undone${inv.skipped ? ` (${inv.skipped} left as they are: changed since)` : ''}`);
    lastRun = null;
    writeJson(localKV(), RUN_KEY, null);
  }
  // ---- Make a rule: from a line, its shop and its choice now (put first: it wins over the rules before it) ----
  let ruleDraft = $state<RuleDraft | null>(null);
  const makeRule = (l: StagedLine): void => void (ruleDraft = draftFromLine(l, share));
  function ruleSaved(r: RuleBody): void {
    const next = rulesWith(rules, me, { rule: r, first: true });
    if (!next) return say('Rules are 200 at most');
    ruleDraft = null;
    onrules(next, `Rule: ${describeRule(r)}`);
    say(`Rule made: ${describeRule(r)}`);
  }

  const signed = (y: number): string => (y > 0 ? `+${yen(y)}` : yen(y));
  const entryOfAct = (l: StagedLine): FinEntry | undefined => (l.act.k === 'link' ? ledger.all.get(l.act.id) : l.held?.x ? ledger.all.get(l.held.x) : undefined);
</script>

<div class="bankimp" data-imp-bank>
  <div class="bar" data-imp-chain={chain}>
    <strong>{ACCOUNTS[acct].name}</strong>
    <span data-imp-summary>{prep.count} {prep.count === 1 ? 'line' : 'lines'}{prep.lo ? `, ${prep.lo} – ${prep.hi}` : ''}{summary ? `: ${summary}` : ''}</span>
    {#if chain === 'ok'}<span class="soft">Balances checked line by line{complete ? '' : ' · this account’s statements may leave lines out: none marked missing'}</span>
    {:else if chain === 'none'}<span class="soft">No balance column: lines can’t be checked against each other</span>
    {:else}<span class="miss" title={prep.chainWhy} data-imp-break>{chain === 'tail' ? 'The last balance doesn’t lead into the lines stored after: nothing marked missing' : 'The balances break: lines from the break on aren’t imported (Can’t import), nothing marked missing'}</span>{/if}
    {#if lastRun}<button type="button" class="link" onclick={() => void undoImport()} data-imp-undo-run={lastRun}>Undo import</button>{/if}
  </div>
  {#if excluded.length}
    <div class="bar done" data-imp-done>
      <span>Imported. {excluded.length} {excluded.length === 1 ? 'line' : 'lines'} left out (personal or not spending): include any of them later in Bank.</span>
      <button type="button" class="link" onclick={() => onexcluded(excluded)} data-imp-see-excluded={excluded.length}>See them in Bank</button>
    </div>
  {/if}
  {#if prep.months.length > 1}
    <div class="months" role="list" aria-label="Months of this account" data-imp-months>
      {#each prep.months as c (c.m)}
        <span role="listitem" class="mo {cover(c)}" title="{c.m}: {COVER_WORDS[cover(c)]} ({c.file} in the file, {c.stored} stored)" data-month={c.m} data-cover={cover(c)}>{c.m.slice(2)}</span>
      {/each}
    </div>
  {/if}
  <div class="bar chips" role="group" aria-label="Lines to show">
    {#each VIEWS as [k, label] (k)}
      {#if k === 'new' || k === 'in' || counts[k] || view === k}<button type="button" class:warn={k === 'bad' || k === 'missing'} aria-pressed={view === k} onclick={() => setView(k)} data-imp-show={k}>{label} {counts[k]}</button>{/if}
    {/each}
    <span class="acts">
      <button type="button" disabled={!visible.some((l) => isReviewable(l) && !l.included)} onclick={() => setInc(visible.map((l) => l.key), true)} data-imp-include-all>Include all shown</button>
      <button type="button" disabled={!visible.some(isIncluded)} onclick={() => setInc(visible.filter(isIncluded).map((l) => l.key), false)} data-imp-clear>Clear</button>
    </span>
  </div>
  {#if included.length}
    <div class="bulk" data-imp-bulk={included.length}>
      <strong>For the {included.length} included:</strong>
      <span class="grp" role="group" aria-label="Split (payer : other)">Split
        {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" onclick={() => bulk({ ps: bp })} data-imp-bulk-preset={bp}>{splitText(bp)}</button>{/each}
        <input class="pct" inputmode="decimal" bind:value={bulkShare} placeholder="%" aria-label="Split (the payer’s %)" onkeydown={(e) => { const ps = percentBp(bulkShare); if (e.key === 'Enter' && ps !== null) bulk({ ps }); }} data-imp-bulk-share /></span>
      <span class="grp"><CatPicker class="catin" {cats} bind:value={bulkCat} label="Category for the included" placeholder="Category…" onpick={(cat) => ((bulkCat = ''), bulk({ cat }))} data-imp-bulk-cat /></span>
    </div>
  {/if}
  <div class="grid" role="grid" aria-label="Statement lines" tabindex="-1" aria-rowcount={visible.length} style:--row-h="{ROW_H}px" bind:this={grid} bind:clientHeight={height}
    onscroll={(e) => (top = e.currentTarget.scrollTop)} onkeydown={gridKeys} data-imp-grid data-rows={visible.length}>
    <div class="tr head" role="row">
      <span class="th" role="columnheader">Include</span><span class="th" role="columnheader">Date</span><span class="th" role="columnheader">Memo</span>
      <span class="th num" role="columnheader">Amount</span><span class="th" role="columnheader" title="payer : other, and the other’s part (keys 1, 2, 3)">Split</span>
      <span class="th" role="columnheader">Category</span><span class="th" role="columnheader">Note</span>
    </div>
    <div class="tbody">
      <div class="space" style:height="{visible.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
        {#each shown as l, k (l.key)}
          {@const pos = first + k}
          {@const can = isReviewable(l)}
          {@const linked = entryOfAct(l)}
          {@const writes = can && l.included && l.act.k !== 'link'}
          <!-- svelte-ignore a11y_click_events_have_key_events (the grid's keys: Space, ↑/↓) -->
          <div class="tr g-{l.state}" class:inc={can && l.included} class:cur={pos === cursor} role="row" tabindex={pos === cursor ? 0 : -1} aria-selected={can && l.included}
            onclick={(e) => rowClick(e, pos)} onfocus={() => (cursor = pos)} data-imp-line={l.key} data-imp-pos={pos} data-state={l.state} data-inc={String(can && l.included)} data-offer={can && isOffer(l) ? l.act.k : null}>
            <span class="td" role="gridcell"><input type="checkbox" checked={can && l.included} disabled={!can} tabindex="-1" aria-label="Include row {l.row ?? ''}" data-imp-inc /></span>
            <span class="td" role="gridcell" data-col="d"><span class="v">{l.d}</span></span>
            <span class="td" role="gridcell" data-col="desc" title={l.memo} data-memo={l.memo}>
              {#if editing?.key === l.key && editing.col === 'desc'}
                <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Memo" data-imp-edit />
              {:else}<span class="v">{writes ? l.entry.desc || l.label : l.label || '(no memo)'}</span>{/if}
            </span>
            <span class="td num" role="gridcell" data-col="amt"><span class="v">{signed(l.yen)}</span></span>
            <span class="td split" role="gridcell" data-col="ps">
              {#if !can || !l.included}<span class="soft">{can ? (l.offAs === 'p' ? 'Personal' : 'Not spending') : '—'}</span>
              {:else if l.act.k === 'link'}<span class="soft">Linked</span>
              {:else if l.act.k === 'settle'}<span class="soft">Settlement</span>
              {:else if editing?.key === l.key && editing.col === 'ps'}
                <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Split (the payer’s %)" data-imp-edit />
              {:else}
                {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" aria-pressed={l.entry.ps === bp} title={splitText(bp)} onclick={() => preset(l, bp)} data-imp-preset={bp}>{splitText(bp).replaceAll(' ', '')}</button>{/each}
                <button type="button" class="mini custom" aria-pressed={!(SPLIT_PRESETS as readonly number[]).includes(l.entry.ps)} title="Another split: the payer’s %" onclick={() => startEdit(l, 'ps')} data-imp-custom>%</button>
                <span class="otheryen" data-imp-other={finSplit(-l.yen, l.entry.ps).otherYen}>{names[other]} {yen(finSplit(-l.yen, l.entry.ps).otherYen)}</span>
              {/if}
            </span>
            <span class="td" role="gridcell" data-col="cat">
              {#if editing?.key === l.key && editing.col === 'cat'}
                <CatPicker {cats} bind:value={editing.value} keep={l.entry.cat} label="Category" onpick={commitEdit} oncancel={() => ((editing = null), void focusRow(cursor))}
                  onblur={() => editing && catOf(editing.value, cats, l.entry.cat) !== null && commitEdit()} {@attach focus} data-imp-edit />
              {:else if can && (writes || (!l.included && l.offAs === 'p'))}
                <button type="button" class="cell" class:soft={!l.entry.cat} onclick={() => startEdit(l, 'cat')}>{l.entry.cat || 'Uncategorized'}</button>
              {:else if linked}<span class="v soft">{linked.cat}</span>{/if}
            </span>
            <span class="td why" role="gridcell" title={l.why} data-imp-why>
              <span class="txt">{l.why}</span>
              {#if l.unresolved && l.old}
                <span class="miss">Its old entry stays:</span>
                <button type="button" class="mini" onclick={() => relink(l)} data-imp-relink>Relink</button>
                <button type="button" class="mini" onclick={() => delOld(l, true)} data-imp-delold>Delete it</button>
              {:else if l.delOld}
                <span class="soft">Old entry deleted</span><button type="button" class="mini" onclick={() => delOld(l, false)} data-imp-keepold>Keep it</button>
              {/if}
              {#if can && isOffer(l) && !l.included}<button type="button" class="mini" title="Include it as suggested (or its tick, or Space)" onclick={() => setInc([l.key], true)} data-imp-accept>Accept</button>{/if}
              {#if l.rename}<label class="row ren"><input type="checkbox" checked={l.renameOn} onchange={(ev) => setRename(l, ev.currentTarget.checked)} aria-label="Update its entry's memo" data-imp-rename />Update memo</label>{/if}
              {#if can && l.included && l.act.k === 'link' && linked?.k === 'x'}<button type="button" class="mini" onclick={() => asNew(l)} data-imp-asnew>New entry</button>{/if}
              {#if linked}<button type="button" class="mini" title="Open its History" onclick={() => onshow(linked)} data-imp-own={linked.id}>Show</button>{/if}
              {#if can && l.act.k !== 'link' && l.act.k !== 'settle' && memoParts(l.memo).shop}<button type="button" class="mini" title="A rule for this shop: new lines of it start out as this one is now" onclick={() => makeRule(l)} data-imp-make-rule>Make a rule</button>{/if}
            </span>
          </div>
        {/each}
      </div>
      {#if !visible.length}<p class="empty" data-imp-empty>{view === 'new' ? 'No lines to review' : 'No lines here'}</p>{/if}
    </div>
  </div>
  <footer class="sum" data-imp-recon>
    <div class="lines">
      <p class="stats">
        <span>Including <strong data-imp-n={sums.inc.n}>{sums.inc.n}</strong> · <strong>{yen(sums.inc.yen)}</strong>
          · yours <span data-imp-mine={sums.mine}>{yen(sums.mine)}</span> / {names[other]}’s <span data-imp-theirs={sums.theirs}>{yen(sums.theirs)}</span></span>
        <span>Personal <span data-imp-personal={sums.personal.n}>{sums.personal.n}</span> · {yen(sums.personal.yen)}</span>
        {#if sums.notSpend.n}<span>Not spending {sums.notSpend.n} · {yen(sums.notSpend.yen)}</span>{/if}
        {#if sums.updated}<span data-imp-updated={sums.updated}>Updated {sums.updated}</span>{/if}
        {#if sums.renamed}<span data-imp-renamed={sums.renamed}>{sums.renamed} {sums.renamed === 1 ? 'memo' : 'memos'} renamed by the bank</span>{/if}
        {#if sums.gone}<span class="miss" data-imp-gone={sums.gone}>Gone {sums.gone}</span>{/if}
        {#if sums.unresolved}<span class="miss" data-imp-unresolved={sums.unresolved}>{sums.unresolved} to resolve: relink or delete the old entry</span>{/if}
      </p>
      <p><span class="soft">Balance</span> {balanceLine(sums.netNow, names)} → <strong data-imp-net-after={sums.netAfter}>{balanceLine(sums.netAfter, names)}</strong></p>
    </div>
    <button type="button" class="primary big" disabled={!toSend || sending} onclick={() => (asking = true)} data-imp-commit>{sending ? 'Sending…' : toSend ? 'Import' : 'Nothing to import'}</button>
  </footer>
</div>

{#if ruleDraft}
  <Sheet name="money.desk.makerule" open={true} title="Make a rule" onclose={() => (ruleDraft = null)}>
    <p class="soft">New and pending lines whose shop contains a pattern start out this way (a settlement, a recurring month, a look-alike or a refund found first). Yours alone; edit them in Settings.</p>
    <RuleForm bind:draft={ruleDraft} {cats} verb="Make the rule" onsave={ruleSaved} oncancel={() => (ruleDraft = null)} />
  </Sheet>
{/if}

<Sheet name="money.desk.bankimport" bind:open={asking} title="Confirm the import" onclose={() => (asking = false)}
  confirm={{ verb: 'Import', disabled: !plan.length, yes: 'imp-yes', no: 'imp-no', onyes: () => void commit() }}>
  <div class="pv" data-imp-preview data-ops={ops} data-batches={plan.length}>
    <p class="bigp"><strong>{sums.inc.n} shared</strong> · {sums.personal.n} personal{sums.notSpend.n ? ` · ${sums.notSpend.n} not spending` : ''}{sums.updated ? ` · ${sums.updated} updated` : ''}{sums.gone ? ` · ${sums.gone} gone` : ''}{sums.renamed ? ` · ${sums.renamed} renamed by the bank` : ''}</p>
    <p>{yen(sums.inc.yen)} · yours {yen(sums.mine)} / {names[other]}’s {yen(sums.theirs)}</p>
    <div class="balrow"><span class="soft">Balance</span> <span>{balanceLine(sums.netNow, names)}</span> <span aria-hidden="true">→</span> <strong>{balanceLine(sums.netAfter, names)}</strong></div>
    {#if plan.some((b) => b.ops.length > EVENTS_MAX) && bulkOver(rowsNow, ops)}<p class="warn" data-imp-rows>Today’s database writes are near the free daily limit, so the server may refuse this import. If it does, try again after 09:00, when the limit resets.</p>{/if}
    <p class="soft">{plan.length > 1 ? `Sent in ${plan.length} parts of up to ${BATCH_MAX}. ` : ''}Undo import puts all of it back.</p>
  </div>
</Sheet>

<style>
  .bankimp { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .bankimp .grid { --cols: 56px 96px minmax(180px, 2fr) 96px 284px minmax(104px, 1fr) minmax(140px, 1.6fr); }
  /* the account's months: a strip of squares, the file's new ones in the accent's wash, a gap dashed in the danger ink */
  .months { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px 16px; border-bottom: 1px solid var(--line); font-size: 13px; }
  .mo { padding: 1px 4px; border: 1px solid var(--line); color: var(--ink-2); font-variant-numeric: tabular-nums; }
  .mo.new { background: var(--accent-wash); border-color: var(--accent); color: var(--ink); }
  .mo.file { background: var(--sunken); }
  .mo.gap { border-style: dashed; border-color: var(--danger); color: var(--danger); }
  .done { background: var(--accent-wash); color: var(--ink); }
  .ren { flex: none; gap: 4px; }
  .pv .warn { color: var(--danger); }
</style>
