// A bank line's identity (docs/finance.md "The record"): THE one place for the accounts and the key every member's
// line is kept under (a file's lines keyed: contract/statement.ts keyStatement; their balance chain: chain.ts). Used by
// the desk's import and the relay's tools (and the relay's write rule: relay/src/store.ts). Never on a phone. Pure.
//
// - A line's key: `<P>:<acct>:<YYYY-MM-DD>:<signed yen>:<n>` (`A:sony:2026-11-03:-1480:0`): the owner, the account,
//   the date, the signed yen (out < 0) and n, the line's order among the file's lines of the same date and yen
//   (0-based, the readable lines alone). Never the memo: the bank rewrites it. Once stored, a key is the line's for good.
import type { PersonId } from '../types.ts';
import type { FormatId } from './sources/source.ts';

/** The accounts a member's lines come from: its name, the source format that reads its statement (contract/sources/),
 *  its currency, and whether its statements list every line (`complete`: a stored line absent from one is gone; a card's
 *  are not, so nothing is ever marked missing). @public (the relay's tools) */
export const ACCOUNTS = Object.freeze({ sony: Object.freeze({ name: 'Sony Bank', fmt: 'sony-futsu', cur: 'JPY', complete: true }) } as const satisfies Record<string, Account>);
export type AcctId = keyof typeof ACCOUNTS;
/** An account: its name (the desk's words), its statements' format, currency, and whether they list every line. */
export interface Account { readonly name: string; readonly fmt: FormatId; readonly cur: string; readonly complete: boolean }
export const isAcct = (v: unknown): v is AcctId => typeof v === 'string' && Object.hasOwn(ACCOUNTS, v);
/** The accounts whose statements a format reads (the desk's import: a file's account by its format). */
export const acctsOf = (fmt: FormatId): AcctId[] => (Object.keys(ACCOUNTS) as AcctId[]).filter((a) => ACCOUNTS[a].fmt === fmt);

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
