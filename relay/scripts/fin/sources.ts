// The sources tool's bank statements (docs/finance.md "Sources"): a file of an account (contract/bankKey.ts ACCOUNTS)
// read by its format's adapter (contract/sources/), each line keyed as the desk keys it. With them, the two older
// keys the tool alone still knows: v2's UUID line ids (the record's lines before the readable keys: export maps their
// decisions to the new keys) and the retired desk import's entry seed (a link rule for undecided lines). Both go with
// --wipe at the cutover. Pure (node:crypto's SHA-1).
import { createHash } from 'node:crypto';
import { ACCOUNTS, keyLines, type AcctId } from '../../../app/src/lib/contract/bankKey.ts';
import { SOURCES, type SourceLine } from '../../../app/src/lib/contract/sources/index.ts';
import { decodeBytes, parseTable } from '../../../app/src/lib/contract/table.ts';
import type { PersonId } from '../../../app/src/lib/contract/api.ts';

/** A statement's line with its key and owner. */
export interface KeyedLine extends SourceLine { key: string; owner: PersonId; acct: AcctId }
/** One account's statement read: its lines in the file's order, keyed; `other` its rows that aren't lines. */
export interface Statement { acct: AcctId; owner: PersonId; lines: KeyedLine[]; other: number; seeds: string[] }

/** A statement's bytes (UTF-8 or Shift_JIS) as its account's lines, or an error (said without a value). */
export function readStatement(acct: AcctId, owner: PersonId, bytes: Uint8Array): Statement | { error: string } {
  const decoded = decodeBytes(bytes);
  if ('error' in decoded) return { error: decoded.error };
  const src = SOURCES[ACCOUNTS[acct].fmt];
  const rows = parseTable(decoded.text);
  if (!src.detect(rows)) return { error: `not a ${src.fmt} statement` };
  const { lines, other } = src.read(rows);
  const ordered = src.order === 'asc' ? lines : [...lines].reverse();
  const keys = keyLines(owner, acct, ordered.map((l) => ({ d: l.d ?? '', yen: l.yen ?? 0 })));
  return { acct, owner, other, lines: ordered.map((l, i) => ({ ...l, key: keys[i], owner, acct })), seeds: oldSeedIds(ordered) };
}

/** A UUID v5 (RFC 4122: SHA-1 of the namespace's bytes and the name's UTF-8), as Python's uuid.uuid5 makes it. */
export function uuid5(name: string, ns: string): string {
  const h = createHash('sha1').update(Buffer.from(ns.replace(/-/g, ''), 'hex')).update(name, 'utf8').digest().subarray(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** v2's line id namespace (2026-12-05 to the readable keys): `<P>:` + uuid5(`acct|d|yen|n`). */
const NS_V2 = 'b5c1e0d2-7a43-4f19-9e6b-2d8a1c3f5e70';
/** The most lines of one date and yen a legacy id is looked for among. */
const LEGACY_N_MAX = 64;
/** A v2 line id's n (its order among the lines of its date and yen), recomputed from its facts, or null: not one. */
export function legacyN(id: string, acct: string, d: string, yen: number): number | null {
  const owner = id.slice(0, 2);
  for (let n = 0; n < LEGACY_N_MAX; n++) if (id === `${owner}${uuid5(`${acct}|${d}|${yen}|${n}`, NS_V2)}`) return n;
  return null;
}
/** @internal v2's id of a line (the tests make legacy rows with it). */
export const legacyId = (owner: PersonId, acct: string, d: string, yen: number, n: number): string => `${owner}:${uuid5(`${acct}|${d}|${yen}|${n}`, NS_V2)}`;

/** The retired desk import's id namespace and seed (its idMaker, over the memo without its Visa prefix): an entry it
 *  made has the id of its line's seed (link rule 1). */
const OLD_NS = '6f9d1a2e-4b3c-5d6e-8f70-112233445566';
/** The memo as that import read it (its own rule, frozen: bankMemo.ts memoParts has moved on): the 摘要 and 参考情報
 *  one space apart, the Visa prefix and any digits after it dropped. */
const OLD_VISA = /^Visa\s*デビット\s*(\d+)\s*(\d*)\s*/i;
function oldShop(memo: string): string {
  const s = memo.normalize('NFKC').replace(' · ', ' ').trim(), m = OLD_VISA.exec(s);
  return m ? s.slice(m[0].length).trim() : s;
}
export function oldSeedIds(lines: readonly SourceLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const debit = l.yen !== null && l.yen > 0 ? '' : String(-(l.yen ?? 0) || 0);
    const seed = `${l.d ?? ''}|${oldShop(l.memo)}|${debit}|${l.bal === null ? 'None' : Math.abs(l.bal)}`;
    const n = (seen.get(seed) ?? 0) + 1;
    seen.set(seed, n);
    return uuid5(`${seed}|${n}`, OLD_NS);
  });
}
