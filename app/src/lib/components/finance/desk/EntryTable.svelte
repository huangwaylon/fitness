<script lang="ts">
  // The desk's table (DeskApp.svelte), spreadsheet style: rows drawn a window at a time (window.ts), a grid cursor and
  // range, a cell edited in place, many-cell changes previewed (gridPlan.ts, GridPreview.svelte) and sent as ONE batch.
  // docs/finance.md "The desktop"; the keys are listed in the shortcuts popover below.
  import { flushSync, tick, untrack } from 'svelte';
  import { isFinYen, type FinConfig, type FinEntry, type FinType } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { defaultSplitFor, percentOf, shareFor } from '#lib/finance/split.ts';
  import { localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import { abText, entryTitle, fieldLabel } from './labels.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { DeskSort, SortKey, Totals } from './filters.ts';
  import { opBatch, same, stalePlan, type Batch } from './batches.ts';
  import { CLEARABLE, GRID_COLS, cellText, cellWrite, inRange, isMulti, moveBy, parseBlock, rangeCols, rangeOf, rangeRows, rangeText, toBlock, withoutTitles, writable, type CellCol, type GridCol, type Pos } from './grid.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { clearWrites, columnWrites, fillWrites, pasteWrites, planWrites, sendable, type GridKind, type GridPlan, type Write } from './gridPlan.ts';
  import { newEntryId, newId } from '../source.ts';
  import { newDraft } from '../entryDraft.ts';
  import GridPreview from './GridPreview.svelte';

  interface Props {
    rows: FinEntry[];
    /** Every entry (the balance a plan previews). */
    all: readonly FinEntry[];
    bal: ReadonlyMap<string, number>;
    totals: Totals;
    names: Record<PersonId, string>;
    cats: string[];
    config: FinConfig;
    me: PersonId;
    today: string;
    sort: DeskSort;
    selected: Set<string>;
    pending: ReadonlySet<string>;
    onsort: (key: SortKey) => void;
    onselect: (next: Set<string>) => void;
    /** A batch sent (DeskApp's send: the status line, 未送信, ⌘Z). */
    onsend: (b: Batch) => Promise<void>;
    /** A slot's data now (a plan made over rows changed since is planned again). */
    current: (type: FinType, id: string) => Record<string, unknown> | null;
    onhistory: (e: FinEntry) => void;
    /** The control last pressed (DeskApp's: WebKit focuses no clicked button, so a blur can't say where the focus went). */
    pressed: () => HTMLElement | null;
  }
  let { rows, all, bal, totals, names, cats, config, me, today, sort, selected, pending, onsort, onselect, onsend, current, onhistory, pressed }: Props = $props();

  const NC = GRID_COLS.length;
  const NUM: readonly GridCol[] = ['ps', 'amt', 'bal'];
  /** The header: the checkbox, a title a column (sorting by it), the 履歴 column's (empty). */
  const HEADS: { key: SortKey | null; label: string; num?: boolean }[] = [
    { key: null, label: '' },
    ...GRID_COLS.map((c) => ({ key: c, label: fieldLabel(c), num: NUM.includes(c) })),
    { key: null, label: '' }
  ];

  let wrap = $state<HTMLElement>();
  let scroller = $state<HTMLElement>();
  let clip = $state<HTMLTextAreaElement>();
  let top = $state(0);
  let height = $state(600);
  /** The new-row line's index (one past the last row). */
  const NEW = $derived(rows.length);
  const { first, last } = $derived(rowWindow(top, height, rows.length, ROW_H));
  const shown = $derived(rows.slice(first, last));
  const page = $derived(Math.max(1, Math.floor(height / ROW_H) - 1));

  /** The cell with the keyboard and the range's other corner (the same cell: no range). */
  let cursor = $state<Pos>({ r: 0, c: 0 });
  let anchor = $state<Pos>({ r: 0, c: 0 });
  const range = $derived(rangeOf(anchor, cursor));
  const multi = $derived(isMulti(range));
  /** The open editor: its row (NEW: the new-row line), column, whether typing opened it (a text box replacing the
   *  value, any column), and whether it's the formula bar's (the cell then shows the draft as text). */
  let editing = $state<{ r: number; id: string | null; col: CellCol; typed: boolean; bar?: boolean } | null>(null);
  let draft = $state('');
  let refused = $state<{ value: string; error: string } | null>(null);
  const cellError = $derived(refused && refused.value === draft ? refused.error : null);
  /** The new-row line's entry as typed so far (kept till it's valid and sent, or Esc); `psSet`: its share typed (else
   *  the payer's default follows the payer). */
  let fresh = $state<FinEntry | null>(null);
  let psSet = false;
  // newDraft's defaults, as the 追加 dialog and the phone open (the old app's form: the first category, only a guess)
  const blank = (): FinEntry => ({ id: '', k: 'x', d: today, amt: 0, payer: me, ps: defaultSplitFor(config, me), desc: '', cat: newDraft(me, today, config).cat });
  const newRow = $derived(fresh ?? blank());
  /** The last row checked (shift-click ranges from it). */
  let checkAnchor = -1;
  let dragging = false;
  let help = $state(false);
  let helpBtn = $state<HTMLButtonElement>();
  /** Where the focus goes back to when the shortcuts close (the cell or the ? that opened them). */
  let helpFrom: HTMLElement | null = null;
  /** What a screen reader is told (edits, pastes, refusals). */
  let live = $state('');
  const say = (t: string): void => {
    live = live === t ? `${t}​` : t;
  };

  // ---- column widths (a header's grip; kept on this computer) ----
  const WKEY = 'island.money.desk.cols';
  const DEF: Record<string, string> = { d: '112px', desc: 'minmax(200px, 2.4fr)', cat: 'minmax(120px, 1fr)', payer: '104px', ps: '88px', amt: '112px', k: '104px', del: '80px', bal: '120px' };
  let widths = $state<Record<string, number>>(readJson<Record<string, number>>(localKV(), WKEY) ?? {});
  const cols = $derived(['56px', ...GRID_COLS.map((c) => (widths[c] ? `${widths[c]}px` : DEF[c])), '72px'].join(' '));
  function resize(ev: PointerEvent, col: GridCol): void {
    ev.preventDefault();
    ev.stopPropagation();
    const th = (ev.currentTarget as HTMLElement).parentElement!;
    const start = th.getBoundingClientRect().width, x0 = ev.clientX;
    const grip = ev.currentTarget as HTMLElement;
    grip.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => (widths = { ...widths, [col]: Math.max(48, Math.round(start + e.clientX - x0)) });
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      writeJson(localKV(), WKEY, widths);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  }
  function resetWidth(col: GridCol): void {
    const { [col]: _gone, ...rest } = widths;
    widths = rest;
    writeJson(localKV(), WKEY, widths);
  }

  // the cursor stays inside as the rows change; on the new-row line it stays there (a row added above moves it down)
  let lastLen = untrack(() => rows.length);
  $effect.pre(() => {
    const n = rows.length;
    untrack(() => {
      if (cursor.r === lastLen && n !== lastLen) cursor = anchor = { r: n, c: cursor.c };
      else if (cursor.r > n) cursor = anchor = { r: n, c: cursor.c };
      if (anchor.r > n) anchor = cursor;
      lastLen = n;
    });
  });

  const signed = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + formatYen(Math.abs(n));
  const entryAt = (r: number): FinEntry | undefined => (r === NEW ? newRow : rows[r]);

  /** A cell's value as its editor starts with it (and cellWrite reads it back). */
  function valueOf(e: FinEntry, col: CellCol): string {
    switch (col) {
      case 'd': return e.d;
      case 'desc': return e.desc;
      case 'cat': return e.cat;
      case 'payer': return e.payer;
      case 'ps': return String(percentOf(shareFor(e, 'A')));
      case 'amt': return e.amt ? String(e.amt) : '';
      case 'k': return e.k;
    }
  }

  // ---- the cursor ----
  const cellEl = (r: number, c: number) => scroller?.querySelector<HTMLElement>(`[data-r="${r}"] [data-c="${c}"]`);
  /** The cursor to `p` (`extend`: the range's anchor kept), scrolled to and focused. Leaving the new-row line with a
   *  valid entry sends it. */
  function setCursor(p: Pos, extend = false): void {
    if (cursor.r === NEW && p.r !== NEW && fresh && isFinYen(fresh.amt)) addFresh();
    cursor = p;
    if (!extend) anchor = p;
    reveal(p.r);
    void tick().then(() => cellEl(p.r, p.c)?.focus({ preventScroll: true }));
  }
  /** Row `r` scrolled into view (and drawn: the window follows at once, not on the scroll event). */
  function reveal(r: number): void {
    if (!scroller) return;
    const y = r * ROW_H;
    if (y < scroller.scrollTop) scroller.scrollTop = y;
    else if (y + ROW_H > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + ROW_H - scroller.clientHeight;
    top = scroller.scrollTop;
  }

  // ---- one cell's edit ----
  function startEdit(r: number, c: number, typed?: string): void {
    const e = entryAt(r);
    const col = GRID_COLS[c];
    if (!e) return;
    if (!writable(e, col)) return say(`${fieldLabel(col)} is read-only`);
    cursor = { r, c };
    reveal(r);
    editing = { r, id: r === NEW ? null : e.id, col, typed: typed !== undefined };
    draft = typed ?? valueOf(e, col);
    refused = null;
    // (focused at once, inside the key's own event: an IME's first key then composes in the editor)
    flushSync();
    const el = scroller?.querySelector<HTMLInputElement | HTMLSelectElement>('[data-desk-edit]');
    el?.focus();
    if (el instanceof HTMLInputElement && el.type === 'text') {
      if (typed === undefined) el.select();
      else el.setSelectionRange(el.value.length, el.value.length);
    }
  }

  /** The edit saved (when changed), then the cursor moved by `dir` (an arrow key's name). `every` (⌘Enter, a range):
   *  the value into every selected cell of the column, previewed. A refused value keeps the editor (focused again
   *  unless the focus left it: `blur`). */
  function commit(dir: string | null = null, blur = false, every = false): void {
    if (!editing) return;
    const { r, id, col } = editing;
    // (from every entry: a row another device's change moved out of the view still takes the edit)
    const e = r === NEW ? newRow : all.find((x) => x.id === id);
    if (!e) return void (editing = null);
    const out = cellWrite(e, col, draft, names, config);
    if ('skip' in out) return void (editing = null);
    if ('error' in out) {
      refused = { value: draft, error: out.error };
      if (!blur) void tick().then(() => wrap?.querySelector<HTMLElement>('[data-desk-edit]')?.focus());
      return;
    }
    editing = null;
    refused = null;
    if (every && multi && r !== NEW) return openPlan('multi', columnWrites(range, cursor.c, draft, rows));
    if (r === NEW) {
      const next = { ...out };
      if (col === 'ps') psSet = true;
      if (col === 'payer' && !psSet && next.k === 'x') next.ps = defaultSplitFor(config, next.payer);
      fresh = next;
      if (dir === 'ArrowDown') {
        if (isFinYen(next.amt)) return (addFresh(), setCursor({ r: NEW, c: cursor.c }));
        say('Enter an amount to add it');
        return setCursor({ r, c: cursor.c });
      }
    } else if (!same(e, out)) void onsend(opBatch(newId('dke'), `Edited: ${entryTitle(e)}`, 'fin_e', e, out));
    if (blur) return;
    setCursor((dir && moveBy(dir, false, { r, c: cursor.c }, NEW + 1, NC, page)) || { r, c: cursor.c });
  }
  function cancel(): void {
    editing = null;
    refused = null;
    setCursor(cursor, true);
  }

  /** The new-row line's entry sent as a new 支出 (or 精算), the line empty again. */
  function addFresh(): void {
    if (!fresh || !isFinYen(fresh.amt)) return;
    const e: FinEntry = { ...fresh, id: newEntryId() };
    fresh = null;
    psSet = false;
    void onsend(opBatch(newId('dkn'), `Added: ${e.desc || '(no memo)'}`, 'fin_e', null, e));
    say(`Added: ${e.d} ${e.desc} ${formatYen(e.amt)}`);
  }

  function editKeys(ev: KeyboardEvent): void {
    ev.stopPropagation();
    // (an IME's key: Safari ends the composition before the Return that picks a candidate, isComposing false, keyCode 229;
    // its Esc too: neither saves nor drops the cell)
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter') (ev.preventDefault(), commit(ev.shiftKey ? 'ArrowUp' : 'ArrowDown', false, ev.metaKey || ev.ctrlKey));
    else if (ev.key === 'Escape') (ev.preventDefault(), cancel());
    else if (ev.key === 'Tab') (ev.preventDefault(), commit(ev.shiftKey ? 'ArrowLeft' : 'ArrowRight'));
  }

  // ---- the grid's keys ----
  function gridKeys(ev: KeyboardEvent): void {
    // (a row's checkbox and 履歴 button keep their own keys)
    if (editing || ev.target instanceof HTMLInputElement || ev.target instanceof HTMLButtonElement || ev.target instanceof HTMLSelectElement) return;
    const meta = ev.metaKey || ev.ctrlKey;
    const k = ev.key;
    const { r, c } = cursor;
    const done = () => (ev.preventDefault(), ev.stopPropagation());
    const to = moveBy(k, meta, cursor, NEW + 1, NC, page);
    if (to) return (done(), setCursor(to, ev.shiftKey));
    if (meta && !ev.shiftKey && !ev.altKey) {
      const key = k.toLowerCase();
      if (key === 'c') return (done(), copy());
      if (key === 'v') return armPaste();
      if (key === 'd') return (done(), fill());
      if (key === 'a') return (done(), onselect(new Set(rows.map((x) => x.id))));
      return;
    }
    if (k === 'Tab' && !ev.altKey) {
      const nc = c + (ev.shiftKey ? -1 : 1);
      if (nc >= 0 && nc < NC) (done(), setCursor({ r, c: nc }));
      return;
    }
    if (k === 'Enter' || k === 'F2') {
      done();
      if (r === NEW && k === 'Enter' && fresh && isFinYen(fresh.amt)) return (addFresh(), setCursor({ r: NEW, c }));
      return startEdit(r, c);
    }
    if (k === 'Delete' || k === 'Backspace') return (done(), clear());
    if (k === 'Escape') {
      if (help) return void (done(), showHelp(false));
      if (multi) return (done(), setCursor(cursor));
      if (r === NEW && fresh) return void (done(), (fresh = null), (psSet = false), say('New row discarded'));
      return;
    }
    if (k === '?') return void (done(), showHelp(!help));
    if (k === ' ' && rows[r]) return (done(), toggle(r, ev.shiftKey));
    // typing: the cell's value replaced ("/" stays the search's); an IME's first key opens the editor and composes there
    if (k === 'Process' || ev.keyCode === 229) return startEdit(r, c, '');
    if (k.length === 1 && k !== '/' && !ev.altKey) return (done(), startEdit(r, c, k));
  }

  // ---- the mouse: a click the cursor, a drag or shift-click a range ----
  function down(ev: PointerEvent, r: number, c: number): void {
    if (ev.button !== 0 || (editing && editing.r === r && GRID_COLS[c] === editing.col)) return;
    if (editing) commit(null, true);
    dragging = true;
    setCursor({ r, c }, ev.shiftKey);
  }
  function over(r: number, c: number): void {
    if (dragging && (cursor.r !== r || cursor.c !== c)) cursor = { r, c };
  }

  function toggle(r: number, shift: boolean): void {
    const next = new Set(selected);
    const id = rows[r].id;
    const on = !next.has(id);
    if (shift && checkAnchor >= 0) for (let i = Math.min(checkAnchor, r); i <= Math.max(checkAnchor, r); i++) on ? next.add(rows[i].id) : next.delete(rows[i].id);
    else on ? next.add(id) : next.delete(id);
    checkAnchor = r;
    onselect(next);
  }
  const allOn = $derived(rows.length > 0 && rows.every((e) => selected.has(e.id)));

  // ---- the clipboard: ⌘C a range as TSV, ⌘V a block (the hidden box takes the browser's own paste) ----
  function copy(): void {
    const cells = rangeText(range, rows, names, bal);
    if (!cells.length) return;
    const text = toBlock(cells);
    const set = (e: ClipboardEvent) => (e.clipboardData?.setData('text/plain', text), e.preventDefault());
    document.addEventListener('copy', set, { capture: true });
    let ok = false;
    if (clip) {
      clip.value = text;
      clip.focus({ preventScroll: true });
      clip.select();
      try {
        ok = document.execCommand('copy');
      } catch { /* the clipboard API below */ }
    }
    document.removeEventListener('copy', set, { capture: true });
    if (!ok) void navigator.clipboard?.writeText(text).catch(() => {});
    setCursor(cursor, true);
    say(`Copied ${cells.length} × ${cells[0].length} cells`);
  }
  function armPaste(): void {
    if (!clip) return;
    clip.value = '';
    clip.focus({ preventScroll: true });
  }
  function onpaste(ev: ClipboardEvent): void {
    if (editing) return;
    const text = ev.clipboardData?.getData('text/plain') ?? '';
    ev.preventDefault();
    ev.stopPropagation();
    setCursor(cursor, true);
    paste(text);
  }
  function paste(text: string): void {
    const block = withoutTitles(parseBlock(text));
    if (!block.length) return;
    if (range.r0 >= NEW) return say('Can’t paste into the new row (type into it instead)');
    const { writes, beyond } = pasteWrites(block, { r: range.r0, c: range.c0 }, rows);
    openPlan('paste', writes, beyond);
  }

  // ---- many cells at once: previewed (a clear sent at once: memos and categories move no balance) ----
  let plan = $state<GridPlan | null>(null);
  let fixes = $state<Write[]>([]);
  function openPlan(kind: GridKind, writes: Write[], beyond = { rows: 0, cols: 0 }): void {
    const p = planWrites(kind, writes, all, names, config, newId(kind === 'clear' ? 'dkx' : 'dkg'), beyond);
    fixes = p.issues.map(({ error: _e, ...w }) => w);
    plan = p;
    say(`${p.batch.ops.length} ${p.batch.ops.length === 1 ? 'row changes' : 'rows change'}${p.issues.length ? `; ${p.issues.length} ${p.issues.length === 1 ? 'cell can’t' : 'cells can’t'} be read` : ''}`);
  }
  function fix(w: Write, text: string): void {
    if (!plan) return;
    const writes = plan.writes.map((x) => (x.id === w.id && x.col === w.col ? { ...x, text } : x));
    plan = planWrites(plan.kind, writes, all, names, config, plan.batch.id, plan.beyond);
  }
  async function sendPlan(p: GridPlan): Promise<void> {
    // (a row changed since, by another device: planned again over it and shown again, never written over it)
    if (stalePlan(p, current)) {
      plan = planWrites(p.kind, p.writes, all, names, config, newId(p.kind === 'clear' ? 'dkx' : 'dkg'), p.beyond);
      return say('Changed elsewhere, so the preview was updated');
    }
    plan = null;
    await onsend(p.batch);
    say(p.batch.label);
  }
  function fill(): void {
    const writes = fillWrites(range, rows, names);
    if (!writes.length) return say('Nothing to fill down');
    openPlan('fill', writes);
  }
  /** Delete: one row's memo / category emptied at once, more rows' previewed first. */
  function clear(): void {
    if (cursor.r === NEW && !multi) {
      const col = GRID_COLS[cursor.c];
      if (fresh && CLEARABLE.includes(col)) fresh = { ...fresh, [col]: '' };
      return;
    }
    const writes = clearWrites(range, rows);
    if (!writes.length) return say('Only memos and categories can be cleared');
    const p = planWrites('clear', writes, all, names, config, newId('dkx'));
    if (!sendable(p)) return say('Nothing to clear');
    if (p.batch.ops.length > 1) return openPlan('clear', writes);
    void onsend(p.batch);
    say(`Cleared memos and categories in ${p.batch.ops.length} ${p.batch.ops.length === 1 ? 'row' : 'rows'}`);
  }
  const rowLabel = (id: string): string => {
    const e = rows.find((x) => x.id === id);
    return e ? entryTitle(e) : id;
  };
  /** The shortcuts shown or hidden; shown, the focus on their ✕; hidden, back where it was. */
  function showHelp(on: boolean): void {
    if (on === help) return;
    help = on;
    if (on) {
      const a = document.activeElement;
      helpFrom = a instanceof HTMLElement && a !== document.body ? a : helpBtn ?? null;
      void tick().then(() => wrap?.querySelector<HTMLElement>('[data-desk-shortcuts] .x')?.focus());
    } else (helpFrom?.isConnected ? helpFrom : helpBtn)?.focus();
  }

  /** An editing control focused and its text chosen as it appears (a typed start keeps the caret at the end). */
  function grab(el: HTMLInputElement | HTMLSelectElement): void {
    queueMicrotask(() => {
      if (document.activeElement === el) return;
      el.focus();
      if (el instanceof HTMLInputElement && el.type === 'text' && !editing?.typed) el.select();
    });
  }
  const cellId = (r: number, c: number) => `desk-cell-${r}-${c}`;

  // ---- the formula bar: the name box (F12, B3:F12) and the cursor cell's text, edited there through commit ----
  const LETTERS = 'ABCDEFGHIJ';
  const ref = (r: number, c: number) => `${LETTERS[c]}${r + 1}`;
  const refText = $derived(multi ? `${ref(range.r0, range.c0)}:${ref(range.r1, range.c1)}` : ref(cursor.r, cursor.c));
  const curEntry = $derived(entryAt(cursor.r));
  const curCol = $derived(GRID_COLS[cursor.c]);
  const barText = $derived.by(() => {
    const e = curEntry;
    if (!e) return '';
    if (cursor.r === NEW) return curCol === 'del' || curCol === 'bal' || (curCol === 'amt' && !e.amt) ? '' : cellText(e, curCol, names);
    return cellText(e, curCol, names, bal.get(e.id));
  });
  const barWritable = $derived(!!curEntry && writable(curEntry, curCol));
  /** The bar focused on a writable cell: its edit opens (the draft the cell's text, as a copy writes it). */
  function barFocus(): void {
    if (!barWritable || editing?.bar) return;
    if (editing) commit(null, true);
    const e = entryAt(cursor.r)!;
    editing = { r: cursor.r, id: cursor.r === NEW ? null : e.id, col: GRID_COLS[cursor.c] as CellCol, typed: false, bar: true };
    draft = barText;
    refused = null;
  }
  /** The bar left: saved, unless a toolbar control took the press (Undo, Add, a filter, a tab: the draft dropped, never
   *  sent under it; WebKit focuses no clicked button, so the press says where). */
  function barBlur(ev: FocusEvent): void {
    if (!editing?.bar) return;
    const to = (ev.relatedTarget as Element | null) ?? (document.activeElement === ev.currentTarget ? null : pressed());
    if (to?.closest('[data-desk-tools], [data-desk-top], footer.status')) return void ((editing = null), (refused = null));
    commit(null, true);
  }

  // ---- Sum of the range's amounts ----
  const AMT = GRID_COLS.indexOf('amt');
  const sum = $derived.by(() => {
    if (!multi || range.c0 > AMT || range.c1 < AMT) return null;
    let n = 0;
    for (let r = range.r0; r <= Math.min(range.r1, rows.length - 1); r++) n += rows[r].amt;
    return n;
  });

  // ---- the fill handle: dragged down, the range grows down; let go, the fill (⌘D) previewed ----
  // (the window's listeners, not pointer capture: rows scrolled away unmount)
  function fillStart(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const g0 = range;
    const c = cursor.c;
    const other = c === g0.c0 ? g0.c1 : g0.c0;
    let last = g0.r1;
    const move = (e: PointerEvent) => {
      if (!scroller) return;
      const y = e.clientY - scroller.getBoundingClientRect().top + scroller.scrollTop;
      const r = Math.max(g0.r0, Math.min(rows.length - 1, Math.floor(y / ROW_H)));
      if (r === last) return;
      last = r;
      cursor = { r: g0.r0, c };
      anchor = { r, c: other };
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (last > g0.r1) fill();
      else setCursor(cursor, true);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }
</script>

<svelte:window onpointerup={() => (dragging = false)} />

{#snippet editor(e: FinEntry, col: CellCol, typed: boolean)}
  {#if typed || col === 'desc' || col === 'amt' || col === 'ps' || col === 'd'}
    <input type={col === 'd' && !typed ? 'date' : 'text'} inputmode={col === 'amt' || col === 'ps' ? 'numeric' : undefined} bind:value={draft} use:grab
      list={col === 'cat' ? 'desk-cats' : undefined} onkeydown={editKeys} onblur={() => commit(null, true)} aria-label={fieldLabel(col)}
      aria-invalid={cellError ? 'true' : undefined} aria-describedby={cellError ? 'desk-cell-error' : undefined} autocomplete="off" spellcheck="false" data-desk-edit />
  {:else if col === 'cat'}
    <select bind:value={draft} use:grab onkeydown={editKeys} onblur={() => commit(null, true)} aria-label={fieldLabel(col)} data-desk-edit>
      <option value="">Uncategorized</option>
      {#each [...new Set([...cats, e.cat].filter(Boolean))] as x (x)}<option value={x}>{x}</option>{/each}
    </select>
  {:else if col === 'payer'}
    <select bind:value={draft} use:grab onkeydown={editKeys} onblur={() => commit(null, true)} aria-label={fieldLabel(col)} data-desk-edit>
      <option value="A">{names.A}</option><option value="B">{names.B}</option>
    </select>
  {:else}
    <select bind:value={draft} use:grab onkeydown={editKeys} onblur={() => commit(null, true)} aria-label={fieldLabel(col)} data-desk-edit>
      <option value="x">Expense</option><option value="s">Settlement</option>
    </select>
  {/if}
  {#if cellError}<span class="cellerr" id="desk-cell-error" role="alert" data-desk-cell-error>{cellError}</span>{/if}
{/snippet}

{#snippet value(e: FinEntry, col: GridCol, b: number | undefined)}
  {#if col === 'd'}<span class="v">{e.d}</span>
  {:else if col === 'desc'}<span class="v">{e.desc}</span>{#if pending.has(e.id)}<span class="saving">Saving…</span>{/if}
  {:else if col === 'cat'}<span class="v">{e.cat}</span>
  {:else if col === 'payer'}<span class="v who-{e.payer}">{names[e.payer]}</span>
  {:else if col === 'ps'}<span class="v">{e.k === 's' ? '—' : abText(e)}</span>
  {:else if col === 'amt'}<span class="v">{formatYen(e.amt)}</span>
  {:else if col === 'k'}<span class="v kind-{e.k}">{e.k === 's' ? 'Settlement' : 'Expense'}</span>
  {:else if col === 'del'}{#if e.del !== undefined}<span class="v tag">Deleted</span>{/if}
  {:else}<span class="v">{b === undefined ? '' : signed(b)}</span>
  {/if}
{/snippet}

{#snippet handle()}
  <!-- svelte-ignore a11y_no_static_element_interactions (a mouse's handle; ⌘D is the key) -->
  <span class="fill" title="Drag down to fill (⌘D)" aria-hidden="true" onpointerdown={fillStart} data-desk-fill></span>
{/snippet}

<div class="wrap" bind:this={wrap} style:--cols={cols} style:--row-h="{ROW_H}px">
  <!-- the formula bar: the name box, the cursor cell's text (edited here as in the cell), the shortcuts' ? -->
  <div class="fbar" data-desk-bar>
    <span class="ref" aria-label="Selected cells" data-desk-ref>{refText}</span>
    <input class="fx" value={editing?.bar ? draft : barText} readonly={!barWritable} aria-label="{fieldLabel(curCol)}, row {cursor.r + 1}"
      aria-invalid={editing?.bar && cellError ? 'true' : undefined} aria-describedby={editing?.bar && cellError ? 'desk-cell-error' : undefined}
      autocomplete="off" spellcheck="false" onfocus={barFocus} onblur={barBlur} oninput={(e) => editing?.bar && (draft = e.currentTarget.value)}
      onkeydown={(e) => editing?.bar && editKeys(e)} data-desk-edit={editing?.bar || undefined} />
    {#if editing?.bar && cellError}<span class="cellerr barerr" id="desk-cell-error" role="alert" data-desk-cell-error>{cellError}</span>{/if}
    <button type="button" class="helpbtn" bind:this={helpBtn} aria-label="Keyboard shortcuts" aria-expanded={help} onclick={() => showHelp(!help)} data-desk-help>?</button>
  </div>

  <div class="table" role="grid" aria-rowcount={rows.length + 3} aria-colcount={HEADS.length} aria-multiselectable="true" aria-label="Entries (arrows move, type to edit, ? for shortcuts)"
    data-desk-table data-rows={rows.length}>
    <div class="head">
      <!-- the column letters (the name box's), the cursor's lit -->
      <div class="row letters" aria-hidden="true">
        <span class="corner"></span>
        {#each GRID_COLS as col, c (col)}<span class="lt" class:on={cursor.c === c}>{LETTERS[c]}</span>{/each}
        <span></span>
      </div>
      <div class="row labels" role="row" aria-rowindex="1">
        {#each HEADS as h, i (i)}
          <div class="th" class:num={h.num} role="columnheader" aria-colindex={i + 1} aria-sort={h.key && sort.key === h.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
            title={h.key === 'bal' ? `The balance up to that row (+: ${names.B} owes ${names.A})` : h.key === 'ps' ? `${names.A} : ${names.B} (%)` : undefined}>
            {#if i === 0}
              <input type="checkbox" aria-label="Select all shown" checked={allOn} onchange={() => onselect(allOn ? new Set() : new Set(rows.map((e) => e.id)))} data-desk-all />
            {:else if h.key}
              <button type="button" class="sort" onclick={() => onsort(h.key!)} data-sort={h.key}>
                {h.label}{#if sort.key === h.key}<span class="arrow" aria-hidden="true">{sort.dir === 1 ? '▲' : '▼'}</span>{/if}
              </button>
              <!-- svelte-ignore a11y_no_static_element_interactions (a mouse's grip; the widths have defaults) -->
              <span class="grip" title="Drag to resize (double-click to reset)" onpointerdown={(ev) => resize(ev, GRID_COLS[i - 1])} ondblclick={() => resetWidth(GRID_COLS[i - 1])}
                data-grip={GRID_COLS[i - 1]}></span>
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="body" class:ranging={multi} bind:this={scroller} bind:clientHeight={height} onscroll={() => (top = scroller!.scrollTop)} onkeydown={gridKeys} {onpaste} role="rowgroup">
      <div class="space" style:height="{(rows.length + 1) * ROW_H}px">
        {#each shown as e, i (e.id)}
          {@const r = first + i}
          {@const b = bal.get(e.id)}
          <div class="row" role="row" aria-rowindex={r + 2} aria-selected={selected.has(e.id)} style:top="{r * ROW_H}px"
            class:sel={selected.has(e.id)} class:here={cursor.r === r} class:tail={r === range.r1} class:editing={editing?.r === r} class:gone={e.del !== undefined} class:wait={pending.has(e.id)} data-r={r} data-id={e.id}>
            <div class="td gut" role="gridcell" aria-colindex="1">
              <input type="checkbox" aria-label="Select {entryTitle(e)}" checked={selected.has(e.id)}
                onclick={(ev) => toggle(r, ev.shiftKey)} data-desk-check /><span class="rn" aria-hidden="true">{r + 1}</span>
            </div>
            {#each GRID_COLS as col, c (col)}
              {@const on = editing?.r === r && editing.col === col}
              {@const inr = multi && inRange(range, r, c)}
              {@const cur = cursor.r === r && cursor.c === c}
              <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (the grid's keys: gridKeys) -->
              <div class="td c-{col}" id={cellId(r, c)} class:num={NUM.includes(col)} class:open={on && !editing?.bar}
                class:ro={!writable(e, col)} class:bad={on && !!cellError} class:cur class:inr class:hcell={!editing && r === range.r1 && c === range.c1}
                class:et={inr && r === range.r0} class:eb={inr && r === range.r1} class:el={inr && c === range.c0} class:er={inr && c === range.c1}
                role="gridcell" aria-colindex={c + 2} aria-selected={inr || undefined} tabindex={cur ? 0 : -1}
                data-c={c} data-col={col} onpointerdown={(ev) => down(ev, r, c)} onpointerenter={() => over(r, c)} ondblclick={() => startEdit(r, c)} aria-readonly={!writable(e, col)}>
                {#if on && editing?.bar}<span class="v">{draft}</span>
                {:else if on && writable(e, col)}{@render editor(e, col, editing!.typed)}
                {:else}{@render value(e, col, b)}{/if}{#if !editing && r === range.r1 && c === range.c1}{@render handle()}{/if}
              </div>
            {/each}
            <div class="td" role="gridcell" aria-colindex={NC + 2}>
              <button type="button" class="hist" aria-label="History of {e.d} {e.desc}" title="History" onclick={() => onhistory(e)} data-desk-history>History</button>
            </div>
          </div>
        {/each}
        <!-- the new-row line: typing here makes a new 支出 (today, paid by me, my default share, the first category: newDraft's), sent once it has an
             amount and Enter is pressed or the cursor leaves the line; Esc drops it -->
        <div class="row new" class:drafting={!!fresh} class:here={cursor.r === NEW} class:editing={editing?.r === NEW} role="row" aria-rowindex={NEW + 2} style:top="{NEW * ROW_H}px" data-r={NEW} data-desk-new>
          <div class="td gut plus" role="gridcell" aria-colindex="1" aria-hidden="true">＋</div>
          {#each GRID_COLS as col, c (col)}
            {@const on = editing?.r === NEW && editing.col === col}
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (the grid's keys: gridKeys) -->
            <div class="td c-{col}" id={cellId(NEW, c)} class:num={col === 'ps' || col === 'amt'} class:open={on && !editing?.bar} class:ro={!writable(newRow, col)} class:bad={on && !!cellError}
              class:cur={cursor.r === NEW && cursor.c === c}
              role="gridcell" aria-colindex={c + 2} tabindex={cursor.r === NEW && cursor.c === c ? 0 : -1} data-c={c} data-col={col}
              onpointerdown={(ev) => down(ev, NEW, c)} ondblclick={() => startEdit(NEW, c)} aria-readonly={!writable(newRow, col)}>
              {#if on && editing?.bar}<span class="v">{draft}</span>
              {:else if on}{@render editor(newRow, col, editing!.typed)}
              {:else if col === 'desc' && !fresh}<span class="v hint">New row (type to add)</span>
              {:else if col === 'amt' && !newRow.amt}<span class="v hint">Amount</span>
              {:else if col === 'del' || col === 'bal'}{''}
              {:else}<span class="v soft">{@render value(newRow, col, undefined)}</span>
              {/if}
            </div>
          {/each}
          <div class="td" role="gridcell" aria-colindex={NC + 2}></div>
        </div>
      </div>
      {#if !rows.length}<p class="empty" data-desk-empty>No entries match</p>{/if}
    </div>
    <datalist id="desk-cats">{#each cats as x (x)}<option value={x}></option>{/each}</datalist>
    <!-- the browser's own copy and paste land here (a cell isn't a text box: Safari copies and pastes only in one) -->
    <textarea class="clip" bind:this={clip} tabindex="-1" aria-hidden="true" {onpaste} onkeyup={() => setCursor(cursor, true)} data-desk-clip></textarea>

    <div class="row foot" role="row" aria-rowindex={rows.length + 3} data-desk-totals>
      <div class="td" role="gridcell"></div>
      <div class="td" role="gridcell"><strong>{totals.rows} {totals.rows === 1 ? 'row' : 'rows'}</strong></div>
      <div class="td span" role="gridcell">
        <span>Spent <strong data-total-spend={totals.spend}>{formatYen(totals.spend)}</strong>
          {#if totals.settled} · Settled <strong>{formatYen(totals.settled)}</strong>{/if}
          {#if totals.deleted} · <span class="soft">{totals.deleted} deleted</span>{/if}</span>
        <span class="sel-info">
          {#if multi}<span class="soft" data-desk-range>{rangeRows(range)}×{rangeCols(range)}</span>{/if}
          {#if sum !== null}<span data-desk-sum={sum}>Sum <strong>{formatYen(sum)}</strong></span>{/if}
          <span class="soft" title="What these filtered rows move the balance by">Balance effect</span>
        </span>
      </div>
      <div class="td num bal" role="gridcell" data-total-net={totals.net}>{signed(totals.net)}</div>
      <div class="td" role="gridcell"></div>
    </div>
  </div>

  {#if help}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Esc closes it) -->
    <div class="help" role="dialog" aria-label="Keyboard shortcuts" tabindex="-1" data-desk-shortcuts
      onkeydown={(ev) => ev.key === 'Escape' && (ev.preventDefault(), ev.stopPropagation(), showHelp(false))}>
      <div class="helphead"><strong>Keyboard shortcuts</strong><button type="button" class="x" aria-label="Close" onclick={() => showHelp(false)}>Close</button></div>
      <dl>
        <dt>↑ ↓ ← →</dt><dd>Move (⌘ to the edge, Home / End to the row’s ends, PageUp / PageDown)</dd>
        <dt>Shift + arrows / drag</dt><dd>Select a range (or Shift + click)</dd>
        <dt>Type</dt><dd>Edit, replacing the value</dd>
        <dt>Enter / F2</dt><dd>Edit, keeping the value (or double-click, or the bar above)</dd>
        <dt>Enter / Shift + Enter</dt><dd>Save and move down / up</dd>
        <dt>Tab / Shift + Tab</dt><dd>Save and move right / left</dd>
        <dt>Esc</dt><dd>Stop editing, clear the range</dd>
        <dt>Delete</dt><dd>Clear memos and categories (rows stay)</dd>
        <dt>⌘C / ⌘V</dt><dd>Copy / paste the range (works with spreadsheets; previewed first)</dd>
        <dt>⌘D</dt><dd>Fill down from the top cell (or drag the cell’s corner down)</dd>
        <dt>⌘Enter</dt><dd>Put the typed value in the whole column of the range</dd>
        <dt>⌘Z</dt><dd>Undo (a paste all at once)</dd>
        <dt>Space / ⌘A</dt><dd>Select the row / all shown</dd>
        <dt>/</dt><dd>Search</dd>
      </dl>
    </div>
  {/if}
  <div class="vh" aria-live="polite" data-grid-live>{live}</div>
</div>

<GridPreview {plan} {fixes} {names} {rowLabel} onfix={fix} onsend={(p) => void sendPlan(p)} onclose={() => ((plan = null), setCursor(cursor, true))} />

<style>
  /* (お金's palette, set on the desk: ../fin-palette.css) Sheets' grid in it: white cells, 1px --line gridlines on every
     cell's right and bottom, square, full width; a frozen head (the letters over the titles); the cursor 2px of the
     accent with its fill handle, a range the accent's wash in a 1px edge; no row hover; money's direction never in a hue
     (the old app's rule) */
  .wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .fbar { flex: none; display: flex; align-items: center; height: 32px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--f-surface); position: relative; }
  .ref {
    flex: none; width: 80px; box-sizing: border-box; height: 100%; display: flex; align-items: center; padding: 0 8px; border-right: 1px solid var(--line);
    font-size: 13px; color: var(--ink); white-space: nowrap; overflow: hidden;
  }
  .fx { flex: 1; min-width: 0; height: 100%; box-sizing: border-box; border: 0; border-radius: 0; padding: 0 10px; font-family: inherit; font-size: var(--fs-input); color: var(--ink); background: transparent; }
  .fx:focus { outline: none; box-shadow: inset 0 0 0 2px var(--accent); }
  .fx[readonly] { color: var(--ink-2); }
  .fx[readonly]:focus { box-shadow: inset 0 0 0 1px var(--edge); }
  .fx[aria-invalid='true'] { box-shadow: inset 0 0 0 2px var(--danger); }
  .helpbtn {
    flex: none; width: 24px; height: 24px; margin: 0 8px; padding: 0; justify-content: center; border-radius: 50%; font-weight: 600;
  }
  .table { position: relative; display: flex; flex-direction: column; min-height: 0; flex: 1; background: var(--f-surface); }
  .row { display: grid; grid-template-columns: var(--cols); align-items: stretch; height: var(--row-h); box-sizing: border-box; }
  .head { flex: none; position: relative; z-index: 3; background: var(--bg); box-shadow: 0 2px 4px -2px var(--scrim); }
  .letters { height: 20px; }
  .letters > span {
    display: flex; align-items: center; justify-content: center; font-size: 13px; line-height: 1; color: var(--ink-3); border-right: 1px solid var(--line); border-bottom: 1px solid var(--line);
  }
  .letters .lt.on { background: var(--sunken); color: var(--ink); }
  .letters .lt.on { box-shadow: inset 0 -2px 0 var(--accent); }
  .th {
    position: relative; padding: 0 8px; font-size: 13px; font-weight: 600; color: var(--ink-2); white-space: nowrap; display: flex; align-items: center; box-sizing: border-box;
    border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); min-width: 0;
  }
  .th.num { justify-content: flex-end; }
  .sort { all: unset; cursor: pointer; display: inline-flex; gap: 4px; align-items: center; overflow: hidden; text-overflow: ellipsis; }
  .sort:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .arrow { font-size: 13px; color: var(--ink-3); }
  .grip { position: absolute; top: 0; bottom: 0; right: -3px; width: 6px; cursor: col-resize; z-index: 1; }
  .grip:hover { background: var(--accent); }
  .body { position: relative; overflow-y: auto; flex: 1; min-height: 0; overscroll-behavior: contain; }
  .space { position: relative; }
  .body .row { position: absolute; left: 0; right: 0; }
  .body .row:is(.here, .tail) { z-index: 1; }
  .body .row.wait { background: var(--sunken); }
  .body .row.sel { background: var(--accent-wash); }
  .row.gone .td:not(:first-child, :last-child) { color: var(--ink-2); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ink-2) 60%, transparent); }
  .row.gone [data-col='del'] { text-decoration: none; }
  .td {
    position: relative; padding: 0 8px; font-size: 14px; white-space: nowrap; overflow: hidden; display: flex; align-items: center; gap: 6px; box-sizing: border-box; min-width: 0;
    border-right: 1px solid var(--line); border-bottom: 1px solid var(--line);
  }
  .v { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .body .td[data-c] { user-select: none; -webkit-user-select: none; cursor: cell; }
  .td.num { justify-content: flex-end; }
  .td.cur { box-shadow: inset 0 0 0 2px var(--accent); }
  .td:is(.cur, .hcell) { overflow: visible; }
  .td[tabindex]:focus { outline: none; }
  /* a range: the accent's wash, its outer edges 1px of the accent (each edge's width a custom property); the cursor in it
     stays white */
  .td.inr {
    --t: 0px; --b: 0px; --l: 0px; --r: 0px; background: var(--accent-wash);
    box-shadow: inset 0 var(--t) 0 var(--accent), inset 0 calc(-1 * var(--b)) 0 var(--accent), inset var(--l) 0 0 var(--accent), inset calc(-1 * var(--r)) 0 0 var(--accent);
  }
  .td.inr.et { --t: 1px; }
  .td.inr.eb { --b: 1px; }
  .td.inr.el { --l: 1px; }
  .td.inr.er { --r: 1px; }
  .td.inr.cur { box-shadow: inset 0 0 0 2px var(--accent); background: var(--f-surface); }
  /* the fill handle: 7×7 of the accent at the cursor's corner, a white ring */
  .fill {
    position: absolute; right: -4px; bottom: -4px; width: 7px; height: 7px; z-index: 2; background: var(--accent); box-shadow: 0 0 0 1px var(--f-surface); cursor: crosshair;
  }
  .td.ro { color: var(--ink-2); }
  .gut { padding: 0 6px; gap: 6px; background: var(--bg); }
  .rn { flex: 1; text-align: right; font-size: 13px; color: var(--ink-3); }
  .here .gut { background: var(--sunken); box-shadow: inset -2px 0 0 var(--accent); }
  .here .rn { color: var(--ink); }
  .sel .gut { background: var(--accent-wash); }
  .sel .rn { color: var(--ink-2); }
  /* the editor fills the cell: square, 2px of the accent inside */
  .td.open { padding: 0; overflow: visible; }
  .td input:not([type='checkbox']), .td select {
    width: 100%; height: 100%; box-sizing: border-box; margin: 0; font-family: inherit; font-size: var(--fs-input); padding: 0 6px; border: 0; border-radius: 0;
    box-shadow: inset 0 0 0 2px var(--accent); background: var(--f-surface); color: var(--ink); user-select: text; -webkit-user-select: text; outline: none;
  }
  .td.num input { text-align: right; }
  .row.editing { z-index: 2; }
  .td.bad { overflow: visible; }
  .td.bad :is(input, select) { box-shadow: inset 0 0 0 2px var(--danger); }
  .cellerr {
    position: absolute; top: 100%; left: 0; z-index: 4; padding: 3px 8px; white-space: nowrap;
    font-size: 13px; font-weight: 600; background: var(--f-surface); color: var(--danger); border: 1px solid var(--danger);
  }
  .barerr { left: 80px; }
  input[type='checkbox'] { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); cursor: pointer; flex: none; }
  .kind-s { color: var(--accent); }
  .tag { color: var(--danger); }
  .saving { font-size: 13px; color: var(--ink-2); flex: none; }
  .hist { all: unset; font-size: 13px; color: var(--ink-2); cursor: pointer; padding: 0 2px; }
  .hist:hover { color: var(--ink); text-decoration: underline; }
  .hist:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .row.new { background: var(--f-surface); }
  .row.new.drafting { background: var(--accent-wash); }
  .plus { color: var(--ink-3); justify-content: center; }
  .hint { color: var(--ink-3); }
  .empty { position: absolute; inset: 40px 0 auto; text-align: center; color: var(--ink-3); margin: 0; }
  .clip { position: absolute; left: -9999px; top: 0; width: 1px; height: 1px; opacity: 0; }
  .foot { flex: none; height: 32px; background: var(--bg); border-top: 1px solid var(--line); }
  .foot .td { font-size: 13px; border-bottom: 0; }
  .foot strong { font-weight: 600; }
  .foot .span { grid-column: 3 / 10; justify-content: space-between; }
  .sel-info { display: inline-flex; gap: 14px; align-items: center; }
  .soft { color: var(--ink-2); }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .help {
    position: absolute; top: 36px; right: 8px; z-index: 6; width: 440px; max-height: calc(100% - 52px); overflow: auto; padding: 12px 14px; background: var(--f-surface);
    border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow-overlay); font-size: 13px;
  }
  .helphead { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .helphead strong { font-weight: 600; font-size: 14px; }
  .help dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 12px; margin: 0; }
  .help dt { font-weight: 600; white-space: nowrap; }
  .help dd { margin: 0; color: var(--ink-2); }
</style>
