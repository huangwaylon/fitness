<script lang="ts">
  // 取り込み of a bank statement (ImportPanel.svelte's: its lines, format and account; docs/finance.md "The desk's
  // import"): the member's own lines keyed, chained and staged against their stored lines (lib/finance/import/:
  // prepared once per file and record read, each edit applied over it). A person goes through the lines to review
  // (new, pending, differs) in the table (ImportLines.svelte): Include on is shared (a new entry, a refund for money
  // in, or the entry a suggestion links: a settlement, a recurring month, a look-alike), off is not shared (personal,
  // not spending for money in); nothing is on till a person turns it on (a suggestion readies the line: its tick, or
  // Accept, takes it). A decided line whose entry bears the bank's old name of the shop takes the new (ticked; unticked
  // keeps it). Lines decided before and unchanged send nothing; the commit is one run (batchKind.ts `run`, kept on this
  // computer before its first group goes: importRun.ts), a line never split, and Undo import puts the whole run back.
  // After it, its lines not shared open in the Bank tab (`onexcluded`). The member's rules (contract/finRules.ts) set a
  // line's default after the specific links (ticked at a split, or left out); a row's Make a rule adds one from it
  // (RuleForm.svelte), first. Nothing ever sets a new entry's memo but a person: it is the line's (memoDesc).
  import type { FinEntry, FinLogRow } from '#lib/contract/finance.ts';
  import { ACCOUNTS, type AcctId } from '#lib/contract/bankKey.ts';
  import type { Source } from '#lib/contract/sources/index.ts';
  import type { StatementLine } from '#lib/contract/statement.ts';
  import type { FinBank } from '#lib/contract/finBank.ts';
  import { describeRule, rulesWith, type FinRules, type RuleBody } from '#lib/contract/finRules.ts';
  import { bulkOver, EVENTS_MAX, type RowsToday } from '#lib/contract/api.ts';
  import { apply, inLineView, isIncluded, isReviewable } from '#lib/finance/import/apply.ts';
  import { importRun } from '#lib/finance/import/commit.ts';
  import { prepared } from '#lib/finance/import/prepare.ts';
  import type { LineEdit, LineView } from '#lib/finance/import/types.ts';
  import type { Ledger } from '#lib/finance/ledger.ts';
  import { formatYen as yen, percentBp } from '#lib/finance/money.ts';
  import { otherOf } from '#lib/finance/split.ts';
  import type { PersonId } from '#lib/types.ts';
  import Sheet from '../../ui/Sheet.svelte';
  import { newEntryId } from '../source.ts';
  import { BATCH_MAX, type Batch } from './batches.ts';
  import { idFor } from './batchKind.ts';
  import CatPicker from './CatPicker.svelte';
  import ImportLines, { type LineActs } from './ImportLines.svelte';
  import { keepLastRun, lastRunKept, sendRun, undoImportRun } from './importRun.ts';
  import { balanceLine, splitText, SPLIT_PRESETS } from './labels.ts';
  import RuleForm from './RuleForm.svelte';
  import { draftFromLine, type RuleDraft } from './rules.ts';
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
    /** The lines a commit left out (not shared: personal, not spending): shown in the Bank tab. */
    onexcluded: (keys: string[]) => void;
    /** This member's import rules (each a line's default: import/suggest.ts), and a change to them (Make a rule). */
    rules: FinRules | null;
    onrules: (next: FinRules, label?: string) => void;
    /** Today's rows written (deskStore.svelte.ts rowsToday): the confirm warns near the bulk guard. */
    rowsToday?: () => Promise<RowsToday | null>;
  }
  let { lines, source, acct, complete, ledger, bank, names, me, share, send, readRun, current, onshow, say, onexcluded, rules, onrules, rowsToday }: Props = $props();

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
  const VIEWS: [LineView, string][] = [['new', 'To review'], ['in', 'Included'], ['off', 'Not shared'], ['done', 'Decided'], ['renamed', 'Renamed by the bank'], ['missing', 'Missing'], ['bad', 'Can’t import']];
  const counts = $derived(Object.fromEntries(VIEWS.map(([v]) => [v, staged.filter((l) => inLineView(l, v)).length])) as Record<LineView, number>);
  const visible = $derived(staged.filter((l) => inLineView(l, view) || keep.has(l.key)));
  function setView(v: LineView): void {
    view = v;
    keep = new Set();
  }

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
  const acts: LineActs = {
    inc: setInc,
    preset(l, ps) {
      if (!isReviewable(l)) return;
      patch([l.key], () => ({ ps, included: true, ...(l.act.k === 'link' ? { act: { k: 'new' as const } } : {}) }));
      keep = new Set([...keep, l.key]);
    },
    edit: (key, e) => patch([key], () => e),
    makeRule: (l) => void ((ruleDraft = draftFromLine(l, share)), (ruleStart = JSON.stringify(ruleDraft))),
    show: (e) => onshow(e)
  };
  const included = $derived(staged.filter(isIncluded));

  // ---- the included lines' bulk set ----
  let bulkShare = $state('');
  let bulkCat = $state('');
  const bulk = (p: LineEdit): void => patch(included.filter((l) => l.act.k !== 'link' && l.act.k !== 'settle').map((l) => l.key), () => p);

  // ---- the commit, and Undo import (importRun.ts) ----
  let asking = $state(false);
  let sending = $state(false);
  let lastRun = $state(lastRunKept());
  /** The last commit's lines not shared (personal, not spending), for the Bank tab. */
  let excluded = $state.raw<string[]>([]);
  const plan = $derived(asking ? importRun(staged, acct, me, Date.now(), newEntryId, idFor('run'), ledger.all) : []);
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
    const r = await sendRun(batches, send, (run) => ((lastRun = run), keepLastRun(run)));
    sending = false;
    if (!r.ok) return say(`Couldn’t send ${r.label} (${r.error})${r.done ? `: ${r.done} of ${batches.length} parts in (Undo import puts them back)` : ''}`);
    excluded = batches.flatMap((b) => b.ops.filter((o) => o.type === 'fin_b' && o.after.v !== undefined).map((o) => String(o.after.id)));
    edits = new Map();
    keep = new Set();
    say('Imported (Undo import puts it all back)');
  }
  async function undoImport(): Promise<void> {
    if (!lastRun) return;
    const r = await undoImportRun(lastRun, { readRun, current, send, now: Date.now(), id: () => idFor('undo') });
    if (!r.ok) return say(r.error);
    say(`Import undone${r.skipped ? ` (${r.skipped} left as they are: changed since)` : ''}`);
    lastRun = null;
    keepLastRun(null);
  }
  // ---- Make a rule: from a line, its shop and its choice now (put first: it wins over the rules before it) ----
  let ruleDraft = $state<RuleDraft | null>(null);
  /** The rule as it opened (anything else typed: ✕ and Esc ask first). */
  let ruleStart = '';
  function ruleSaved(r: RuleBody): void {
    const next = rulesWith(rules, me, { rule: r, first: true });
    if (!next) return say('Rules are 200 at most');
    ruleDraft = null;
    onrules(next, `Rule: ${describeRule(r)}`);
    say(`Rule made: ${describeRule(r)}`);
  }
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
      <span>Imported. {excluded.length} {excluded.length === 1 ? 'line' : 'lines'} not shared: include any of them later in Bank.</span>
      <button type="button" class="link" onclick={() => onexcluded(excluded)} data-imp-see-excluded={excluded.length}>See them in Bank</button>
    </div>
  {/if}
  {#if prep.months.length > 1}
    <div class="months" role="list" aria-label="Months of this account" data-imp-months>
      {#each prep.months as c (c.m)}
        <span role="listitem" class="mo {cover(c)}" title="{c.m}: {COVER_WORDS[cover(c)]} ({c.file} in the file, {c.stored} stored)" data-month={c.m} data-cover={cover(c)}>{c.m}</span>
      {/each}
    </div>
  {/if}
  <div class="bar chips" role="group" aria-label="Lines to show">
    {#each VIEWS as [k, label] (k)}
      {#if k === 'new' || k === 'in' || counts[k] || view === k}<button type="button" class:warn={k === 'bad' || k === 'missing'} aria-pressed={view === k} onclick={() => setView(k)} data-imp-show={k} data-n={counts[k]}>{label} {counts[k]}</button>{/if}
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
      <span class="grp"><CatPicker class="catin" cats={ledger.config.cats} bind:value={bulkCat} label="Category for the included" placeholder="Category…" onpick={(cat) => ((bulkCat = ''), bulk({ cat }))} data-imp-bulk-cat /></span>
    </div>
  {/if}
  {#key view}<ImportLines {visible} {ledger} {names} {me} on={acts} />{/key}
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
  <Sheet name="money.desk.makerule" open={true} title="Make a rule" onclose={() => (ruleDraft = null)} dirty={() => JSON.stringify(ruleDraft) !== ruleStart}>
    <div class="dlg" data-desk-dialog="rule">
      <p class="soft">New and pending lines whose shop contains a pattern start out this way (a settlement, a recurring month, a look-alike or a refund found first). Yours alone; edit them in Settings.</p>
      <RuleForm bind:draft={ruleDraft} cats={ledger.config.cats} verb="Make the rule" onsave={ruleSaved} oncancel={() => (ruleDraft = null)} />
    </div>
  </Sheet>
{/if}

<Sheet name="money.desk.bankimport" bind:open={asking} title="Confirm the import" onclose={() => (asking = false)}>
  <div class="pv" data-desk-dialog="import" data-imp-preview data-ops={ops} data-batches={plan.length}>
    <p class="bigp"><strong>{sums.inc.n} shared</strong> · {sums.personal.n} personal{sums.notSpend.n ? ` · ${sums.notSpend.n} not spending` : ''}{sums.updated ? ` · ${sums.updated} updated` : ''}{sums.gone ? ` · ${sums.gone} gone` : ''}{sums.renamed ? ` · ${sums.renamed} renamed by the bank` : ''}</p>
    <p>{yen(sums.inc.yen)} · yours {yen(sums.mine)} / {names[other]}’s {yen(sums.theirs)}</p>
    <div class="balrow"><span class="soft">Balance</span> <span>{balanceLine(sums.netNow, names)}</span> <span aria-hidden="true">→</span> <strong>{balanceLine(sums.netAfter, names)}</strong></div>
    {#if plan.some((b) => b.ops.length > EVENTS_MAX) && bulkOver(rowsNow, ops)}<p class="warn" data-imp-rows>Today’s database writes are near the free daily limit, so the server may refuse this import. If it does, try again after 09:00, when the limit resets.</p>{/if}
    <p class="soft">{plan.length > 1 ? `Sent in ${plan.length} parts of up to ${BATCH_MAX}. ` : ''}Undo import puts all of it back.</p>
    <div class="acts">
      <button type="button" class="btn paper small" onclick={() => (asking = false)} data-imp-no>Cancel</button>
      <button type="button" class="btn small" disabled={!plan.length} onclick={() => void commit()} data-imp-yes>Import</button>
    </div>
  </div>
</Sheet>

<style>
  .bankimp { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* the account's months: a strip of squares, the file's new ones in the accent's wash, a gap dashed in the danger ink */
  .months { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px 16px; border-bottom: 1px solid var(--line); font-size: 13px; }
  .mo { padding: 1px 4px; border: 1px solid var(--line); color: var(--ink-2); font-variant-numeric: tabular-nums; }
  .mo.new { background: var(--accent-wash); border-color: var(--accent); color: var(--ink); }
  .mo.file { background: var(--sunken); }
  .mo.gap { border-style: dashed; border-color: var(--danger); color: var(--danger); }
  .done { background: var(--accent-wash); color: var(--ink); }
  .pv .warn { color: var(--danger); }
  .dlg { display: grid; gap: 12px; padding: 0 0 12px; font: 400 14px/1.45 var(--f-sans); }
  .dlg p { margin: 0; }
  .acts { display: flex; justify-content: flex-end; gap: 8px; }
</style>
