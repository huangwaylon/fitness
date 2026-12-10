<script lang="ts">
  // The desk's table (DeskApp.svelte), spreadsheet style: rows drawn a window at a time (window.ts), a grid cursor and
  // range, the keys (gridNav.ts) and the mouse. What they do is the controllers': one cell edited in place
  // (cellEdit.svelte.ts), the range's ticks, clipboard and many-cell changes previewed and sent as ONE batch
  // (gridOps.svelte.ts, gridPlan.ts, GridPreview.svelte); the formula bar FormulaBar.svelte, the shortcuts
  // GridShortcuts.svelte. docs/finance.md "The desktop".
  import { flushSync, onMount, tick, untrack } from 'svelte';
  import { type FinConfig, type FinEntry, type FinType } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import { entryTitle, fieldLabel, splitText } from './labels.ts';
  import Icon from '../../ui/Icon.svelte';
  import type { PersonId } from '#lib/types.ts';
  import type { DeskSort, SortKey, Totals } from './filters.ts';
  import type { Batch } from './batches.ts';
  import { COL_LETTERS as LETTERS, cellText, gridCols, inRange, isMulti, nameBox, rangeCols, rangeOf, rangeRows, rangeSum, writable, type CellCol, type GridCol, type Pos } from './grid.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { gridKey, navInCols, navInRows } from './gridNav.ts';
  import { colResize } from './colResize.ts';
  import FormulaBar from './FormulaBar.svelte';
  import GridPreview from './GridPreview.svelte';
  import GridShortcuts from './GridShortcuts.svelte';
  import CatPicker from './CatPicker.svelte';
  import { CellEdit, hasAmount } from './cellEdit.svelte.ts';
  import { GridOps } from './gridOps.svelte.ts';
  import type { GridHost } from './gridHost.ts';

  interface Props {
    rows: FinEntry[];
    /** Every entry (the balance a plan previews). */
    all: readonly FinEntry[];
    bal: ReadonlyMap<string, number>;
    totals: Totals;
    names: Record<PersonId, string>;
    /** Settings' categories (the only ones a cell takes, a row's own unchanged aside: catPick.ts). */
    cats: readonly string[];
    config: FinConfig;
    me: PersonId;
    today: string;
    sort: DeskSort;
    selected: Set<string>;
    /** Deleted rows shown (the 状態 column with them). */
    showDel: boolean;
    /** The id column shown (read only, last). */
    showId?: boolean;
    /** The entries linked to a bank line (their Bank tag). */
    linked?: ReadonlyMap<string, string>;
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
    /** Edit on (DeskApp's toggle); off, view only: the cursor, ranges, ⌘C, sort and History, nothing written. */
    editable: boolean;
    /** An edit tried in view only (a key, a double-click, a paste): DeskApp's hint. */
    onlocked: () => void;
  }
  let { rows, all, bal, totals, names, cats, config, me, today, sort, selected, showDel, showId = false, linked = new Map(), pending, onsort, onselect, onsend, current, onhistory, pressed, editable, onlocked }: Props = $props();

  /** The columns shown (状態 with the deleted rows). */
  const COLS = $derived(gridCols(showDel, showId));
  const NC = $derived(COLS.length);
  const NUM: readonly GridCol[] = ['ps', 'amt', 'bal'];
  /** The header: the checkbox, then a title a column (sorting by it). */
  const HEADS = $derived<{ key: SortKey | null; label: string; num?: boolean }[]>([
    { key: null, label: '' },
    ...COLS.map((c) => ({ key: c, label: fieldLabel(c), num: NUM.includes(c) }))
  ]);
  /** Rows ticked: the cell cursor hidden and the bar empty (the toolbar acts on the ticked rows). */
  const ticking = $derived(selected.size > 0);

  let wrap = $state<HTMLElement>();
  let scroller = $state<HTMLElement>();
  let clip = $state<HTMLTextAreaElement>();
  let top = $state(0);
  let height = $state(600);
  /** The new-row line's index (one past the last row; in view only no such line). */
  const NEW = $derived(rows.length);
  /** The rows the cursor moves over (the new-row line's only in Edit). */
  const NR = $derived(editable ? NEW + 1 : rows.length);
  const { first, last } = $derived(rowWindow(top, height, rows.length, ROW_H));
  const shown = $derived(rows.slice(first, last));
  const page = $derived(Math.max(1, Math.floor(height / ROW_H) - 1));

  /** The cell with the keyboard and the range's other corner (the same cell: no range). */
  let cursor = $state<Pos>({ r: 0, c: 0 });
  let anchor = $state<Pos>({ r: 0, c: 0 });
  const range = $derived(rangeOf(anchor, cursor));
  const multi = $derived(isMulti(range));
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

  // ---- the controllers: one cell's edit, the range's ticks, clipboard and plans ----
  const host: GridHost = {
    get rows() { return rows; }, get all() { return all; }, get bal() { return bal; }, get names() { return names; }, get cats() { return cats; },
    get config() { return config; }, get me() { return me; }, get today() { return today; }, get selected() { return selected; }, get editable() { return editable; },
    get cols() { return COLS; }, get NEW() { return NEW; }, get page() { return page; },
    get cursor() { return cursor; }, set cursor(p) { cursor = p; }, get anchor() { return anchor; }, set anchor(p) { anchor = p; },
    get range() { return range; }, get multi() { return multi; },
    setCursor: (p, extend) => setCursor(p, extend), reveal: (r) => reveal(r), say, onsend: (b) => onsend(b), onselect: (n) => onselect(n), onlocked: () => onlocked(),
    current: (t, id) => current(t, id), pressed: () => pressed(),
    get wrap() { return wrap; }, get scroller() { return scroller; }, get clip() { return clip; }
  };
  const edit = new CellEdit(host);
  const ops = new GridOps(host, edit.clearFresh);
  edit.ops = ops;

  // ---- column widths (a header's grip; kept on this computer) ----
  const WKEY = DEVICE.moneyDeskCols;
  // (fits 1024px wide with no sideways scroll: the memo and the category give way)
  const DEF: Record<string, string> = { d: '100px', desc: 'minmax(140px, 1fr)', cat: '150px', payer: '96px', ps: '88px', amt: '104px', del: '80px', bal: '112px', id: '280px' };
  let widths = $state<Record<string, number>>(readJson<Record<string, number>>(localKV(), WKEY) ?? {});
  const cols = $derived(['72px', ...COLS.map((c) => (widths[c] ? `${widths[c]}px` : DEF[c]))].join(' '));
  /** A header grip's drag (colResize): the column's width as it goes, kept once let go. */
  const resizing = (col: GridCol) => ({ onwidth: (px: number) => (widths = { ...widths, [col]: px }), ondone: () => writeJson(localKV(), WKEY, widths) });
  function resetWidth(col: GridCol): void {
    const { [col]: _gone, ...rest } = widths;
    widths = rest;
    writeJson(localKV(), WKEY, widths);
  }

  // the cursor stays inside as the rows change; on the new-row line it stays there (a row added above moves it down);
  // in view only, on the last row
  let lastLen = untrack(() => rows.length);
  /** The cursor and anchor as gridNav.ts keeps them (navInRows, navInCols): set only when they moved. */
  function keepNav(next: { cursor: Pos; anchor: Pos }): void {
    if (next.cursor !== cursor) cursor = next.cursor;
    if (next.anchor !== anchor) anchor = next.anchor;
  }
  $effect.pre(() => {
    const n = rows.length;
    untrack(() => {
      keepNav(navInRows({ cursor, anchor }, n, lastLen, editable));
      lastLen = n;
    });
  });
  // the cursor cell has the keys once the table is shown (opened, or back on Entries), unless something else took them
  onMount(() => {
    void tick().then(() => {
      const a = document.activeElement;
      if (!a || a === document.body) cellEl(cursor.r, cursor.c)?.focus({ preventScroll: true });
    });
  });

  const signed = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + formatYen(Math.abs(n));

  // ---- the cursor ----
  const cellEl = (r: number, c: number) => scroller?.querySelector<HTMLElement>(`[data-r="${r}"] [data-c="${c}"]`);
  /** The cursor to `p` (`extend`: the range's anchor kept), scrolled to and focused. Leaving the new-row line with a
   *  valid entry sends it. */
  function setCursor(p: Pos, extend = false): void {
    if (cursor.r === NEW && p.r !== NEW && hasAmount(edit.fresh)) edit.addFresh();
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

  // ---- the grid's keys (gridNav.ts gridKey: what each does) ----
  function gridKeys(ev: KeyboardEvent): void {
    // (a row's checkbox and 履歴 button keep their own keys)
    if (edit.editing || ev.target instanceof HTMLInputElement || ev.target instanceof HTMLButtonElement || ev.target instanceof HTMLSelectElement) return;
    const a = gridKey({ key: ev.key, meta: ev.metaKey || ev.ctrlKey, shift: ev.shiftKey, alt: ev.altKey, ime: ev.keyCode === 229 },
      { cursor, rows: NR, cols: NC, page, newRow: NEW, editable, multi, help, fresh: !!edit.fresh, ready: hasAmount(edit.fresh) });
    if (!a) return;
    if (!('keep' in a && a.keep)) (ev.preventDefault(), ev.stopPropagation());
    const { r, c } = cursor;
    switch (a.do) {
      case 'move': return setCursor(a.to, a.extend);
      case 'sort':
        onsort(COLS[c]);
        // (the rows redrawn in their new order: the keys kept on the cursor cell)
        return void tick().then(() => setCursor(cursor));
      case 'copy': return ops.copy();
      case 'paste': return ops.armPaste();
      case 'fill': return ops.fill();
      case 'all': return onselect(new Set(rows.map((x) => x.id)));
      case 'locked': return onlocked();
      case 'none': return;
      case 'history': return void (rows[r] && history(r, rows[r]));
      case 'edit': return edit.start(r, c);
      case 'add': return (edit.addFresh(), setCursor({ r: NEW, c }));
      case 'clear': return ops.clear();
      case 'help': return showHelp(a.on);
      case 'collapse': return setCursor(cursor);
      case 'drop': return void (edit.drop(), say('New row discarded'));
      case 'toggle': return ops.toggle(r, a.shift);
      case 'type': return edit.start(r, c, a.text);
    }
  }

  // ---- the mouse: a click the cursor, a drag or shift-click a range ----
  function down(ev: PointerEvent, r: number, c: number): void {
    const open = edit.editing;
    if (ev.button !== 0 || (open && open.r === r && COLS[c] === open.col)) return;
    if (open) {
      edit.commit(null, true);
      // (refused: the editor kept, with the keys, till it's fixed or Esc drops it; never a cursor moved under it)
      if (edit.editing) return (ev.preventDefault(), void wrap?.querySelector<HTMLElement>('[data-desk-edit]')?.focus());
    }
    dragging = true;
    setCursor({ r, c }, ev.shiftKey);
  }
  function over(r: number, c: number): void {
    if (dragging && (cursor.r !== r || cursor.c !== c)) cursor = { r, c };
  }
  const allOn = $derived(rows.length > 0 && rows.every((e) => selected.has(e.id)));
  const onpaste = (ev: ClipboardEvent): void => ops.onpaste(ev, !!edit.editing);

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

  /** A row's 履歴: the cursor on its memo (the gutter lit, the focus there to come back to), then the drawer. */
  function history(r: number, e: FinEntry): void {
    cursor = anchor = { r, c: COLS.indexOf('desc') };
    flushSync();
    cellEl(cursor.r, cursor.c)?.focus({ preventScroll: true });
    onhistory(e);
  }

  // ---- the formula bar (FormulaBar.svelte): the name box and the cursor cell's text, edited there through commit ----
  const refText = $derived(ticking ? '' : nameBox(range));
  const curEntry = $derived(edit.entryAt(cursor.r));
  const curCol = $derived(COLS[cursor.c]);
  const barText = $derived.by(() => {
    const e = curEntry;
    if (!e || ticking) return '';
    if (cursor.r === NEW) return curCol === 'del' || curCol === 'bal' || (curCol === 'amt' && !e.amt) ? '' : cellText(e, curCol, names);
    return cellText(e, curCol, names, bal.get(e.id));
  });
  const barWritable = $derived(editable && !ticking && !!curEntry && writable(curEntry, curCol));

  // ---- Sum of the range's amounts (grid.ts rangeSum) ----
  const sum = $derived(rangeSum(range, rows, COLS.indexOf('amt')));

  // Edit turned off (Done editing, ⌘E, idle): an open cell saved as leaving it saves (refused: dropped), the new-row
  // line's valid entry sent, a preview and the ticks gone
  $effect.pre(() => {
    if (editable) return;
    untrack(() => {
      edit.close();
      ops.plan = null;
      if (selected.size) onselect(new Set());
    });
  });
  // (and inside the columns as 状態 comes and goes)
  $effect.pre(() => {
    const n = NC;
    untrack(() => keepNav(navInCols({ cursor, anchor }, n)));
  });
</script>


<svelte:window onpointerup={() => (dragging = false)} />

{#snippet editor(e: FinEntry, col: CellCol, typed: boolean)}
  {#if col === 'cat'}
    <!-- (Settings' categories only, or the row's own: catPick.ts; the marked one taken before the grid's Enter or Tab) -->
    <CatPicker {cats} bind:value={edit.draft} keep={e.cat} label={fieldLabel(col)} use={edit.grab} onkeys={edit.keys} onpick={() => edit.commit(null)} onblur={() => edit.commit(null, true)}
      error={edit.cellError} errorId="desk-cell-error" data-desk-edit />
  {:else if typed || col === 'desc' || col === 'amt' || col === 'ps' || col === 'd'}
    <input type={col === 'd' && !typed ? 'date' : 'text'} inputmode={col === 'amt' || col === 'ps' ? 'numeric' : undefined} bind:value={edit.draft} use:edit.grab
      onkeydown={edit.keys} onblur={() => edit.commit(null, true)} aria-label={fieldLabel(col)}
      aria-invalid={edit.cellError ? 'true' : undefined} aria-describedby={edit.cellError ? 'desk-cell-error' : undefined} autocomplete="off" spellcheck="false" data-desk-edit />
  {:else}
    <select bind:value={edit.draft} use:edit.grab onkeydown={edit.keys} onblur={() => edit.commit(null, true)} aria-label={fieldLabel(col)} data-desk-edit>
      <option value="A">{names.A}</option><option value="B">{names.B}</option>
    </select>
  {/if}
  {#if edit.cellError}<span class="cellerr" id="desk-cell-error" role="alert" data-desk-cell-error>{edit.cellError}</span>{/if}
{/snippet}

{#snippet value(e: FinEntry, col: GridCol, b: number | undefined)}
  {#if col === 'd'}<span class="v">{e.d}</span>
  {:else if col === 'desc'}<span class="v">{e.desc}</span>{#if e.k === 's'}<span class="kindtag" data-desk-settle-tag>Settlement</span>{/if}{#if linked.has(e.id)}<span class="kindtag" title="Linked to a bank line" data-desk-bank-tag>Bank</span>{/if}{#if pending.has(e.id)}<span class="saving" data-desk-saving>Saving…</span>{/if}
  {:else if col === 'cat'}<span class="v">{e.cat}</span>
  {:else if col === 'payer'}<span class="v who-{e.payer}">{names[e.payer]}</span>
  {:else if col === 'ps'}<span class="v">{e.k === 's' ? '—' : splitText(e.ps)}</span>
  {:else if col === 'amt'}<span class="v">{formatYen(e.amt)}</span>
  {:else if col === 'del'}{#if e.del !== undefined}<span class="v tag">Deleted</span>{/if}
  {:else if col === 'id'}<span class="v mono" data-desk-id>{e.id}</span>
  {:else}<span class="v">{b === undefined ? '' : signed(b)}</span>
  {/if}
{/snippet}

{#snippet handle()}
  <!-- svelte-ignore a11y_no_static_element_interactions (a mouse's handle; ⌘D is the key) -->
  <span class="fill" title="Drag down to fill (⌘D)" aria-hidden="true" onpointerdown={(ev) => ops.fillStart(ev)} data-desk-fill></span>
{/snippet}

<div class="wrap" bind:this={wrap} style:--cols={cols} style:--row-h="{ROW_H}px">
  <FormulaBar ref={refText} text={barText} writable={barWritable} open={!!edit.editing?.bar} bind:draft={edit.draft} error={edit.cellError} label="{fieldLabel(curCol)}, row {cursor.r + 1}"
    {editable} {help} bind:helpBtn onfocus={() => edit.barFocus(barWritable, barText)} onblur={(ev) => edit.barBlur(ev)} onkeys={edit.keys} {onlocked} onhelp={() => showHelp(!help)} />

  <div class="table" role="grid" aria-rowcount={rows.length + 3} aria-colcount={HEADS.length} aria-multiselectable="true" aria-label={editable ? 'Entries (arrows move, type to edit, ? for shortcuts)' : 'Entries, view only (arrows move, Edit to make changes, ? for shortcuts)'}
    aria-readonly={!editable} data-desk-table data-rows={rows.length} data-editable={editable}>
    <div class="head">
      <!-- the column letters (the name box's), the cursor's lit -->
      <div class="row letters" aria-hidden="true">
        <span class="corner"></span>
        {#each COLS as col, c (col)}<span class="lt" class:on={!ticking && cursor.c === c}>{LETTERS[c]}</span>{/each}
      </div>
      <div class="row labels" role="row" aria-rowindex="1">
        {#each HEADS as h, i (i)}
          <div class="th" class:num={h.num} role="columnheader" aria-colindex={i + 1} aria-sort={h.key && sort.key === h.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
            title={h.key === 'bal' ? `Running balance up to that row: + means ${names.B} owes ${names.A}, − means ${names.A} owes ${names.B}` : h.key === 'ps' ? 'payer : other' : undefined}>
            {#if i === 0}
              {#if editable}<input type="checkbox" tabindex="-1" aria-label="Select all shown" checked={allOn} onchange={() => onselect(allOn ? new Set() : new Set(rows.map((e) => e.id)))} data-desk-all />{/if}
            {:else if h.key}
              <button type="button" class="sort" tabindex="-1" onclick={() => onsort(h.key!)} data-sort={h.key}>
                {h.label}{#if sort.key === h.key}<span class="arrow" aria-hidden="true">{sort.dir === 1 ? '▲' : '▼'}</span>{/if}
              </button>
              <!-- svelte-ignore a11y_no_static_element_interactions (a mouse's grip; the widths have defaults) -->
              <span class="grip" title="Drag to resize (double-click to reset)" use:colResize={resizing(COLS[i - 1])} ondblclick={() => resetWidth(COLS[i - 1])}
                data-grip={COLS[i - 1]}></span>
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="body" class:ranging={multi} bind:this={scroller} bind:clientHeight={height} onscroll={() => (top = scroller!.scrollTop)} onkeydown={gridKeys} {onpaste} role="rowgroup">
      <div class="space" style:height="{NR * ROW_H}px">
        {#each shown as e, i (e.id)}
          {@const r = first + i}
          {@const b = bal.get(e.id)}
          <div class="row" role="row" aria-rowindex={r + 2} aria-selected={selected.has(e.id)} style:top="{r * ROW_H}px"
            class:sel={selected.has(e.id)} class:here={cursor.r === r} class:tail={r === range.r1} class:editing={edit.editing?.r === r} class:gone={e.del !== undefined} class:wait={pending.has(e.id)} data-r={r} data-id={e.id}>
            <div class="td gut" role="gridcell" aria-colindex="1">
              {#if editable}<input type="checkbox" tabindex="-1" aria-label="Select {entryTitle(e)}" checked={selected.has(e.id)}
                onclick={(ev) => ops.toggle(r, ev.shiftKey)} data-desk-check />{/if}
              <button type="button" class="hist" tabindex="-1" aria-label="History of {entryTitle(e)}" title="History" onclick={() => history(r, e)} data-desk-history><Icon name="clock" size={13} stroke={2} /></button>
              <span class="rn" aria-hidden="true">{r + 1}</span>
            </div>
            {#each COLS as col, c (col)}
              {@const on = edit.editing?.r === r && edit.editing.col === col}
              {@const inr = !ticking && multi && inRange(range, r, c)}
              {@const cur = !ticking && cursor.r === r && cursor.c === c}
              <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (the grid's keys: gridKeys) -->
              <div class="td c-{col}" class:num={NUM.includes(col)} class:open={on && !edit.editing?.bar}
                class:ro={!writable(e, col)} class:bad={on && !!edit.cellError} class:cur class:inr class:hcell={editable && !edit.editing && !ticking && r === range.r1 && c === range.c1}
                class:et={inr && r === range.r0} class:eb={inr && r === range.r1} class:el={inr && c === range.c0} class:er={inr && c === range.c1}
                role="gridcell" aria-colindex={c + 2} aria-selected={inr || undefined} tabindex={cursor.r === r && cursor.c === c ? 0 : -1}
                data-c={c} data-col={col} onpointerdown={(ev) => down(ev, r, c)} onpointerenter={() => over(r, c)} ondblclick={() => edit.start(r, c)} aria-readonly={!writable(e, col)}>
                {#if on && edit.editing?.bar}<span class="v">{edit.draft}</span>
                {:else if on && writable(e, col)}{@render editor(e, col, edit.editing!.typed)}
                {:else}{@render value(e, col, b)}{/if}{#if editable && !edit.editing && !ticking && r === range.r1 && c === range.c1}{@render handle()}{/if}
              </div>
            {/each}
          </div>
        {/each}
        {#if editable}
        <!-- the new-row line: typing here makes a new 支出 (today, paid by me, my default share, the first category: newDraft's), sent once it has an
             amount and Enter is pressed or the cursor leaves the line; Esc drops it -->
        <div class="row new" class:drafting={!!edit.fresh} class:here={cursor.r === NEW} class:editing={edit.editing?.r === NEW} role="row" aria-rowindex={NEW + 2} style:top="{NEW * ROW_H}px" data-r={NEW} data-desk-new>
          <div class="td gut plus" role="gridcell" aria-colindex="1" aria-hidden="true">＋</div>
          {#each COLS as col, c (col)}
            {@const on = edit.editing?.r === NEW && edit.editing.col === col}
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (the grid's keys: gridKeys) -->
            <div class="td c-{col}" class:num={col === 'ps' || col === 'amt'} class:open={on && !edit.editing?.bar} class:ro={!writable(edit.newRow, col)} class:bad={on && !!edit.cellError}
              class:cur={!ticking && cursor.r === NEW && cursor.c === c}
              role="gridcell" aria-colindex={c + 2} tabindex={cursor.r === NEW && cursor.c === c ? 0 : -1} data-c={c} data-col={col}
              onpointerdown={(ev) => down(ev, NEW, c)} ondblclick={() => edit.start(NEW, c)} aria-readonly={!writable(edit.newRow, col)}>
              {#if on && edit.editing?.bar}<span class="v">{edit.draft}</span>
              {:else if on}{@render editor(edit.newRow, col, edit.editing!.typed)}
              {:else if col === 'desc' && !edit.fresh}<span class="v hint">New row (type to add)</span>
              {:else if col === 'amt' && !edit.newRow.amt}<span class="v hint">Amount</span>
              {:else if col === 'del' || col === 'bal' || col === 'id'}{''}
              {:else}<span class="v soft">{@render value(edit.newRow, col, undefined)}</span>
              {/if}
            </div>
          {/each}
        </div>
        {/if}
      </div>
      {#if !rows.length}<p class="empty" data-desk-empty>No entries match</p>{/if}
    </div>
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
    </div>
  </div>

  {#if help}<GridShortcuts onclose={() => showHelp(false)} />{/if}
  <div class="vh" aria-live="polite" data-grid-live>{live}</div>
</div>

<GridPreview plan={ops.plan} fixes={ops.fixes} {names} rowLabel={ops.rowLabel} onfix={(w, t) => ops.fix(w, t)} onsend={(p) => void ops.send(p)} onclose={() => ((ops.plan = null), setCursor(cursor, true))} />

<style>
  /* (お金's palette, set on the desk: ../fin-palette.css) Sheets' grid in it: white cells, 1px --line gridlines on every
     cell's right and bottom, square, full width; a frozen head (the letters over the titles); the cursor 2px of the
     accent with its fill handle, a range the accent's wash in a 1px edge; no row hover; money's direction never in a hue
     (the old app's rule) */
  .wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .table { position: relative; display: flex; flex-direction: column; min-height: 0; flex: 1; background: var(--f-surface); }
  .row { display: grid; grid-template-columns: var(--cols); align-items: stretch; height: var(--row-h); box-sizing: border-box; }
  .head { flex: none; position: relative; z-index: 3; background: var(--bg); box-shadow: 0 2px 4px -2px var(--scrim); }
  /* the body's scrollbar (always-shown ones: a mouse, Brave/Chrome's setting) narrows only the body: the head and the foot
     keep the same gutter so every column line runs straight down */
  .head, .body, .foot { scrollbar-gutter: stable; }
  .head, .foot { overflow-y: hidden; }
  .letters { height: 20px; }
  .letters > span {
    display: flex; align-items: center; justify-content: center; font-size: 13px; line-height: 1; color: var(--ink-3); border-right: 1px solid var(--line); border-bottom: 1px solid var(--line);
  }
  .letters .lt.on { background: var(--sunken); color: var(--ink); box-shadow: inset 0 -2px 0 var(--accent); }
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
  .row.gone .td:not(.gut) { color: var(--ink-2); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ink-2) 60%, transparent); }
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
  .gut { padding: 0 6px; gap: 4px; background: var(--bg); }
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
  input[type='checkbox'] { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); cursor: pointer; flex: none; }
  .kindtag { flex: none; font-size: 13px; color: var(--ink-3); }
  .tag { color: var(--danger); }
  .saving { font-size: 13px; color: var(--ink-2); flex: none; }
  /* a row's 履歴: a small clock in the gutter, shown under the mouse and on the cursor's row */
  .hist { all: unset; flex: none; display: inline-flex; color: var(--ink-3); cursor: pointer; opacity: 0; border-radius: 2px; }
  .row:is(:hover, .here) .hist, .hist:focus-visible { opacity: 1; }
  .hist:hover { color: var(--ink); background: var(--sunken); }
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
  .foot .span { grid-column: 3 / -2; justify-content: space-between; }
  .sel-info { display: inline-flex; gap: 14px; align-items: center; }
  .soft { color: var(--ink-2); }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
