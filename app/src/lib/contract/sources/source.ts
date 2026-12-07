// A source adapter (docs/finance.md "The desk's import"): one bank's statement format read from its table's rows
// (contract/table.ts parseTable) as lines. Each format a file of this folder; the accounts name theirs
// (contract/bankKey.ts ACCOUNTS). Shared by the desk's import and the relay's tools; never in a phone's first load
// (lib/deps.test.ts). Pure.

/** A statement's line as read: `row` its row in the table (1 = the first), `d` YYYY-MM-DD, `yen` signed (money out
 *  < 0), `bal` the balance after (null: none printed), `memo` as printed (contract/bankMemo.ts bankMemo), `bad` what
 *  can't be read (a line with any is never imported; `d` or `yen` may be null then). */
export interface SourceLine {
  row: number;
  d: string | null;
  yen: number | null;
  bal: number | null;
  memo: string;
  bad: string[];
}

/** The formats read (each a file of this folder: sources/index.ts SOURCES). */
export type FormatId = 'sony-futsu';

export interface Source {
  /** The format's id (ACCOUNTS' `fmt`). */
  fmt: FormatId;
  /** Its name, the desk's words: the bank, the account, the file. */
  name: string;
  /** Whether a table is this format's (its first rows looked at). */
  detect(rows: readonly (readonly string[])[]): boolean;
  /** The table's lines, in the file's order; its other rows (headings, totals) counted. */
  read(rows: readonly (readonly string[])[]): { lines: SourceLine[]; other: number };
  /** The file's order of its lines: oldest first or newest first. */
  order: 'asc' | 'desc';
  /** Whether it prints the balance after each line (the chain is checked). */
  balance: boolean;
  /** Whether a file holds every line of each day it covers, its first and last days too (a stored line of those
   *  days absent from it is missing). */
  wholeDays: boolean;
}
