// The desk's 取り込み, its staging (ImportPanel.svelte; docs/finance.md "The desk's import"): each file row put in a
// group (new, excluded before, imported, money in, needs review) with its Include (off by default: a rule may pre-set
// it), the reconciliation to the yen, the balance before → after, and the commit as batches of at most BATCH_MAX (ids
// `dki…`: History's Import n): the included rows as entries, every other new row as a left-out mark (`fin_x`), so the
// next statement overlapping this one asks only about its new rows. A row counts as imported only while its entry is
// live: one deleted since (⌘Z, or a delete in Entries) is new again. Pure.
import { FIN_DESC, FIN_CAT, finEntryOf, finNet, finSplit, isFinYen, type FinEntry, type FinMark, type FinRule } from '#lib/contract/finance.ts';
import { cleanLine } from '#lib/contract/text.ts';
import { isLocalDate } from '#lib/contract/api.ts';
import { dayNum } from '#lib/contract/tokyo.ts';
import type { PersonId } from '#lib/types.ts';
import { BATCH_MAX, type Batch } from './batches.ts';
import { isBankId } from './filters.ts';
import type { ImportFormat, SrcRow } from './importFormats.ts';
import { loose, matchRule, ruleOutcome } from './importRules.ts';

/** A row's group: `new` to review; `before` left out by an earlier import (fin_x); `dup` already imported (its entry
 *  live) or twice in the file; `credit` money in, never imported; `bad` needs fixing first. */
type Group = 'new' | 'before' | 'dup' | 'credit' | 'bad';

/** The import's split presets (the payer's share, basis points: 80 : 20, 100 : 0, 50 : 50). */
export const SPLIT_PRESETS = [8000, 10000, 5000] as const;
/** The import's default split before one is kept on this device (80 : 20). */
export const IMPORT_SPLIT = 8000;

/** A person's changes to a staged row (a cell, a preset, Include). */
export interface Edit { inc?: boolean; d?: string; desc?: string; amt?: number | null; payer?: PersonId; ps?: number; cat?: string }

export interface Staged {
  /** The row's index in the file's rows (its key for edits). */
  i: number;
  n: number;
  /** The entry it would be (its values, valid or not). */
  e: { id: string; k: 'x' | 's'; d: string; amt: number | null; payer: PersonId | null; ps: number; desc: string; cat: string };
  group: Group;
  /** Include, on or off. Only a `new` or `before` row is ever included. */
  inc: boolean;
  /** What to say beside it ('' none): its rule, Imported, Excluded before, why it needs review. */
  why: string;
  /** The rule that decided it (its index), -1 none matched, null rules not used. */
  rule: number | null;
  credit: boolean;
  /** The file's amount (the statement's, for the reconciliation), null unreadable. */
  srcAmt: number | null;
  /** A live entry this row looks like (the same date, yen and folded memo; or one typed by hand, the same yen within
   *  LIKE_DAYS): its id. A hint only: never pre-set. */
  like: string | null;
  /** This row's own entry, deleted since (a `new` or `before` row): including it writes over it. */
  prev: FinEntry | null;
  /** The row's left-out mark in the record (`before`: live), so including it clears it. */
  mark: FinMark | null;
}

export interface StageOptions {
  format: ImportFormat;
  /** Whose statement or tab it is (a row without a payer of its own). */
  payer: PersonId;
  /** The import's default split: the payer's share (basis points), whoever paid. */
  share: number;
  rules: readonly FinRule[];
  /** Rules decide kind, payer, share and category (a bank statement; a generic table without a category column). */
  useRules: boolean;
  /** The left-out bank rows (the ledger's marks, by id). */
  marks: ReadonlyMap<string, FinMark>;
}

/** A fingerprint: the same day, yen and memo (folded: a re-typed memo's spaces or width don't hide it). */
export const fingerprint = (d: string, amt: number | null, desc: string): string => `${d}|${amt ?? ''}|${loose(desc)}`;

/** A hand-typed entry (a phone's or the desk's, never a bank row's) of the same yen this many days either side of a
 *  row's date looks like it. */
export const LIKE_DAYS = 3;

interface Prints {
  /** Live fingerprints → an entry's id. */
  print: Map<string, string>;
  /** Live hand-typed entries by yen: their day numbers and ids. */
  typed: Map<number, [number, string][]>;
}
/** The record's look-alike indexes, made once per record read (a staging runs on every edit). */
const PRINTS = new WeakMap<ReadonlyMap<string, FinEntry>, Prints>();
function printsOf(all: ReadonlyMap<string, FinEntry>): Prints {
  let p = PRINTS.get(all);
  if (!p) {
    p = { print: new Map(), typed: new Map() };
    for (const e of all.values()) {
      if (e.del !== undefined) continue;
      p.print.set(fingerprint(e.d, e.amt, e.desc), e.id);
      if (!isBankId(e.id) && isLocalDate(e.d)) {
        const at = p.typed.get(e.amt) ?? [];
        at.push([dayNum(e.d), e.id]);
        p.typed.set(e.amt, at);
      }
    }
    PRINTS.set(all, p);
  }
  return p;
}
/** The live entry a row looks like: its fingerprint's, else the nearest hand-typed one of the same yen within
 *  LIKE_DAYS (the smaller id on a tie). */
function likeOf(p: Prints, d: string, amt: number, desc: string): string | null {
  const exact = p.print.get(fingerprint(d, amt, desc));
  if (exact) return exact;
  const day = dayNum(d);
  let best: [number, string] | null = null;
  for (const [n, id] of p.typed.get(amt) ?? []) {
    const off = Math.abs(n - day);
    if (off <= LIKE_DAYS && (!best || off < best[0] || (off === best[0] && id < best[1]))) best = [off, id];
  }
  return best?.[1] ?? null;
}

/** Every row staged against the record (`all`: every entry by id, deleted too). */
export function stage(src: readonly SrcRow[], o: StageOptions, edits: ReadonlyMap<number, Edit>, all: ReadonlyMap<string, FinEntry>): Staged[] {
  const prints = printsOf(all);
  const folded = o.useRules ? o.rules.map((r) => loose(r.p)) : [];
  const seen = new Set<string>();
  return src.map((r, i): Staged => {
    // (a row left out before whose date the file can't say: the date it was marked with, as an edit would)
    const mark = o.marks.get(r.id) ?? null, live = !!mark && mark.del === undefined;
    const ed: Edit = { ...(live && r.d === null ? { d: mark.d } : {}), ...edits.get(i) };
    let k: 'x' | 's' = r.k ?? 'x', payer: PersonId = r.payer ?? o.payer, ps: number, cat: string, rule: number | null = null, why = '';
    /** What a rule pre-sets Include to. */
    let preset = false;
    if (o.useRules && !r.credit) {
      rule = matchRule(o.rules, r.text, r.amt, folded);
      const out = ruleOutcome(o.rules[rule], payer, () => o.share);
      ({ payer, ps } = out);
      k = out.kind === 's' ? 's' : 'x';
      cat = r.cat ?? out.cat;
      if (rule >= 0) (why = `Rule “${o.rules[rule].p}”${out.kind === 'skip' ? ': skip' : ''}`), (preset = out.kind !== 'skip');
    } else {
      ps = r.ps ?? (k === 's' ? 0 : o.share);
      cat = r.cat ?? '';
    }
    if (r.del) (why = 'Deleted in the file'), (preset = false);
    if (ed.payer) payer = ed.payer;
    if (ed.ps !== undefined && k === 'x') ps = ed.ps;
    if (ed.cat !== undefined) cat = ed.cat;
    const e = {
      id: r.id, k, d: ed.d ?? r.d ?? '', amt: ed.amt !== undefined ? ed.amt : r.amt, payer,
      ps: k === 's' ? 0 : ps, desc: cleanLine(ed.desc ?? r.desc, FIN_DESC), cat: k === 's' ? '' : cleanLine(cat, FIN_CAT)
    };
    const base = { i, n: r.n, e, rule, credit: r.credit, srcAmt: r.amt, like: null, mark: null, prev: null, inc: false };
    if (r.credit) return { ...base, group: 'credit', why: 'Money in (not imported)' };
    // (imported only while its entry is live: one deleted since, by ⌘Z or in Entries, is to review again)
    const held = all.get(r.id) ?? null;
    if (held && held.del === undefined) return { ...base, group: 'dup', why: 'Imported' };
    if (seen.has(r.id)) return { ...base, group: 'dup', why: 'The same row twice in the file' };
    seen.add(r.id);
    // (the file's own problems stand till the cell they're about is edited)
    const bad = r.bad.filter((b) => !((ed.d !== undefined && b.startsWith('Date')) || (ed.amt !== undefined && b.startsWith('Amount'))));
    if (!e.d) { if (!bad.some((b) => b.startsWith('Date'))) bad.push('Date missing'); }
    else if (!isLocalDate(e.d)) bad.push('Date as YYYY-MM-DD');
    if (e.amt === null) { if (!bad.some((b) => b.startsWith('Amount'))) bad.push('Amount missing'); }
    else if (!isFinYen(e.amt)) bad.push('Amount: ¥1 to ¥100,000,000');
    if (!bad.length && !finEntryOf(e as unknown as Record<string, unknown>)) bad.push('A value the record won’t take');
    if (bad.length) return { ...base, group: 'bad', why: bad.join(' / ') };
    const prev = held;
    if (live) return { ...base, group: 'before', mark, prev, inc: ed.inc ?? false, why: 'Excluded before' };
    const like = likeOf(prints, e.d, e.amt!, e.desc);
    if (prev) why = 'Imported before, deleted since';
    // (a look-alike or a row deleted since is never pre-set: a person says)
    return { ...base, group: 'new', mark, prev, like, inc: ed.inc ?? (like || prev ? false : preset), why };
  });
}

/** Whether a row can be included (a `new` or `before` row). */
export const includable = (s: Pick<Staged, 'group'>): boolean => s.group === 'new' || s.group === 'before';
/** Whether a row is to be imported. */
export const included = (s: Pick<Staged, 'group' | 'inc'>): boolean => s.inc === true && includable(s);

/** The list's views: New, Included, and the groups apart. */
export type View = 'new' | 'in' | 'before' | 'dup' | 'credit' | 'bad';
export const inView = (s: Staged, v: View): boolean => (v === 'in' ? included(s) : s.group === v);

/** A staged included row's entry (as the record takes it). */
export const entryOfStaged = (s: Staged): FinEntry => ({ ...s.e, payer: s.e.payer!, amt: s.e.amt! });

interface Tally { n: number; yen: number }
export interface Reconciliation {
  /** The file's debits (money out: every row but credits), by its own amounts; `unknown` rows of no readable amount. */
  debits: Tally & { unknown: number };
  /** Included; new rows left out; excluded before and left so; already imported or twice in the file; needing
   *  review. */
  inc: Tally; out: Tally; before: Tally; dup: Tally; bad: Tally;
  /** Money in: listed, never imported. */
  credits: Tally;
  /** Every debit accounted to the yen: included + left out + excluded before + duplicates = the debits, nothing to
   *  review. */
  balanced: boolean;
  /** The included rows' yen: `me`'s part and the other's. */
  mine: number;
  theirs: number;
  /** The balance (A's side) now, and with the included rows. */
  netNow: number;
  netAfter: number;
}

/** The staging's sums: each bucket's rows and yen (each row's amount as staged), the debits by the file's amounts. */
export function reconcile(rows: readonly Staged[], record: readonly FinEntry[], me: PersonId): Reconciliation {
  const t = (): Tally => ({ n: 0, yen: 0 });
  const r = { debits: { ...t(), unknown: 0 }, inc: t(), out: t(), before: t(), dup: t(), bad: t(), credits: t() };
  let mine = 0, theirs = 0;
  const add: FinEntry[] = [];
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
    const b = included(s) ? r.inc : s.group === 'new' ? r.out : r[s.group as 'before' | 'dup' | 'bad'];
    b.n++;
    b.yen += yen;
    if (b === r.inc) {
      const e = entryOfStaged(s);
      add.push(e);
      const { payerYen, otherYen } = finSplit(e.amt, e.ps);
      mine += e.payer === me ? payerYen : otherYen;
      theirs += e.payer === me ? otherYen : payerYen;
    }
  }
  const netNow = finNet(record);
  return {
    ...r, mine, theirs, netNow, netAfter: netNow + finNet(add),
    balanced: r.bad.n === 0 && r.debits.unknown === 0 && r.inc.yen + r.out.yen + r.before.yen + r.dup.yen === r.debits.yen
  };
}

/** What a commit writes: the included rows' entries (over their own deleted since; their earlier marks cleared), and
 *  every other new row marked left out. */
export function importOps(rows: readonly Staged[], now: number): Batch['ops'] {
  const ops: Batch['ops'] = [];
  for (const s of rows) {
    if (included(s)) {
      ops.push({ type: 'fin_e', before: s.prev ? { ...s.prev } : null, after: entryOfStaged(s) as unknown as Record<string, unknown> });
      if (s.mark && s.mark.del === undefined) ops.push({ type: 'fin_x', before: { ...s.mark }, after: { ...s.mark, del: now } });
    } else if (s.group === 'new') {
      const mark: FinMark = { id: s.e.id, d: s.e.d, amt: s.e.amt! };
      ops.push({ type: 'fin_x', before: s.mark ? { ...s.mark } : null, after: mark as unknown as Record<string, unknown> });
    }
  }
  return ops;
}

/** The commit as batches of at most BATCH_MAX ops (one undoable group each, ids `dki…`); a larger one splits into
 *  consecutive batches whose labels say which part (Import 2/3 (200)). */
export function importBatches(rows: readonly Staged[], newId: () => string, now: number): Batch[] {
  const ops = importOps(rows, now);
  const parts = Math.ceil(ops.length / BATCH_MAX);
  return Array.from({ length: parts }, (_, p) => {
    const chunk = ops.slice(p * BATCH_MAX, (p + 1) * BATCH_MAX);
    const n = chunk.filter((o) => o.type === 'fin_e').length;
    return { id: newId(), label: parts > 1 ? `Import ${p + 1}/${parts} (${n})` : `Import ${n}`, ops: chunk };
  });
}
