// The desk's 取り込み, its staging sheet (ImportPanel.svelte): every file row (importFormats.ts) decided, by the file,
// the rules (bank statements and unmapped categories: importRules.ts) and a person's edits, then given a status:
// - スキップ: set so (a rule, by hand), money in (a credit), or deleted in the file;
// - 重複: already in the record: its id (the file's, or the deterministic one: a re-import), the same id twice in the
//   file, or a live entry of the same date, amount and memo (a person may take that one anyway: `force`);
// - 要確認: what the record would refuse, and why;
// - OK: an entry the record takes.
// Then the reconciliation (the statement's debits = OK + スキップ + 重複, to the yen; 要確認 left unaccounted), the
// balance before → after, and the commit: the OK rows only, as batches of at most BATCH_MAX (one undoable `events`
// group each, batch ids `dki…`: 変更履歴's 取り込み n件). Pure.
import { FIN_DESC, FIN_CAT, finEntryOf, finNet, isFinYen, type FinEntry, type FinRule } from '#lib/contract/finance.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { isLocalDate } from '#lib/contract/api.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, type Batch } from './batches.ts';
import type { ImportFormat, SrcRow } from './importFormats.ts';
import { loose, matchRule, ruleOutcome } from './importRules.ts';

export type Kind = 'x' | 's' | 'skip';
export type Status = 'ok' | 'bad' | 'dup' | 'skip';
export const STATUS_NAME: Record<Status, string> = { ok: 'OK', bad: '要確認', dup: '重複', skip: 'スキップ' };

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
      if (rule < 0) why = 'ルールなし: 共有・未分類';
      else if (kind === 'skip') why = `ルール「${o.rules[rule].p}」`;
    } else {
      payer = r.payer ?? o.payer;
      kind = r.k ?? 'x';
      ps = r.ps ?? (kind === 's' ? 0 : o.share(payer));
      cat = r.cat ?? '';
    }
    if (r.credit) (kind = 'skip'), (why = '入金（取り込みません）');
    else if (r.del) (kind = 'skip'), (why = 'ファイルで削除ずみ');
    // (money in stays out whatever a person sets: the reconciliation counts it apart, never as an OK row)
    if (ed.kind && ed.kind !== kind && !r.credit) {
      if (ed.kind === 'skip') why = '手動でスキップ';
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
    if (kind === 'skip') return { ...base, status: 'skip', why: why || 'スキップ' };
    const held = all.get(r.id);
    if (held) return { ...base, status: 'dup', why: held.del === undefined ? '同じIDが記録にあります' : '同じIDが記録にあります（削除ずみ）' };
    if (seen.has(r.id)) return { ...base, status: 'dup', why: 'ファイルの中に同じIDの行があります' };
    seen.add(r.id);
    // (the file's own problems stand till the cell they're about is edited)
    const bad = r.bad.filter((b) => !((ed.d !== undefined && b.startsWith('日付')) || (ed.amt !== undefined && /金額|端数|円では|入金と出金/.test(b))));
    if (!e.d) { if (!bad.some((b) => b.startsWith('日付'))) bad.push('日付がありません'); }
    else if (!isLocalDate(e.d)) bad.push('日付は YYYY-MM-DD で');
    if (e.amt === null) { if (!bad.some((b) => /金額|端数|円では/.test(b))) bad.push('金額がありません'); }
    else if (!isFinYen(e.amt)) bad.push('金額は1円〜1億円で');
    if (!e.payer) bad.push('支払った人が未定です');
    if (!bad.length && !finEntryOf(e as unknown as Record<string, unknown>)) bad.push('記録に合わない値があります');
    if (bad.length) return { ...base, status: 'bad', why: bad.join(' / ') };
    if (prints.has(fingerprint(e.d, e.amt, e.desc)) && !ed.force) return { ...base, status: 'dup', why: '同じ日付・金額・メモの記録があります', forcible: true };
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
 *  consecutive batches whose labels say which part (取り込み 2/3（256件）). */
export function importBatches(rows: readonly Staged[], newId: () => string): Batch[] {
  const ok = rows.filter((s) => s.status === 'ok').map(entryOfStaged);
  const parts = Math.ceil(ok.length / BATCH_MAX);
  return Array.from({ length: parts }, (_, p) => {
    const chunk = ok.slice(p * BATCH_MAX, (p + 1) * BATCH_MAX);
    return {
      id: newId(), label: `取り込み${parts > 1 ? ` ${p + 1}/${parts}` : ''}（${chunk.length}件）`,
      ops: chunk.map((e) => ({ type: 'fin_e' as const, before: null, after: e as unknown as Record<string, unknown> }))
    };
  });
}
