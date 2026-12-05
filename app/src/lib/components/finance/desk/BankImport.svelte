<script lang="ts">
  // 取り込み of a bank statement (ImportPanel.svelte's, format Bank statement; docs/finance.md "The desk's import"): the
  // member's own lines keyed, chained and staged against their stored lines (bankStage.ts). A person goes through the
  // lines to review (new, pending, differs): Include on is shared (a new entry, a refund for money in, or the entry a
  // suggestion links: a settlement, a recurring month, a look-alike), off is personal (not spending for money in); a
  // click or Space toggles, ↑/↓ move, Shift-click a range, keys 1-3 a split preset (the line included too). Lines
  // decided before and unchanged send nothing; the commit is one run (`run-<ts>`), a line never split, and Undo import
  // puts the whole run back.
  import { tick } from 'svelte';
  import { finSplit, type FinEntry } from '#lib/contract/finance.ts';
  import { acctsOf } from '#lib/contract/bankKey.ts';
  import { sonyFutsu, type SourceLine } from '#lib/contract/sources/index.ts';
  import type { FinBank } from '#lib/contract/finBank.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import Sheet from '../../ui/Sheet.svelte';
  import { BATCH_MAX, type Batch } from './batches.ts';
  import { importRun, inLineView, isIncluded, isReviewable, lineSums, runInverse, stageLines, type LineEdit, type LineView, type StagedLine } from './bankStage.ts';
  import { SPLIT_PRESETS } from './importStage.ts';
  import { balanceLine, splitText } from './labels.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { newEntryId, newId } from '../source.ts';
  import { shareText } from '../entryDraft.ts';
  import { localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import type { FinLogRow } from '#lib/contract/finance.ts';
  import './import.css';

  interface Props {
    lines: SourceLine[];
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
  }
  let { lines, ledger, bank, names, me, share, send, readRun, current, onshow, say }: Props = $props();

  /** The last run sent from this computer (Undo import, after a reload too). */
  const RUN_KEY = 'island.money.lastRun';
  // (the one format ImportPanel reads today: its account; the v3 import detects the file's)
  const acct = acctsOf(sonyFutsu.fmt)[0];
  const other = $derived<PersonId>(me === 'A' ? 'B' : 'A');
  let edits = $state.raw(new Map<string, LineEdit>());
  const staged = $derived(stageLines(lines, { me, acct, names, share, bank, all: ledger.all, templates: ledger.templates, config: ledger.config }, edits));
  const byKey = $derived(new Map(staged.map((l) => [l.key, l])));
  const sums = $derived(lineSums(staged, ledger.entries, acct, me));
  const chain = $derived(lines.every((l) => l.bal === null) ? 'none' : staged.some((l) => l.state === 'bad' && l.why.startsWith('The balance')) ? 'broken' : 'ok');

  let view = $state<LineView>('new');
  let keep = $state.raw(new Set<string>());
  const VIEWS: [LineView, string][] = [['new', 'To review'], ['in', 'Included'], ['off', 'Personal'], ['done', 'Decided'], ['missing', 'Missing'], ['bad', 'Can’t import']];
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
    patch(ok, () => ({ inc: on }));
    keep = new Set([...keep, ...ok]);
  }
  function preset(l: StagedLine, ps: number): void {
    if (!isReviewable(l)) return;
    patch([l.key], () => ({ ps, inc: true, ...(l.act.k === 'link' ? { act: { k: 'new' as const } } : {}) }));
    keep = new Set([...keep, l.key]);
  }
  /** A new entry instead of the suggested link (or back to it). */
  const asNew = (l: StagedLine): void => patch([l.key], () => ({ act: { k: 'new' }, inc: true }));
  const included = $derived(staged.filter(isIncluded));

  // ---- the review: a click or Space toggles, ↑/↓ move, Shift-click a range ----
  let cursor = $state(0);
  let anchor: number | null = null;
  function toggle(pos: number, range = false): void {
    const l = visible[pos];
    if (!l || !isReviewable(l)) return;
    const on = !l.inc;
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
    editing = { key: l.key, col, value: col === 'ps' ? shareText(l.e.ps) : l.e[col] };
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
  const plan = $derived(asking ? importRun(staged, acct, me, Date.now(), newEntryId, `run-${Date.now().toString(36)}`) : []);
  const ops = $derived(plan.reduce((n, b) => n + b.ops.length, 0));
  /** Whether anything would be sent (a re-drop of a statement decided: nothing). */
  const toSend = $derived(importRun(staged, acct, me, 0, () => 'x', 'run-x').length > 0);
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
    edits = new Map();
    keep = new Set();
    lastRun = run;
    writeJson(localKV(), RUN_KEY, run);
    say('Imported (Undo import puts it all back)');
  }
  async function undoRun(): Promise<void> {
    if (!lastRun) return;
    const rows = await readRun(lastRun);
    if ('error' in rows) return say(`Couldn’t read the import (${rows.error})`);
    const inv = runInverse(rows.map((r) => ({ seq: r[0], type: r[3], id: r[4], before: r[5], after: r[6] })), (t, id) => current(t as 'fin_e' | 'fin_b', id), Date.now());
    for (let i = 0; i < inv.ops.length; i += BATCH_MAX) {
      const r = await send({ id: newId('dku'), label: 'Undo import', ops: inv.ops.slice(i, i + BATCH_MAX) });
      if (!r.ok) return say(`Couldn’t undo the import (${r.error ?? ''})`);
    }
    say(`Import undone${inv.skipped ? ` (${inv.skipped} left as they are: changed since)` : ''}`);
    lastRun = null;
    writeJson(localKV(), RUN_KEY, null);
  }
  const signed = (y: number): string => (y > 0 ? `+${yen(y)}` : yen(y));
  const entryOfAct = (l: StagedLine): FinEntry | undefined => (l.act.k === 'link' ? ledger.all.get(l.act.id) : l.held?.x ? ledger.all.get(l.held.x) : undefined);
</script>

<div class="bankimp" data-imp-bank>
  <div class="bar" data-imp-chain={chain}>
    <strong>Sony Bank</strong>
    <span>{lines.length} {lines.length === 1 ? 'line' : 'lines'}</span>
    {#if chain === 'ok'}<span class="soft">Balances checked line by line</span>
    {:else if chain === 'none'}<span class="soft">No balance column: lines can’t be checked against each other</span>
    {:else}<span class="miss">The balances break: lines from the break on aren’t imported (Can’t import)</span>{/if}
    {#if lastRun}<button type="button" class="link" onclick={() => void undoRun()} data-imp-undo-run={lastRun}>Undo import</button>{/if}
  </div>
  <div class="bar chips" role="group" aria-label="Lines to show">
    {#each VIEWS as [k, label] (k)}
      {#if k === 'new' || k === 'in' || counts[k] || view === k}<button type="button" class:warn={k === 'bad' || k === 'missing'} aria-pressed={view === k} onclick={() => setView(k)} data-imp-show={k}>{label} {counts[k]}</button>{/if}
    {/each}
    <span class="acts">
      <button type="button" disabled={!visible.some((l) => isReviewable(l) && !l.inc)} onclick={() => setInc(visible.map((l) => l.key), true)} data-imp-include-all>Include all shown</button>
      <button type="button" disabled={!visible.some(isIncluded)} onclick={() => setInc(visible.filter(isIncluded).map((l) => l.key), false)} data-imp-clear>Clear</button>
    </span>
  </div>
  {#if included.length}
    <div class="bulk" data-imp-bulk={included.length}>
      <strong>For the {included.length} included:</strong>
      <span class="grp" role="group" aria-label="Split (payer : other)">Split
        {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" onclick={() => bulk({ ps: bp })} data-imp-bulk-preset={bp}>{splitText(bp)}</button>{/each}
        <input class="pct" inputmode="decimal" bind:value={bulkShare} placeholder="%" aria-label="Split (the payer’s %)" onkeydown={(e) => { const ps = percentBp(bulkShare); if (e.key === 'Enter' && ps !== null) bulk({ ps }); }} data-imp-bulk-share /></span>
      <span class="grp"><input class="catin" list="bimp-cats" bind:value={bulkCat} placeholder="Category" aria-label="Category" onkeydown={(e) => e.key === 'Enter' && bulk({ cat: bulkCat })} data-imp-bulk-cat />
        <button type="button" class="mini" onclick={() => bulk({ cat: bulkCat })}>Set</button></span>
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
          {@const writes = can && l.inc && l.act.k !== 'link'}
          <!-- svelte-ignore a11y_click_events_have_key_events (the grid's keys: Space, ↑/↓) -->
          <div class="tr g-{l.state}" class:inc={can && l.inc} class:cur={pos === cursor} role="row" tabindex={pos === cursor ? 0 : -1} aria-selected={can && l.inc}
            onclick={(e) => rowClick(e, pos)} onfocus={() => (cursor = pos)} data-imp-line={l.key} data-imp-pos={pos} data-state={l.state} data-inc={String(can && l.inc)}>
            <span class="td" role="gridcell"><input type="checkbox" checked={can && l.inc} disabled={!can} tabindex="-1" aria-label="Include row {l.n ?? ''}" data-imp-inc /></span>
            <span class="td" role="gridcell" data-col="d"><span class="v">{l.d}</span></span>
            <span class="td" role="gridcell" data-col="desc" title={l.memo}>
              {#if editing?.key === l.key && editing.col === 'desc'}
                <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Memo" data-imp-edit />
              {:else}<span class="v">{writes && l.e.desc !== l.memo ? l.e.desc : l.memo || '(no memo)'}</span>{/if}
            </span>
            <span class="td num" role="gridcell" data-col="amt"><span class="v">{signed(l.yen)}</span></span>
            <span class="td split" role="gridcell" data-col="ps">
              {#if !can || !l.inc}<span class="soft">{can ? (l.off === 'p' ? 'Personal' : 'Not spending') : '—'}</span>
              {:else if l.act.k === 'link'}<span class="soft">Linked</span>
              {:else if l.act.k === 'settle'}<span class="soft">Settlement</span>
              {:else if editing?.key === l.key && editing.col === 'ps'}
                <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Split (the payer’s %)" data-imp-edit />
              {:else}
                {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" aria-pressed={l.e.ps === bp} title={splitText(bp)} onclick={() => preset(l, bp)} data-imp-preset={bp}>{splitText(bp).replaceAll(' ', '')}</button>{/each}
                <button type="button" class="mini custom" aria-pressed={!(SPLIT_PRESETS as readonly number[]).includes(l.e.ps)} title="Another split: the payer’s %" onclick={() => startEdit(l, 'ps')} data-imp-custom>%</button>
                <span class="otheryen" data-imp-other={finSplit(-l.yen, l.e.ps).otherYen}>{names[other]} {yen(finSplit(-l.yen, l.e.ps).otherYen)}</span>
              {/if}
            </span>
            <span class="td" role="gridcell" data-col="cat">
              {#if editing?.key === l.key && editing.col === 'cat'}
                <input list="bimp-cats" bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Category" data-imp-edit />
              {:else if can && (writes || (!l.inc && l.off === 'p'))}
                <button type="button" class="cell" class:soft={!l.e.cat} onclick={() => startEdit(l, 'cat')}>{l.e.cat || 'Uncategorized'}</button>
              {:else if linked}<span class="v soft">{linked.cat}</span>{/if}
            </span>
            <span class="td why" role="gridcell" title={l.why} data-imp-why>
              <span class="txt">{l.why}</span>
              {#if can && l.inc && l.act.k === 'link' && linked?.k === 'x'}<button type="button" class="mini" onclick={() => asNew(l)} data-imp-asnew>New entry</button>{/if}
              {#if linked}<button type="button" class="mini" title="Open its History" onclick={() => onshow(linked)} data-imp-own={linked.id}>Show</button>{/if}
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
        {#if sums.gone}<span class="miss" data-imp-gone={sums.gone}>Gone {sums.gone}</span>{/if}
      </p>
      <p><span class="soft">Balance</span> {balanceLine(sums.netNow, names)} → <strong data-imp-net-after={sums.netAfter}>{balanceLine(sums.netAfter, names)}</strong></p>
    </div>
    <button type="button" class="primary big" disabled={!toSend || sending} onclick={() => (asking = true)} data-imp-commit>{sending ? 'Sending…' : toSend ? 'Import' : 'Nothing to import'}</button>
  </footer>
  <datalist id="bimp-cats">{#each cats as c (c)}<option value={c}></option>{/each}</datalist>
</div>

<Sheet name="money.desk.bankimport" bind:open={asking} title="Confirm the import" onclose={() => (asking = false)}
  confirm={{ verb: 'Import', disabled: !plan.length, yes: 'imp-yes', no: 'imp-no', onyes: () => void commit() }}>
  <div class="pv" data-imp-preview data-ops={ops} data-batches={plan.length}>
    <p class="bigp"><strong>{sums.inc.n} shared</strong> · {sums.personal.n} personal{sums.notSpend.n ? ` · ${sums.notSpend.n} not spending` : ''}{sums.updated ? ` · ${sums.updated} updated` : ''}{sums.gone ? ` · ${sums.gone} gone` : ''}</p>
    <p>{yen(sums.inc.yen)} · yours {yen(sums.mine)} / {names[other]}’s {yen(sums.theirs)}</p>
    <div class="balrow"><span class="soft">Balance</span> <span>{balanceLine(sums.netNow, names)}</span> <span aria-hidden="true">→</span> <strong>{balanceLine(sums.netAfter, names)}</strong></div>
    <p class="soft">{plan.length > 1 ? `Sent in ${plan.length} parts of up to ${BATCH_MAX}. ` : ''}Undo import puts all of it back.</p>
  </div>
</Sheet>

<style>
  .bankimp { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .bankimp .grid { --cols: 56px 96px minmax(180px, 2fr) 96px 284px minmax(104px, 1fr) minmax(140px, 1.6fr); }
</style>
