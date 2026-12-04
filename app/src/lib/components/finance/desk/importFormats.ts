// The desk's 取り込み, its second step: a table's rows as rows to stage, by format (`export`: お金's own; `bank`: the
// bank's, JPY only; `generic`: columns mapped by hand, kept per header on this device). A row's id is the file's, else
// a UUID v5 of `date|description|debit|balance|n` (the bank script's own ids, so a statement imported again is 重複). Pure.
import { FIN_BP } from '#lib/contract/finance.ts';
import { isFinId } from '#lib/contract/finSlot.ts';
import { parseShare } from '#lib/finance/money.ts';
import type { PersonId } from '#lib/types.ts';
import { readDate, readYen } from './importParse.ts';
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
  /** The entry's memo (a bank row: its description, and its note when that adds something). */
  desc: string;
  /** The text rules match (a bank row: the description and the note). */
  text: string;
  /** Whole yen (a bank row: what went out or came in), null unreadable or none. */
  amt: number | null;
  /** Money in (a bank credit, a negative amount): never an expense. */
  credit: boolean;
  /** The file's own (null: it says none, rules or the default decide). */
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
export interface Mapping { d: number; amt: number; credit: number; desc: number; cat: number; payer: number; ps: number; id: number; bal: number }
export const MAP_FIELDS: readonly (keyof Mapping)[] = ['d', 'amt', 'credit', 'desc', 'cat', 'payer', 'ps', 'id', 'bal'];
export const MAP_NAME: Record<keyof Mapping, string> = { d: 'Date', amt: 'Amount (out)', credit: 'Money in', desc: 'Memo', cat: 'Category', payer: 'Paid by', ps: 'Share (the payer’s)', id: 'ID', bal: 'Balance' };
const NO_MAP: Mapping = { d: -1, amt: -1, credit: -1, desc: -1, cat: -1, payer: -1, ps: -1, id: -1, bal: -1 };

const head = (cells: readonly string[]): string[] => cells.map((c) => c.normalize('NFKC').trim().toLowerCase());
/** The export's header, as it is now (English) and as an older one wrote it (Japanese), lower-cased. */
const EXPORT_HEADS = [['date', 'memo', 'amount', 'id'], ['日付', 'メモ', '金額', 'id']];
/** The export's columns by name, English then Japanese (exportRows.ts HEAD, and its older Japanese). */
const EXPORT_COL = { d: ['date', '日付'], desc: ['memo', 'メモ'], cat: ['category', 'カテゴリー'], payer: ['paid by', '支払った人'], ps: ['share a (%)', '分担a(%)'],
  amt: ['amount', '金額'], k: ['type', '種別'], del: ['status', '状態'], id: ['id'] } as const;
const CURRENCY = /^[A-Z]{3}$/;
const BANK_DATE = /^\d{4}年\d{1,2}月\d{1,2}日$/;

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
  ['ps', /分担|share/], ['id', /^id$/], ['bal', /残高|balance/]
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

/** The old bank script's id namespace (any fixed UUID: the same one makes the same ids). */
const ID_NAMESPACE = '6f9d1a2e-4b3c-5d6e-8f70-112233445566';

/** SHA-1 of bytes (the UUID v5's hash; synchronous, so staging stays pure). */
function sha1(msg: Uint8Array): Uint8Array {
  const len = msg.length, words = new Uint32Array((((len + 8) >> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= msg[i] << (24 - (i % 4) * 8);
  words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
  words[words.length - 1] = len * 8;
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let o = 0; o < words.length; o += 16) {
    for (let t = 0; t < 80; t++) w[t] = t < 16 ? words[o + t] : ((x) => (x << 1) | (x >>> 31))(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16]);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const tmp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = tmp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  [h0, h1, h2, h3, h4].forEach((h, i) => out.set([h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255], i * 4));
  return out;
}

/** A UUID v5 (RFC 4122: SHA-1 of the namespace's bytes and the name's UTF-8), as Python's uuid.uuid5 makes it. */
export function uuid5(name: string, ns = ID_NAMESPACE): string {
  const nsBytes = Uint8Array.from(ns.replace(/-/g, '').match(/../g)!.map((x) => parseInt(x, 16)));
  const nameBytes = new TextEncoder().encode(name);
  const msg = new Uint8Array(16 + nameBytes.length);
  msg.set(nsBytes);
  msg.set(nameBytes, 16);
  const h = sha1(msg).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Deterministic ids for rows without one: `date|description|amount|balance` (Python's None for no balance) and the
 *  repeat's count, the old script's seed. */
function idMaker(): (d: string, desc: string, amt: number | null, bal: number | null) => string {
  const seen = new Map<string, number>();
  return (d, desc, amt, bal) => {
    const seed = `${d}|${desc}|${amt ?? ''}|${bal ?? 'None'}`;
    const n = (seen.get(seed) ?? 0) + 1;
    seen.set(seed, n);
    return uuid5(`${seed}|${n}`);
  };
}

/** A cell's whole yen into a row (its error said, a negative one money in). */
function yenInto(r: Pick<SrcRow, 'bad'>, cell: string): { yen: number | null; neg: boolean } {
  const y = readYen(cell);
  if (y === null) return { yen: null, neg: false };
  if ('error' in y) return r.bad.push(y.error), { yen: null, neg: false };
  return { yen: y.yen, neg: y.neg };
}

const blank = (n: number): SrcRow => ({ n, d: null, rawD: '', desc: '', text: '', amt: null, credit: false, cat: null, payer: null, ps: null, k: null, del: false, id: '', bad: [] });

const VISA_PREFIX = /^Visa\s*デビット\s*\d+\s*\d*\s*/;

/** A bank export's line (the old script's parse_line): null when it isn't a transaction (no 年月日 date first). */
function bankRow(cells: readonly string[], n: number, ids: ReturnType<typeof idMaker>): SrcRow | null {
  const first = cells[0]?.normalize('NFKC').trim() ?? '';
  if (!BANK_DATE.test(first)) return null;
  const r = blank(n);
  r.rawD = first;
  r.d = readDate(first);
  if (!r.d) r.bad.push(`Date unreadable (${first})`);
  // the currency: a three-letter code followed by money cells (a shop named ATM is no currency), else the first code
  const money = (c: string | undefined) => /^[\d,.()\s¥円+\-−△▲]*$/u.test((c ?? '').normalize('NFKC'));
  let at = cells.findIndex((c, i) => i > 0 && CURRENCY.test(c) && [1, 2, 3].every((k) => money(cells[i + k])));
  if (at < 0) at = cells.findIndex((c, i) => i > 0 && CURRENCY.test(c));
  if (at < 0) {
    r.bad.push('No currency column');
    at = cells.length;
  }
  const description = cells.slice(1, at).filter(Boolean).join(' ').normalize('NFKC').replace(VISA_PREFIX, '').trim();
  // (after the balance: a note; a column of money there, a sheet's own running balance, never joins the memo)
  const note = cells.slice(at + 4).filter((c) => c.trim() && !money(c)).join(' ').trim();
  r.desc = note && !description.includes(note) ? `${description} · ${note}` : description;
  r.text = `${description} ${note}`;
  const cur = cells[at] ?? '';
  if (cur && cur !== 'JPY') r.bad.push(`Amount in ${cur}, not yen (only yen statements import)`);
  const credit = yenInto(r, cells[at + 1] ?? ''), debit = yenInto(r, cells[at + 2] ?? ''), bal = yenInto(r, cells[at + 3] ?? '');
  if (credit.yen && debit.yen) r.bad.push('Amount: money in and out on one row');
  else if (!credit.yen && !debit.yen && !r.bad.length) r.bad.push('Amount missing');
  r.credit = !!credit.yen && !debit.yen;
  r.amt = r.credit ? credit.yen : debit.yen;
  // (the old script's seed: its description, the debit as a Python int, the balance or None)
  r.id = ids(r.d ?? first, description, r.credit ? null : debit.yen ?? 0, bal.yen);
  return r;
}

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
}

/** A table's rows to stage, in the format given: `rows` from importParse parseTable; a bank's non-transaction lines
 *  (its headings, totals) left out and counted. */
export function srcRows(format: ImportFormat, rows: readonly string[][], o: SrcOptions): { rows: SrcRow[]; other: number } {
  const ids = idMaker();
  const out: SrcRow[] = [];
  let other = 0;
  const own = (r: SrcRow, cell: string) => {
    const s = cell.trim();
    if (!s) return;
    if (isFinId(s)) r.id = s;
    else r.bad.push('ID has characters it can’t use');
  };
  if (format === 'bank') {
    rows.forEach((cells, i) => {
      const r = bankRow(cells, i + 1, ids);
      if (r) out.push(r);
      else other++;
    });
    return { rows: out, other };
  }
  const h = format === 'generic' ? (o.header ? head(rows[0] ?? []) : []) : isExportHead(rows[0] ?? []) ? head(rows[0]) : [];
  const col = (names: readonly string[], fallback: number) => (h.length ? Math.max(...names.map((n) => h.indexOf(n))) : fallback);
  // (a cell the export kept from running as a formula, `'=…`, read as it was)
  const at = (cells: readonly string[], i: number) => (i >= 0 ? undefuse((cells[i] ?? '').trim()) : '');
  const body = rows.slice(h.length ? 1 : 0);
  const offset = h.length ? 2 : 1;
  const C = format === 'export'
    ? { d: col(EXPORT_COL.d, 0), desc: col(EXPORT_COL.desc, 1), cat: col(EXPORT_COL.cat, 2), payer: col(EXPORT_COL.payer, 3), ps: col(EXPORT_COL.ps, 4), amt: col(EXPORT_COL.amt, 6), k: col(EXPORT_COL.k, 7),
      del: col(EXPORT_COL.del, 8), id: col(EXPORT_COL.id, 10), credit: -1, bal: -1 }
    : { ...(o.map ?? NO_MAP), k: -1, del: -1 };
  body.forEach((cells, i) => {
    const r = blank(i + offset);
    r.rawD = at(cells, C.d);
    r.d = readDate(r.rawD);
    if (!r.d) r.bad.push(r.rawD ? `Date unreadable (${r.rawD})` : 'Date missing');
    r.desc = at(cells, C.desc);
    r.text = r.desc;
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
    if (!r.id) {
      const bal = C.bal >= 0 ? readYen(at(cells, C.bal)) : null;
      r.id = ids(r.d ?? r.rawD, r.desc, r.amt, bal && !('error' in bal) ? bal.yen : null);
    }
    out.push(r);
  });
  return { rows: out, other };
}
