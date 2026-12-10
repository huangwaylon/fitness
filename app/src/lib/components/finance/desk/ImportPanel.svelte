<script lang="ts">
  // 取り込み on the desk (DeskApp.svelte, its own chunk; docs/finance.md "The desk's import"): a bank's statement
  // dropped, chosen or pasted, read in the browser only (contract/table.ts decodeBytes, parseTable), its format told
  // (contract/sources/ detectSource) and its account picked (those of its format: bankKey.ts acctsOf), read as that
  // account's statement (contract/statement.ts readStatement: oldest first, keyed), then staged line by line
  // (BankImport.svelte). Its split (this computer's import split) is kept on this device, apart from Settings' default.
  import { acctsOf, ACCOUNTS, type AcctId } from '#lib/contract/bankKey.ts';
  import { isBp, type FinEntry, type FinLogRow } from '#lib/contract/finance.ts';
  import type { FinBank } from '#lib/contract/finBank.ts';
  import type { RowsToday } from '#lib/contract/api.ts';
  import type { FinRules } from '#lib/contract/finRules.ts';
  import { detectSource } from '#lib/contract/sources/index.ts';
  import { FORMAT_NAMES, readStatement } from '#lib/contract/statement.ts';
  import { decodeBytes, parseTable } from '#lib/contract/table.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { percentBp } from '#lib/finance/money.ts';
  import { DEVICE, localKV, readJson, writeJson } from '#lib/sync/storage.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { Batch } from './batches.ts';
  import BankImport from './BankImport.svelte';
  import { IMPORT_SPLIT } from '#lib/finance/import/types.ts';
  import { splitText, SPLIT_PRESETS } from './labels.ts';
  import { shareText } from '../entryDraft.ts';
  import './import.css';

  interface Props {
    ledger: Ledger;
    names: Record<PersonId, string>;
    me: PersonId;
    /** A batch sent through the desk's store (on the ⌘Z stack). */
    send: (b: Batch) => Promise<{ ok: boolean; error?: string }>;
    /** An entry's History opened (a look-alike's, a linked line's). */
    onshow: (e: FinEntry) => void;
    say: (t: string) => void;
    /** This member's bank lines. */
    bank: ReadonlyMap<string, FinBank>;
    readRun: (run: string) => Promise<FinLogRow[] | { error: string }>;
    current: (type: 'fin_e' | 'fin_b', id: string) => Record<string, unknown> | null;
    /** A commit's lines left out, shown in the Bank tab. */
    onexcluded: (keys: string[]) => void;
    /** This member's import rules, and a change to them (a row's Make a rule). */
    rules: FinRules | null;
    onrules: (next: FinRules, label?: string) => void;
    /** Today's rows written (the confirm's warning near the bulk guard). */
    rowsToday?: () => Promise<RowsToday | null>;
  }
  let { ledger, names, me, send, onshow, say, bank, readRun, current, onexcluded, rules, onrules, rowsToday }: Props = $props();

  /** The import's default split on this device (the payer's share, basis points). */
  const SPLIT_KEY = DEVICE.moneyImportSplit;
  /** A file at most (bytes): years of a bank's lines are far under. */
  const FILE_MAX = 5_000_000;
  const FORMATS = FORMAT_NAMES;

  let paste = $state('');
  let file = $state.raw<{ name: string; enc: string; text: string } | null>(null);
  let error = $state<string | null>(null);
  let dragging = $state(false);
  const table = $derived(file ? parseTable(file.text) : []);
  const source = $derived(detectSource(table));
  const accts = $derived(source ? acctsOf(source.fmt) : []);
  let acct = $state<AcctId | null>(null);
  const read = $derived.by(() => {
    const st = file && acct ? readStatement(file.text, me, acct) : null;
    return st && !('error' in st) ? st : { lines: [], other: 0 };
  });
  let split = $state(((v) => (isBp(v) ? v : IMPORT_SPLIT))(readJson<number>(localKV(), SPLIT_KEY)));
  let splitInput = $state('');
  function setSplit(bp: number): void {
    split = bp;
    splitInput = '';
    writeJson(localKV(), SPLIT_KEY, bp);
  }
  const isPreset = (bp: number): boolean => (SPLIT_PRESETS as readonly number[]).includes(bp);

  function load(name: string, enc: string, text: string): void {
    const t = parseTable(text);
    const s = t.length ? detectSource(t) : null;
    if (!s) return void ((error = t.length ? `Can’t read this file: not a statement this app reads (${FORMATS})` : 'No rows found'), (file = null));
    error = null;
    file = { name, enc, text };
    acct = acctsOf(s.fmt)[0] ?? null;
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
    file = null;
    paste = '';
    error = null;
  }
</script>

<div class="imp" data-desk-import>
  {#if !file || !source}
    <div class="src" class:drag={dragging} role="region" aria-label="Statement to import" data-imp-drop
      ondragover={(e) => (e.preventDefault(), (dragging = true))} ondragleave={() => (dragging = false)} ondrop={drop}>
      <h2>Import a bank statement</h2>
      <p class="soft">Drop the bank’s statement here ({FORMATS}), or paste its rows. It’s read on this computer only; the file itself is never sent.</p>
      <textarea class="input" bind:value={paste} rows="8" placeholder="Paste here" spellcheck="false" data-imp-paste></textarea>
      <div class="row">
        <button type="button" class="primary" disabled={!paste.trim()} onclick={() => load('Pasted', '', paste)} data-imp-load>Preview</button>
        <label class="file">Choose a file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onchange={(e) => void readFile(e.currentTarget.files?.[0])} data-imp-file /></label>
        <span class="soft">UTF-8 / Shift_JIS · .csv .tsv .txt</span>
      </div>
      {#if error}<p class="err" role="alert" data-imp-error>{error}</p>{/if}
    </div>
  {:else}
    <div class="bar" data-imp-source data-imp-fmt={source.fmt}>
      <strong>{file.name}</strong>
      <button type="button" class="link" onclick={reset} data-imp-reset>Start over</button>
      <span class="soft" data-imp-enc={file.enc}>{read.lines.length} {read.lines.length === 1 ? 'line' : 'lines'}{file.enc ? ` · ${file.enc}` : ''}{read.other ? ` · ${read.other} other ${read.other === 1 ? 'row' : 'rows'}` : ''}</span>
      <label>Account
        <select bind:value={acct} data-imp-acct>{#each accts as a (a)}<option value={a}>{ACCOUNTS[a].name}</option>{/each}</select>
      </label>
      <span class="grp" role="group" aria-label="This computer’s import split (payer : other)" title="Each new line’s split unless a rule or a person sets one: payer : other. Kept on this computer, apart from Settings’ default split" data-imp-split-label>This computer’s import split
        {#each SPLIT_PRESETS as bp (bp)}<button type="button" class="mini" aria-pressed={split === bp} onclick={() => setSplit(bp)} data-imp-split={bp}>{splitText(bp)}</button>{/each}
        <input class="pct" inputmode="decimal" bind:value={splitInput} placeholder={isPreset(split) ? '%' : `${shareText(split)}%`} aria-label="Import split (the payer’s %)"
          onkeydown={(e) => { const bp = percentBp(splitInput); if (e.key === 'Enter' && bp !== null) setSplit(bp); }} onblur={() => { const bp = percentBp(splitInput); if (bp !== null) setSplit(bp); }} data-imp-share />
      </span>
    </div>
    {#if acct}
      {#key acct}
        <BankImport lines={read.lines} {source} {acct} complete={ACCOUNTS[acct].complete} {ledger} {bank} {names} {me} share={split} {send} {readRun} {current} {onshow} {say} {onexcluded} {rules} {onrules} {rowsToday} />
      {/key}
    {:else}<p class="err" role="alert" data-imp-error>No account reads this format</p>{/if}
  {/if}
</div>
