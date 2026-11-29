<script lang="ts" module>
  import type { FinEntry } from '#lib/contract/finance.ts';
  import type { CellCol } from './batches.ts';
  /** A column of the table: its key, its title, its width (a grid track) and how a cell edits (none: read only). */
  export type Col = CellCol;
  export const EDITABLE: readonly Col[] = ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'k'];
  /** Saves a cell's edit; a refused value returns its reason (the editor stays open with it). */
  export type CellEdit = (e: FinEntry, col: Col, value: string) => string | null;
</script>

<script lang="ts">
  // The desk's table (DeskApp.svelte): every row in view, drawn a window at a time (rows of ROW_H; a year's money is ~2k
  // rows, a few dozen drawn), its header sticky, a click on a title sorting by it, a checkbox a row (shift: a range),
  // the totals row at the foot. A cell is a grid cell the arrows move between; Enter, F2 or a double click edits it in
  // place, Enter saving, Esc dropping, Tab saving and going on to the next. A refused value keeps the editor open with
  // what was typed (aria-invalid), the reason under the cell.
  import { FIN_BP } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { percentOf } from '#lib/finance/split.ts';
  import { shareText } from './labels.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { DeskSort, SortKey, Totals } from './filters.ts';

  interface Props {
    rows: FinEntry[];
    bal: ReadonlyMap<string, number>;
    totals: Totals;
    names: Record<PersonId, string>;
    cats: string[];
    sort: DeskSort;
    selected: Set<string>;
    pending: ReadonlySet<string>;
    onsort: (key: SortKey) => void;
    onselect: (next: Set<string>) => void;
    onedit: CellEdit;
    onhistory: (e: FinEntry) => void;
  }
  let { rows, bal, totals, names, cats, sort, selected, pending, onsort, onselect, onedit, onhistory }: Props = $props();

  const ROW_H = 36;
  const OVERSCAN = 12;
  const HEADS: { key: SortKey | null; label: string; num?: boolean }[] = [
    { key: null, label: '' },
    { key: 'd', label: '日付' },
    { key: 'desc', label: 'メモ' },
    { key: 'cat', label: 'カテゴリー' },
    { key: 'payer', label: '支払った人' },
    { key: 'ps', label: '分担', num: true },
    { key: 'amt', label: '金額', num: true },
    { key: 'k', label: '種別' },
    { key: 'del', label: '状態' },
    { key: 'bal', label: '残高', num: true },
    { key: null, label: '' }
  ];
  const COLS: Col[] = EDITABLE as Col[];

  let scroller = $state<HTMLElement>();
  let top = $state(0);
  let height = $state(600);
  const first = $derived(Math.max(0, Math.floor(top / ROW_H) - OVERSCAN));
  const last = $derived(Math.min(rows.length, Math.ceil((top + height) / ROW_H) + OVERSCAN));
  const shown = $derived(rows.slice(first, last));

  /** The cell with the keyboard: a row's index in view and a column. */
  let cursor = $state<{ r: number; c: number }>({ r: 0, c: 0 });
  let editing = $state<{ id: string; col: Col } | null>(null);
  let draft = $state('');
  /** The open editor's refusal (the value refused: it clears as the text changes). */
  let refused = $state<{ value: string; error: string } | null>(null);
  const cellError = $derived(refused && refused.value === draft ? refused.error : null);
  /** The last row checked (shift-click ranges from it). */
  let anchor = -1;

  $effect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(() => (height = scroller!.clientHeight));
    ro.observe(scroller);
    return () => ro.disconnect();
  });
  // the cursor stays in view as the rows change
  $effect(() => {
    if (cursor.r >= rows.length && rows.length) cursor = { r: rows.length - 1, c: cursor.c };
  });

  const aShare = (e: FinEntry): number => (e.payer === 'A' ? e.ps : FIN_BP - e.ps);
  const yen = (n: number): string => formatYen(n);
  const signed = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + formatYen(Math.abs(n));
  const editable = (e: FinEntry, col: Col): boolean => !(col === 'ps' && e.k === 's');

  function valueOf(e: FinEntry, col: Col): string {
    switch (col) {
      case 'd': return e.d;
      case 'desc': return e.desc;
      case 'cat': return e.cat;
      case 'payer': return e.payer;
      case 'ps': return String(percentOf(aShare(e)));
      case 'amt': return String(e.amt);
      case 'k': return e.k;
    }
  }

  function focusCell(r: number, c: number): void {
    cursor = { r, c };
    const y = r * ROW_H;
    if (scroller) {
      if (y < scroller.scrollTop) scroller.scrollTop = y;
      else if (y + ROW_H > scroller.scrollTop + scroller.clientHeight - ROW_H) scroller.scrollTop = y + 2 * ROW_H - scroller.clientHeight;
    }
    queueMicrotask(() => scroller?.querySelector<HTMLElement>(`[data-r="${r}"] [data-c="${c}"]`)?.focus());
  }

  function startEdit(r: number, c: number): void {
    const e = rows[r];
    if (!e || !editable(e, COLS[c])) return;
    cursor = { r, c };
    editing = { id: e.id, col: COLS[c] };
    draft = valueOf(e, COLS[c]);
    refused = null;
  }

  /** The edit saved (when changed); `move` then goes to the next (+1) or previous (−1) editable cell of the row. A
   *  refused value keeps the editor (focused again unless the focus left it: `blur`). */
  function commit(move = 0, blur = false): void {
    if (!editing) return;
    const { id, col } = editing;
    const e = rows.find((x) => x.id === id);
    const error = e && draft !== valueOf(e, col) ? onedit(e, col, draft) : null;
    if (error) {
      refused = { value: draft, error };
      if (!blur) queueMicrotask(() => scroller?.querySelector<HTMLElement>('[data-desk-edit]')?.focus());
      return;
    }
    editing = null;
    refused = null;
    const r = cursor.r;
    if (move) {
      let c = cursor.c + move;
      while (c >= 0 && c < COLS.length && !editable(e ?? rows[r], COLS[c])) c += move;
      if (c >= 0 && c < COLS.length) {
        focusCell(r, c);
        queueMicrotask(() => startEdit(r, c));
        return;
      }
    }
    focusCell(r, cursor.c);
  }
  function cancel(): void {
    editing = null;
    refused = null;
    focusCell(cursor.r, cursor.c);
  }

  function editKeys(ev: KeyboardEvent): void {
    ev.stopPropagation();
    if (ev.key === 'Enter' && !ev.isComposing) (ev.preventDefault(), commit());
    else if (ev.key === 'Escape') (ev.preventDefault(), cancel());
    else if (ev.key === 'Tab') (ev.preventDefault(), commit(ev.shiftKey ? -1 : 1));
  }

  function gridKeys(ev: KeyboardEvent): void {
    if (editing || ev.target instanceof HTMLInputElement) return;
    const { r, c } = cursor;
    const go = (nr: number, nc: number) => (ev.preventDefault(), focusCell(Math.max(0, Math.min(rows.length - 1, nr)), Math.max(0, Math.min(COLS.length - 1, nc))));
    if (ev.key === 'ArrowDown') go(r + 1, c);
    else if (ev.key === 'ArrowUp') go(r - 1, c);
    else if (ev.key === 'ArrowRight') go(r, c + 1);
    else if (ev.key === 'ArrowLeft') go(r, c - 1);
    else if (ev.key === 'PageDown') go(r + Math.floor(height / ROW_H), c);
    else if (ev.key === 'PageUp') go(r - Math.floor(height / ROW_H), c);
    else if (ev.key === 'Home' && (ev.metaKey || ev.ctrlKey)) go(0, c);
    else if (ev.key === 'End' && (ev.metaKey || ev.ctrlKey)) go(rows.length - 1, c);
    else if ((ev.key === 'Enter' || ev.key === 'F2') && rows[r]) (ev.preventDefault(), startEdit(r, c));
    else if (ev.key === ' ' && rows[r]) (ev.preventDefault(), toggle(r, ev.shiftKey));
    else if (ev.key === 'a' && (ev.metaKey || ev.ctrlKey)) (ev.preventDefault(), onselect(new Set(rows.map((x) => x.id))));
  }

  function toggle(r: number, range: boolean): void {
    const next = new Set(selected);
    const id = rows[r].id;
    const on = !next.has(id);
    if (range && anchor >= 0) for (let i = Math.min(anchor, r); i <= Math.max(anchor, r); i++) on ? next.add(rows[i].id) : next.delete(rows[i].id);
    else on ? next.add(id) : next.delete(id);
    anchor = r;
    onselect(next);
  }
  const allOn = $derived(rows.length > 0 && rows.every((e) => selected.has(e.id)));

  /** An editing input focused and its text selected as it appears. */
  function grab(el: HTMLInputElement | HTMLSelectElement): void {
    queueMicrotask(() => {
      el.focus();
      if (el instanceof HTMLInputElement && el.type === 'text') el.select();
    });
  }
</script>

<div class="table" role="grid" aria-rowcount={rows.length + 2} aria-colcount={HEADS.length} data-desk-table data-rows={rows.length}>
  <div class="row head" role="row" aria-rowindex="1">
    {#each HEADS as h, i (i)}
      <div class="th" class:num={h.num} role="columnheader" aria-sort={h.key && sort.key === h.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
        title={h.key === 'bal' ? `その行までの残高（＋は${names.A}が受け取る側）` : h.key === 'ps' ? `${names.A} : ${names.B}（%）` : undefined}>
        {#if i === 0}
          <input type="checkbox" aria-label="表示中をすべて選択" checked={allOn} onchange={() => onselect(allOn ? new Set() : new Set(rows.map((e) => e.id)))} data-desk-all />
        {:else if h.key}
          <button type="button" class="sort" onclick={() => onsort(h.key!)} data-sort={h.key}>
            {h.label}{#if sort.key === h.key}<span class="arrow" aria-hidden="true">{sort.dir === 1 ? '▲' : '▼'}</span>{/if}
          </button>
        {/if}
      </div>
    {/each}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="body" bind:this={scroller} onscroll={() => (top = scroller!.scrollTop)} onkeydown={gridKeys} role="rowgroup">
    <div class="space" style:height="{rows.length * ROW_H}px">
      {#each shown as e, i (e.id)}
        {@const r = first + i}
        {@const b = bal.get(e.id)}
        <div class="row" role="row" aria-rowindex={r + 2} aria-selected={selected.has(e.id)} style:top="{r * ROW_H}px"
          class:sel={selected.has(e.id)} class:editing={editing?.id === e.id} class:gone={e.del !== undefined} class:wait={pending.has(e.id)} data-r={r} data-id={e.id}>
          <div class="td" role="gridcell">
            <input type="checkbox" aria-label="{e.d} {e.desc || '（メモなし）'}を選択" checked={selected.has(e.id)}
              onclick={(ev) => (ev.preventDefault(), toggle(r, ev.shiftKey))} data-desk-check />
          </div>
          {#each COLS as col, c (col)}
            {@const on = editing?.id === e.id && editing.col === col}
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (the grid's keys: gridKeys) -->
            <div class="td c-{col}" class:num={col === 'ps' || col === 'amt'} class:ro={!editable(e, col)} class:bad={on && !!cellError} role="gridcell" tabindex={cursor.r === r && cursor.c === c ? 0 : -1}
              data-c={c} data-col={col} onclick={() => (cursor = { r, c })} ondblclick={() => startEdit(r, c)} aria-readonly={!editable(e, col)}>
              {#if on}
                {#if col === 'cat'}
                  <select bind:value={draft} use:grab onkeydown={editKeys} onblur={() => commit(0, true)} data-desk-edit>
                    <option value="">未分類</option>
                    {#each [...new Set([...cats, e.cat].filter(Boolean))] as x (x)}<option value={x}>{x}</option>{/each}
                  </select>
                {:else if col === 'payer'}
                  <select bind:value={draft} use:grab onkeydown={editKeys} onblur={() => commit(0, true)} data-desk-edit>
                    <option value="A">{names.A}</option><option value="B">{names.B}</option>
                  </select>
                {:else if col === 'k'}
                  <select bind:value={draft} use:grab onkeydown={editKeys} onblur={() => commit(0, true)} data-desk-edit>
                    <option value="x">支出</option><option value="s">精算</option>
                  </select>
                {:else}
                  <input type={col === 'd' ? 'date' : 'text'} inputmode={col === 'amt' || col === 'ps' ? 'numeric' : undefined} bind:value={draft} use:grab
                    onkeydown={editKeys} onblur={() => commit(0, true)} aria-label={HEADS[c + 1].label} aria-invalid={cellError ? 'true' : undefined}
                    aria-describedby={cellError ? 'desk-cell-error' : undefined} data-desk-edit />
                {/if}
                {#if cellError}<span class="cellerr" id="desk-cell-error" role="alert" data-desk-cell-error>{cellError}</span>{/if}
              {:else if col === 'd'}{e.d}
              {:else if col === 'desc'}<span class="txt">{e.desc}</span>{#if pending.has(e.id)}<span class="saving">保存中…</span>{/if}
              {:else if col === 'cat'}<span class="txt">{e.cat}</span>
              {:else if col === 'payer'}<span class="who who-{e.payer}">{names[e.payer]}</span>
              {:else if col === 'ps'}{e.k === 's' ? '—' : shareText(e.payer, e.ps)}
              {:else if col === 'amt'}{yen(e.amt)}
              {:else if col === 'k'}<span class="kind kind-{e.k}">{e.k === 's' ? '精算' : '支出'}</span>
              {/if}
            </div>
          {/each}
          <div class="td" role="gridcell" data-col="del">{#if e.del !== undefined}<span class="tag">削除</span>{/if}</div>
          <div class="td num bal" role="gridcell" class:pos={(b ?? 0) > 0} class:neg={(b ?? 0) < 0}>{b === undefined ? '' : signed(b)}</div>
          <div class="td" role="gridcell">
            <button type="button" class="hist" aria-label="{e.d} {e.desc}の履歴" title="履歴" onclick={() => onhistory(e)} data-desk-history>履歴</button>
          </div>
        </div>
      {/each}
    </div>
    {#if !rows.length}<p class="empty" data-desk-empty>この条件の記録はありません</p>{/if}
  </div>

  <div class="row foot" role="row" aria-rowindex={rows.length + 2} data-desk-totals>
    <div class="td" role="gridcell"></div>
    <div class="td" role="gridcell"><strong>{totals.rows}件</strong></div>
    <div class="td span" role="gridcell">
      <span>支出 <strong data-total-spend={totals.spend}>{yen(totals.spend)}</strong>
        {#if totals.settled}　精算 <strong>{yen(totals.settled)}</strong>{/if}
        {#if totals.deleted}　<span class="soft">削除 {totals.deleted}件</span>{/if}</span>
      <span class="soft" title="この絞り込みの行で残高が動く分">残高への影響</span>
    </div>
    <div class="td num bal" role="gridcell" class:pos={totals.net > 0} class:neg={totals.net < 0} data-total-net={totals.net}>{signed(totals.net)}</div>
    <div class="td" role="gridcell"></div>
  </div>
</div>

<style>
  /* (お金's palette, set on the desk: ../fin-palette.css) white rows on the ground, the old app's hairlines; under the
     mouse the sunken fill, chosen the accent's wash; money's direction never in a hue (the old app's rule) */
  .table {
    --cols: 40px 112px minmax(200px, 2.4fr) minmax(120px, 1fr) 104px 88px 112px 72px 64px 120px 64px;
    display: flex; flex-direction: column; min-height: 0; flex: 1; background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; overflow: hidden;
  }
  .row { display: grid; grid-template-columns: var(--cols); align-items: center; height: 36px; box-sizing: border-box; }
  .head { background: var(--bg); border-bottom: 2px solid var(--line); flex: none; height: 38px; }
  .th { padding: 0 8px; font-size: 13px; font-weight: 700; color: var(--ink-3); white-space: nowrap; }
  .th.num { text-align: right; }
  .sort { all: unset; cursor: pointer; display: inline-flex; gap: 4px; align-items: center; }
  .sort:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
  .arrow { font-size: 13px; }
  .body { position: relative; overflow-y: auto; flex: 1; min-height: 0; overscroll-behavior: contain; }
  .space { position: relative; }
  .body .row { position: absolute; left: 0; right: 0; border-bottom: 1px solid var(--line); }
  .body .row:hover { background: var(--sunken); }
  .body .row.wait { background: var(--sunken); }
  .body .row.sel { background: var(--accent-wash); }
  .row.gone .td:not(:first-child, :last-child) { color: var(--ink-2); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ink-2) 60%, transparent); }
  .row.gone [data-col='del'] { text-decoration: none; }
  .td { padding: 0 8px; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; height: 100%; display: flex; align-items: center; gap: 6px; box-sizing: border-box; min-width: 0; }
  .td.num { justify-content: flex-end; font-family: var(--font-num); font-variant-numeric: tabular-nums; }
  .td[tabindex] { cursor: default; }
  .td[tabindex]:focus-visible, .td[tabindex]:focus { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 4px; }
  .td.ro { color: var(--ink-2); }
  .txt { overflow: hidden; text-overflow: ellipsis; }
  .td input:not([type='checkbox']), .td select {
    width: 100%; box-sizing: border-box; font-family: inherit; font-size: var(--fs-input); height: 30px; padding: 2px 6px; border: 2px solid var(--accent); border-radius: 6px;
    background: var(--f-surface); color: var(--ink);
  }
  .td.num input { text-align: right; }
  .row.editing { z-index: 2; }
  .td.bad { overflow: visible; position: relative; }
  .td.bad :is(input, select) { border-color: var(--danger); }
  .cellerr {
    position: absolute; top: calc(100% - 2px); left: 4px; z-index: 3; padding: 3px 8px; border-radius: 6px; white-space: nowrap;
    font-size: 13px; font-weight: 700; background: var(--f-surface); color: var(--danger); border: 2px solid var(--danger);
  }
  input[type='checkbox'] { width: 16px; height: 16px; accent-color: var(--accent); cursor: pointer; }
  .who { font-weight: 700; }
  /* 支出 the quiet pill (the phone's), 精算 the accent's (its row's wash on the phone) */
  .kind { font-size: 13px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: var(--sunken); color: var(--ink-2); }
  .kind-s { background: var(--accent-wash); color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .tag { font-size: 13px; font-weight: 700; color: var(--danger); }
  .bal { font-size: 13px; }
  .saving { font-size: 13px; color: var(--ink-2); flex: none; }
  .hist { font: inherit; font-size: 13px; font-weight: 700; padding: 2px 8px; border-radius: 8px; border: 2px solid var(--edge); background: var(--f-surface); color: var(--ink); cursor: pointer; }
  .hist:hover { background: var(--sunken); }
  .empty { position: absolute; inset: 40px 0 auto; text-align: center; color: var(--ink-3); margin: 0; }
  .foot { flex: none; height: 40px; background: var(--bg); border-top: 2px solid var(--line); }
  .foot .span { grid-column: 3 / 10; justify-content: space-between; }
  .foot .td { font-size: 13px; }
  .foot strong { font-family: var(--font-num); }
  .soft { color: var(--ink-2); }
</style>
