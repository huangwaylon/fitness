// THE statement reader (docs/finance.md "The desk's import"): a file's bytes or text decoded (UTF-8 or Shift_JIS:
// table.ts), its format told (sources/), its lines read, put oldest first, and the READABLE ones keyed under their
// account (keyStatement: a line that can't be read takes no n, so it never shifts the keys of the lines after it). The
// desk's import (ImportPanel.svelte, lib/finance/import/) and the relay's tools (scripts/fin-sources.ts, fin-rules.ts)
// alike. Never on a phone (lib/deps.test.ts). Pure.
import type { PersonId } from '../types.ts';
import { acctsOf, ACCOUNTS, bankKey, type AcctId } from './bankKey.ts';
import { detectSource, SOURCES, type Source, type SourceLine } from './sources/index.ts';
import { decodeBytes, parseTable } from './table.ts';

/** A line as read, with its key (`<P>:<acct>:<d>:<yen>:<n>`, contract/bankKey.ts), or null: it can't be read. */
export interface StatementLine extends SourceLine { key: string | null }
/** A statement read: its format, account and owner, its lines oldest first, its other rows (headings, totals) counted,
 *  the text's encoding (`text`: pasted). */
export interface Statement { src: Source; acct: AcctId; owner: PersonId; lines: StatementLine[]; other: number; enc: 'utf-8' | 'shift_jis' | 'text' }

/** Whether a line can go in: nothing unreadable, a date and a yen not 0. */
const readable = (l: SourceLine): l is SourceLine & { d: string; yen: number } => !l.bad.length && !!l.d && !!l.yen;

/** A file's lines (in its order) oldest first, the readable ones keyed: n counts the readable lines of the same date and
 *  yen before each. */
export function keyStatement(src: Pick<Source, 'order'>, owner: PersonId, acct: AcctId, lines: readonly SourceLine[]): StatementLine[] {
  const seen = new Map<string, number>();
  return (src.order === 'desc' ? [...lines].reverse() : lines).map((l) => {
    if (!readable(l)) return { ...l, key: null };
    const k = `${l.d}|${l.yen}`, n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return { ...l, key: bankKey(owner, acct, l.d, l.yen, n) };
  });
}

/** The formats read, in words (the desk's "Can't read this file"). */
export const FORMAT_NAMES = Object.values(SOURCES).map((s) => s.name).join(', ');

/** A statement from a file's bytes or a pasted text, as `owner`'s lines of `acct` (else the format's first account), or
 *  why not, in words (never a value of the file). */
export function readStatement(input: Uint8Array | string, owner: PersonId, acct?: AcctId): Statement | { error: string } {
  let text: string, enc: Statement['enc'] = 'text';
  if (typeof input === 'string') text = input;
  else {
    const d = decodeBytes(input);
    if ('error' in d) return { error: d.error };
    ({ text, enc } = d);
  }
  const rows = parseTable(text);
  if (!rows.length) return { error: 'No rows found' };
  const src = acct ? SOURCES[ACCOUNTS[acct].fmt] : detectSource(rows);
  if (!src?.detect(rows)) return { error: `Can’t read this file: not a statement this app reads (${acct ? SOURCES[ACCOUNTS[acct].fmt].name : FORMAT_NAMES})` };
  const a = acct ?? acctsOf(src.fmt)[0];
  if (!a) return { error: `No account reads ${src.name}` };
  const { lines, other } = src.read(rows);
  return { src, acct: a, owner, lines: keyStatement(src, owner, a, lines), other, enc };
}
