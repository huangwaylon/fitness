<script lang="ts">
  // 取り込み on the desk (DeskApp.svelte, its own chunk; docs/finance.md "The desk's import"): a CSV / TSV pasted or dropped,
  // read in the browser only, staged row by row (a window drawn at a time). A person goes through the new rows and
  // ticks Include (off by default; a rule may pre-set it), each at the import's split (80 : 20 unless kept otherwise
  // on this device) or a preset (keys 1-3 include the row too); the commit sends the included as entries and remembers
  // every other new row as left out (`fin_x`), as undoable batches of ≤ 256. Rows imported (their entry live) or left
  // out before are set apart.
  import { tick, untrack } from 'svelte';
  import { FIN_CAT, FIN_RULE_P, FIN_RULES_MAX, finSplit, isBp, type FinEntry, type FinRule } from '#lib/contract/finance.ts';
  import { cleanLine } from '#lib/contract/text.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import { localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import type { PersonId } from '#lib/types.ts';
  import Sheet from '../../ui/Sheet.svelte';
  import type { Batch } from './batches.ts';
  import { decodeBytes, parseTable, readDate, readYen } from './importParse.ts';
  import { detectFormat, FORMAT_NAME, guessMapping, MAP_FIELDS, MAP_NAME, mapKey, srcRows, type ImportFormat, type Mapping } from './importFormats.ts';
  import { RULE_MODE, ruleWith, rulesOk as rulesValid } from './importRules.ts';
  import { IMPORT_SPLIT, importBatches, includable, included, inView, reconcile, SPLIT_PRESETS, stage, type Edit, type Staged, type View } from './importStage.ts';
  import { balanceLine, entryTitle, splitText } from './labels.ts';
  import { GRID_ROW_H as ROW_H, rowWindow } from './window.ts';
  import { newId } from '../source.ts';
  import { shareText } from '../entryDraft.ts';

  interface Props {
    ledger: Ledger;
    names: Record<PersonId, string>;
    me: PersonId;
    /** A batch sent through the desk's store (on the ⌘Z stack). */
    send: (b: Batch) => Promise<{ ok: boolean; error?: string }>;
    /** The rules saved on the config (one undoable op). */
    saveRules: (rules: FinRule[]) => void;
    /** An entry's History opened (a look-alike's, an imported row's). */
    onshow: (e: FinEntry) => void;
    say: (t: string) => void;
  }
  let { ledger, names, me, send, saveRules, onshow, say }: Props = $props();

  const MAPS_KEY = 'island.money.importMaps';
  const MAPS_MAX = 20;
  /** The import's default split on this device (the payer's share, basis points). */
  const SPLIT_KEY = 'island.money.importSplit';
  /** A file at most (bytes): a year of a bank's rows is far under. */
  const FILE_MAX = 5_000_000;

  // ---- the source: pasted or a file, read here only ----
  let paste = $state('');
  let source = $state.raw<{ name: string; enc: string; text: string } | null>(null);
  let error = $state<string | null>(null);
  let dragging = $state(false);
  const table = $derived(source ? parseTable(source.text) : []);
  let format = $state<ImportFormat>('generic');
  let payer = $state<PersonId>(untrack(() => me));
  let map = $state<Mapping>(guessMapping([]).map);
  let header = $state(false);
  let split = $state(((v) => (isBp(v) ? v : IMPORT_SPLIT))(readJson<number>(localKV(), SPLIT_KEY)));
  let splitInput = $state('');
  function setSplit(bp: number): void {
    split = bp;
    splitInput = '';
    writeJson(localKV(), SPLIT_KEY, bp);
  }

  type Kept = Record<string, { map: Mapping; header: boolean }>;
  /** n rows, in words: 1 row, 5 rows. */
  const nRows = (n: number): string => `${n} ${n === 1 ? 'row' : 'rows'}`;
  /** The mappings kept on this device, by header (one kept under a headerless table's first row, a row of money, is
   *  dropped from the device as it's read). */
  function remembered(): Kept {
    const all = readJson<Kept>(localKV(), MAPS_KEY) ?? {};
    const kept = Object.fromEntries(Object.entries(all).filter(([, v]) => v?.header === true));
    if (Object.keys(kept).length !== Object.keys(all).length) writeJson(localKV(), MAPS_KEY, kept);
    return kept;
  }
  function remember(): void {
    const all = remembered(), key = mapKey(table, header);
    if (!key) return;
    delete all[key];
    const next = Object.fromEntries([...Object.entries(all), [key, { map, header }]].slice(-MAPS_MAX));
    writeJson(localKV(), MAPS_KEY, next);
  }

  function load(name: string, enc: string, text: string): void {
    error = null;
    source = { name, enc, text };
    edits = new Map();
    setView('new');
    cursor = 0;
    const t = parseTable(text);
    if (!t.length) return void ((error = 'No rows found'), (source = null));
    format = detectFormat(t);
    const kept = remembered()[mapKey(t, true)!];
    ({ map, header } = kept ?? guessMapping(t));
  }
  async function readFile(f: File | undefined): Promise<void> {
    if (!f) return;
    if (f.size > FILE_MAX) return void (error = 'The file is too large (5 MB at most)');
    const d = decodeBytes(new Uint8Array(await f.arrayBuffer()));
    if ('error' in d) return void (error = d.error);
    load(f.name, d.enc === 'shift_jis' ? 'converted from Shift_JIS' : 'UTF-8', d.text);
  }
  function drop(ev: DragEvent): void {
    ev.preventDefault();
    dragging = false;
    void readFile(ev.dataTransfer?.files[0]);
  }
  function reset(): void {
    source = null;
    paste = '';
    error = null;
    edits = new Map();
  }

  // ---- the rules (a draft over the config's; saved as one op) ----
  // (as text: every read of the record makes a new config object, and a draft reset on each one would drop a person's
  // unsaved rules whenever the window came back into focus or any change was sent)
  const savedJson = $derived(JSON.stringify(ledger.config.rules ?? []));
  const savedRules = (): FinRule[] => JSON.parse(savedJson) as FinRule[];
  let rules = $state<FinRule[]>([]);
  let rulesOpen = $state(false);
  $effect(() => {
    void savedJson;
    untrack(() => (rules = savedRules()));
  });
  const rulesDirty = $derived(JSON.stringify(rules) !== savedJson);
  const useRules = $derived(format === 'bank' || (format === 'generic' && map.cat < 0));
  function setRule(i: number, patch: Partial<FinRule>): void {
    rules = rules.map((x, j) => (j === i ? ruleWith(x, patch) : x));
  }
  function moveRule(i: number, by: number): void {
    const j = i + by;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j], next[i]];
    rules = next;
  }
  function addRule(p = ''): void {
    if (rules.length >= FIN_RULES_MAX) return say(`At most ${FIN_RULES_MAX} rules`);
    rules = [...rules, { p: cleanLine(p, FIN_RULE_P), m: 'share' }];
    rulesOpen = true;
  }
  const rulesOk = $derived(rulesValid(rules));
  const yenOrNone = (v: string): number | undefined => {
    const y = readYen(v);
    return y && !('error' in y) && y.yen >= 1 ? y.yen : undefined;
  };

  // ---- staging ----
  let edits = $state.raw(new Map<number, Edit>());
  const src = $derived(source ? srcRows(format, table, { names, map, header }) : { rows: [], other: 0 });
  const rows: Staged[] = $derived(stage(src.rows, { format, payer, share: split, rules, useRules, marks: ledger.marks }, edits, ledger.all));
  const byI = $derived(new Map(rows.map((r) => [r.i, r])));
  const recon = $derived(reconcile(rows, ledger.entries, me));
  const isPreset = (bp: number): boolean => (SPLIT_PRESETS as readonly number[]).includes(bp);
  /** A split in a row's narrow cell: 80:20. */
  const tight = (bp: number): string => splitText(bp).replaceAll(' ', '');
  const other = (p: PersonId | null): PersonId => (p === 'A' ? 'B' : 'A');
  const partner = $derived(other(me));
  let view = $state<View>('new');
  /** Rows reviewed while this view is shown stay in it (a row ticked under the mouse never jumps away). */
  let keep = $state.raw(new Set<number>());
  function setView(v: View): void {
    view = v;
    keep = new Set();
    cursor = 0;
    anchor = null;
  }
  const visible = $derived(rows.filter((r) => inView(r, view) || keep.has(r.i)));
  /** The views (New and Included always shown, the groups apart only when they hold a row). */
  const VIEWS: [View, string][] = [['new', 'New'], ['in', 'Included'], ['before', 'Excluded before'], ['dup', 'Imported'], ['credit', 'Money in'], ['bad', 'Needs review']];
  const counts = $derived(Object.fromEntries(VIEWS.map(([v]) => [v, rows.filter((r) => inView(r, v)).length])) as Record<View, number>);
  // the list drawn a window at a time, as the table (window.ts)
  let top = $state(0);
  let height = $state(600);
  let grid = $state<HTMLElement | null>(null);
  const { first, last } = $derived(rowWindow(top, height, visible.length, ROW_H));
  const shown = $derived(visible.slice(first, last));
  const cats = $derived([...new Set([...ledger.config.cats, ...rules.map((r) => r.cat ?? '').filter(Boolean)])]);

  /** Each row of `ids` given its patch (a row's own edits kept under it). */
  function patch(ids: Iterable<number>, of: (i: number) => Edit): void {
    const next = new Map(edits);
    for (const i of ids) next.set(i, { ...next.get(i), ...of(i) });
    edits = next;
  }
  const edit = (i: number, p: Edit): void => patch([i], () => p);
  /** Include set on rows (the includable ones), kept in the view. */
  function setInc(ids: readonly number[], on: boolean): void {
    const ok = ids.filter((i) => { const r = byI.get(i); return r && includable(r); });
    if (!ok.length) return;
    patch(ok, () => ({ inc: on }));
    keep = new Set([...keep, ...ok]);
  }
  /** A split preset on a row: the row included too (kept in the view). */
  function preset(r: Staged, ps: number): void {
    if (!includable(r)) return;
    edit(r.i, { ps, inc: true });
    keep = new Set([...keep, r.i]);
  }
  const includedRows = $derived(rows.filter(included));

  // ---- the review: a click or Space toggles, ↑/↓ move, Shift-click a range ----
  let cursor = $state(0);
  let anchor: number | null = null;
  /** The last single click's toggle (a double-click to edit puts it back). */
  let lastClick: { i: number; was: boolean | undefined } | null = null;
  function toggle(pos: number, range = false): void {
    const r = visible[pos];
    if (!r || !includable(r)) return;
    const on = !r.inc;
    if (range && anchor !== null) {
      const [a, b] = anchor < pos ? [anchor, pos] : [pos, anchor];
      setInc(visible.slice(a, b + 1).map((x) => x.i), on);
    } else {
      lastClick = { i: r.i, was: edits.get(r.i)?.inc };
      setInc([r.i], on);
    }
    anchor = pos;
    cursor = pos;
  }
  /** A click on a row (not on one of its controls) toggles it; Shift a range. */
  function rowClick(ev: MouseEvent, pos: number): void {
    if ((ev.target as HTMLElement).closest('button, select, input:not([data-imp-inc]), a, [data-imp-edit]')) return;
    if (ev.detail > 1) return;
    if (ev.shiftKey) document.getSelection()?.removeAllRanges();
    toggle(pos, ev.shiftKey);
  }
  /** A double-click on Date, Memo or Amount edits it (the click's toggle put back). */
  function rowDblClick(ev: MouseEvent, r: Staged): void {
    if ((ev.target as HTMLElement).closest('button')) return;
    const col = (ev.target as HTMLElement).closest<HTMLElement>('[data-col]')?.dataset.col;
    if (col !== 'd' && col !== 'desc' && col !== 'amt') return;
    if (lastClick?.i === r.i) {
      const { was } = lastClick;
      const next = new Map(edits), cur = { ...next.get(r.i) };
      if (was === undefined) delete cur.inc;
      else cur.inc = was;
      next.set(r.i, cur);
      edits = next;
      lastClick = null;
    }
    startEdit(r, col);
  }
  async function focusRow(pos: number): Promise<void> {
    if (!visible.length) return;
    cursor = Math.max(0, Math.min(visible.length - 1, pos));
    if (grid) {
      const head = ROW_H, y = cursor * ROW_H;
      if (y < grid.scrollTop) grid.scrollTop = y;
      else if (y + ROW_H + head > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + ROW_H + head - grid.clientHeight;
      top = grid.scrollTop;
    }
    await tick();
    grid?.querySelector<HTMLElement>(`[data-imp-pos="${cursor}"]`)?.focus({ preventScroll: true });
  }
  function gridKeys(ev: KeyboardEvent): void {
    if (editing || (ev.target as HTMLElement).closest('input, select, textarea') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const r = visible[cursor];
    const key = ['1', '2', '3'].indexOf(ev.key);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      void focusRow(cursor + (ev.key === 'ArrowDown' ? 1 : -1));
    } else if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      void focusRow(ev.key === 'Home' ? 0 : visible.length - 1);
    } else if (ev.key === ' ' && !(ev.target as HTMLElement).closest('button')) {
      ev.preventDefault();
      toggle(cursor, ev.shiftKey);
    } else if (key >= 0 && r && includable(r) && r.e.k === 'x') {
      ev.preventDefault();
      preset(r, SPLIT_PRESETS[key]);
    } else if ((ev.key === 'Enter' || ev.key === 'F2') && r && !(ev.target as HTMLElement).closest('button')) {
      ev.preventDefault();
      startEdit(r, 'desc');
    }
  }

  // ---- the included rows' bulk set ----
  let bulkShare = $state('');
  let bulkPayer = $state<'' | PersonId>('');
  let bulkCat = $state('');
  const bulk = (p: Edit): void => patch(includedRows.map((r) => r.i), () => p);

  // ---- a cell edited in place ----
  type Col = 'd' | 'desc' | 'amt' | 'ps' | 'cat';
  let editing = $state<{ i: number; col: Col; value: string } | null>(null);
  function startEdit(r: Staged, col: Col): void {
    const v = col === 'd' ? r.e.d || (src.rows[r.i]?.rawD ?? '') : col === 'amt' ? (r.e.amt === null ? '' : String(r.e.amt)) : col === 'ps' ? shareText(r.e.ps) : r.e[col];
    editing = { i: r.i, col, value: v };
  }
  function commitEdit(): void {
    if (!editing) return;
    const { i, col, value } = editing;
    editing = null;
    if (!byI.has(i)) return;
    if (col === 'd') edit(i, { d: readDate(value) ?? value.trim() });
    else if (col === 'amt') {
      const y = readYen(value);
      edit(i, { amt: y && !('error' in y) ? y.yen : null });
    } else if (col === 'ps') {
      const ps = percentBp(value);
      if (ps !== null) edit(i, { ps });
    } else edit(i, { [col]: value });
    void focusRow(cursor);
  }
  function editKeys(ev: KeyboardEvent): void {
    // (an IME's key: Safari ends the composition before the Return that picks a candidate, isComposing false, keyCode 229)
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter') (ev.preventDefault(), ev.stopPropagation(), commitEdit());
    else if (ev.key === 'Escape') (ev.preventDefault(), ev.stopPropagation(), (editing = null), void focusRow(cursor));
  }
  const focus = (el: HTMLInputElement) => {
    el.focus();
    el.select();
  };

  const equation = $derived(
    `Money out, ${nRows(recon.debits.n)}: ${yen(recon.debits.yen)} = including ${yen(recon.inc.yen)} (${recon.inc.n}) + left out ${yen(recon.out.yen)} (${recon.out.n})` +
      ` + excluded before ${yen(recon.before.yen)} (${recon.before.n}) + imported ${yen(recon.dup.yen)} (${recon.dup.n})${recon.balanced ? ', to the yen' : ''}` +
      `${recon.credits.n ? `; money in, ${nRows(recon.credits.n)} ${yen(recon.credits.yen)}, not imported` : ''}`
  );

  // ---- the commit ----
  let asking = $state(false);
  let sending = $state(false);
  const reopened = $derived(includedRows.filter((r) => r.group === 'before').length);
  const plan = $derived(asking ? importBatches(rows, () => newId('dki'), Date.now()) : []);
  /** Where the sums miss the statement ('' they match): the yen off, the rows of no amount. */
  const mismatch = $derived.by(() => {
    if (recon.balanced) return '';
    const off = recon.debits.yen - recon.inc.yen - recon.out.yen - recon.before.yen - recon.dup.yen, u = recon.debits.unknown;
    return [off ? `${yen(Math.abs(off))} off` : '', u ? `${nRows(u)} without an amount` : ''].filter(Boolean).join(', ') || `${nRows(recon.bad.n)} to review`;
  });
  async function commit(): Promise<void> {
    const batches = plan;
    asking = false;
    sending = true;
    let n = 0;
    for (const b of batches) {
      const r = await send(b);
      if (!r.ok) {
        sending = false;
        return say(`Couldn’t send ${b.label} (${r.error ?? ''})${n ? `: ${n} already imported` : ''}`);
      }
      n += b.ops.filter((o) => o.type === 'fin_e').length;
    }
    sending = false;
    edits = new Map();
    keep = new Set();
    say(`Imported ${n} (⌘Z undoes it)`);
  }
</script>

<div class="imp" data-desk-import>
  {#if !source}
    <div class="src" class:drag={dragging} role="region" aria-label="Data to import" data-imp-drop
      ondragover={(e) => (e.preventDefault(), (dragging = true))} ondragleave={() => (dragging = false)} ondrop={drop}>
      <h2>Import a CSV or TSV</h2>
      <p class="soft">Drop the bank’s statement (CSV) here, or a Money export or another table. It’s read on this computer only; the file itself is never sent.</p>
      <textarea class="input" bind:value={paste} rows="8" placeholder="Paste here" spellcheck="false" data-imp-paste></textarea>
      <div class="row">
        <button type="button" class="primary" disabled={!paste.trim()} onclick={() => load('Pasted', '', paste)} data-imp-load>Preview</button>
        <label class="file">Choose a file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onchange={(e) => void readFile(e.currentTarget.files?.[0])} data-imp-file /></label>
        <span class="soft">UTF-8 / Shift_JIS · .csv .tsv .txt</span>
      </div>
      {#if error}<p class="err" role="alert" data-imp-error>{error}</p>{/if}
    </div>
  {:else}
    <div class="bar" data-imp-source>
      <strong>{source.name}</strong>
      <button type="button" class="link" onclick={reset} data-imp-reset>Start over</button>
      <span class="soft" data-imp-enc={source.enc}>{nRows(table.length)}{source.enc ? ` · ${source.enc}` : ''}{src.other ? ` · ${src.other} non-transaction ${src.other === 1 ? 'row' : 'rows'}` : ''}</span>
      <label>Format
        <select bind:value={format} data-imp-format>{#each Object.entries(FORMAT_NAME) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select>
      </label>
      <label>Paid by
        <select bind:value={payer} data-imp-payer><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
      </label>
      <span class="grp" role="group" aria-label="Default split (payer : other)" title="Each row’s split unless set: payer : other (kept on this computer)">Split
        {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" aria-pressed={split === bp} onclick={() => setSplit(bp)} data-imp-split={bp}>{splitText(bp)}</button>{/each}
        <input class="pct" inputmode="decimal" bind:value={splitInput} placeholder={isPreset(split) ? '%' : `${shareText(split)}%`} aria-label="Default split (the payer’s %)"
          onkeydown={(e) => { const bp = percentBp(splitInput); if (e.key === 'Enter' && bp !== null) setSplit(bp); }} onblur={() => { const bp = percentBp(splitInput); if (bp !== null) setSplit(bp); }} data-imp-share />
      </span>
    </div>

    {#if format === 'generic'}
      <div class="bar map" data-imp-map>
        <label class="row"><input type="checkbox" bind:checked={header} onchange={remember} /> First row is a header</label>
        {#each MAP_FIELDS as f (f)}
          <label>{MAP_NAME[f]}
            <select bind:value={map[f]} onchange={remember} data-map={f}>
              <option value={-1}>—</option>
              {#each table[0] ?? [] as c, j (j)}<option value={j}>{header ? c || `Column ${j + 1}` : `Column ${j + 1} (${c.slice(0, 12)})`}</option>{/each}
            </select>
          </label>
        {/each}
      </div>
    {/if}

    <div class="work">
      <div class="sheet">
        <div class="bar chips" role="group" aria-label="Rows to show">
          {#each VIEWS as [k, label] (k)}
            {#if k === 'new' || k === 'in' || counts[k] || view === k}<button type="button" class:warn={k === 'bad'} aria-pressed={view === k} onclick={() => setView(k)} data-imp-show={k}>{label} {counts[k]}</button>{/if}
          {/each}
          <span class="acts">
            <button type="button" disabled={!visible.some((r) => includable(r) && !r.inc)} onclick={() => setInc(visible.map((r) => r.i), true)} data-imp-include-all>Include all shown</button>
            <button type="button" disabled={!visible.some(included)} onclick={() => setInc(visible.filter(included).map((r) => r.i), false)} data-imp-clear>Clear</button>
          </span>
        </div>
        {#if includedRows.length}
          <div class="bulk" data-imp-bulk={includedRows.length}>
            <strong>For the {includedRows.length} included:</strong>
            <span class="grp" role="group" aria-label="Split (payer : other)">Split
              {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" onclick={() => bulk({ ps: bp })} data-imp-bulk-preset={bp}>{splitText(bp)}</button>{/each}
              <input class="pct" inputmode="decimal" bind:value={bulkShare} placeholder="%" title="The payer’s share" aria-label="Split (the payer’s %)" aria-invalid={(!!bulkShare.trim() && percentBp(bulkShare) === null) || undefined}
                onkeydown={(e) => { const ps = percentBp(bulkShare); if (e.key === 'Enter' && ps !== null) bulk({ ps }); }} data-imp-bulk-share /></span>
            <span class="grp"><select bind:value={bulkPayer} aria-label="Paid by" onchange={() => bulkPayer && (bulk({ payer: bulkPayer }), (bulkPayer = ''))} data-imp-bulk-payer><option value="">Paid by…</option><option value="A">{names.A}</option><option value="B">{names.B}</option></select></span>
            <span class="grp"><input class="catin" list="imp-cats" bind:value={bulkCat} placeholder="Category" aria-label="Category" onkeydown={(e) => e.key === 'Enter' && bulk({ cat: bulkCat })} data-imp-bulk-cat />
              <button type="button" class="mini" onclick={() => bulk({ cat: bulkCat })}>Set</button></span>
          </div>
        {/if}
        <!-- the head and the rows one scroller (the head sticky): a narrow window scrolls them sideways together -->
        <div class="grid" role="grid" aria-label="Rows to import" tabindex="-1" aria-rowcount={visible.length} style:--row-h="{ROW_H}px" bind:this={grid} bind:clientHeight={height}
          onscroll={(e) => (top = e.currentTarget.scrollTop)} onkeydown={gridKeys} data-imp-grid data-imp-body data-rows={visible.length}>
          <div class="tr head" role="row">
            <span class="th" role="columnheader">Include</span><span class="th" role="columnheader">Date</span><span class="th" role="columnheader">Memo</span>
            <span class="th num" role="columnheader">Amount</span><span class="th" role="columnheader">Paid by</span>
            <span class="th" role="columnheader" title="payer : other, and what the other’s part is (keys 1, 2, 3)">Split</span><span class="th" role="columnheader">Category</span>
            <span class="th" role="columnheader">Note</span>
          </div>
          <div class="tbody">
            <div class="space" style:height="{visible.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
            {#each shown as r, k (r.i)}
              {@const pos = first + k}
              {@const can = includable(r)}
              {@const likeEntry = r.like ? ledger.all.get(r.like) : undefined}
              {@const own = r.group === 'dup' ? ledger.all.get(r.e.id) : undefined}
              <!-- svelte-ignore a11y_click_events_have_key_events (the grid's keys: Space, ↑/↓) -->
              <div class="tr g-{r.group}" class:inc={r.inc} class:cur={pos === cursor} role="row" tabindex={pos === cursor ? 0 : -1} aria-selected={r.inc}
                onclick={(e) => rowClick(e, pos)} ondblclick={(e) => rowDblClick(e, r)} onfocus={() => (cursor = pos)}
                data-imp-row={r.i} data-imp-pos={pos} data-group={r.group} data-inc={String(r.inc)}>
                <span class="td" role="gridcell"><input type="checkbox" checked={r.inc} disabled={!can} tabindex="-1" aria-label="Include row {r.n}" data-imp-inc /></span>
                {#each ['d', 'desc', 'amt'] as const as col (col)}
                  <span class="td" class:num={col === 'amt'} role="gridcell" data-col={col} title={col === 'desc' ? r.e.desc : undefined}>
                    {#if editing?.i === r.i && editing.col === col}
                      <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label={col === 'd' ? 'Date' : col === 'amt' ? 'Amount' : 'Memo'} data-imp-edit />
                    {:else}
                      <span class="v">{col === 'amt' ? (r.e.amt === null ? '—' : yen(r.e.amt)) : col === 'd' ? r.e.d || src.rows[r.i]?.rawD || '—' : r.e.desc || '(no memo)'}</span>
                      {#if col === 'desc' && likeEntry}
                        <span class="like" title="Looks like an existing entry: {entryTitle(likeEntry)}" data-imp-like-mark>Look-alike</span>
                        <button type="button" class="mini" title="Open its History" onclick={() => onshow(likeEntry)} data-imp-like={r.like}>Show</button>
                      {/if}
                    {/if}
                  </span>
                {/each}
                <span class="td" role="gridcell" data-col="payer">
                  {#if can}
                    <select value={r.e.payer ?? ''} aria-label="Paid by" onchange={(e) => edit(r.i, { payer: e.currentTarget.value as PersonId })}>
                      <option value="A">{names.A}</option><option value="B">{names.B}</option>
                    </select>
                  {:else if r.e.payer}<span class="v soft">{names[r.e.payer]}</span>{/if}
                </span>
                <span class="td split" role="gridcell" data-col="ps">
                  {#if !can || !r.inc}<span class="soft">—</span>
                  {:else if r.e.k === 's'}<span class="soft">Settlement</span>
                  {:else if editing?.i === r.i && editing.col === 'ps'}
                    <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Split (the payer’s %)" data-imp-edit />
                  {:else}
                    {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" aria-pressed={r.e.ps === bp} title={splitText(bp)} onclick={() => preset(r, bp)} data-imp-preset={bp}>{tight(bp)}</button>{/each}
                    <button type="button" class="mini custom" aria-pressed={!isPreset(r.e.ps)} title="Another split: the payer’s %" onclick={() => startEdit(r, 'ps')} data-imp-custom>{isPreset(r.e.ps) ? '%' : tight(r.e.ps)}</button>
                    {#if r.e.amt !== null && r.e.payer}<span class="otheryen" data-imp-other={finSplit(r.e.amt, r.e.ps).otherYen}>{names[other(r.e.payer)]} {yen(finSplit(r.e.amt, r.e.ps).otherYen)}</span>{/if}
                  {/if}
                </span>
                <span class="td" role="gridcell" data-col="cat">
                  {#if editing?.i === r.i && editing.col === 'cat'}
                    <input list="imp-cats" bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Category" data-imp-edit />
                  {:else if can && r.e.k === 'x'}
                    <button type="button" class="cell" class:soft={!r.e.cat} onclick={() => startEdit(r, 'cat')}>{r.e.cat || 'Uncategorized'}</button>
                  {:else}<span class="v soft">{r.e.cat}</span>{/if}
                </span>
                <span class="td why" role="gridcell" title={r.why} data-imp-why>
                  <span class="txt">{r.why}</span>
                  {#if own}<button type="button" class="mini" title="Open its History" onclick={() => onshow(own)} data-imp-own={r.e.id}>Show</button>{/if}
                  {#if r.rule === -1 && can}<button type="button" class="mini" onclick={() => addRule(src.rows[r.i]?.text.split(' ')[0] ?? '')} data-imp-addrule>Add rule</button>{/if}
                </span>
              </div>
            {/each}
            </div>
            {#if !visible.length}<p class="empty">{view === 'new' ? 'No new rows' : 'No rows here'}</p>{/if}
          </div>
        </div>
      </div>

      {#if useRules}
        <details class="rules" bind:open={rulesOpen} data-imp-rules={rules.length}>
          <summary>Import rules ({rules.length})</summary>
          <p class="soft small">Checked from the top by text in the memo; only the first match counts. A rule includes its rows at its split and category (or skips them); a row can still be changed. Rules are saved only in Money’s record.</p>
          <ol>
            {#each rules as rule, i (i)}
              <li data-rule={i}>
                <input class="input pat" value={rule.p} maxlength={FIN_RULE_P} placeholder="Contains" aria-label="Contains" aria-invalid={!cleanLine(rule.p, FIN_RULE_P) || undefined}
                  oninput={(e) => setRule(i, { p: e.currentTarget.value })} data-rule-p />
                <select value={rule.m} aria-label="Treat as" onchange={(e) => setRule(i, { m: e.currentTarget.value as FinRule['m'] })} data-rule-m>
                  {#each Object.entries(RULE_MODE) as [k, v] (k)}<option value={k}>{v}</option>{/each}
                </select>
                {#if rule.m === 'own' || rule.m === 'share'}
                  <input class="input catin" list="imp-cats" value={rule.cat ?? ''} placeholder="Category" aria-label="Category" onchange={(e) => setRule(i, { cat: cleanLine(e.currentTarget.value, FIN_CAT) || undefined })} data-rule-cat />
                {/if}
                {#if rule.m === 'share'}
                  <input class="input pct" value={rule.ps === undefined ? '' : shareText(rule.ps)} placeholder="%" aria-label="The payer’s share %"
                    onchange={(e) => setRule(i, { ps: percentBp(e.currentTarget.value) ?? undefined })} data-rule-ps />
                {/if}
                <select value={rule.payer ?? ''} aria-label="Paid by" onchange={(e) => setRule(i, { payer: (e.currentTarget.value || undefined) as PersonId | undefined })}>
                  <option value="">Default payer</option><option value="A">{names.A}</option><option value="B">{names.B}</option>
                </select>
                <span class="range">
                  <input class="input yen" value={rule.min ?? ''} placeholder="¥ min" aria-label="Lowest amount" onchange={(e) => setRule(i, { min: yenOrNone(e.currentTarget.value) })} />–
                  <input class="input yen" value={rule.max ?? ''} placeholder="¥ max" aria-label="Highest amount" onchange={(e) => setRule(i, { max: yenOrNone(e.currentTarget.value) })} />
                </span>
                <span class="ctl">
                  <button type="button" class="mini" aria-label="Move up" disabled={i === 0} onclick={() => moveRule(i, -1)}>↑</button>
                  <button type="button" class="mini" aria-label="Move down" disabled={i === rules.length - 1} onclick={() => moveRule(i, 1)}>↓</button>
                  <button type="button" class="mini" aria-label="Remove" onclick={() => (rules = rules.filter((_, j) => j !== i))}>✕</button>
                </span>
              </li>
            {/each}
          </ol>
          <div class="row">
            <button type="button" onclick={() => addRule()} data-imp-rule-add>Add a rule</button>
            <button type="button" disabled={!rulesDirty} onclick={() => (rules = savedRules())}>Revert</button>
            <button type="button" class="primary" disabled={!rulesDirty || !rulesOk} onclick={() => saveRules($state.snapshot(rules) as FinRule[])} data-imp-rules-save>Save rules</button>
          </div>
        </details>
      {/if}
    </div>

    <footer class="sum" data-imp-recon data-balanced={recon.balanced}>
      <!-- what's going in, and the split of it; the whole equation (money out = included + left out + …) in the title;
           the statement named only when the sums miss it -->
      <div class="lines">
        <p class="stats" title={equation}>
          <span>Including <strong data-imp-n={recon.inc.n}>{recon.inc.n}</strong> · <strong data-imp-ok-yen={recon.inc.yen}>{yen(recon.inc.yen)}</strong>
            · yours <span data-imp-mine={recon.mine}>{yen(recon.mine)}</span> / {names[partner]}’s <span data-imp-theirs={recon.theirs}>{yen(recon.theirs)}</span></span>
          {#if counts.bad}<button type="button" class="link" onclick={() => setView('bad')} data-imp-review>Needs review {counts.bad}</button>{/if}
          {#if mismatch}<span class="miss" data-imp-mismatch>Doesn’t match the statement: {mismatch}</span>{/if}
        </p>
        <p><span class="soft">Balance</span> {balanceLine(recon.netNow, names)} → <strong data-imp-net-after={recon.netAfter}>{balanceLine(recon.netAfter, names)}</strong></p>
      </div>
      <button type="button" class="primary big" disabled={(!recon.inc.n && !recon.out.n) || sending} onclick={() => (asking = true)} data-imp-commit>{sending ? 'Sending…' : `Import ${recon.inc.n}`}</button>
    </footer>
  {/if}
  <datalist id="imp-cats">{#each cats as c (c)}<option value={c}></option>{/each}</datalist>
</div>

<Sheet name="money.desk.import" bind:open={asking} title="Confirm the import" onclose={() => (asking = false)}
  confirm={{ verb: `Import ${recon.inc.n}`, disabled: !plan.length, yes: 'imp-yes', no: 'imp-no', onyes: () => void commit() }}>
  <div class="pv" data-imp-preview data-count={recon.inc.n} data-batches={plan.length} data-marks={recon.out.n}>
    <p class="bigp"><strong>Import {recon.inc.n}</strong>{recon.out.n ? ` · ${recon.out.n} ${recon.out.n === 1 ? 'other' : 'others'} remembered as not shared (Excluded before)` : ''}</p>
    <p>{yen(recon.inc.yen)} · yours {yen(recon.mine)} / {names[partner]}’s {yen(recon.theirs)}</p>
    {#if reopened}<p class="soft">{reopened} excluded before {reopened === 1 ? 'is' : 'are'} included now.</p>{/if}
    <div class="balrow"><span class="soft">Balance</span> <span>{balanceLine(recon.netNow, names)}</span> <span aria-hidden="true">→</span> <strong>{balanceLine(recon.netAfter, names)}</strong></div>
    {#if plan.length > 1}<p class="soft">Sent in {plan.length} parts of up to 256; ⌘Z undoes one part at a time.</p>
    {:else}<p class="soft">⌘Z undoes it all at once.</p>{/if}
  </div>
</Sheet>

<style>
  /* 取り込み in the plain look: bars of 28px controls on 1px lines, the staging grid drawn as a sheet (1px gridlines,
     the --bg head), square; an included row in the accent's wash, words carry each group, never a pill */
  .imp { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 0; }
  .soft { color: var(--ink-2); }
  .small { font-size: 13px; margin: 0; }
  .err { color: var(--danger); font-weight: 600; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .src { margin: 24px auto; width: min(760px, calc(100% - 32px)); display: grid; gap: 12px; padding: 20px; background: var(--f-surface); border: 1px dashed var(--edge); }
  .src.drag { background: var(--accent-wash); border-color: var(--accent); border-style: solid; }
  .src h2 { margin: 0; font-size: 15px; font-weight: 600; }
  .src p { margin: 0; }
  .src textarea { font-family: ui-monospace, Menlo, monospace; font-size: var(--fs-input); min-height: 160px; resize: vertical; }
  .file { position: relative; display: inline-flex; align-items: center; min-height: 28px; box-sizing: border-box; font-size: 13px; font-weight: 500; border: 1px solid var(--edge); border-radius: 4px; padding: 0 10px; background: var(--f-surface); cursor: pointer; }
  @media (hover: hover) { .file:hover { background: var(--sunken); } }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .file:focus-within { outline: 2px solid var(--accent); outline-offset: 1px; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; flex: none; font-size: 13px; color: var(--ink-2); padding: 6px 16px; border-bottom: 1px solid var(--line); }
  .bar strong { color: var(--ink); font-weight: 600; }
  .bar label { display: inline-flex; align-items: center; gap: 6px; }
  .map { background: var(--f-surface); }
  .pct { width: 64px; }
  .chips .acts { margin-left: auto; display: inline-flex; gap: 6px; }
  .chips .warn { color: var(--danger); }
  .work { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .sheet { min-height: 0; min-width: 0; display: flex; flex-direction: column; }
  .bulk { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; padding: 6px 16px; background: var(--accent-wash); border-bottom: 1px solid var(--line); font-size: 13px; }
  .bulk strong { font-weight: 600; }
  .grp { display: inline-flex; align-items: center; gap: 4px; }
  .catin { width: 120px; }
  .grid {
    /* Include, Date, Memo (a look-alike's marker in it), Amount, Paid by, Split (three presets, another, the other's
       yen), Category, Note: no sideways scroll at 1024 */
    --cols: 56px 96px minmax(160px, 2fr) 80px 84px 284px minmax(104px, 1fr) minmax(90px, 1.4fr);
    flex: 1; min-height: 0; min-width: 0; overflow: auto; overscroll-behavior: contain; background: var(--f-surface);
  }
  .tr { display: grid; grid-template-columns: var(--cols); align-items: stretch; min-height: 28px; min-width: min-content; }
  .head { background: var(--bg); box-shadow: 0 1px 2px var(--line); position: sticky; top: 0; z-index: 1; }
  .th, .td { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); box-sizing: border-box; }
  .th { padding: 0 8px; font-size: 13px; font-weight: 600; color: var(--ink-2); white-space: nowrap; display: flex; align-items: center; }
  .num { text-align: right; justify-content: flex-end; }
  .space { box-sizing: border-box; }
  .tbody .tr { height: var(--row-h); box-sizing: border-box; cursor: default; user-select: none; }
  .tbody .tr:focus { outline: none; }
  .tbody .tr.cur:focus-visible, .tbody .tr.cur:focus-within { box-shadow: inset 2px 0 0 var(--accent); }
  @media (hover: hover) { .tbody .tr:hover { background: var(--sunken); } }
  .tbody .tr.inc { background: var(--accent-wash); }
  /* rows that can't be included read quiet */
  .tr:is(.g-dup, .g-credit, .g-bad) .td { color: var(--ink-3); }
  .td { padding: 0 6px; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 4px; min-width: 0; }
  .td .v { overflow: hidden; text-overflow: ellipsis; }
  .imp .cell { all: unset; cursor: text; display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; padding: 2px 0; }
  .imp .cell:focus-visible { outline: 2px solid var(--accent); }
  .td:first-child { justify-content: center; }
  /* a cell's own control fills its width (the desk's plain 1px select); the editor square in the accent */
  .td input:not([type='checkbox']), .td select { width: 100%; height: 26px; min-height: 0; box-sizing: border-box; padding: 0 4px; border-radius: 0; }
  .td input[data-imp-edit] { border: 2px solid var(--accent); border-radius: 0; background: var(--f-surface); font-size: var(--fs-input); }
  .split { gap: 2px; }
  .split .mini { padding: 0 5px; }
  .split .otheryen { flex: none; margin-left: 4px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; }
  .imp .mini[aria-pressed='true'] { background: var(--f-surface); color: var(--ink); box-shadow: inset 0 0 0 2px var(--accent); }
  .why { color: var(--ink-2); }
  .like { flex: none; margin-left: auto; color: var(--danger); }
  .miss { color: var(--danger); font-weight: 600; }
  /* one line, an ellipsis, the whole note in its title; Add rule under a mouse (or the keyboard) */
  .why .txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (hover: hover) {
    .why [data-imp-addrule] { opacity: 0; }
    .tr:hover [data-imp-addrule], .why [data-imp-addrule]:focus-visible { opacity: 1; }
  }
  .g-bad .why { color: var(--danger); }
  .imp .mini { height: 22px; min-height: 0; padding: 0 6px; font-size: 13px; flex: none; }
  .empty { margin: 32px auto; text-align: center; color: var(--ink-3); }
  input[type='checkbox'] { width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }
  .rules { min-height: 0; max-height: 40vh; overflow-y: auto; background: var(--f-surface); border-top: 1px solid var(--line); padding: 8px 16px; display: block; }
  .rules summary { font-weight: 600; cursor: pointer; font-size: 13px; }
  .rules ol { list-style: none; margin: 8px 0; padding: 0; display: grid; border-top: 1px solid var(--line); }
  .rules li { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--line); }
  .rules .input { min-height: 28px; padding: 0 6px; }
  .pat { flex: 0 1 220px; min-width: 0; }
  .yen { width: 72px; }
  .range { display: inline-flex; align-items: center; gap: 2px; font-size: 13px; }
  .ctl { display: inline-flex; gap: 2px; margin-left: auto; }
  .sum { flex: none; display: flex; align-items: center; gap: 16px; padding: 8px 16px; background: var(--bg); border-top: 1px solid var(--line); font-size: 13px; }
  .lines { flex: 1; display: grid; gap: 4px; }
  .lines p { margin: 0; }
  .lines strong { font-weight: 600; }
  .stats { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 18px; }
  .lines .stats button.link { font-size: 13px; color: var(--danger); font-weight: 600; }
  .imp .big { min-height: 32px; font-size: 14px; padding: 0 16px; }
  .pv { display: grid; gap: 10px; padding: 0 0 8px; font: 400 14px/1.45 var(--f-sans); }
  .pv p { margin: 0; }
  .bigp { font-size: 16px; }
  .bigp strong { font-weight: 600; }
  .balrow { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; padding: 8px 12px; border-radius: 4px; background: var(--sunken); }
</style>
