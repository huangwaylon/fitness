import { describe, expect, it } from 'vitest';
import { finEntryOf, type FinEntry } from '#lib/contract/finance.ts';
import { toTsv } from './exportRows.ts';
import { cellText, cellWrite, clampPos, GRID_COLS, gridCols, inRange, isMulti, moveBy, parseBlock, rangeOf, rangeText, readDate, toBlock, tsvCell, withoutTitles, writable, type GridCol } from './grid.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const cfg = { split: { A: 8000, B: 5000 } };
const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 6000, desc: 'カフェ', cat: 'Dining', ...over });
/** `text` written into a cell of e('a') (`over` on it). */
const w = (col: GridCol, text: string, over: Partial<FinEntry> = {}) => cellWrite(e('a', over), col, text, names, cfg);
const bad = (error: string) => ({ error });
const SPLIT = 'Split: the payer’s share, 0 to 100';

describe('ranges and moves', () => {
  it('a range is the rectangle between anchor and cursor, either way round', () => {
    const g = rangeOf({ r: 5, c: 3 }, { r: 2, c: 1 });
    expect(g).toEqual({ r0: 2, c0: 1, r1: 5, c1: 3 });
    expect(inRange(g, 2, 1) && inRange(g, 5, 3) && inRange(g, 3, 2)).toBe(true);
    expect(inRange(g, 6, 2) || inRange(g, 3, 0)).toBe(false);
    expect(isMulti(rangeOf({ r: 1, c: 1 }, { r: 1, c: 1 }))).toBe(false);
    expect(isMulti(rangeOf({ r: 1, c: 1 }, { r: 1, c: 2 }))).toBe(true);
  });
  it('the arrows, Home / End, pages and ⌘ to the ends, kept inside', () => {
    const p = { r: 10, c: 4 };
    expect(moveBy('ArrowDown', false, p, 50, 9, 20)).toEqual({ r: 11, c: 4 });
    expect(moveBy('ArrowDown', true, p, 50, 9, 20)).toEqual({ r: 49, c: 4 });
    expect(moveBy('ArrowUp', true, p, 50, 9, 20)).toEqual({ r: 0, c: 4 });
    expect(moveBy('ArrowRight', true, p, 50, 9, 20)).toEqual({ r: 10, c: 8 });
    expect(moveBy('ArrowLeft', false, { r: 0, c: 0 }, 50, 9, 20)).toEqual({ r: 0, c: 0 });
    expect(moveBy('Home', false, p, 50, 9, 20)).toEqual({ r: 10, c: 0 });
    expect(moveBy('End', false, p, 50, 9, 20)).toEqual({ r: 10, c: 8 });
    expect(moveBy('End', true, p, 50, 9, 20)).toEqual({ r: 49, c: 4 });
    expect(moveBy('PageDown', false, p, 50, 9, 20)).toEqual({ r: 30, c: 4 });
    expect(moveBy('PageUp', false, p, 50, 9, 20)).toEqual({ r: 0, c: 4 });
    expect(moveBy('a', false, p, 50, 9, 20)).toBeNull();
    expect(clampPos({ r: -3, c: 99 }, 5, 9)).toEqual({ r: 0, c: 8 });
  });
  it('read-only cells: 状態, 残高 and a settlement’s share', () => {
    expect(gridCols(true).filter((c) => writable(e('a'), c))).toEqual(['d', 'desc', 'cat', 'payer', 'ps', 'amt']);
    expect(writable(e('a'), 'k')).toBe(true);
    // (状態 a column only while deleted rows are shown; the kind never one)
    expect([GRID_COLS, gridCols(true)]).toEqual([['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'bal'], ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'del', 'bal']]);
    expect(writable(e('s', { k: 's', ps: 0 }), 'ps')).toBe(false);
  });
});

describe('a cell as text and back', () => {
  it('copies what reads back: YYYY-MM-DD, the name, the payer’s share as %, a plain integer, 支出 / 精算', () => {
    const x = e('a', { payer: 'B', ps: 7000, amt: 12345 });
    expect(gridCols(true).map((c) => cellText(x, c, names, -1200))).toEqual(['2026-11-01', 'カフェ', 'Dining', 'うめ', '70%', '12345', '', '-1200']);
    expect(cellText(x, 'k', names)).toBe('Expense');
    for (const c of ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'k'] as const) expect(cellWrite(x, c, cellText(x, c, names), names, cfg), c).toEqual(x);
    expect(cellText(e('s', { k: 's', ps: 0, del: 5 }), 'ps', names)).toBe('');
    expect(cellText(e('s', { k: 's', ps: 0, del: 5 }), 'del', names)).toBe('Deleted');
  });
  it('reads what a Japanese keyboard, Sheets or Excel writes', () => {
    expect(w('amt', '￥１，２００')).toMatchObject({ amt: 1200 });
    expect(w('amt', '¥12,000')).toMatchObject({ amt: 12000 });
    expect(w('amt', '１２００')).toMatchObject({ amt: 1200 });
    expect(w('amt', 'abc')).toEqual(bad('Amount: ¥1 to ¥100,000,000'));
    expect(w('ps', '６０％')).toMatchObject({ ps: 6000 });
    expect(w('ps', '３０')).toMatchObject({ ps: 3000 });
    expect(w('ps', '60 : 40', { payer: 'B' })).toMatchObject({ ps: 6000 }); // (the payer's part first: payer : other)
    expect(w('ps', '101')).toEqual(bad(SPLIT));
    // (a share to the basis point: the old app's thirds, copied as 33.33% and read back as they were)
    expect(cellText(e('t', { ps: 3333 }), 'ps', names)).toBe('33.33%');
    expect(w('ps', '33.33%')).toMatchObject({ ps: 3333 });
    expect(w('ps', '33.33 : 66.67')).toMatchObject({ ps: 3333 });
    expect(w('ps', '33.33', { payer: 'B' })).toMatchObject({ ps: 3333 });
    expect(w('ps', '33.333')).toEqual(bad(SPLIT));
    expect(w('ps', '100.01')).toEqual(bad(SPLIT));
    expect(w('d', '2026/1/3')).toMatchObject({ d: '2026-01-03' });
    expect(readDate('２０２６年１１月３日')).toBe('2026-11-03');
    expect(readDate('11/3')).toBeNull();
    expect(w('payer', 'b')).toMatchObject({ payer: 'B' });
    expect(w('payer', 'たろう')).toEqual(bad('Paid by: ウェイ or うめ'));
    expect(w('k', '?')).toEqual(bad('Type: Expense or Settlement'));
    expect(w('cat', '未分類')).toMatchObject({ cat: '' });
    expect(w('cat', 'Uncategorized')).toMatchObject({ cat: '' });
    expect(w('desc', "'＝1+1")).toMatchObject({ desc: '＝1+1' });
    expect(w('desc', 'a\nb')).toMatchObject({ desc: 'a b' });
    expect(w('desc', '  夕飯  ')).toMatchObject({ desc: '夕飯' });
    expect(w('bal', '123')).toEqual({ skip: true });
  });
  it('refuses what the record would: a date off the calendar, an amount outside 1…1億 yen, a share outside 0–100', () => {
    expect(w('d', '2026-02-30')).toHaveProperty('error');
    expect(w('d', '2028-02-29')).toMatchObject({ d: '2028-02-29' });
    expect(w('amt', '100,000,001')).toHaveProperty('error');
    expect(w('amt', '0')).toHaveProperty('error');
    expect(w('amt', '¥100,000,000')).toMatchObject({ amt: 100_000_000 });
    expect(w('ps', '0', { payer: 'B' })).toMatchObject({ ps: 0 });
    expect(w('ps', '100')).toMatchObject({ ps: 10_000 });
    for (const [col, v] of [['d', '2026-13-01'], ['d', ''], ['amt', ''], ['amt', '-500'], ['amt', '1e3'], ['ps', '-1'], ['ps', '50.555'], ['ps', ''], ['ps', '100.5']] as const)
      expect(w(col, v), `${col} ${v}`).toHaveProperty('error');
  });
  it('every accepted write is an entry the record reads', () => {
    for (const [col, v] of [['d', '2026-12-31'], ['desc', ' 夕飯 '], ['cat', 'Rent'], ['payer', 'B'], ['amt', '1.234,5'], ['ps', '33'], ['k', 's']] as const)
      expect(finEntryOf(w(col, v) as unknown as Record<string, unknown>), `${col} ${v}`).not.toBeNull();
  });
  it('a share into a settlement changes nothing; a payer switched keeps the share; a kind switch sets the share', () => {
    const s = e('s', { k: 's', ps: 0 });
    expect(cellWrite(s, 'ps', '40', names, cfg)).toBe(s);
    expect(w('payer', 'うめ', { ps: 7000 })).toMatchObject({ payer: 'B', ps: 7000 });
    expect(w('k', '精算')).toMatchObject({ k: 's', ps: 0 });
    expect(w('k', 'Settlement')).toMatchObject({ k: 's', ps: 0 });
    expect(w('k', 'x', { payer: 'B', k: 's', ps: 0 })).toMatchObject({ k: 'x', ps: 5000 });
    expect(w('k', '支出', { k: 's', ps: 0 })).toMatchObject({ k: 'x', ps: 8000 });
    expect(w('k', '支出')).toEqual(e('a'));
    expect(w('k', 'expense', { k: 's', ps: 0 })).toMatchObject({ k: 'x', ps: 8000 });
  });
});

describe('TSV / CSV', () => {
  it('reads Sheets’ TSV: quoted cells with tabs, line breaks and quotes; CRLF; the last line break', () => {
    expect(parseBlock('a\tb\r\n"x\ty"\t"he said ""hi"""\r\n"two\nlines"\t3\r\n')).toEqual([['a', 'b'], ['x\ty', 'he said "hi"'], ['two\nlines', '3']]);
    expect(parseBlock('1')).toEqual([['1']]);
    expect(parseBlock('')).toEqual([]);
    expect(parseBlock('a\tb\nc\n\n')).toEqual([['a', 'b'], ['c', '']]);
  });
  it('reads CSV when there’s no tab (a BOM, quoted commas, full-width kept for the readers)', () => {
    expect(parseBlock('﻿日付,金額\n2026-11-01,"1,200"\n２０２６－１１－０２,"￥１，２００"')).toEqual([['日付', '金額'], ['2026-11-01', '1,200'], ['２０２６－１１－０２', '￥１，２００']]);
  });
  it('writes what it reads back, and what Sheets reads (a formula-like text kept as text)', () => {
    const cells = [['2026-11-01', 'tab\there', 'quote "q"'], ['line\nbreak', '=SUM(A1)', '-1200'], ['', '＠x', '全角１２']];
    const text = toBlock(cells);
    expect(tsvCell('-1200')).toBe('-1200');
    expect(tsvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    const back = parseBlock(text);
    expect(back[0]).toEqual(cells[0]);
    expect(back[1][0]).toBe('line\nbreak');
    expect(w('desc', back[1][1])).toMatchObject({ desc: '=SUM(A1)' });
    expect(w('desc', back[2][1])).toMatchObject({ desc: '＠x' });
    expect(back[2][2]).toBe('全角１２');
  });
  it('reads the export’s TSV copy (exportRows toTsv) as cells', () => {
    expect(parseBlock(toTsv([['日付', 'メモ'], ['2026-11-01', 'a b'], [1200, '=x']]))).toEqual([['日付', 'メモ'], ['2026-11-01', 'a b'], ['1200', "'=x"]]);
  });
  it('a range’s cells, the new-row line left out', () => {
    const rows = [e('a'), e('b', { amt: 50 })];
    expect(rangeText({ r0: 0, c0: 4, r1: 2, c1: 5 }, rows, names, new Map())).toEqual([['60%', '1000'], ['60%', '50']]);
  });
});

describe('a title row', () => {
  it('is dropped (the export’s, a sheet’s), a data row kept', () => {
    expect(withoutTitles([['日付', 'メモ', '金額'], ['2026-11-01', 'x', '1']])).toEqual([['2026-11-01', 'x', '1']]);
    expect(withoutTitles([['Date', 'Memo', 'Amount'], ['2026-11-01', 'x', '1']])).toEqual([['2026-11-01', 'x', '1']]);
    expect(withoutTitles([['メモ'], ['x']])).toEqual([['メモ'], ['x']]);
    expect(withoutTitles([])).toEqual([]);
  });
});
