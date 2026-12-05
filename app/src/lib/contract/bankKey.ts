// A bank line's identity (docs/finance.md "The record"): THE one place for the accounts and the key every member's
// line is kept under, and the balance chain. Used by the desk's import and the relay's tools (and the relay's write
// rule: relay/src/store.ts). Never on a phone. Pure.
//
// - A line's key: `<P>:<acct>:<YYYY-MM-DD>:<signed yen>:<n>` (`A:sony:2026-11-03:-1480:0`): the owner, the account,
//   the date, the signed yen (out < 0) and n, the line's order among the file's lines of the same date and yen
//   (0-based). Never the memo: the bank rewrites it. Once stored, a key is the line's for good.
// - The chain: each balance is the one before plus the line's yen; a break means a line missing or changed.
import type { PersonId } from '../types.ts';

/** The accounts a member's lines come from: the source format that reads its statement (contract/sources/), its
 *  currency, and whether its statements list every line (`complete`: a stored line absent from one is gone; a card's
 *  are not, so nothing is ever marked missing). @public (the relay's tools) */
export const ACCOUNTS = Object.freeze({ sony: Object.freeze({ fmt: 'sony-futsu', cur: 'JPY', complete: true }) } as const);
export type AcctId = keyof typeof ACCOUNTS;
export type Account = (typeof ACCOUNTS)[AcctId];
export const isAcct = (v: unknown): v is AcctId => typeof v === 'string' && Object.hasOwn(ACCOUNTS, v);
/** The accounts whose statements a format reads (the desk's import: a file's account by its format). */
export const acctsOf = (fmt: string): AcctId[] => (Object.keys(ACCOUNTS) as AcctId[]).filter((a) => ACCOUNTS[a].fmt === fmt);

/** A line's key: `<P>:<acct>:<d>:<yen>:<n>`. */
export const bankKey = (owner: PersonId, acct: AcctId, d: string, yen: number, n: number): string => `${owner}:${acct}:${d}:${yen}:${n}`;

/** A key's fields; its shape only (the date's calendar and the account are the line's: finBank.ts). */
const KEY = /^([AB]):([a-z][a-z0-9]{0,15}):(\d{4}-\d{2}-\d{2}):(-?[1-9]\d{0,8}):(0|[1-9]\d{0,3})$/;
export interface KeyParts { owner: PersonId; acct: string; d: string; yen: number; n: number }
/** A key's parts, or null: not a key (a line kept before 2026-12-06 has a UUID one: legacy). @public (relay/) */
export function parseBankKey(id: unknown): KeyParts | null {
  const m = typeof id === 'string' ? KEY.exec(id) : null;
  return m ? { owner: m[1] as PersonId, acct: m[2], d: m[3], yen: Number(m[4]), n: Number(m[5]) } : null;
}

/** The keys of a file's lines, in its order: n counts the lines of the same date and yen before each. */
export function keyLines(owner: PersonId, acct: AcctId, lines: readonly { d: string; yen: number }[]): string[] {
  const seen = new Map<string, number>();
  return lines.map(({ d, yen }) => {
    const k = `${d}|${yen}`, n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return bankKey(owner, acct, d, yen, n);
  });
}

/** The days either side a file's first line looks for the stored line it chains onto. */
const CHAIN_DAYS = 7;
const dayMs = (d: string): number => Date.parse(`${d}T00:00:00Z`);

/**
 * The first line (index) whose balance doesn't follow (the one before's balance + its yen), or -1. The first line
 * chains onto a stored line (`stored`: the account's lines already kept, its own key excluded) of a date up to
 * CHAIN_DAYS before it whose balance + its yen is its balance; none stored by then: nothing to chain onto. A file with
 * no balances (every `bal` null): -1 (no chain to check: the desk says so). A line without a balance in a file with
 * them breaks.
 */
export function chainBreak(lines: readonly { d: string; yen: number; bal: number | null }[], stored: readonly { d: string; bal: number | null }[] = []): number {
  if (!lines.length || lines.every((l) => l.bal === null)) return -1;
  const first = lines[0];
  if (first.bal === null) return 0;
  const before = stored.filter((s) => s.bal !== null && s.d <= first.d && dayMs(first.d) - dayMs(s.d) <= CHAIN_DAYS * 86_400_000);
  const anyBefore = stored.some((s) => s.d <= first.d);
  if (anyBefore && !before.some((s) => s.bal! + first.yen === first.bal)) return 0;
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i - 1].bal, c = lines[i];
    if (p === null || c.bal === null || p + c.yen !== c.bal) return i;
  }
  return -1;
}
