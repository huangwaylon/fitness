// ソニー銀行's 普通預金 statement (FutsuRireki.csv, or its rows pasted from a sheet): `年月日` first, the 摘要 (and
// 参考情報) up to a currency column, then money in, money out, the balance; columns after it ignored (a sheet's
// notes). Yen only, oldest first. Pure.
import { bankMemo } from '../bankMemo.ts';
import { readDate, readYen } from '../table.ts';
import type { Source, SourceLine } from './source.ts';

const CURRENCY = /^[A-Z]{3}$/;
const BANK_DATE = /^\d{4}年\d{1,2}月\d{1,2}日$/;
/** A cell of money (or blank). */
const money = (c: string | undefined): boolean => /^[\d,.()\s¥円+\-−△▲]*$/u.test((c ?? '').normalize('NFKC'));
const dateCell = (cells: readonly string[]): string => cells[0]?.normalize('NFKC').trim() ?? '';

/** A cell's whole yen into a line (its error said), signed (a balance may print a minus). */
function yenOf(bad: string[], cell: string): number | null {
  const y = readYen(cell);
  if (y === null) return null;
  if ('error' in y) return bad.push(y.error), null;
  return y.neg ? -y.yen : y.yen;
}

/** A row as a line, or null when it isn't a transaction (no 年月日 date first). */
function lineOf(cells: readonly string[], row: number): SourceLine | null {
  const first = dateCell(cells);
  if (!BANK_DATE.test(first)) return null;
  const bad: string[] = [];
  const d = readDate(first);
  if (!d) bad.push(`Date unreadable (${first})`);
  // the currency: a three-letter code followed by money cells (a shop named ATM is no currency), else the first code
  let at = cells.findIndex((c, i) => i > 0 && CURRENCY.test(c) && [1, 2, 3].every((k) => money(cells[i + k])));
  if (at < 0) at = cells.findIndex((c, i) => i > 0 && CURRENCY.test(c));
  if (at < 0) {
    bad.push('No currency column');
    at = cells.length;
  }
  // (the 摘要, then the 参考情報: any cells before the currency)
  const memo = at > 1 ? bankMemo(cells[1], cells.slice(2, at).filter(Boolean).join(' ')) : '';
  const cur = cells[at] ?? '';
  if (cur && cur !== 'JPY') bad.push(`Amount in ${cur}, not yen (only yen statements import)`);
  const abs = (v: number | null) => (v === null ? null : Math.abs(v));
  const credit = abs(yenOf(bad, cells[at + 1] ?? '')), debit = abs(yenOf(bad, cells[at + 2] ?? '')), bal = yenOf(bad, cells[at + 3] ?? '');
  if (credit && debit) bad.push('Amount: money in and out on one row');
  else if (!credit && !debit && !bad.length) bad.push('Amount missing');
  const yen = credit && !debit ? credit : debit ? -debit : null;
  return { row, d, yen, bal, memo, bad };
}

export const sonyFutsu: Source = {
  fmt: 'sony-futsu',
  name: 'Sony Bank 普通預金 (FutsuRireki.csv)',
  detect: (rows) => rows.slice(0, 40).some((r) => BANK_DATE.test(dateCell(r)) && r.slice(1).some((c) => CURRENCY.test(c))),
  read(rows) {
    const lines: SourceLine[] = [];
    let other = 0;
    rows.forEach((cells, i) => {
      const l = lineOf(cells, i + 1);
      if (l) lines.push(l);
      else other++;
    });
    return { lines, other };
  },
  order: 'asc',
  balance: true,
  wholeDays: true
};
