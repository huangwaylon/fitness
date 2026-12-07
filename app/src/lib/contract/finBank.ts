// A member's bank line (`fin_b`, docs/finance.md "The record"): its owner's alone (contract/finSlot.ts FIN_AUDIENCE),
// read by the relay's check (contract/shopCheck.ts validEvent, relay/src/store.ts keep) and the desk; never a phone's.
// A line holds the statement's FACTS (id, acct, d, yen, bal, memo, gone) and its owner's DECISION: `x` the entry it
// is (a shared expense, a refund or a settlement: told by that entry's `k` and sign), `v` personal or not spending;
// neither: pending; `r` the import rule that decided it (provenance: cleared when a person changes the decision; the
// line's `note` is its person's own, never a rule's words). Among the facts only memo, bal and gone ever change (the
// relay refuses the rest). Pure.
import type { PersonId } from '../types.ts';
import { isLocalDate } from './api.ts';
import { isClean } from './text.ts';
import { isInt, isMs, only } from './ops.ts';
import { isAcct, parseBankKey, type AcctId } from './bankKey.ts';
import { FIN_AMT_MAX, FIN_CAT, FIN_DESC, type FinEntry } from './finance.ts';
import { isFinId, ownerOfId } from './finSlot.ts';
import { RULE_ID } from './finRules.ts';

type Rec = Record<string, unknown>;

/** A bank line: facts, then its owner's decision (`x` an entry's id, or `v` 'p' personal / 'n' not spending; `cat` a
 *  personal line's category; `note` anyone's). `gone` (ms): a line the bank no longer lists. */
export interface FinBank {
  id: string;
  acct: AcctId;
  d: string;
  yen: number;
  bal: number | null;
  memo: string;
  gone?: number;
  x?: string;
  v?: 'p' | 'n';
  cat?: string;
  /** The import rule (contract/finRules.ts, its id) that decided it, till a person decides otherwise. */
  r?: string;
  note?: string;
}

/** A balance at most, either sign (yen). */
const BAL_MAX = 100_000_000_000;
/** The facts that never change once a line is kept (the relay refuses an op that changes one). @public (relay/src/store.ts) */
export const BANK_FIXED = ['acct', 'd', 'yen'] as const;

const isText = (v: unknown, max: number): v is string => isClean(v, max, true);

/** A line from an op's data, its known keys only, each well-formed (texts already clean, the memo NFKC), or null: its
 *  id `<P>:…`, a key (contract/bankKey.ts) naming its own account, date and yen; yen never 0, a decision `x` or `v`
 *  (never both), `cat` only on a personal line, `r` (a rule's id) only on a decided one. */
export function finBankOf(d: Rec): FinBank | null {
  if (!only(d, ['id', 'acct', 'd', 'yen', 'bal', 'memo', 'gone', 'x', 'v', 'cat', 'r', 'note'])) return null;
  if (!isFinId(d.id) || !ownerOfId(d.id) || !isAcct(d.acct) || !isLocalDate(d.d) || !isInt(d.yen, -FIN_AMT_MAX, FIN_AMT_MAX) || d.yen === 0) return null;
  const k = parseBankKey(d.id);
  if (!k || k.acct !== d.acct || k.d !== d.d || k.yen !== d.yen) return null;
  if ((d.bal !== null && !isInt(d.bal, -BAL_MAX, BAL_MAX)) || !isText(d.memo, FIN_DESC) || d.memo.normalize('NFKC') !== d.memo) return null;
  if (d.gone !== undefined && !isMs(d.gone)) return null;
  if (d.x !== undefined && (!isFinId(d.x) || d.v !== undefined)) return null;
  if (d.v !== undefined && d.v !== 'p' && d.v !== 'n') return null;
  if (d.cat !== undefined && (d.v !== 'p' || !isText(d.cat, FIN_CAT))) return null;
  if (d.r !== undefined && (typeof d.r !== 'string' || !RULE_ID.test(d.r) || (d.x === undefined && d.v === undefined))) return null;
  if (d.note !== undefined && !isText(d.note, FIN_DESC)) return null;
  return {
    id: d.id, acct: d.acct, d: d.d, yen: d.yen, bal: d.bal as number | null, memo: d.memo,
    ...(d.gone !== undefined && { gone: d.gone as number }), ...(d.x !== undefined && { x: d.x as string }),
    ...(d.v !== undefined && { v: d.v as 'p' | 'n' }), ...(d.cat !== undefined && { cat: d.cat as string }),
    ...(d.r !== undefined && { r: d.r as string }), ...(d.note !== undefined && { note: d.note as string })
  };
}

/** A line back to pending: its facts and its person's `note`, the decision (`x`, `v`, `cat`) and the rule that made it
 *  (`r`) gone, so it reads (finBankOf: no `r` without a decision). The Bank tab's change, Undo import's line written
 *  first by the run. @public (the desk) */
export function pendingOf<T extends { x?: unknown; v?: unknown; cat?: unknown; r?: unknown }>(b: T): Omit<T, 'x' | 'v' | 'cat' | 'r'> {
  const { x: _x, v: _v, cat: _c, r: _r, ...rest } = b;
  return rest;
}

/**
 * Whether a line of `owner`'s may name entry `e` (the sign and the payer agree): money out is the owner's expense
 * (amt > 0) or a settlement the owner paid; money in is the owner's refund (an expense of amt < 0) or a settlement the
 * other member paid. @public (relay/src/store.ts, the desk's import)
 */
export function linkAgrees(owner: PersonId, yen: number, e: Pick<FinEntry, 'k' | 'amt' | 'payer'>): boolean {
  if (yen < 0) return e.payer === owner && (e.k === 's' || e.amt > 0);
  return e.k === 's' ? e.payer !== owner : e.payer === owner && e.amt < 0;
}

/** What a line's decision means, read from its entry (never stored): shared, refund, settlement; personal, not
 *  spending; pending (no decision). @public (the desk) */
export type BankMeaning = 'shared' | 'refund' | 'settle' | 'personal' | 'notspend' | 'pending';
export function bankMeaning(b: Pick<FinBank, 'x' | 'v'>, e: Pick<FinEntry, 'k' | 'amt'> | undefined): BankMeaning {
  if (b.v) return b.v === 'p' ? 'personal' : 'notspend';
  if (!b.x) return 'pending';
  if (!e) return 'shared';
  return e.k === 's' ? 'settle' : e.amt < 0 ? 'refund' : 'shared';
}
