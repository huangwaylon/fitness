// The desk's export of the rows in view (DeskApp.svelte 書き出す), made in the browser: CSV (UTF-8 with a BOM, CRLF:
// Excel and Numbers open it as Japanese), a TSV for pasting into Google Sheets, and XLSX (xlsx.ts). A cell a
// spreadsheet would run as a formula (`=`, `+`, `-`, `@` first, or their full-width forms) is kept as text with a leading `'`. Pure.
import { FIN_BP, type FinEntry } from '#lib/contract/finance.ts';
import { shareFor } from '#lib/finance/split.ts';
import type { PersonId } from '#lib/types.ts';

export type Cell = string | number;

/** The export's columns, the table's order. */
const HEAD = ['Date', 'Memo', 'Category', 'Paid by', 'Share A (%)', 'Share B (%)', 'Amount', 'Type', 'Status', 'Balance (A side)', 'ID', 'Bank line'];

/** What a spreadsheet would run as a formula when a text starts with it (the full-width ＝＋－＠ too: a Japanese IME
 *  types them, and a spreadsheet may convert them to the ASCII ones). */
const FORMULA = /^[=+\-@\t\r\n＝＋－＠]/;
/** A text a spreadsheet would read as a formula, kept as text with a leading `'` (the export, the table's copy);
 *  `ints`: a signed integer left a number (the table's copy: a balance pastes as one). */
export const defuse = (s: string, ints = false): string => (FORMULA.test(s) && !(ints && /^[+-]?\d+$/.test(s)) ? `'${s}` : s);
/** A text defused (`'` first) read back as it was (a paste, an import of an export). */
export const undefuse = (s: string): string => (s.startsWith("'") && FORMULA.test(s.slice(1)) ? s.slice(1) : s);

/** The rows in view as a table: the header, then one row an entry (numbers as numbers); `linked` an entry's bank line
 *  key (the member's own lines). */
export function exportTable(rows: readonly FinEntry[], names: Record<PersonId, string>, bal: ReadonlyMap<string, number>, linked: ReadonlyMap<string, string> = new Map()): Cell[][] {
  return [
    HEAD,
    ...rows.map((e) => {
      const a = shareFor(e, 'A');
      return [e.d, e.desc, e.cat, names[e.payer], a / 100, (FIN_BP - a) / 100, e.amt, e.k === 's' ? 'Settlement' : 'Expense', e.del !== undefined ? 'Deleted' : '', bal.get(e.id) ?? '', e.id, linked.get(e.id) ?? ''];
    })
  ];
}

/** One CSV cell: quoted when it holds a comma, a quote, a line break or edge spaces (quotes doubled).
 *  @internal (exported for the tests) */
export function csvCell(v: Cell): string {
  if (typeof v === 'number') return String(v);
  const s = defuse(v);
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A table as CSV: a BOM, CRLF line ends. */
export const toCsv = (t: readonly Cell[][]): string => '\ufeff' + t.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** A table as TSV for a paste (Google Sheets): tabs and line breaks in a cell become spaces. */
export const toTsv = (t: readonly Cell[][]): string =>
  t.map((r) => r.map((v) => (typeof v === 'number' ? String(v) : defuse(v).replace(/[\t\r\n]+/g, ' '))).join('\t')).join('\n');

/** The file's name: the view's months, else the day it was made. */
export function exportName(from: string | null, to: string | null, today: string, ext: string): string {
  const span = from || to ? `${from ?? 'start'}_${to ?? today.slice(0, 7)}` : today;
  return `okane-${span}.${ext}`;
}
