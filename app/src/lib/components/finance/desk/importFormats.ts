// The desk's 取り込み, its second step: the format told (`bank`: a statement, read as bank lines by
// contract/statement.ts and staged by bankStage.ts), and a table's rows as entries to stage (`export`: お金's own;
// `generic`: columns mapped by hand, kept per header on this device). A row's id is the file's, else a new one. Pure.
import { FIN_BP } from '#lib/contract/finance.ts';
import { isFinId } from '#lib/contract/finSlot.ts';
import { parseShare } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';
import { BANK_DATE, CURRENCY, readDate, readYen } from '#lib/contract/statement.ts';
import { undefuse } from './exportRows.ts';
import { psFromA } from './labels.ts';

export type ImportFormat = 'export' | 'bank' | 'generic';
export const FORMAT_NAME: Record<ImportFormat, string> = { export: 'Money export', bank: 'Bank statement', generic: 'Other (choose columns)' };

/** A file's row as read, before any rule or edit. */
export interface SrcRow {
  /** The row's place in the file (1 = its first row), for a person to find it. */
  n: number;
  /** `YYYY-MM-DD`, or null (unreadable: `rawD` says what it was). */
  d: string | null;
  rawD: string;
  /** The entry's memo. */
  desc: string;
  /** Whole yen, null unreadable or none. */
  amt: number | null;
  /** Money in (a negative amount, a credit column): never an expense. */
  credit: boolean;
  /** The file's own (null: it says none, the default decides). */
  cat: string | null;
  payer: PersonId | null;
  ps: number | null;
  k: 'x' | 's' | null;
  /** Deleted in the file (its deleted_at, the export's 削除). */
  del: boolean;
  id: string;
  /** What's wrong with the row as the file has it (要確認). */
  bad: string[];
}

/** Column indexes of a generic table (-1: none). */
export interface Mapping { d: number; amt: number; credit: number; desc: number; cat: number; payer: number; ps: number; id: number }
export const MAP_FIELDS: readonly (keyof Mapping)[] = ['d', 'amt', 'credit', 'desc', 'cat', 'payer', 'ps', 'id'];
export const MAP_NAME: Record<keyof Mapping, string> = { d: 'Date', amt: 'Amount (out)', credit: 'Money in', desc: 'Memo', cat: 'Category', payer: 'Paid by', ps: 'Share (the payer’s)', id: 'ID' };
const NO_MAP: Mapping = { d: -1, amt: -1, credit: -1, desc: -1, cat: -1, payer: -1, ps: -1, id: -1 };

const head = (cells: readonly string[]): string[] => cells.map((c) => c.normalize('NFKC').trim().toLowerCase());
/** The export's header, as it is now (English) and as an older one wrote it (Japanese), lower-cased. */
const EXPORT_HEADS = [['date', 'memo', 'amount', 'id'], ['日付', 'メモ', '金額', 'id']];
/** The export's columns by name, English then Japanese (exportRows.ts HEAD, and its older Japanese). */
const EXPORT_COL = { d: ['date', '日付'], desc: ['memo', 'メモ'], cat: ['category', 'カテゴリー'], payer: ['paid by', '支払った人'], ps: ['share a (%)', '分担a(%)'],
  amt: ['amount', '金額'], k: ['type', '種別'], del: ['status', '状態'], id: ['id'] } as const;

/** Whether a row is the export's header. */
const isExportHead = (r: readonly string[]) => EXPORT_HEADS.some((names) => names.every((h) => head(r).includes(h)));

/** The table's format, guessed (the panel lets a person change it). */
export function detectFormat(rows: readonly string[][]): ImportFormat {
  const first = rows[0] ?? [];
  if (isExportHead(first)) return 'export';
  if (rows.slice(0, 40).some((r) => BANK_DATE.test(r[0]?.normalize('NFKC') ?? '') && r.slice(1).some((c) => CURRENCY.test(c)))) return 'bank';
  return 'generic';
}

const GUESS: [keyof Mapping, RegExp][] = [
  ['d', /日付|取引日|利用日|年月日|date/], ['credit', /入金|お預り|預入|預け入れ|credit/], ['amt', /出金|お支払|支払金額|お引出|引出|利用金額|金額|amount|debit/],
  ['desc', /摘要|内容|メモ|説明|利用店|店名|明細|description|memo/], ['cat', /カテゴリ|分類|category/], ['payer', /支払った人|支払者|payer|paid by/],
  ['ps', /分担|share/], ['id', /^id$/]
];

/** A generic table's mapping guessed from its first row's names (a column taken once, the first field's); none
 *  named: date, memo, amount in the first three columns. */
export function guessMapping(rows: readonly string[][]): { map: Mapping; header: boolean } {
  const h = head(rows[0] ?? []);
  const map = { ...NO_MAP };
  const taken = new Set<number>();
  for (const [f, re] of GUESS) {
    const i = h.findIndex((c, j) => !taken.has(j) && re.test(c));
    if (i >= 0) (map[f] = i), taken.add(i);
  }
  if (map.d >= 0 || map.amt >= 0) return { map, header: true };
  return { map: { ...NO_MAP, d: 0, desc: 1, amt: 2 }, header: false };
}

/** A header's key for remembering its mapping on this device: its names only, so none for a table whose first row
 *  isn't a header (that row is money). */
export const mapKey = (rows: readonly string[][], header: boolean): string | null => (header ? head(rows[0] ?? []).join('\u001f').slice(0, 500) : null);

/** Who a cell names: A / B, or a person's name. */
function payerOf(cell: string, names: Record<PersonId, string>): PersonId | null {
  const s = cell.normalize('NFKC').trim();
  if (s === 'A' || s === names.A) return 'A';
  if (s === 'B' || s === names.B) return 'B';
  return null;
}

/** A cell's whole yen into a row (its error said, a negative one money in). */
function yenInto(r: Pick<SrcRow, 'bad'>, cell: string): { yen: number | null; neg: boolean } {
  const y = readYen(cell);
  if (y === null) return { yen: null, neg: false };
  if ('error' in y) return r.bad.push(y.error), { yen: null, neg: false };
  return { yen: y.yen, neg: y.neg };
}

const blank = (n: number): SrcRow => ({ n, d: null, rawD: '', desc: '', amt: null, credit: false, cat: null, payer: null, ps: null, k: null, del: false, id: '', bad: [] });

/** The export's share column (A's percent) as the payer's basis points. */
function exportShare(cell: string, payer: PersonId | null): number | null {
  const s = cell.normalize('NFKC').trim();
  if (!/^\d+(\.\d+)?$/.test(s) || Number(s) > 100 || !payer) return null;
  return psFromA(payer, Math.round(Number(s) * 100));
}

export interface SrcOptions {
  names: Record<PersonId, string>;
  /** A generic table's columns, and whether its first row names them. */
  map?: Mapping;
  header?: boolean;
  /** A new entry id (a row without one of its own). */
  newId: () => string;
}

/** A table's rows to stage as entries (`rows` from contract/statement.ts parseTable). */
export function srcRows(format: Exclude<ImportFormat, 'bank'>, rows: readonly string[][], o: SrcOptions): { rows: SrcRow[]; other: number } {
  const out: SrcRow[] = [];
  const other = 0;
  const own = (r: SrcRow, cell: string) => {
    const s = cell.trim();
    if (!s) return;
    if (isFinId(s)) r.id = s;
    else r.bad.push('ID has characters it can’t use');
  };
  const h = format === 'generic' ? (o.header ? head(rows[0] ?? []) : []) : isExportHead(rows[0] ?? []) ? head(rows[0]) : [];
  const col = (names: readonly string[], fallback: number) => (h.length ? Math.max(...names.map((n) => h.indexOf(n))) : fallback);
  // (a cell the export kept from running as a formula, `'=…`, read as it was)
  const at = (cells: readonly string[], i: number) => (i >= 0 ? undefuse((cells[i] ?? '').trim()) : '');
  const body = rows.slice(h.length ? 1 : 0);
  const offset = h.length ? 2 : 1;
  const C = format === 'export'
    ? { d: col(EXPORT_COL.d, 0), desc: col(EXPORT_COL.desc, 1), cat: col(EXPORT_COL.cat, 2), payer: col(EXPORT_COL.payer, 3), ps: col(EXPORT_COL.ps, 4), amt: col(EXPORT_COL.amt, 6), k: col(EXPORT_COL.k, 7),
      del: col(EXPORT_COL.del, 8), id: col(EXPORT_COL.id, 10), credit: -1 }
    : { ...(o.map ?? NO_MAP), k: -1, del: -1 };
  body.forEach((cells, i) => {
    const r = blank(i + offset);
    r.rawD = at(cells, C.d);
    r.d = readDate(r.rawD);
    if (!r.d) r.bad.push(r.rawD ? `Date unreadable (${r.rawD})` : 'Date missing');
    r.desc = at(cells, C.desc);
    const amt = yenInto(r, at(cells, C.amt));
    const credit = C.credit >= 0 ? yenInto(r, at(cells, C.credit)) : { yen: null, neg: false };
    if (amt.yen && credit.yen) r.bad.push('Amount: money in and out on one row');
    r.credit = (!!credit.yen && !amt.yen) || (amt.neg && !!amt.yen);
    r.amt = amt.yen || credit.yen || amt.yen;
    if (r.amt === null && !r.bad.some((b) => b.startsWith('Amount'))) r.bad.push('Amount missing');
    if (C.cat >= 0) r.cat = at(cells, C.cat);
    if (C.payer >= 0) {
      const p = at(cells, C.payer);
      r.payer = payerOf(p, o.names);
      if (p && !r.payer) r.bad.push(`Paid by unknown (${p})`);
    }
    if (C.ps >= 0 && at(cells, C.ps)) {
      const s = at(cells, C.ps);
      if (format === 'export') r.ps = exportShare(s, r.payer);
      else {
        const f = parseShare(s);
        r.ps = f === null ? null : Math.round(f * FIN_BP);
      }
      if (r.ps === null) r.bad.push(`Share unreadable (${s})`);
    }
    if (format === 'export') r.k = /^(精算|settlement)$/i.test(at(cells, C.k)) ? 's' : 'x';
    if (r.k === 's') r.ps = 0;
    r.del = /^(削除|deleted)$/i.test(at(cells, C.del));
    own(r, at(cells, C.id));
    if (!r.id) r.id = o.newId();
    out.push(r);
  });
  return { rows: out, other };
}
