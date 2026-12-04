<script lang="ts">
  // 取り込み on the desk (DeskApp.svelte, its own chunk; docs/finance.md "The desk's import"): a CSV / TSV pasted or dropped,
  // read in the browser only, staged row by row (a window drawn at a time), set by hand or by the bank's rules,
  // reconciled to the yen, then sent as undoable batches of ≤ 256.
  import { untrack } from 'svelte';
  import { FIN_CAT, FIN_RULE_P, FIN_RULES_MAX, type FinRule } from '#lib/contract/finance.ts';
  import { cleanLine } from '#lib/contract/text.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import { defaultSplitFor, shareFor } from '#lib/finance/split.ts';
  import { localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import type { PersonId } from '#lib/types.ts';
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import type { Batch } from './batches.ts';
  import { decodeBytes, parseTable, readDate, readYen } from './importParse.ts';
  import { detectFormat, FORMAT_NAME, guessMapping, MAP_FIELDS, MAP_NAME, mapKey, srcRows, type ImportFormat, type Mapping } from './importFormats.ts';
  import { RULE_MODE, ruleWith, rulesOk as rulesValid } from './importRules.ts';
  import { importBatches, reconcile, stage, STATUS_NAME, type Edit, type Kind, type Staged, type Status } from './importStage.ts';
  import { abText, balanceLine, psFromA } from './labels.ts';
  import { ROW_H, rowWindow } from './window.ts';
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
    say: (t: string) => void;
  }
  let { ledger, names, me, send, saveRules, say }: Props = $props();

  const MAPS_KEY = 'island.money.importMaps';
  const MAPS_MAX = 20;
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
  let shareInput = $state('');
  let map = $state<Mapping>(guessMapping([]).map);
  let header = $state(false);

  type Kept = Record<string, { map: Mapping; header: boolean }>;
  /** The mappings kept on this device, by header (one kept under a headerless table's first row, a row of money, is
   *  dropped from the device as it's read). */
  /** n rows, in words: 1 row, 5 rows. */
  const nRows = (n: number): string => `${n} ${n === 1 ? 'row' : 'rows'}`;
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
    selected = new Set();
    show = 'all';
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
    selected = new Set();
  }

  // ---- the rules (a draft over the config's; saved as one op) ----
  // (as text: every read of the record makes a new config object, and a draft reset on each one would drop a person's
  // unsaved rules whenever the window came back into focus or any change was sent)
  const savedJson = $derived(JSON.stringify(ledger.config.rules ?? []));
  const savedRules = (): FinRule[] => JSON.parse(savedJson) as FinRule[];
  let rules = $state<FinRule[]>([]);
  let rulesOpen = $state(true);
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
  const shareOf = (p: PersonId): number => {
    const typed = percentBp(shareInput);
    return p === payer && typed !== null ? typed : defaultSplitFor(ledger.config, p);
  };
  let edits = $state.raw(new Map<number, Edit>());
  const src = $derived(source ? srcRows(format, table, { names, map, header }) : { rows: [], other: 0 });
  const rows: Staged[] = $derived(stage(src.rows, { format, payer, share: shareOf, rules, useRules }, edits, ledger.all));
  const recon = $derived(reconcile(rows, ledger.entries));
  const noRule = $derived(rows.filter((r) => r.rule === -1 && r.status !== 'skip').length);
  let show = $state<'all' | Status | 'norule'>('all');
  const visible = $derived(show === 'all' ? rows : show === 'norule' ? rows.filter((r) => r.rule === -1 && r.status !== 'skip') : rows.filter((r) => r.status === show));
  // the list drawn a window at a time, as the table (window.ts)
  let top = $state(0);
  let height = $state(600);
  const { first, last } = $derived(rowWindow(top, height, visible.length));
  const shown = $derived(visible.slice(first, last));
  const count = (s: Status): number => (s === 'skip' ? rows.filter((r) => r.status === 'skip').length : recon[s].n);
  const cats = $derived([...new Set([...ledger.config.cats, ...rules.map((r) => r.cat ?? '').filter(Boolean)])]);

  /** Each row of `ids` given its patch (a row's own edits kept under it). */
  function patch(ids: Iterable<number>, of: (i: number) => Edit): void {
    const next = new Map(edits);
    for (const i of ids) next.set(i, { ...next.get(i), ...of(i) });
    edits = next;
  }
  const edit = (i: number, p: Edit): void => patch([i], () => p);
  let selected = $state.raw(new Set<number>());
  const allShown = $derived(visible.length > 0 && visible.every((r) => selected.has(r.i)));
  function toggle(i: number, on: boolean): void {
    const s = new Set(selected);
    if (on) s.add(i);
    else s.delete(i);
    selected = s;
  }
  const bulk = (p: Edit): void => patch(selected, () => p);
  let bulkKind = $state<'' | Kind>('');
  let bulkPayer = $state<'' | PersonId>('');
  let bulkShare = $state('');
  let bulkCat = $state('');
  /** A's share (basis points) typed as a row's payer's share. */
  const psOfA = (r: Staged, aBp: number): number => psFromA(r.e.payer ?? payer, aBp);
  /** 分担を設定: A's share on each selected row, as that row's payer's share. */
  function bulkShareSet(): void {
    const a = percentBp(bulkShare);
    if (a === null) return;
    const byI = new Map(rows.map((r) => [r.i, r]));
    patch(selected, (i) => (byI.has(i) ? { ps: psOfA(byI.get(i)!, a) } : {}));
  }

  // ---- a cell edited in place ----
  type Col = 'd' | 'desc' | 'amt' | 'ps' | 'cat';
  let editing = $state<{ i: number; col: Col; value: string } | null>(null);
  function startEdit(r: Staged, col: Col): void {
    const v = col === 'd' ? r.e.d || (src.rows[r.i]?.rawD ?? '') : col === 'amt' ? (r.e.amt === null ? '' : String(r.e.amt)) : col === 'ps' ? shareText(shareFor({ payer: r.e.payer ?? payer, ps: r.e.ps }, 'A')) : r.e[col];
    editing = { i: r.i, col, value: v };
  }
  function commitEdit(): void {
    if (!editing) return;
    const { i, col, value } = editing;
    const r = rows.find((x) => x.i === i);
    editing = null;
    if (!r) return;
    if (col === 'd') edit(i, { d: readDate(value) ?? value.trim() });
    else if (col === 'amt') {
      const y = readYen(value);
      edit(i, { amt: y && !('error' in y) ? y.yen : null });
    } else if (col === 'ps') {
      const a = percentBp(value);
      if (a !== null) edit(i, { ps: psOfA(r, a) });
    } else edit(i, { [col]: value });
  }
  function editKeys(ev: KeyboardEvent): void {
    // (an IME's key: Safari ends the composition before the Return that picks a candidate, isComposing false, keyCode 229)
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter') (ev.preventDefault(), commitEdit());
    else if (ev.key === 'Escape') (ev.preventDefault(), ev.stopPropagation(), (editing = null));
  }
  const focus = (el: HTMLInputElement) => {
    el.focus();
    el.select();
  };

  // ---- the commit ----
  let asking = $state(false);
  let sending = $state(false);
  const plan = $derived(asking ? importBatches(rows, () => newId('dki')) : []);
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
      n += b.ops.length;
    }
    sending = false;
    say(`Imported ${n} (⌘Z undoes it)`);
  }
</script>

<div class="imp" data-desk-import>
  {#if !source}
    <div class="src" class:drag={dragging} role="region" aria-label="Data to import" data-imp-drop
      ondragover={(e) => (e.preventDefault(), (dragging = true))} ondragleave={() => (dragging = false)} ondrop={drop}>
      <h2>Import a CSV or TSV</h2>
      <p class="soft">Paste a Money export, a bank statement or another table, or drop a file here. It’s read on this computer only; the file itself is never sent.</p>
      <textarea class="input" bind:value={paste} rows="8" placeholder="Paste here" spellcheck="false" data-imp-paste></textarea>
      <div class="row">
        <button type="button" class="primary" disabled={!paste.trim()} onclick={() => load('Pasted', '', paste)} data-imp-load>Read</button>
        <label class="file">Choose a file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onchange={(e) => void readFile(e.currentTarget.files?.[0])} data-imp-file /></label>
        <span class="soft">UTF-8 / Shift_JIS · .csv .tsv .txt</span>
      </div>
      {#if error}<p class="err" role="alert" data-imp-error><Phrases text={error} /></p>{/if}
    </div>
  {:else}
    <div class="bar" data-imp-source>
      <strong>{source.name}</strong>
      <span class="soft" data-imp-enc={source.enc}>{nRows(table.length)}{source.enc ? ` · ${source.enc}` : ''}{src.other ? ` · ${src.other} non-transaction ${src.other === 1 ? 'row' : 'rows'}` : ''}</span>
      <label>Format
        <select bind:value={format} data-imp-format>{#each Object.entries(FORMAT_NAME) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select>
      </label>
      <label>Paid by
        <select bind:value={payer} data-imp-payer><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
      </label>
      <label>Shared split (the payer’s share %)
        <input class="pct" inputmode="decimal" bind:value={shareInput} placeholder="{shareText(defaultSplitFor(ledger.config, payer))}%" data-imp-share />
      </label>
      <button type="button" class="link" onclick={reset} data-imp-reset>Start over</button>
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

    <div class="work" class:with-rules={useRules}>
      <div class="sheet">
        <div class="bar chips" role="group" aria-label="Rows to show">
          {#each [['all', `All ${rows.length}`], ['ok', `OK ${count('ok')}`], ['bad', `Review ${count('bad')}`], ['dup', `Duplicate ${count('dup')}`], ['skip', `Skip ${count('skip')}`], ...(useRules ? [['norule', `No rule ${noRule}`]] : [])] as [k, label] (k)}
            <button type="button" aria-pressed={show === k} onclick={() => (show = k as typeof show)} data-imp-show={k}>{label}</button>
          {/each}
        </div>
        {#if selected.size}
          <div class="bulk" data-imp-bulk={selected.size}>
            <strong>{selected.size} selected</strong>
            <span class="grp"><select bind:value={bulkKind} aria-label="Type" data-imp-bulk-kind><option value="">Type…</option><option value="x">Expense</option><option value="s">Settlement</option><option value="skip">Skip</option></select>
              <button type="button" disabled={!bulkKind} onclick={() => bulkKind && bulk({ kind: bulkKind })}>Set</button></span>
            <span class="grp"><select bind:value={bulkPayer} aria-label="Paid by"><option value="">Paid by…</option><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
              <button type="button" disabled={!bulkPayer} onclick={() => bulkPayer && bulk({ payer: bulkPayer })}>Set</button></span>
            <span class="grp"><input class="pct" inputmode="decimal" bind:value={bulkShare} placeholder="{names.A}’s share %" aria-label="Share ({names.A}’s share %)" data-imp-bulk-share />
              <button type="button" disabled={percentBp(bulkShare) === null} onclick={bulkShareSet}>Set share</button></span>
            <span class="grp"><input class="catin" list="imp-cats" bind:value={bulkCat} placeholder="Category" aria-label="Category" data-imp-bulk-cat />
              <button type="button" onclick={() => bulk({ cat: bulkCat })}>Set</button></span>
            <button type="button" class="link" onclick={() => (selected = new Set())}>Clear selection</button>
          </div>
        {/if}
        <div class="grid" role="table" aria-label="Rows to import" data-imp-grid data-rows={visible.length}>
          <div class="tr head" role="row">
            <span class="th" role="columnheader"><input type="checkbox" checked={allShown} aria-label="Select all shown" onchange={(e) => {
              const shown = new Set(visible.map((r) => r.i));
              selected = e.currentTarget.checked ? new Set([...selected, ...shown]) : new Set([...selected].filter((i) => !shown.has(i)));
            }} data-imp-all /></span>
            <span class="th" role="columnheader">Status</span><span class="th num" role="columnheader">Row</span><span class="th" role="columnheader">Date</span>
            <span class="th" role="columnheader">Memo</span><span class="th num" role="columnheader">Amount</span><span class="th" role="columnheader">Type</span>
            <span class="th" role="columnheader">Paid by</span><span class="th" role="columnheader">Share A:B</span><span class="th" role="columnheader">Category</span>
            <span class="th" role="columnheader">Why</span>
          </div>
          <div class="tbody" bind:clientHeight={height} onscroll={(e) => (top = e.currentTarget.scrollTop)} data-imp-body>
            <div class="space" style:height="{visible.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
            {#each shown as r (r.i)}
              <div class="tr st-{r.status}" class:sel={selected.has(r.i)} role="row" data-imp-row={r.i} data-status={r.status}>
                <span class="td" role="cell"><input type="checkbox" checked={selected.has(r.i)} aria-label="Select row {r.n}" onchange={(e) => toggle(r.i, e.currentTarget.checked)} /></span>
                <span class="td" role="cell"><span class="badge b-{r.status}">{STATUS_NAME[r.status]}</span></span>
                <span class="td num soft" role="cell">{r.n}</span>
                {#each ['d', 'desc', 'amt'] as const as col (col)}
                  <span class="td" class:num={col === 'amt'} role="cell" data-col={col}>
                    {#if editing?.i === r.i && editing.col === col}
                      <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label={col} data-imp-edit />
                    {:else}
                      <button type="button" class="cell" onclick={() => startEdit(r, col)} title="Click to edit">{col === 'amt' ? (r.e.amt === null ? '—' : yen(r.e.amt)) : col === 'd' ? r.e.d || src.rows[r.i]?.rawD || '—' : r.e.desc || '(no memo)'}</button>
                    {/if}
                  </span>
                {/each}
                <span class="td" role="cell" data-col="kind">
                  <select value={r.kind} aria-label="Type" disabled={r.credit} title={r.credit ? 'Money in isn’t imported' : undefined} onchange={(e) => edit(r.i, { kind: e.currentTarget.value as Kind })} data-imp-kind>
                    <option value="x">Expense</option><option value="s">Settlement</option><option value="skip">Skip</option>
                  </select>
                </span>
                <span class="td" role="cell" data-col="payer">
                  <select value={r.e.payer ?? ''} aria-label="Paid by" onchange={(e) => edit(r.i, { payer: e.currentTarget.value as PersonId })}>
                    {#if !r.e.payer}<option value="">—</option>{/if}<option value="A">{names.A}</option><option value="B">{names.B}</option>
                  </select>
                </span>
                <span class="td" role="cell" data-col="ps">
                  {#if editing?.i === r.i && editing.col === 'ps'}
                    <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="{names.A}’s share %" data-imp-edit />
                  {:else if r.kind === 'x'}
                    <button type="button" class="cell" onclick={() => startEdit(r, 'ps')} title="{names.A}’s share %">{abText({ payer: r.e.payer ?? payer, ps: r.e.ps })}</button>
                  {:else}<span class="soft">—</span>{/if}
                </span>
                <span class="td" role="cell" data-col="cat">
                  {#if editing?.i === r.i && editing.col === 'cat'}
                    <input list="imp-cats" bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="Category" data-imp-edit />
                  {:else if r.kind === 'x'}
                    <button type="button" class="cell" onclick={() => startEdit(r, 'cat')}>{r.e.cat || 'Uncategorized'}</button>
                  {:else}<span class="soft">—</span>{/if}
                </span>
                <span class="td why" role="cell" title={r.why} data-imp-why>
                  <span class="txt">{r.why}</span>
                  {#if r.forcible}<button type="button" class="mini" onclick={() => edit(r.i, { force: true })} data-imp-force>Import</button>{/if}
                  {#if r.rule === -1 && r.status !== 'skip'}<button type="button" class="mini" onclick={() => addRule(src.rows[r.i]?.text.split(' ')[0] ?? '')} data-imp-addrule>Add rule</button>{/if}
                </span>
              </div>
            {/each}
            </div>
            {#if !visible.length}<p class="empty">No rows match</p>{/if}
          </div>
        </div>
      </div>

      {#if useRules}
        <details class="rules" bind:open={rulesOpen} data-imp-rules={rules.length}>
          <summary>Import rules ({rules.length})</summary>
          <p class="soft small">Checked from the top by text in the memo (and the statement’s note); only the first match counts. A row no rule matches is shared and uncategorized. Rules are saved only in Money’s record.</p>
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
      <div class="lines">
        <p>
          <span class="soft">Money out, {nRows(recon.debits.n)}</span> <strong>{yen(recon.debits.yen)}</strong>
          = import <strong data-imp-ok-yen={recon.ok.yen}>{yen(recon.ok.yen)}</strong> ({recon.ok.n})
          + skip {yen(recon.skip.yen)} ({recon.skip.n}) + duplicate {yen(recon.dup.yen)} ({recon.dup.n})
          {#if recon.bad.n || recon.debits.unknown}<span class="err">· review {recon.bad.n}</span>{/if}
          <span class="mark" class:okmark={recon.balanced}>{recon.balanced ? '✓ Matches to the yen' : recon.bad.n || recon.debits.unknown ? 'Fix or skip the rows to review' : `Off by ${yen(Math.abs(recon.debits.yen - recon.ok.yen - recon.skip.yen - recon.dup.yen))}`}</span>
          {#if recon.credits.n}<span class="soft">· money in, {nRows(recon.credits.n)} {yen(recon.credits.yen)} (not imported)</span>{/if}
        </p>
        <p><span class="soft">Balance</span> {balanceLine(recon.netNow, names)} → <strong data-imp-net-after={recon.netAfter}>{balanceLine(recon.netAfter, names)}</strong></p>
      </div>
      <button type="button" class="primary big" disabled={!recon.ok.n || sending} onclick={() => (asking = true)} data-imp-commit>{sending ? 'Sending…' : `Import (${recon.ok.n})`}</button>
    </footer>
  {/if}
  <datalist id="imp-cats">{#each cats as c (c)}<option value={c}></option>{/each}</datalist>
</div>

<Sheet name="money.desk.import" bind:open={asking} title="Confirm the import" onclose={() => (asking = false)}
  confirm={{ verb: `Import ${recon.ok.n}`, disabled: !plan.length, yes: 'imp-yes', no: 'imp-no', onyes: () => void commit() }}>
  <div class="pv" data-imp-preview data-count={recon.ok.n} data-batches={plan.length}>
    <p class="bigp"><strong>{nRows(recon.ok.n)}</strong> · {yen(recon.ok.yen)}</p>
    <ul class="counts">
      {#each ['ok', 'bad', 'dup', 'skip'] as const as s (s)}<li data-imp-count={s}>{STATUS_NAME[s]} {count(s)}</li>{/each}
    </ul>
    {#if recon.bad.n}<p class="soft">The {recon.bad.n} to review won’t be imported.</p>{/if}
    <div class="balrow"><span class="soft">Balance</span> <span>{balanceLine(recon.netNow, names)}</span> <span aria-hidden="true">→</span> <strong>{balanceLine(recon.netAfter, names)}</strong></div>
    {#if plan.length > 1}<p class="soft">Sent in {plan.length} parts of up to 256; ⌘Z undoes one part at a time.</p>
    {:else}<p class="soft">⌘Z undoes it all at once.</p>{/if}
  </div>
</Sheet>

<style>
  .imp { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
  .soft { color: var(--ink-2); }
  .small { font-size: 13px; margin: 0; }
  .err { color: var(--danger); font-weight: 700; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .src { margin: 24px auto; width: min(760px, 100%); display: grid; gap: 12px; padding: 20px; background: var(--f-surface); border: 2px dashed var(--edge); border-radius: 14px; }
  .src.drag { background: var(--accent-wash); border-color: var(--accent); }
  .src h2 { margin: 0; font-size: 16px; }
  .src p { margin: 0; }
  .src textarea { font-family: var(--font-num), monospace; font-size: var(--fs-input); min-height: 160px; resize: vertical; }
  .file { position: relative; font-weight: 700; font-size: 13px; border: 2px solid var(--edge); border-radius: 10px; padding: 5px 10px; background: var(--f-surface); cursor: pointer; }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .file:focus-within { outline: 2px solid var(--accent); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; flex: none; font-size: 13px; font-weight: 700; }
  .bar label { display: inline-flex; align-items: center; gap: 6px; }
  .map { padding: 8px 12px; border-radius: 12px; background: var(--f-surface); border: 2px solid var(--line); }
  .pct { width: 72px; }
  .imp .primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .imp .link { border: 0; background: none; text-decoration: underline; color: var(--ink-2); padding: 4px; }
  .work { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .work.with-rules { grid-template-columns: minmax(0, 1fr) 400px; }
  .sheet { min-height: 0; display: flex; flex-direction: column; gap: 8px; }
  .bulk { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 12px; border-radius: 12px; background: var(--accent-wash); border: 2px solid var(--accent); font-size: 13px; }
  .grp { display: inline-flex; gap: 4px; }
  .catin { width: 120px; }
  .grid {
    /* their least fits beside the rules at 1440: 種別 whole (スキップ), 理由's button never clipped */
    --cols: 36px 72px 40px 100px minmax(110px, 2fr) 92px 108px 92px 72px minmax(90px, 1fr) minmax(166px, 1.6fr);
    flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; overflow: hidden;
  }
  .tr { display: grid; grid-template-columns: var(--cols); align-items: center; min-height: 36px; border-bottom: 1px solid var(--line); }
  .head { background: var(--bg); border-bottom: 2px solid var(--line); flex: none; }
  .th { padding: 0 8px; font-size: 13px; font-weight: 700; color: var(--ink-3); white-space: nowrap; }
  .num { text-align: right; justify-content: flex-end; }
  .tbody { overflow-y: auto; flex: 1; min-height: 0; overscroll-behavior: contain; }
  .space { box-sizing: border-box; }
  .tbody .tr { height: 36px; box-sizing: border-box; }
  .tbody .tr:hover { background: var(--sunken); }
  .tr.sel { background: var(--accent-wash); }
  .tr.st-skip .td:not(:first-child, :nth-child(2), [data-col='kind']) { color: var(--ink-2); }
  .td { padding: 0 6px; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 4px; min-width: 0; }
  .td.num { font-family: var(--font-num); font-variant-numeric: tabular-nums; }
  .imp .cell { all: unset; cursor: text; display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; border-radius: 4px; padding: 2px 0; }
  .td.num .cell { text-align: right; }
  .imp .cell:focus-visible { outline: 2px solid var(--accent); }
  .td input:not([type='checkbox']), .td select { width: 100%; box-sizing: border-box; font-family: inherit; font-size: var(--fs-input); height: 30px; padding: 1px 4px; border: 2px solid var(--edge); border-radius: 6px; background: var(--f-surface); color: var(--ink); }
  .td input[data-imp-edit] { border-color: var(--accent); }
  .why { font-size: 13px; color: var(--ink-2); }
  /* two lines in the row's 36px, the whole reason in its title */
  .why .txt { flex: 1; min-width: 0; white-space: normal; line-height: 1.15; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; }
  .st-bad .why { color: var(--danger); font-weight: 700; }
  /* the status: words carry it; 要確認 the danger's edge, OK the accent's wash, the rest quiet */
  .badge { font-size: 13px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: var(--sunken); color: var(--ink-2); }
  .b-ok { background: var(--accent-wash); color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .b-bad { background: var(--f-surface); color: var(--danger); box-shadow: inset 0 0 0 1.5px var(--danger); }
  .imp .mini { padding: 1px 6px; font-size: 13px; border-radius: 8px; flex: none; }
  .empty { margin: 32px auto; text-align: center; color: var(--ink-3); }
  input[type='checkbox'] { width: 16px; height: 16px; accent-color: var(--accent); }
  .rules { min-height: 0; overflow-y: auto; background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; padding: 10px 12px; display: block; }
  .rules summary { font-weight: 700; cursor: pointer; margin-bottom: 6px; }
  .rules ol { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 8px; }
  .rules li { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; padding: 6px; border-radius: 10px; background: var(--bg); }
  .rules .input { font-size: var(--fs-input); min-height: 28px; padding: 2px 6px; }
  .rules select { font-size: var(--fs-input); }
  .pat { flex: 1 1 140px; min-width: 0; }
  .yen { width: 72px; }
  .range { display: inline-flex; align-items: center; gap: 2px; font-size: 13px; }
  .ctl { display: inline-flex; gap: 2px; margin-left: auto; }
  .sum { flex: none; display: flex; align-items: center; gap: 16px; padding: 8px 12px; background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; font-size: 13px; }
  .lines { flex: 1; display: grid; gap: 4px; }
  .lines p { margin: 0; }
  .lines strong { font-family: var(--font-num), var(--font-ui); }
  .mark { margin-left: 6px; font-weight: 700; color: var(--danger); }
  .mark.okmark { color: var(--accent); }
  .imp .big { font-size: 14px; padding: 8px 16px; }
  .pv { display: grid; gap: 10px; padding: 0 0 8px; font: 400 var(--fs-body)/1.45 var(--font-ui); }
  .pv p { margin: 0; }
  .bigp { font: 700 var(--fs-talk)/1.4 var(--font-ui); }
  .counts { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0; padding: 0; list-style: none; font-weight: 700; }
  .balrow { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; padding: 10px 12px; border-radius: 12px; background: var(--sunken); }
</style>
