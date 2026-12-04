// The couple's shared money (the /money app; ported from the shared-expense app's money rules): three event types,
// each one slot per id, the record keeping the latest op of each (contract/record.ts).
// - `fin_e` an entry: an expense (`k` 'x') or a settlement (`k` 's': the payer covers none of it, never spend). Its id
//   a UUID, a recurring instance `<template id>#YYYY-MM` (finInstanceId), or an imported row's old id. A delete is
//   `del` (ms) set by an edit, cleared by the next: never the record's removal, so a deleted entry can come back and a
//   recurring month stays recorded.
// - `fin_t` a recurring cost's declaration, never a schedule: every instance is an entry someone records, its id the
//   template's and the month's, so a second tap is a no-op. Retiring sets `to` (inclusive), never a delete, as the
//   instance ids are the only link between a template and the months it has posted.
// - `fin_c` the config, one slot (id 'cfg'): the categories, each person's default share as the payer (independent:
//   they need not sum to 100 %, only the payer's is read), the note presets and, optional, the desk's import rules
//   (FinRule: members-only data, never in the repo; an older client's config without them still reads).
// - `fin_x` a bank row the desk's import left out (FinMark: its id the row's, `d` and `amt` the statement's), so the
//   next statement overlapping it doesn't ask again; `del` set when a later import includes it after all. Never money:
//   no balance reads it, and an older client skips the type.
// Money is integer yen; a share is integer basis points (FIN_BP = 100 %), the payer's own share, so the other person
// owes the rest and a settlement (share 0) needs no special case in the arithmetic (finSplit, finNet).
// Members only: never the guest's to read or write (contract/guest.ts). Shared by the record (relay/src/store.ts: it
// refuses an op these don't read, and checks the balance nightly with finNet) and the /money app (lib/finance/); pure
// and dependency-free (the plain text rules: contract/text.ts).
import type { PersonId } from '../types.ts';
import { isLocalDate } from './api.ts';
import { cleanLine } from './text.ts';
import { isInt, isMs, only } from './ops.ts';
import { isRec } from './guards.ts';
import { FIN_CFG_ID, finSlot, isFinId, isFinType, isTplId, type FinType } from './finSlot.ts';
export type { FinType };

type Rec = Record<string, unknown>;

/** 100 % in basis points: a share is an integer 0…FIN_BP. */
export const FIN_BP = 10_000;
/** An amount at most (yen; at least 1). */
export const FIN_AMT_MAX = 100_000_000;
/** A description's characters at most, a note preset's (code points: one clean line). @public (the /money forms) */
export const FIN_DESC = 200;
/** A category's characters at most. @public (the /money forms) */
export const FIN_CAT = 40;
/** The config's categories at most, its note presets'. */
const FIN_CATS_MAX = 50;
const FIN_NOTES_MAX = 50;
/** The import rules at most, a rule's pattern's characters at most. @public (the desk's 取り込み) */
export const FIN_RULES_MAX = 200;
export const FIN_RULE_P = 60;
/** The config's data at most (JSON characters): its rules make it the money's largest op (the record's own cap for
 *  the rest is 20,000). @public (relay/src/store.ts) */
export const FIN_CFG_CHARS = 60_000;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** An entry: an expense or a settlement. */
export interface FinEntry {
  id: string;
  k: 'x' | 's';
  d: string;
  amt: number;
  payer: PersonId;
  ps: number;
  desc: string;
  cat: string;
  del?: number;
  imp?: 1;
}

/** A recurring cost's declaration. `amt` null: variable (the form asks each month); `ps` null: the payer's default;
 *  `months` [] every month; `day` clamped to the month (finance/dates.ts dayInMonth). */
export interface FinTemplate {
  id: string;
  desc: string;
  cat: string;
  payer: PersonId;
  amt: number | null;
  ps: number | null;
  months: number[];
  day: number;
  from: string;
  to: string | null;
  del?: number;
}

/** An import rule (the desk's 取り込み, bank statements): a row whose text contains `p` (folded: kana, width, case,
 *  dashes; components/finance/desk/importRules.ts), its amount within `min`…`max` when given, is `m`: the payer's own
 *  (`own`, share 100 %), shared (`share`, the payer's share `ps`, else the import's default), a settlement (`settle`)
 *  or not money of the two (`skip`); `cat` its category, `payer` who paid (else the statement's person). First match
 *  wins. */
export interface FinRule {
  p: string;
  m: 'own' | 'share' | 'settle' | 'skip';
  cat?: string;
  payer?: PersonId;
  ps?: number;
  min?: number;
  max?: number;
}
const RULE_MODES: readonly unknown[] = ['own', 'share', 'settle', 'skip'];

/** A bank row the desk's import left out (`fin_x`): its id (importFormats.ts: the row's UUID v5), the statement's date
 *  and yen; `del` (ms) once included after all. */
export interface FinMark {
  id: string;
  d: string;
  amt: number;
  del?: number;
}

/** The config. `rules` only when set (the desk's import; the phone never reads them). */
export interface FinConfig {
  cats: string[];
  split: Record<PersonId, number>;
  notes: string[];
  rules?: FinRule[];
}

/** The config before anyone writes one: an even default split. */
export const FIN_CFG_DEFAULT: Readonly<FinConfig> = Object.freeze({
  cats: ['食費', '外食', '日用品', '家賃', '光熱費', '交通', '旅行', 'その他'],
  split: { A: FIN_BP / 2, B: FIN_BP / 2 },
  notes: []
});

/** An amount: integer yen, 1…FIN_AMT_MAX. @public (lib/finance/, the /money forms) */
export const isFinYen = (v: unknown): v is number => isInt(v, 1, FIN_AMT_MAX);
/** A share: integer basis points, 0…FIN_BP. @public (lib/finance/) */
export const isBp = (v: unknown): v is number => isInt(v, 0, FIN_BP);
/** A month `YYYY-MM`. @public (lib/finance/) */
export const isMonthKey = (v: unknown): v is string => typeof v === 'string' && MONTH.test(v);
const isPayer = (v: unknown): v is PersonId => v === 'A' || v === 'B';
/** A text as the record keeps it: one clean line (contract/text.ts cleanLine) of at most `max` characters; '' allowed
 *  when `empty`. */
const isClean = (v: unknown, max: number, empty: boolean): v is string => typeof v === 'string' && (v === '' ? empty : cleanLine(v, max) === v);
const isCleanList = (v: unknown, max: number, n: number): v is string[] =>
  Array.isArray(v) && v.length <= n && v.every((s) => isClean(s, max, false)) && new Set(v).size === v.length;
/** The months a template runs in: 1…12, sorted, distinct ([] every month). */
const isMonths = (v: unknown): v is number[] => Array.isArray(v) && v.length <= 12 && v.every((m, i) => isInt(m, 1, 12) && (i === 0 || m > v[i - 1]));

/**
 * An op's data with its texts cleaned as the record keeps them (one clean line each, contract/text.ts; a list's empty
 * items and repeats gone): the record cleans what it's sent, then checks it (finEntryOf, finTemplateOf, finConfigOf).
 * @public (relay/src/store.ts)
 */
export function finClean(type: FinType, d: Rec): Rec {
  const out: Rec = { ...d };
  if (typeof d.desc === 'string') out.desc = cleanLine(d.desc, FIN_DESC);
  if (typeof d.cat === 'string') out.cat = cleanLine(d.cat, FIN_CAT);
  if (type === 'fin_c') {
    // (an item not a string kept as it is, for finConfigOf to refuse)
    const list = (v: unknown, max: number): unknown => (Array.isArray(v) ? [...new Set(v.map((s) => (typeof s === 'string' ? cleanLine(s, max) : s)).filter((s) => s !== ''))] : v);
    out.cats = list(d.cats, FIN_CAT);
    out.notes = list(d.notes, FIN_DESC);
    // a rule's texts one clean line each (a rule not an object, or its keys, left for finConfigOf to refuse)
    if (Array.isArray(d.rules)) out.rules = d.rules.map((r: unknown) => {
      if (typeof r !== 'object' || r === null || Array.isArray(r)) return r;
      const o = { ...(r as Rec) };
      if (typeof o.p === 'string') o.p = cleanLine(o.p, FIN_RULE_P);
      if (typeof o.cat === 'string') o.cat = cleanLine(o.cat, FIN_CAT);
      return o;
    });
  }
  return out;
}

/** An entry from an op's data, its known keys only, each well-formed (texts already clean), or null. `imp` (the
 *  import's mark) only when `imp` is allowed: the record's import sets it, a phone's op carrying it is refused. */
export function finEntryOf(d: Rec, { imp = false }: { imp?: boolean } = {}): FinEntry | null {
  if (!only(d, ['id', 'k', 'd', 'amt', 'payer', 'ps', 'desc', 'cat', 'del', 'imp'])) return null;
  if (!isFinId(d.id) || (d.k !== 'x' && d.k !== 's') || !isLocalDate(d.d) || !isFinYen(d.amt) || !isPayer(d.payer) || !isBp(d.ps)) return null;
  if (d.k === 's' && d.ps !== 0) return null;
  if (!isClean(d.desc, FIN_DESC, true) || !isClean(d.cat, FIN_CAT, true)) return null;
  if (d.del !== undefined && !isMs(d.del)) return null;
  if (d.imp !== undefined && (!imp || d.imp !== 1)) return null;
  return {
    id: d.id, k: d.k, d: d.d, amt: d.amt, payer: d.payer, ps: d.ps, desc: d.desc, cat: d.cat,
    ...(d.del !== undefined && { del: d.del as number }),
    ...(d.imp !== undefined && { imp: 1 as const })
  };
}

/** A template from an op's data, its known keys only, each well-formed (texts already clean), or null. Its id has no
 *  `#` and leaves room for `#YYYY-MM`. A `to` before `from` is allowed (retired in its first month: never ran). */
export function finTemplateOf(d: Rec): FinTemplate | null {
  if (!only(d, ['id', 'desc', 'cat', 'payer', 'amt', 'ps', 'months', 'day', 'from', 'to', 'del'])) return null;
  if (!isTplId(d.id) || !isClean(d.desc, FIN_DESC, false) || !isClean(d.cat, FIN_CAT, true) || !isPayer(d.payer)) return null;
  if ((d.amt !== null && !isFinYen(d.amt)) || (d.ps !== null && !isBp(d.ps)) || !isMonths(d.months) || !isInt(d.day, 1, 31)) return null;
  if (!isMonthKey(d.from) || (d.to !== null && !isMonthKey(d.to))) return null;
  if (d.del !== undefined && !isMs(d.del)) return null;
  return {
    id: d.id, desc: d.desc, cat: d.cat, payer: d.payer, amt: d.amt as number | null, ps: d.ps as number | null,
    months: [...d.months], day: d.day, from: d.from, to: d.to as string | null,
    ...(d.del !== undefined && { del: d.del as number })
  };
}

/** An import rule from a config's list, its known keys only, each well-formed (texts already clean), or null. */
function finRuleOf(r: unknown): FinRule | null {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return null;
  const o = r as Rec;
  if (!only(o, ['p', 'm', 'cat', 'payer', 'ps', 'min', 'max']) || !isClean(o.p, FIN_RULE_P, false) || !RULE_MODES.includes(o.m)) return null;
  if (o.cat !== undefined && !isClean(o.cat, FIN_CAT, true)) return null;
  if ((o.payer !== undefined && !isPayer(o.payer)) || (o.ps !== undefined && (o.m !== 'share' || !isBp(o.ps)))) return null;
  if ((o.min !== undefined && !isFinYen(o.min)) || (o.max !== undefined && !isFinYen(o.max)) || (o.min !== undefined && o.max !== undefined && (o.min as number) > (o.max as number))) return null;
  return {
    p: o.p, m: o.m as FinRule['m'],
    ...(o.cat !== undefined && { cat: o.cat }), ...(o.payer !== undefined && { payer: o.payer }), ...(o.ps !== undefined && { ps: o.ps as number }),
    ...(o.min !== undefined && { min: o.min as number }), ...(o.max !== undefined && { max: o.max as number })
  };
}

/** The config from an op's data (`{id: 'cfg', cats, split: {A, B}, notes, rules?}`, every key but `rules`), or null.
 *  Categories and presets: distinct clean lines, at least one category; rules ≤ FIN_RULES_MAX, each finRuleOf. */
export function finConfigOf(d: Rec): FinConfig | null {
  if (!only(d, ['id', 'cats', 'split', 'notes', 'rules']) || d.id !== FIN_CFG_ID) return null;
  if (!isCleanList(d.cats, FIN_CAT, FIN_CATS_MAX) || d.cats.length === 0 || !isCleanList(d.notes, FIN_DESC, FIN_NOTES_MAX)) return null;
  const s = d.split;
  if (typeof s !== 'object' || s === null || Array.isArray(s) || !only(s as Rec, ['A', 'B'])) return null;
  const { A, B } = s as Rec;
  if (!isBp(A) || !isBp(B)) return null;
  let rules: FinRule[] | undefined;
  if (d.rules !== undefined) {
    if (!Array.isArray(d.rules) || d.rules.length > FIN_RULES_MAX) return null;
    rules = [];
    for (const r of d.rules) {
      const rule = finRuleOf(r);
      if (!rule) return null;
      rules.push(rule);
    }
  }
  return { cats: [...d.cats], split: { A, B }, notes: [...d.notes], ...(rules && { rules }) };
}

/** A left-out bank row's mark from an op's data, its known keys only, each well-formed, or null. */
export function finMarkOf(d: Rec): FinMark | null {
  if (!only(d, ['id', 'd', 'amt', 'del']) || !isFinId(d.id) || !isLocalDate(d.d) || !isFinYen(d.amt)) return null;
  if (d.del !== undefined && !isMs(d.del)) return null;
  return { id: d.id, d: d.d, amt: d.amt, ...(d.del !== undefined && { del: d.del as number }) };
}

/** Whether `d` is the type's op (an entry's import mark only when `imp`). */
const finOk = (type: FinType, d: Rec, imp = false): boolean =>
  type === 'fin_e' ? finEntryOf(d, { imp }) !== null : type === 'fin_t' ? finTemplateOf(d) !== null : type === 'fin_x' ? finMarkOf(d) !== null : finConfigOf(d) !== null;

/** Whether the record keeps a `fin_*` op (its texts already clean, finClean): an entry (never `imp`, the import's mark:
 *  the admin's alone, relay/src/finance.ts), a recurring template, the config, a left-out bank row's mark; members only
 *  (contract/guest.ts). The record's whole check's (contract/shopCheck.ts validEvent). */
export const finValid = (type: FinType, d: Rec): boolean => finOk(type, d);

/** An import's row (`{type, data}`: the admin's, relay/src/finance.ts importRows and relay/scripts/record.ts
 *  fin-import) as the record keeps it: cleaned (finClean), an entry marked `imp: 1`, checked as its type's op, with its
 *  slot (contract/finSlot.ts) and, an entry's, the entry; null when refused. @public (relay/) */
export function finImportOf(r: unknown): { type: FinType; d: Rec; slot: string; entry: FinEntry | null } | null {
  if (!isRec(r) || !isFinType(r.type) || !isRec(r.data)) return null;
  const type = r.type, d: Rec = { ...finClean(type, r.data), ...(type === 'fin_e' ? { imp: 1 } : {}) };
  const entry = type === 'fin_e' ? finEntryOf(d, { imp: true }) : null;
  const slot = finOk(type, d, true) ? finSlot(type, d) : null;
  return slot ? { type, d, slot, entry } : null;
}

/** A template's entry id for a month: `<template id>#YYYY-MM`. */
export const finInstanceId = (templateId: string, month: string): string => `${templateId}#${month}`;

/**
 * An amount split between the payer and the other person: the payer's part Math.round(amt × ps / FIN_BP) (the old
 * app's arithmetic exactly, on the share as a double, so a row moved over keeps its yen to the one: never integer
 * half-up, 1 yen more at ¥45 × 70 %), the other's the rest, so the two always add back to `amt`. `amt` integer yen
 * (0 allowed: a draft's), `ps` basis points; anything else throws rather than reaching a balance.
 */
export function finSplit(amt: number, ps: number): { payerYen: number; otherYen: number } {
  if (!isInt(amt, 0, FIN_AMT_MAX)) throw new TypeError(`amt must be integer yen 0…${FIN_AMT_MAX}, got ${String(amt)}`);
  if (!isBp(ps)) throw new TypeError(`ps must be integer basis points 0…${FIN_BP}, got ${String(ps)}`);
  const payerYen = Math.round(amt * (ps / FIN_BP));
  return { payerYen, otherYen: amt - payerYen };
}

/** What the other person owes the payer for an entry (yen). @public (lib/finance/) */
export const finOwed = (e: Pick<FinEntry, 'amt' | 'ps'>): number => finSplit(e.amt, e.ps).otherYen;

/** The balance, all time, from A's side: positive, B owes A. Every live entry (no `del`), expenses and settlements
 *  alike, so a settlement of exactly what's owed brings it to 0. @public (relay/: the nightly fincheck) */
export function finNet(entries: Iterable<Pick<FinEntry, 'amt' | 'ps' | 'payer' | 'del'>>): number {
  let net = 0;
  for (const e of entries) if (e.del === undefined) net += e.payer === 'A' ? finOwed(e) : -finOwed(e);
  return net;
}

// ---------------------------------------------------------------- the change history (`finlog`, relay/src/finance.ts)

/** Who wrote a fin_log row: a member, or `imp` (the admin's import; the 11-28 carry-over's rows too). @public (relay/src/finance.ts) */
export type FinLogWho = PersonId | 'imp';
/** The `who` filter's values. @public (relay/src/finance.ts) */
export const FIN_LOG_WHO: readonly FinLogWho[] = ['A', 'B', 'imp'];
/**
 * A `finlog` row: the record's `seq` (the order), the server's `at` (ISO), who, the slot's type and id, its data
 * before (null: the slot's first op) and after (JSON text), and `g`: the batch it came in (a desk group's first event
 * id, an import's run id; null for a single op). The rows of one group are contiguous in `seq`.
 * @public (relay/src/finance.ts, the desk's 履歴)
 */
export type FinLogRow = [seq: number, at: string, who: FinLogWho, type: FinType, id: string, before: string | null, after: string, g: string | null];
/** `finlog`'s request (members only): `id` one row's history, else the feed (refused `budget` over the day's read
 *  budget); filters `type`, `who`, `g`; `after` a reply's `next`; `desc` newest first; `limit` ≤ FINLOG_PAGE_MAX.
 *  @public (the desk's 履歴) */
export interface FinLogQuery { id?: string; type?: FinType; who?: FinLogWho; g?: string; after?: number; desc?: boolean; limit?: number }
/** `finlog`'s rows a page at most (and by default). @public (relay/src/finance.ts) */
export const FINLOG_PAGE_MAX = 100;
