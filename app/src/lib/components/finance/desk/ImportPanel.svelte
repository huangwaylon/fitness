<script lang="ts">
  // 取り込み on the desk (DeskApp.svelte, its own chunk; docs/finance.md "The desk's import"): a CSV / TSV pasted or
  // dropped (an お金 export, a bank statement, or any table mapped by hand), read here in the
  // browser and never sent: a staging sheet of every row (drawn a window at a time) with its status (OK / 要確認 and
  // why / 重複 / スキップ), each row and the selection set by hand (種別, 支払った人, 分担, カテゴリー; a cell edited in
  // place), the bank's rules (ordered, "contains" and an amount range; kept on the config: members only), the totals and
  // the reconciliation to the yen, the balance after. 取り込む previews, then sends the OK rows as batches of ≤ 256 (each undoable: ⌘Z; 変更履歴's
  // 取り込み n件). The logic: importParse.ts, importFormats.ts, importRules.ts, importStage.ts.
  import { untrack } from 'svelte';
  import { FIN_CAT, FIN_RULE_P, FIN_RULES_MAX, type FinRule } from '#lib/contract/finance.ts';
  import { cleanLine } from '#lib/contract/text.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen, parsePercent } from '#lib/finance/money.ts';
  import { defaultSplitFor, percentOf, shareFor } from '#lib/finance/split.ts';
  import { localKV } from '#lib/sync/storage.ts';
  import type { PersonId } from '#lib/types.ts';
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import type { Batch } from './batches.ts';
  import { decodeBytes, parseTable, readDate, readYen } from './importParse.ts';
  import { detectFormat, FORMAT_NAME, guessMapping, MAP_FIELDS, MAP_NAME, mapKey, srcRows, type ImportFormat, type Mapping } from './importFormats.ts';
  import { RULE_MODE } from './importRules.ts';
  import { importBatches, reconcile, stage, STATUS_NAME, type Edit, type Kind, type Staged, type Status } from './importStage.ts';
  import { abText, balanceLine, psFromA } from './labels.ts';
  import { newId } from '../source.ts';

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
  function remembered(): Kept {
    let all: Kept;
    try {
      all = JSON.parse(localKV()?.getItem(MAPS_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
    const kept = Object.fromEntries(Object.entries(all).filter(([, v]) => v?.header === true));
    if (Object.keys(kept).length !== Object.keys(all).length) localKV()?.setItem(MAPS_KEY, JSON.stringify(kept));
    return kept;
  }
  function remember(): void {
    const all = remembered(), key = mapKey(table, header);
    if (!key) return;
    delete all[key];
    const next = Object.fromEntries([...Object.entries(all), [key, { map, header }]].slice(-MAPS_MAX));
    localKV()?.setItem(MAPS_KEY, JSON.stringify(next));
  }

  function load(name: string, enc: string, text: string): void {
    error = null;
    source = { name, enc, text };
    edits = new Map();
    selected = new Set();
    show = 'all';
    const t = parseTable(text);
    if (!t.length) return void ((error = '行が見つかりません'), (source = null));
    format = detectFormat(t);
    const kept = remembered()[mapKey(t, true)!];
    ({ map, header } = kept ?? guessMapping(t));
  }
  async function readFile(f: File | undefined): Promise<void> {
    if (!f) return;
    if (f.size > FILE_MAX) return void (error = 'ファイルが大きすぎます（5MBまで）');
    const d = decodeBytes(new Uint8Array(await f.arrayBuffer()));
    if ('error' in d) return void (error = d.error);
    load(f.name, d.enc === 'shift_jis' ? 'Shift_JIS から変換' : 'UTF-8', d.text);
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
    const r = { ...rules[i], ...patch };
    for (const k of Object.keys(r) as (keyof FinRule)[]) if (r[k] === undefined || (k !== 'p' && r[k] === '')) delete r[k];
    if (r.m !== 'share') delete r.ps;
    rules = rules.map((x, j) => (j === i ? r : x));
  }
  function moveRule(i: number, by: number): void {
    const j = i + by;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j], next[i]];
    rules = next;
  }
  function addRule(p = ''): void {
    if (rules.length >= FIN_RULES_MAX) return say(`ルールは${FIN_RULES_MAX}件までです`);
    rules = [...rules, { p: cleanLine(p, FIN_RULE_P), m: 'share' }];
    rulesOpen = true;
  }
  const rulesOk = $derived(rules.every((r) => cleanLine(r.p, FIN_RULE_P) !== '' && (r.min === undefined || r.max === undefined || r.min <= r.max)));
  const yenOrNone = (v: string): number | undefined => {
    const y = readYen(v);
    return y && !('error' in y) && y.yen >= 1 ? y.yen : undefined;
  };

  // ---- staging ----
  const shareOf = (p: PersonId): number => {
    const typed = parsePercent(shareInput);
    return p === payer && typed !== null ? typed * 100 : defaultSplitFor(ledger.config, p);
  };
  let edits = $state.raw(new Map<number, Edit>());
  const src = $derived(source ? srcRows(format, table, { names, map, header }) : { rows: [], other: 0 });
  const rows: Staged[] = $derived(stage(src.rows, { format, payer, share: shareOf, rules, useRules }, edits, ledger.all));
  const recon = $derived(reconcile(rows, ledger.entries));
  const noRule = $derived(rows.filter((r) => r.rule === -1 && r.status !== 'skip').length);
  let show = $state<'all' | Status | 'norule'>('all');
  const visible = $derived(show === 'all' ? rows : show === 'norule' ? rows.filter((r) => r.rule === -1 && r.status !== 'skip') : rows.filter((r) => r.status === show));
  // the list drawn a window at a time, as the table (rows of ROW_H: a 3,000-row statement draws a few dozen)
  const ROW_H = 36;
  const OVERSCAN = 12;
  let top = $state(0);
  let height = $state(600);
  const first = $derived(Math.max(0, Math.floor(top / ROW_H) - OVERSCAN));
  const last = $derived(Math.min(visible.length, Math.ceil((top + height) / ROW_H) + OVERSCAN));
  const shown = $derived(visible.slice(first, last));
  const count = (s: Status): number => (s === 'skip' ? rows.filter((r) => r.status === 'skip').length : recon[s].n);
  const cats = $derived([...new Set([...ledger.config.cats, ...rules.map((r) => r.cat ?? '').filter(Boolean)])]);

  function edit(i: number, patch: Edit): void {
    const next = new Map(edits);
    next.set(i, { ...next.get(i), ...patch });
    edits = next;
  }
  let selected = $state.raw(new Set<number>());
  const allShown = $derived(visible.length > 0 && visible.every((r) => selected.has(r.i)));
  function toggle(i: number, on: boolean): void {
    const s = new Set(selected);
    if (on) s.add(i);
    else s.delete(i);
    selected = s;
  }
  function bulk(patch: Edit): void {
    const next = new Map(edits);
    for (const i of selected) next.set(i, { ...next.get(i), ...patch });
    edits = next;
  }
  let bulkKind = $state<'' | Kind>('');
  let bulkPayer = $state<'' | PersonId>('');
  let bulkShare = $state('');
  let bulkCat = $state('');
  /** A's percent typed as a row's payer's share. */
  const psOfA = (r: Staged, a: number): number => psFromA(r.e.payer ?? payer, a * 100);
  /** 分担を設定: A's percent on each selected row, as that row's payer's share. */
  function bulkShareSet(): void {
    const a = parsePercent(bulkShare);
    if (a === null) return;
    const next = new Map(edits);
    for (const r of rows) if (selected.has(r.i)) next.set(r.i, { ...next.get(r.i), ps: psOfA(r, a) });
    edits = next;
  }

  // ---- a cell edited in place ----
  type Col = 'd' | 'desc' | 'amt' | 'ps' | 'cat';
  let editing = $state<{ i: number; col: Col; value: string } | null>(null);
  function startEdit(r: Staged, col: Col): void {
    const v = col === 'd' ? r.e.d || (src.rows[r.i]?.rawD ?? '') : col === 'amt' ? (r.e.amt === null ? '' : String(r.e.amt)) : col === 'ps' ? String(percentOf(shareFor({ payer: r.e.payer ?? payer, ps: r.e.ps }, 'A'))) : r.e[col];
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
      const p = parsePercent(value);
      if (p !== null) edit(i, { ps: psOfA(r, p) });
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
        return say(`${b.label}を送れませんでした（${r.error ?? ''}）${n ? `: ${n}件は取り込みずみ` : ''}`);
      }
      n += b.ops.length;
    }
    sending = false;
    say(`取り込みました（${n}件、⌘Zで取り消せます）`);
  }
  const yen = (n: number) => formatYen(n);
</script>

<div class="imp" data-desk-import>
  {#if !source}
    <div class="src" class:drag={dragging} role="region" aria-label="取り込むデータ" data-imp-drop
      ondragover={(e) => (e.preventDefault(), (dragging = true))} ondragleave={() => (dragging = false)} ondrop={drop}>
      <h2>CSV・TSV を取り込む</h2>
      <p class="soft"><Phrases text="お金の書き出しや銀行の明細などを貼り付けるか、ファイルをここにドロップしてください。読み込みはこのパソコンの中だけで、元のデータは送られません。" /></p>
      <textarea class="input" bind:value={paste} rows="8" placeholder="ここに貼り付け" spellcheck="false" data-imp-paste></textarea>
      <div class="row">
        <button type="button" class="primary" disabled={!paste.trim()} onclick={() => load('貼り付け', '', paste)} data-imp-load>読み込む</button>
        <label class="file">ファイルを選ぶ<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onchange={(e) => void readFile(e.currentTarget.files?.[0])} data-imp-file /></label>
        <span class="soft">UTF-8 / Shift_JIS · .csv .tsv .txt</span>
      </div>
      {#if error}<p class="err" role="alert" data-imp-error><Phrases text={error} /></p>{/if}
    </div>
  {:else}
    <div class="bar" data-imp-source>
      <strong>{source.name}</strong>
      <span class="soft" data-imp-enc={source.enc}>{table.length}行{source.enc ? ` · ${source.enc}` : ''}{src.other ? ` · 取引以外の行 ${src.other}` : ''}</span>
      <label>形式
        <select bind:value={format} data-imp-format>{#each Object.entries(FORMAT_NAME) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select>
      </label>
      <label>支払った人
        <select bind:value={payer} data-imp-payer><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
      </label>
      <label>共有の分担（払った人の分）
        <input class="pct" inputmode="numeric" bind:value={shareInput} placeholder="{percentOf(defaultSplitFor(ledger.config, payer))}%" data-imp-share />
      </label>
      <button type="button" class="link" onclick={reset} data-imp-reset>やり直す</button>
    </div>

    {#if format === 'generic'}
      <div class="bar map" data-imp-map>
        <label class="row"><input type="checkbox" bind:checked={header} onchange={remember} /> 1行目は見出し</label>
        {#each MAP_FIELDS as f (f)}
          <label>{MAP_NAME[f]}
            <select bind:value={map[f]} onchange={remember} data-map={f}>
              <option value={-1}>—</option>
              {#each table[0] ?? [] as c, j (j)}<option value={j}>{header ? c || `列${j + 1}` : `列${j + 1}（${c.slice(0, 12)}）`}</option>{/each}
            </select>
          </label>
        {/each}
      </div>
    {/if}

    <div class="work" class:with-rules={useRules}>
      <div class="sheet">
        <div class="bar chips" role="group" aria-label="表示する行">
          {#each [['all', `すべて ${rows.length}`], ['ok', `OK ${count('ok')}`], ['bad', `要確認 ${count('bad')}`], ['dup', `重複 ${count('dup')}`], ['skip', `スキップ ${count('skip')}`], ...(useRules ? [['norule', `ルールなし ${noRule}`]] : [])] as [k, label] (k)}
            <button type="button" aria-pressed={show === k} onclick={() => (show = k as typeof show)} data-imp-show={k}>{label}</button>
          {/each}
        </div>
        {#if selected.size}
          <div class="bulk" data-imp-bulk={selected.size}>
            <strong>{selected.size}件を選択</strong>
            <span class="grp"><select bind:value={bulkKind} aria-label="種別" data-imp-bulk-kind><option value="">種別…</option><option value="x">支出</option><option value="s">精算</option><option value="skip">スキップ</option></select>
              <button type="button" disabled={!bulkKind} onclick={() => bulkKind && bulk({ kind: bulkKind })}>設定</button></span>
            <span class="grp"><select bind:value={bulkPayer} aria-label="支払った人"><option value="">支払った人…</option><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
              <button type="button" disabled={!bulkPayer} onclick={() => bulkPayer && bulk({ payer: bulkPayer })}>設定</button></span>
            <span class="grp"><input class="pct" inputmode="numeric" bind:value={bulkShare} placeholder="{names.A}の分 %" aria-label="分担（{names.A}の分 %）" />
              <button type="button" disabled={parsePercent(bulkShare) === null} onclick={bulkShareSet}>分担を設定</button></span>
            <span class="grp"><input class="catin" list="imp-cats" bind:value={bulkCat} placeholder="カテゴリー" aria-label="カテゴリー" data-imp-bulk-cat />
              <button type="button" onclick={() => bulk({ cat: bulkCat })}>設定</button></span>
            <button type="button" class="link" onclick={() => (selected = new Set())}>選択解除</button>
          </div>
        {/if}
        <div class="grid" role="table" aria-label="取り込む行" data-imp-grid data-rows={visible.length}>
          <div class="tr head" role="row">
            <span class="th" role="columnheader"><input type="checkbox" checked={allShown} aria-label="表示中をすべて選択" onchange={(e) => {
              const shown = new Set(visible.map((r) => r.i));
              selected = e.currentTarget.checked ? new Set([...selected, ...shown]) : new Set([...selected].filter((i) => !shown.has(i)));
            }} data-imp-all /></span>
            <span class="th" role="columnheader">状態</span><span class="th num" role="columnheader">行</span><span class="th" role="columnheader">日付</span>
            <span class="th" role="columnheader">メモ</span><span class="th num" role="columnheader">金額</span><span class="th" role="columnheader">種別</span>
            <span class="th" role="columnheader">支払った人</span><span class="th" role="columnheader">分担 A:B</span><span class="th" role="columnheader">カテゴリー</span>
            <span class="th" role="columnheader">理由</span>
          </div>
          <div class="tbody" bind:clientHeight={height} onscroll={(e) => (top = e.currentTarget.scrollTop)} data-imp-body>
            <div class="space" style:height="{visible.length * ROW_H}px" style:padding-top="{first * ROW_H}px">
            {#each shown as r (r.i)}
              <div class="tr st-{r.status}" class:sel={selected.has(r.i)} role="row" data-imp-row={r.i} data-status={r.status}>
                <span class="td" role="cell"><input type="checkbox" checked={selected.has(r.i)} aria-label="{r.n}行目を選択" onchange={(e) => toggle(r.i, e.currentTarget.checked)} /></span>
                <span class="td" role="cell"><span class="badge b-{r.status}">{STATUS_NAME[r.status]}</span></span>
                <span class="td num soft" role="cell">{r.n}</span>
                {#each ['d', 'desc', 'amt'] as const as col (col)}
                  <span class="td" class:num={col === 'amt'} role="cell" data-col={col}>
                    {#if editing?.i === r.i && editing.col === col}
                      <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label={col} data-imp-edit />
                    {:else}
                      <button type="button" class="cell" onclick={() => startEdit(r, col)} title="クリックで編集">{col === 'amt' ? (r.e.amt === null ? '—' : yen(r.e.amt)) : col === 'd' ? r.e.d || src.rows[r.i]?.rawD || '—' : r.e.desc || '（メモなし）'}</button>
                    {/if}
                  </span>
                {/each}
                <span class="td" role="cell" data-col="kind">
                  <select value={r.kind} aria-label="種別" disabled={r.credit} title={r.credit ? '入金は取り込みません' : undefined} onchange={(e) => edit(r.i, { kind: e.currentTarget.value as Kind })} data-imp-kind>
                    <option value="x">支出</option><option value="s">精算</option><option value="skip">スキップ</option>
                  </select>
                </span>
                <span class="td" role="cell" data-col="payer">
                  <select value={r.e.payer ?? ''} aria-label="支払った人" onchange={(e) => edit(r.i, { payer: e.currentTarget.value as PersonId })}>
                    {#if !r.e.payer}<option value="">—</option>{/if}<option value="A">{names.A}</option><option value="B">{names.B}</option>
                  </select>
                </span>
                <span class="td" role="cell" data-col="ps">
                  {#if editing?.i === r.i && editing.col === 'ps'}
                    <input bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="{names.A}の分 %" data-imp-edit />
                  {:else if r.kind === 'x'}
                    <button type="button" class="cell" onclick={() => startEdit(r, 'ps')} title="{names.A}の分 %">{abText({ payer: r.e.payer ?? payer, ps: r.e.ps })}</button>
                  {:else}<span class="soft">—</span>{/if}
                </span>
                <span class="td" role="cell" data-col="cat">
                  {#if editing?.i === r.i && editing.col === 'cat'}
                    <input list="imp-cats" bind:value={editing.value} onkeydown={editKeys} onblur={commitEdit} {@attach focus} aria-label="カテゴリー" data-imp-edit />
                  {:else if r.kind === 'x'}
                    <button type="button" class="cell" onclick={() => startEdit(r, 'cat')}>{r.e.cat || '未分類'}</button>
                  {:else}<span class="soft">—</span>{/if}
                </span>
                <span class="td why" role="cell" title={r.why} data-imp-why>
                  <span class="txt">{r.why}</span>
                  {#if r.forcible}<button type="button" class="mini" onclick={() => edit(r.i, { force: true })} data-imp-force>取り込む</button>{/if}
                  {#if r.rule === -1 && r.status !== 'skip'}<button type="button" class="mini" onclick={() => addRule(src.rows[r.i]?.text.split(' ')[0] ?? '')} data-imp-addrule>ルールに</button>{/if}
                </span>
              </div>
            {/each}
            </div>
            {#if !visible.length}<p class="empty">この条件の行はありません</p>{/if}
          </div>
        </div>
      </div>

      {#if useRules}
        <details class="rules" bind:open={rulesOpen} data-imp-rules={rules.length}>
          <summary>取り込みルール（{rules.length}）</summary>
          <p class="soft small"><Phrases text="上から順に、メモ（と明細の備考）に含まれる文字で決めます。最初に当てはまったルールだけ。どれにも当てはまらない行は共有・未分類です。ルールはお金の記録にだけ保存されます。" /></p>
          <ol>
            {#each rules as rule, i (i)}
              <li data-rule={i}>
                <input class="input pat" value={rule.p} maxlength={FIN_RULE_P} placeholder="含む文字" aria-label="含む文字" aria-invalid={!cleanLine(rule.p, FIN_RULE_P) || undefined}
                  oninput={(e) => setRule(i, { p: e.currentTarget.value })} data-rule-p />
                <select value={rule.m} aria-label="扱い" onchange={(e) => setRule(i, { m: e.currentTarget.value as FinRule['m'] })} data-rule-m>
                  {#each Object.entries(RULE_MODE) as [k, v] (k)}<option value={k}>{v}</option>{/each}
                </select>
                {#if rule.m === 'own' || rule.m === 'share'}
                  <input class="input catin" list="imp-cats" value={rule.cat ?? ''} placeholder="カテゴリー" aria-label="カテゴリー" onchange={(e) => setRule(i, { cat: cleanLine(e.currentTarget.value, FIN_CAT) || undefined })} data-rule-cat />
                {/if}
                {#if rule.m === 'share'}
                  <input class="input pct" value={rule.ps === undefined ? '' : String(percentOf(rule.ps))} placeholder="既定%" aria-label="払った人の分 %"
                    onchange={(e) => { const p = parsePercent(e.currentTarget.value); setRule(i, { ps: p === null ? undefined : p * 100 }); }} />
                {/if}
                <select value={rule.payer ?? ''} aria-label="支払った人" onchange={(e) => setRule(i, { payer: (e.currentTarget.value || undefined) as PersonId | undefined })}>
                  <option value="">明細の人</option><option value="A">{names.A}</option><option value="B">{names.B}</option>
                </select>
                <span class="range">
                  <input class="input yen" value={rule.min ?? ''} placeholder="¥下限" aria-label="金額の下限" onchange={(e) => setRule(i, { min: yenOrNone(e.currentTarget.value) })} />〜
                  <input class="input yen" value={rule.max ?? ''} placeholder="¥上限" aria-label="金額の上限" onchange={(e) => setRule(i, { max: yenOrNone(e.currentTarget.value) })} />
                </span>
                <span class="ctl">
                  <button type="button" class="mini" aria-label="上へ" disabled={i === 0} onclick={() => moveRule(i, -1)}>↑</button>
                  <button type="button" class="mini" aria-label="下へ" disabled={i === rules.length - 1} onclick={() => moveRule(i, 1)}>↓</button>
                  <button type="button" class="mini" aria-label="削除" onclick={() => (rules = rules.filter((_, j) => j !== i))}>✕</button>
                </span>
              </li>
            {/each}
          </ol>
          <div class="row">
            <button type="button" onclick={() => addRule()} data-imp-rule-add>ルールを追加</button>
            <button type="button" disabled={!rulesDirty} onclick={() => (rules = savedRules())}>元に戻す</button>
            <button type="button" class="primary" disabled={!rulesDirty || !rulesOk} onclick={() => saveRules($state.snapshot(rules) as FinRule[])} data-imp-rules-save>ルールを保存</button>
          </div>
        </details>
      {/if}
    </div>

    <footer class="sum" data-imp-recon data-balanced={recon.balanced}>
      <div class="lines">
        <p>
          <span class="soft">出金 {recon.debits.n}件</span> <strong>{yen(recon.debits.yen)}</strong>
          = 取り込み <strong data-imp-ok-yen={recon.ok.yen}>{yen(recon.ok.yen)}</strong>（{recon.ok.n}件）
          ＋ スキップ {yen(recon.skip.yen)}（{recon.skip.n}件） ＋ 重複 {yen(recon.dup.yen)}（{recon.dup.n}件）
          {#if recon.bad.n || recon.debits.unknown}<span class="err">· 要確認 {recon.bad.n}件</span>{/if}
          <span class="mark" class:okmark={recon.balanced}>{recon.balanced ? '✓ 1円まで一致' : recon.bad.n || recon.debits.unknown ? '要確認の行を直すかスキップに' : `差 ${yen(Math.abs(recon.debits.yen - recon.ok.yen - recon.skip.yen - recon.dup.yen))}`}</span>
          {#if recon.credits.n}<span class="soft">· 入金 {recon.credits.n}件 {yen(recon.credits.yen)}（取り込みません）</span>{/if}
        </p>
        <p><span class="soft">残高</span> {balanceLine(recon.netNow, names)} → <strong data-imp-net-after={recon.netAfter}>{balanceLine(recon.netAfter, names)}</strong></p>
      </div>
      <button type="button" class="primary big" disabled={!recon.ok.n || sending} onclick={() => (asking = true)} data-imp-commit>{sending ? '送信中…' : `取り込む（${recon.ok.n}件）`}</button>
    </footer>
  {/if}
  <datalist id="imp-cats">{#each cats as c (c)}<option value={c}></option>{/each}</datalist>
</div>

<Sheet name="money.desk.import" bind:open={asking} title="取り込みの確認" onclose={() => (asking = false)}
  confirm={{ verb: `${recon.ok.n}件を取り込む`, disabled: !plan.length, yes: 'imp-yes', no: 'imp-no', onyes: () => void commit() }}>
  <div class="pv" data-imp-preview data-count={recon.ok.n} data-batches={plan.length}>
    <p class="bigp"><strong>{recon.ok.n}件</strong> · {yen(recon.ok.yen)}</p>
    <ul class="counts">
      {#each ['ok', 'bad', 'dup', 'skip'] as const as s (s)}<li data-imp-count={s}>{STATUS_NAME[s]} {count(s)}件</li>{/each}
    </ul>
    {#if recon.bad.n}<p class="soft"><Phrases text={`要確認の${recon.bad.n}件は取り込みません。`} /></p>{/if}
    <div class="balrow"><span class="soft">残高</span> <span>{balanceLine(recon.netNow, names)}</span> <span aria-hidden="true">→</span> <strong>{balanceLine(recon.netAfter, names)}</strong></div>
    {#if plan.length > 1}<p class="soft"><Phrases text={`256件ずつ${plan.length}回に分けて送ります。⌘Zは1回ごとに取り消します。`} /></p>
    {:else}<p class="soft">⌘Zでまとめて取り消せます。</p>{/if}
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
    /* (their least fits beside the rules at 1440: the 理由 column's button never clipped) */
    --cols: 36px 72px 40px 100px minmax(110px, 2fr) 92px 84px 92px 72px minmax(90px, 1fr) minmax(190px, 1.6fr);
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
  .why .txt { overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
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
