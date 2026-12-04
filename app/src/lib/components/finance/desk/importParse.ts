// The desk's 取り込み, its first step (docs/finance.md "The desk's import"): bytes decoded (UTF-8, else Shift_JIS), the
// text split into rows of cells (CSV, TSV, the bank export's four-space columns), a cell read as a date or whole yen
// as a statement prints them (a real fraction refused: another currency or the wrong column). Pure.
import { isLocalDate } from '#lib/contract/api.ts';

export type Decoded = { text: string; enc: 'utf-8' | 'shift_jis' } | { error: string };

/** A file's bytes as text: UTF-8 (a BOM dropped), else Shift_JIS (Windows-31J: what a Japanese bank's CSV is),
 *  else what's wrong. Never a guess with replacement characters: a name the rules can't match reads as "no rule yet". */
export function decodeBytes(bytes: Uint8Array): Decoded {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), enc: 'utf-8' };
  } catch { /* not UTF-8: Shift_JIS next */ }
  let sjis: TextDecoder;
  try {
    sjis = new TextDecoder('shift_jis', { fatal: true });
  } catch {
    return { error: 'This file isn’t UTF-8, and this browser can’t read Shift_JIS. Save it as UTF-8, then import it.' };
  }
  try {
    return { text: sjis.decode(bytes), enc: 'shift_jis' };
  } catch {
    return { error: 'Unknown text encoding. Use a UTF-8 or Shift_JIS CSV / TSV.' };
  }
}

export type Delim = ',' | '\t' | 'spaces';

/** How a text's cells are separated: tabs if any line has one, else commas if any has one, else the bank export's
 *  tab stops rendered as runs of four spaces. */
export function delimOf(text: string): Delim {
  const lines = text.split(/\r\n?|\n/, 30);
  if (lines.some((l) => l.includes('\t'))) return '\t';
  if (lines.some((l) => l.includes(','))) return ',';
  return lines.some((l) => / {4}/.test(l)) ? 'spaces' : ',';
}

/**
 * A text as rows of cells. `,` and tab: RFC 4180 quoting (a cell starting with `"` runs to its closing quote, `""` a
 * quote, line breaks and separators inside kept), CRLF or LF. `spaces`: each line split at every four spaces (eight is
 * an empty cell between: which of money in / money out is filled says a row's direction), as the old bank script did.
 * Blank lines dropped; cells trimmed.
 */
export function parseTable(text: string, delim: Delim = delimOf(text)): string[][] {
  if (delim === 'spaces') return text.split(/\r\n?|\n/).filter((l) => l.trim()).map((l) => l.split('    ').map((c) => c.trim()));
  const rows: string[][] = [];
  let row: string[] = [], cell = '', i = 0, quoted = false, started = false;
  const endCell = () => (row.push(cell.trim()), (cell = ''), (started = false));
  const endRow = () => {
    endCell();
    if (row.some((c) => c !== '')) rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), (i += 2);
      else if (ch === '"') (quoted = false), i++;
      else (cell += ch), i++;
      continue;
    }
    if (ch === '"' && !started && cell.trim() === '') {
      quoted = true;
      started = true;
      cell = '';
      i++;
    } else if (ch === delim) (endCell(), i++);
    else if (ch === '\r' || ch === '\n') {
      endRow();
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += ch;
      if (ch !== ' ') started = true;
      i++;
    }
  }
  if (cell !== '' || row.length) endRow();
  return rows;
}

/** A date as a statement or a spreadsheet writes it (2026-09-01, 2026/9/1, 2026.9.1, 2026年9月1日, 20260901, with a
 *  time after it), the shape only. */
const DATE_SHAPE = /^(\d{4})(?:[-/.年](\d{1,2})[-/.月](\d{1,2})日?|(\d{2})(\d{2}))(?:[T\s].*)?$/;

/** A cell's date as `YYYY-MM-DD`, or null (not a date, or not on the calendar: 2026年9月31日). Full-width digits read. */
export function readDate(cell: string): string | null {
  const m = DATE_SHAPE.exec(cell.normalize('NFKC').trim());
  if (!m) return null;
  const iso = `${m[1]}-${(m[2] ?? m[4]).padStart(2, '0')}-${(m[3] ?? m[5]).padStart(2, '0')}`;
  return isLocalDate(iso) ? iso : null;
}

/** A cell's amount: whole yen and whether it's negative (money in), null for a blank cell, or what's wrong. */
export type Yen = { yen: number; neg: boolean } | { error: string } | null;

/** An amount as a statement prints it, as whole yen: full-width digits, `¥` `￥` `円` `JPY`, commas grouping by
 *  three, spaces; negative as `-`, `−`, `△`, `▲` or `(…)`. Decimals of zeros only ("1480.000000"); any real fraction
 *  is refused (a yen has no sub-unit: another currency, or the wrong column), and so is another currency's sign or
 *  code ($ € £ USD). */
export function readYen(cell: string): Yen {
  const raw = cell.trim();
  let s = raw.normalize('NFKC').replace(/\s|[¥円]|JPY/gu, '');
  if (!s) return null;
  if (/\p{Sc}|[A-Z]{3}/u.test(s)) return { error: `Amount in another currency (${raw})` };
  let neg = false;
  if (/^\(.*\)$/.test(s)) (neg = true), (s = s.slice(1, -1));
  if (/^[-−‐‒-―ー△▲]/u.test(s)) (neg = true), (s = s.slice(1));
  else if (s[0] === '+') s = s.slice(1);
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s)) return { error: `Amount unreadable (${raw})` };
  const [whole, frac = ''] = s.replace(/,/g, '').split('.');
  if (/[1-9]/.test(frac)) return { error: `Amount has a fraction of a yen (${raw}): another currency, or the wrong column?` };
  const yen = Number(whole);
  return Number.isSafeInteger(yen) ? { yen, neg } : { error: `Amount too large (${raw})` };
}
