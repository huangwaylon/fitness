// The couple's shared money (the /money app; ported from the shared-expense app's money rules): five event types,
// each one slot per id, the record keeping the latest op of each (contract/record.ts).
// - `fin_e` an entry: an expense (`k` 'x'; a negative amount a refund) or a settlement (`k` 's': the payer covers none
//   of it, never spend); `k` never changes. Its id a UUID, a recurring instance `<template id>#YYYY-MM`
//   (finInstanceId), or a carried-over row's old id (opaque). A delete is
//   `del` (ms) set by an edit, cleared by the next: never the record's removal, so a deleted entry can come back and a
//   recurring month stays recorded.
// - `fin_t` a recurring cost's declaration, never a schedule: every instance is an entry someone records, its id the
//   template's and the month's, so a second tap is a no-op. Retiring sets `to` (inclusive), never a delete, as the
//   instance ids are the only link between a template and the months it has posted.
// - `fin_c` the config, one slot (id 'cfg'): the categories, each person's default share as the payer (independent:
//   they need not sum to 100 %, only the payer's is read) and the note presets.
// - `fin_b` a member's bank line (contract/finBank.ts): its owner's alone (finSlot.ts FIN_AUDIENCE), never a phone's,
//   never money: no balance reads it.
// - `fin_r` a member's import rules (contract/finRules.ts), one slot each, theirs alone.
// Money is integer yen; a share is integer basis points (FIN_BP = 100 %), the payer's own share, so the other person
// owes the rest and a settlement (share 0) needs no special case in the arithmetic (finSplit, finNet).
// Members only: never the guest's to read or write (contract/guest.ts). Shared by the record (relay/src/store.ts: it
// refuses an op these don't read, and checks the balance nightly with finNet) and the /money app (lib/finance/); pure
// and dependency-free (the plain text rules: contract/text.ts).
import type { PersonId } from '../types.ts';
import { isLocalDate } from './api.ts';
import { cleanLine, isClean } from './text.ts';
import { isInt, isMs, only } from './ops.ts';
import { FIN_CFG_ID, isFinId, isTplId, type FinType } from './finSlot.ts';
import { isRec } from './guards.ts';
import { sameData } from './sameData.ts';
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
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** An entry: an expense (`amt` ±1…FIN_AMT_MAX, never 0: negative a refund) or a settlement (1…FIN_AMT_MAX). */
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

/** The config. */
export interface FinConfig {
  cats: string[];
  split: Record<PersonId, number>;
  notes: string[];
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
/** At most `n` distinct texts, each one clean line (contract/text.ts isClean) of at most `max` characters, none ''. */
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
  // (a bank line's: contract/finBank.ts)
  if (typeof d.memo === 'string') out.memo = cleanLine(d.memo, FIN_DESC);
  if (typeof d.note === 'string') out.note = cleanLine(d.note, FIN_DESC);
  if (type === 'fin_c') {
    // (an item not a string kept as it is, for finConfigOf to refuse)
    const list = (v: unknown, max: number): unknown => (Array.isArray(v) ? [...new Set(v.map((s) => (typeof s === 'string' ? cleanLine(s, max) : s)).filter((s) => s !== ''))] : v);
    out.cats = list(d.cats, FIN_CAT);
    out.notes = list(d.notes, FIN_DESC);
  }
  return out;
}

/**
 * Whether a money edit was made over a copy its slot has moved on from (2026-12-12, LM-04: refused `FIN_STALE`, never a
 * silent revert of the other phone's change): an entry's or a recurring cost's edit with a base (contract/api.ts
 * FIN_BASE_KEY) whose slot, `held`, now holds other data than it (the base cleaned as the record keeps it, finClean,
 * keys in any order, sameData). An empty slot or no base (a new entry, an older app's edit) is never stale.
 * @public (relay/src/store.ts, the desk's stalePlan)
 */
export function finBaseStale(type: string, held: Rec | null, base: unknown): boolean {
  return (type === 'fin_e' || type === 'fin_t') && held !== null && isRec(base) && !sameData(held, finClean(type, base));
}

/** An entry from an op's data, its known keys only, each well-formed (texts already clean), or null. */
export function finEntryOf(d: Rec): FinEntry | null {
  if (!only(d, ['id', 'k', 'd', 'amt', 'payer', 'ps', 'desc', 'cat', 'del'])) return null;
  if (!isFinId(d.id) || (d.k !== 'x' && d.k !== 's') || !isLocalDate(d.d) || !isPayer(d.payer) || !isBp(d.ps)) return null;
  // (an expense's amount either sign, never 0: a refund negative; a settlement's positive)
  if (d.k === 'x' ? !isInt(d.amt, -FIN_AMT_MAX, FIN_AMT_MAX) || d.amt === 0 : !isFinYen(d.amt)) return null;
  if (d.k === 's' && d.ps !== 0) return null;
  if (!isClean(d.desc, FIN_DESC, true) || !isClean(d.cat, FIN_CAT, true)) return null;
  if (d.del !== undefined && !isMs(d.del)) return null;
  return {
    id: d.id, k: d.k, d: d.d, amt: d.amt as number, payer: d.payer, ps: d.ps, desc: d.desc, cat: d.cat,
    ...(d.del !== undefined && { del: d.del as number })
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

/** The config from an op's data (`{id: 'cfg', cats, split: {A, B}, notes}`, every key), or null. Categories and
 *  presets: distinct clean lines, at least one category. */
export function finConfigOf(d: Rec): FinConfig | null {
  if (!only(d, ['id', 'cats', 'split', 'notes']) || d.id !== FIN_CFG_ID) return null;
  if (!isCleanList(d.cats, FIN_CAT, FIN_CATS_MAX) || d.cats.length === 0 || !isCleanList(d.notes, FIN_DESC, FIN_NOTES_MAX)) return null;
  const s = d.split;
  if (typeof s !== 'object' || s === null || Array.isArray(s) || !only(s as Rec, ['A', 'B'])) return null;
  const { A, B } = s as Rec;
  if (!isBp(A) || !isBp(B)) return null;
  return { cats: [...d.cats], split: { A, B }, notes: [...d.notes] };
}

/** Whether the record keeps a members' `fin_*` op (its texts already clean, finClean): an entry, a
 *  recurring template, the config; a bank line is contract/finBank.ts's (finBankOf). Members only (contract/guest.ts).
 *  The record's whole check's (contract/shopCheck.ts validEvent). */
export const finValid = (type: FinType, d: Rec): boolean =>
  type === 'fin_e' ? finEntryOf(d) !== null : type === 'fin_t' ? finTemplateOf(d) !== null : type === 'fin_c' && finConfigOf(d) !== null;

/** A template's entry id for a month: `<template id>#YYYY-MM`. */
export const finInstanceId = (templateId: string, month: string): string => `${templateId}#${month}`;

/**
 * An amount split between the payer and the other person, symmetric around zero: the payer's part
 * sign · Math.round(|amt| × ps / FIN_BP) (the old app's arithmetic exactly, on the share as a double, so a row moved
 * over keeps its yen to the one: never integer half-up, 1 yen more at ¥45 × 70 %), the other's the rest, so the two
 * always add back to `amt` and a refund (negative) cancels its expense to the yen. `amt` integer yen (0 allowed: a
 * draft's), `ps` basis points; anything else throws rather than reaching a balance.
 */
export function finSplit(amt: number, ps: number): { payerYen: number; otherYen: number } {
  if (!isInt(amt, -FIN_AMT_MAX, FIN_AMT_MAX)) throw new TypeError(`amt must be integer yen ±${FIN_AMT_MAX}, got ${String(amt)}`);
  if (!isBp(ps)) throw new TypeError(`ps must be integer basis points 0…${FIN_BP}, got ${String(ps)}`);
  const part = Math.round(Math.abs(amt) * (ps / FIN_BP));
  const payerYen = amt < 0 && part ? -part : part;
  return { payerYen, otherYen: amt - payerYen };
}

/** A payer's share (basis points) as the desk writes every split, `payer : other`: `70 : 30`, exact (`33.33 : 66.67`). */
export const splitText = (ps: number): string => `${ps / 100} : ${(FIN_BP - ps) / 100}`;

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

/** Who wrote a fin_log row: a member (the admin's import's `imp` retired 2026-12-07: the log holds none). @public (relay/src/finance.ts) */
export type FinLogWho = PersonId;
/** The `who` filter's values. @public (relay/src/finance.ts) */
export const FIN_LOG_WHO: readonly FinLogWho[] = ['A', 'B'];
/**
 * A `finlog` row: the record's `seq` (the order), the server's `at` (ISO), who, the slot's type and id, its data
 * before (null: the slot's first op) and after (JSON text), and `g`: the batch it came in (a desk group's first event
 * id, an import's run id; null for a single op). The rows of one group are contiguous in `seq`.
 * @public (relay/src/finance.ts, the desk's 履歴)
 */
export type FinLogRow = [seq: number, at: string, who: FinLogWho, type: FinType, id: string, before: string | null, after: string, g: string | null];
/** `finlog`'s request (members only): `id` one row's history, else the feed (refused `budget` over the day's read
 *  budget); filters `type`, `who`, `g`, `run` (a desk run's groups, `run-<ts>`); `after` a reply's `next`; `desc` newest first; `limit` ≤ FINLOG_PAGE_MAX.
 *  @public (the desk's 履歴) */
export interface FinLogQuery { id?: string; type?: FinType; who?: FinLogWho; g?: string; run?: string; after?: number; desc?: boolean; limit?: number }
/** `finlog`'s rows a page at most (and by default). @public (relay/src/finance.ts) */
export const FINLOG_PAGE_MAX = 100;
