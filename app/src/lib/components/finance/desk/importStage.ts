// The desk's 取り込み, its staging (ImportPanel.svelte; docs/finance.md "The desk's import"): each file row given a
// status (スキップ / 重複 / 要確認 / OK, and why), the reconciliation to the yen, the balance before → after, and the
// OK rows as batches of at most BATCH_MAX (ids `dki…`: 変更履歴's 取り込み n件). Pure.
import { FIN_DESC, FIN_CAT, finEntryOf, finNet, isFinYen, type FinEntry, type FinRule } from '#lib/contract/finance.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { isLocalDate } from '#lib/contract/api.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, type Batch } from './batches.ts';
import type { ImportFormat, SrcRow } from './importFormats.ts';
import { loose, matchRule, ruleOutcome } from './importRules.ts';

export type Kind = 'x' | 's' | 'skip';
export type Status = 'ok' | 'bad' | 'dup' | 'skip';
export const STATUS_NAME: Record<Status, string> = { ok: 'OK', bad: 'Review', dup: 'Duplicate', skip: 'Skip' };

/** A person's changes to a staged row (a cell, a bulk set). */
export interface Edit { kind?: Kind; d?: string; desc?: string; amt?: number | null; payer?: PersonId; ps?: number; cat?: string; force?: boolean }

export interface Staged {
  /** The row's index in the file's rows (its key for edits). */
  i: number;
  n: number;
  kind: Kind;
  /** The entry it would be (its values, valid or not). */
  e: { id: string; k: 'x' | 's'; d: string; amt: number | null; payer: PersonId | null; ps: number; desc: string; cat: string };
  status: Status;
  /** Why it's 要確認 / 重複 / スキップ ('' for OK). */
  why: string;
  /** The rule that decided it (its index), -1 none matched (未分類: flagged), null rules not used. */
  rule: number | null;
  credit: boolean;
  /** The file's amount (the statement's, for the reconciliation), null unreadable. */
  srcAmt: number | null;
  /** A fingerprint duplicate a person can take anyway. */
  forcible: boolean;
}

export interface StageOptions {
  format: ImportFormat;
  /** Whose statement or tab it is (a row without a payer of its own). */
  payer: PersonId;
  /** The default shared share of a payer (basis points: theirs). */
  share: (p: PersonId) => number;
  rules: readonly FinRule[];
  /** Rules decide kind, payer, share and category (a bank statement; a generic table without a category column). */
  useRules: boolean;
}

/** A fingerprint: the same day, yen and memo (folded: a re-typed memo's spaces or width don't hide it). */
export const fingerprint = (d: string, amt: number | null, desc: string): string => `${d}|${amt ?? ''}|${loose(desc)}`;

/** The record's live fingerprints, made once per record read (a staging runs on every edit and keystroke). */
const PRINTS = new WeakMap<ReadonlyMap<string, FinEntry>, Set<string>>();
function printsOf(all: ReadonlyMap<string, FinEntry>): Set<string> {
  let p = PRINTS.get(all);
  if (!p) {
    p = new Set();
    for (const e of all.values()) if (e.del === undefined) p.add(fingerprint(e.d, e.amt, e.desc));
    PRINTS.set(all, p);
  }
  return p;
}

/** Every row staged against the record (`all`: every entry by id, deleted too). */
export function stage(src: readonly SrcRow[], o: StageOptions, edits: ReadonlyMap<number, Edit>, all: ReadonlyMap<string, FinEntry>): Staged[] {
  const prints = printsOf(all);
  const folded = o.useRules ? o.rules.map((r) => loose(r.p)) : [];
  const seen = new Set<string>();
  return src.map((r, i): Staged => {
    const ed = edits.get(i) ?? {};
    let kind: Kind, payer: PersonId | null, ps: number, cat: string, rule: number | null = null, why = '';
    if (o.useRules && !r.credit) {
      rule = matchRule(o.rules, r.text, r.amt, folded);
      const out = ruleOutcome(o.rules[rule], r.payer ?? o.payer, o.share);
      ({ kind, payer, ps, cat } = out);
      if (r.cat) cat = r.cat;
      if (rule < 0) why = 'No rule: shared';
      else if (kind === 'skip') why = `Rule “${o.rules[rule].p}”`;
    } else {
      payer = r.payer ?? o.payer;
      kind = r.k ?? 'x';
      ps = r.ps ?? (kind === 's' ? 0 : o.share(payer));
      cat = r.cat ?? '';
    }
    if (r.credit) (kind = 'skip'), (why = 'Money in (not imported)');
    else if (r.del) (kind = 'skip'), (why = 'Deleted in the file');
    // (money in stays out whatever a person sets: the reconciliation counts it apart, never as an OK row)
    if (ed.kind && ed.kind !== kind && !r.credit) {
      if (ed.kind === 'skip') why = 'Skipped by hand';
      else if (kind === 'skip') why = '';
      // (to a settlement: its share 0; back to an expense: the default)
      if (ed.kind === 's') ps = 0;
      else if (kind === 's' || kind === 'skip') ps = o.share(ed.payer ?? payer);
      kind = ed.kind;
    }
    if (ed.payer && ed.payer !== payer) {
      payer = ed.payer;
      if (kind === 'x' && ed.ps === undefined && rule !== null && (rule < 0 || o.rules[rule]?.m === 'share') && o.rules[rule]?.ps === undefined) ps = o.share(payer);
    }
    if (ed.ps !== undefined && kind === 'x') ps = ed.ps;
    if (ed.cat !== undefined) cat = ed.cat;
    const e = {
      id: r.id, k: kind === 's' ? ('s' as const) : ('x' as const), d: ed.d ?? r.d ?? '', amt: ed.amt !== undefined ? ed.amt : r.amt, payer,
      ps: kind === 's' ? 0 : ps, desc: cleanLine(ed.desc ?? r.desc, FIN_DESC), cat: kind === 's' ? '' : cleanLine(cat, FIN_CAT)
    };
    const base = { i, n: r.n, kind, e, rule, credit: r.credit, srcAmt: r.amt, forcible: false };
    if (kind === 'skip') return { ...base, status: 'skip', why: why || 'Skip' };
    const held = all.get(r.id);
    if (held) return { ...base, status: 'dup', why: held.del === undefined ? 'Same ID already recorded' : 'Same ID already recorded (deleted)' };
    if (seen.has(r.id)) return { ...base, status: 'dup', why: 'Same ID twice in the file' };
    seen.add(r.id);
    // (the file's own problems stand till the cell they're about is edited)
    const bad = r.bad.filter((b) => !((ed.d !== undefined && b.startsWith('Date')) || (ed.amt !== undefined && b.startsWith('Amount'))));
    if (!e.d) { if (!bad.some((b) => b.startsWith('Date'))) bad.push('Date missing'); }
    else if (!isLocalDate(e.d)) bad.push('Date as YYYY-MM-DD');
    if (e.amt === null) { if (!bad.some((b) => b.startsWith('Amount'))) bad.push('Amount missing'); }
    else if (!isFinYen(e.amt)) bad.push('Amount: ¥1 to ¥100,000,000');
    if (!e.payer) bad.push('Paid by not set');
    if (!bad.length && !finEntryOf(e as unknown as Record<string, unknown>)) bad.push('A value the record won’t take');
    if (bad.length) return { ...base, status: 'bad', why: bad.join(' / ') };
    if (prints.has(fingerprint(e.d, e.amt, e.desc)) && !ed.force) return { ...base, status: 'dup', why: 'An entry with the same date, amount and memo exists', forcible: true };
    return { ...base, status: 'ok', why };
  });
}

/** A staged OK row's entry (as the record takes it). */
export const entryOfStaged = (s: Staged): FinEntry => ({ ...s.e, payer: s.e.payer!, amt: s.e.amt! });

interface Tally { n: number; yen: number }
export interface Reconciliation {
  /** The file's debits (money out: every row but credits), by its own amounts; `unknown` rows of no readable amount. */
  debits: Tally & { unknown: number };
  ok: Tally; skip: Tally; dup: Tally; bad: Tally;
  /** Money in: listed, never imported. */
  credits: Tally;
  /** Every debit accounted to the yen: OK + スキップ + 重複 = the debits, and nothing 要確認. */
  balanced: boolean;
  /** The balance (A's side) now, and with the OK rows. */
  netNow: number;
  netAfter: number;
}

/** The staging's sums: each status's rows and yen (each row's amount as staged), the debits by the file's amounts. */
export function reconcile(rows: readonly Staged[], record: readonly FinEntry[]): Reconciliation {
  const t = (): Tally => ({ n: 0, yen: 0 });
  const r = { debits: { ...t(), unknown: 0 }, ok: t(), skip: t(), dup: t(), bad: t(), credits: t() };
  for (const s of rows) {
    const yen = s.e.amt ?? 0;
    if (s.credit) {
      r.credits.n++;
      r.credits.yen += s.srcAmt ?? 0;
      continue;
    }
    r.debits.n++;
    const src = s.srcAmt ?? s.e.amt;
    if (src === null) r.debits.unknown++;
    else r.debits.yen += src;
    r[s.status].n++;
    r[s.status].yen += yen;
  }
  const add = rows.filter((s) => s.status === 'ok').map(entryOfStaged);
  const netNow = finNet(record);
  return {
    ...r, netNow, netAfter: netNow + finNet(add),
    balanced: r.bad.n === 0 && r.debits.unknown === 0 && r.ok.yen + r.skip.yen + r.dup.yen === r.debits.yen
  };
}

/** The OK rows as batches of at most BATCH_MAX (one undoable group each, ids `dki…`); a larger import splits into
 *  consecutive batches whose labels say which part (Import 2/3 (256)). */
export function importBatches(rows: readonly Staged[], newId: () => string): Batch[] {
  const ok = rows.filter((s) => s.status === 'ok').map(entryOfStaged);
  const parts = Math.ceil(ok.length / BATCH_MAX);
  return Array.from({ length: parts }, (_, p) => {
    const chunk = ok.slice(p * BATCH_MAX, (p + 1) * BATCH_MAX);
    return {
      id: newId(), label: `Import${parts > 1 ? ` ${p + 1}/${parts}` : ''} (${chunk.length})`,
      ops: chunk.map((e) => ({ type: 'fin_e' as const, before: null, after: e as unknown as Record<string, unknown> }))
    };
  });
}
