// The desk table's spreadsheet parts (EntryTable.svelte, docs/finance.md "The desktop"): columns, ranges, a cell as
// text and a typed or pasted text written into an entry, and the TSV / CSV a spreadsheet copies. Pure.
import { isFinYen, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
import { isLocalDate } from '#lib/contract/api.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import { defuse, undefuse } from './exportRows.ts';
import { parseYen, percentBp } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';

/** A column a cell edit, a paste or a fill writes. */
export type CellCol = 'd' | 'desc' | 'cat' | 'payer' | 'ps' | 'amt' | 'k';
/** A column: the editable ones, then 状態 and 残高 (read only). */
export type GridCol = CellCol | 'del' | 'bal';
/** The columns the table shows (the kind a tag in the memo cell, not a column); 状態 only with Show deleted (gridCols). */
export const GRID_COLS: readonly GridCol[] = ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'bal'];
const WITH_DEL: readonly GridCol[] = ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'del', 'bal'];
/** The table's columns, 状態 among them while deleted rows are shown. */
export const gridCols = (showDel: boolean): readonly GridCol[] => (showDel ? WITH_DEL : GRID_COLS);
/** The columns a cell edit, a paste or a fill may write (a settlement's share aside: `writable`). */
const isCellCol = (c: GridCol): c is CellCol => c !== 'del' && c !== 'bal';
/** The cells Delete / Backspace empties (a memo; a category back to 未分類); the others keep their value. */
export const CLEARABLE: readonly GridCol[] = ['desc', 'cat'];
/** The columns ⌘D fills down (never an amount or a kind: each row's own). */
export const FILLABLE: readonly GridCol[] = ['d', 'desc', 'cat', 'payer', 'ps'];

/** Whether a row's cell takes a value: an editable column, a settlement's share never. */
export const writable = (e: Pick<FinEntry, 'k'>, col: GridCol): col is CellCol => isCellCol(col) && !(col === 'ps' && e.k === 's');

export interface Pos {
  r: number;
  c: number;
}
/** A rectangle of cells, corners included, r0 ≤ r1 and c0 ≤ c1. */
export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/** The rectangle between the anchor and the cursor. */
export const rangeOf = (a: Pos, b: Pos): Range => ({ r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) });
export const inRange = (g: Range, r: number, c: number): boolean => r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1;
export const rangeRows = (g: Range): number => g.r1 - g.r0 + 1;
export const rangeCols = (g: Range): number => g.c1 - g.c0 + 1;
/** More than the one cell. */
export const isMulti = (g: Range): boolean => g.r1 > g.r0 || g.c1 > g.c0;
/** A position kept inside `rows` × `cols` (rows ≥ 1). */
export const clampPos = (p: Pos, rows: number, cols: number): Pos => ({ r: Math.max(0, Math.min(rows - 1, p.r)), c: Math.max(0, Math.min(cols - 1, p.c)) });

/** Where a key moves the cursor (null: not a move). `page`: rows a PageUp / PageDown moves; `rows` the last row + 1. */
export function moveBy(key: string, meta: boolean, p: Pos, rows: number, cols: number, page: number): Pos | null {
  const to = (r: number, c: number) => clampPos({ r, c }, rows, cols);
  switch (key) {
    case 'ArrowDown': return to(meta ? rows - 1 : p.r + 1, p.c);
    case 'ArrowUp': return to(meta ? 0 : p.r - 1, p.c);
    case 'ArrowRight': return to(p.r, meta ? cols - 1 : p.c + 1);
    case 'ArrowLeft': return to(p.r, meta ? 0 : p.c - 1);
    case 'PageDown': return to(p.r + page, p.c);
    case 'PageUp': return to(p.r - page, p.c);
    case 'Home': return meta ? to(0, p.c) : to(p.r, 0);
    case 'End': return meta ? to(rows - 1, p.c) : to(p.r, cols - 1);
    default: return null;
  }
}

// ---- a cell as text, and back ----

/** A cell as the copy writes it (and the paste reads back): the date YYYY-MM-DD, the payer's name, the payer's share as `60%`
 *  (exact: `33.33%`; a settlement's none), the amount a plain integer, the kind Expense / Settlement, Deleted or nothing,
 *  the balance signed. */
export function cellText(e: FinEntry, col: GridCol, names: Record<PersonId, string>, bal?: number): string {
  switch (col) {
    case 'd': return e.d;
    case 'desc': return e.desc;
    case 'cat': return e.cat;
    case 'payer': return names[e.payer];
    case 'ps': return e.k === 's' ? '' : `${e.ps / 100}%`;
    case 'amt': return String(e.amt);
    case 'k': return e.k === 's' ? 'Settlement' : 'Expense';
    case 'del': return e.del !== undefined ? 'Deleted' : '';
    case 'bal': return bal === undefined ? '' : String(bal);
  }
}

/** A date as a spreadsheet may print it (2026-11-03, 2026/11/3, 2026.11.03, 2026年11月3日, full-width) as YYYY-MM-DD,
 *  or null (the calendar unchecked). */
export function readDate(text: string): string | null {
  const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/.exec(text.normalize('NFKC').trim());
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}

/** An entry's kind switched: a settlement's share is 0, an expense's the payer's default. */
const withKind = (e: FinEntry, k: 'x' | 's', config: Pick<FinConfig, 'split'>): FinEntry =>
  k === e.k ? e : { ...e, k, ps: k === 's' ? 0 : defaultSplitFor(config, e.payer) };

/**
 * A typed or pasted text written into `e`'s column: the entry after it, the reason the record would refuse it (said at
 * the cell), or `skip` (a read-only column: a paste leaves it). Reads what a spreadsheet or a Japanese keyboard writes:
 * full-width digits, ¥ and commas, a `'`-guarded formula, `60%` / `60 : 40` (the payer's share first, the desk's split), Uncategorized (or 未分類)
 * as none; the kind in English or Japanese (an older copy's 支出 / 精算). A share
 * typed into a settlement leaves it as it is.
 */
export function cellWrite(e: FinEntry, col: GridCol, text: string, names: Record<PersonId, string>, config: Pick<FinConfig, 'split'>): FinEntry | { error: string } | { skip: true } {
  const t = undefuse(text.replace(/[\t\r\n]+/g, ' ').trim());
  const n = t.normalize('NFKC').trim();
  switch (col) {
    case 'del':
    case 'bal': return { skip: true };
    case 'd': {
      const d = readDate(t);
      return d && isLocalDate(d) ? { ...e, d } : { error: 'Date as YYYY-MM-DD' };
    }
    case 'desc': return { ...e, desc: t };
    case 'cat': return { ...e, cat: t === '未分類' || n.toLowerCase() === 'uncategorized' ? '' : t };
    case 'payer': {
      const low = n.toLowerCase();
      if (low === 'a' || n === names.A.normalize('NFKC')) return { ...e, payer: 'A' };
      if (low === 'b' || n === names.B.normalize('NFKC')) return { ...e, payer: 'B' };
      return { error: `Paid by: ${names.A} or ${names.B}` };
    }
    case 'ps': {
      const bp = percentBp(n.replace(/\s*[:：]\s*\d{1,3}(?:\.\d{1,2})?\s*$/, ''));
      if (bp === null) return { error: 'Split: the payer’s share, 0 to 100' };
      return e.k === 's' ? e : { ...e, ps: bp };
    }
    case 'amt': {
      const y = parseYen(t);
      return isFinYen(y) ? { ...e, amt: y } : { error: 'Amount: ¥1 to ¥100,000,000' };
    }
    case 'k': {
      const low = n.toLowerCase();
      if (n === '支出' || low === 'x' || low === 'expense') return withKind(e, 'x', config);
      if (n === '精算' || low === 's' || low === 'settlement') return withKind(e, 's', config);
      return { error: 'Type: Expense or Settlement' };
    }
  }
}

// ---- TSV / CSV ----

/** A pasted block's cells: TSV (what Google Sheets, Excel and this table copy) or, with no tab in it, CSV. A quoted
 *  cell may hold the delimiter, line breaks and doubled quotes; CRLF or LF; the last line break and a trailing empty
 *  line dropped; rows padded to the widest. */
export function parseBlock(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const delim = src.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let quoted = false;
  let atStart = true;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') (cell += '"', i += 2);
        else (quoted = false, i++);
      } else (cell += ch, i++);
      continue;
    }
    if (ch === '"' && atStart) {
      quoted = true;
      atStart = false;
      i++;
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
      atStart = true;
      i++;
    } else if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atStart = true;
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += ch;
      atStart = false;
      i++;
    }
  }
  if (cell !== '' || row.length || !atStart) (row.push(cell), rows.push(row));
  while (rows.length && rows.at(-1)!.every((c) => c === '')) rows.pop();
  const w = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => (r.length < w ? [...r, ...Array<string>(w - r.length).fill('')] : r));
}

/** One TSV cell as Google Sheets writes it: quoted (quotes doubled) when it holds a tab, a line break or a quote. A text
 *  a spreadsheet would run as a formula gets exportRows' leading `'` (read back off: cellWrite). */
export function tsvCell(s: string): string {
  const v = defuse(s, true);
  return /[\t\r\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Cells as TSV (rows on LF). */
export const toBlock = (cells: readonly (readonly string[])[]): string => cells.map((r) => r.map(tsvCell).join('\t')).join('\n');

/** The range's cells as text over the shown columns `cols` (rows past `rows` left out: the new-row line). */
export function rangeText(g: Range, rows: readonly FinEntry[], names: Record<PersonId, string>, bal: ReadonlyMap<string, number>, cols: readonly GridCol[] = GRID_COLS): string[][] {
  const out: string[][] = [];
  for (let r = g.r0; r <= Math.min(g.r1, rows.length - 1); r++) {
    const e = rows[r];
    out.push(cols.slice(g.c0, g.c1 + 1).map((col) => cellText(e, col, names, bal.get(e.id))));
  }
  return out;
}

/** The column titles a copied block may start with (this table's, the export's; an older one's Japanese too). */
const TITLES = new Set(['日付', 'メモ', 'カテゴリー', '支払った人', '分担', '分担A(%)', '分担B(%)', '金額', '種別', '状態', '残高', '残高(A側)', 'ID',
  'Date', 'Memo', 'Category', 'Paid by', 'Share', 'Split', 'Share A (%)', 'Share B (%)', 'Amount', 'Type', 'Status', 'Balance', 'Balance (A side)']);
/** A block without its title row (two titles or more in its first row: the export's or a sheet's head). */
export const withoutTitles = (block: string[][]): string[][] =>
  block.length && block[0].filter((t) => TITLES.has(t.trim())).length >= 2 ? block.slice(1) : block;
