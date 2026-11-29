import { describe, expect, it } from 'vitest';
import type { FinEntry } from '#lib/contract/finance.ts';
import { toTsv } from './exportRows.ts';
import { cellText, clampPos, GRID_COLS, inRange, isMulti, moveBy, parseBlock, rangeOf, rangeText, readCell, readDate, toBlock, tsvCell, withoutTitles, writable } from './grid.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 6000, desc: 'カフェ', cat: 'Dining', ...over });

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
    expect(GRID_COLS.filter((c) => writable(e('a'), c))).toEqual(['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'k']);
    expect(writable(e('s', { k: 's', ps: 0 }), 'ps')).toBe(false);
  });
});

describe('a cell as text and back', () => {
  it('copies what reads back: YYYY-MM-DD, the name, A’s share as %, a plain integer, 支出 / 精算', () => {
    const x = e('a', { payer: 'B', ps: 7000, amt: 12345 });
    expect(GRID_COLS.map((c) => cellText(x, c, names, -1200))).toEqual(['2026-11-01', 'カフェ', 'Dining', 'うめ', '30%', '12345', '支出', '', '-1200']);
    for (const c of GRID_COLS.slice(0, 7)) {
      const r = readCell(c, cellText(x, c, names), names);
      expect('value' in r).toBe(true);
    }
    expect(readCell('payer', 'うめ', names)).toEqual({ value: 'B' });
    expect(readCell('ps', '30%', names)).toEqual({ value: '30' });
    expect(cellText(e('s', { k: 's', ps: 0, del: 5 }), 'ps', names)).toBe('');
    expect(cellText(e('s', { k: 's', ps: 0, del: 5 }), 'del', names)).toBe('削除');
  });
  it('reads what a Japanese keyboard, Sheets or Excel writes', () => {
    expect(readCell('amt', '￥１，２００', names)).toEqual({ value: '1200' });
    expect(readCell('amt', '¥12,000', names)).toEqual({ value: '12000' });
    expect(readCell('amt', 'abc', names)).toEqual({ error: '金額は1円〜1億円で' });
    expect(readCell('ps', '６０％', names)).toEqual({ value: '60' });
    expect(readCell('ps', '60 : 40', names)).toEqual({ value: '60' });
    expect(readCell('ps', '101', names)).toEqual({ error: '分担は0〜100で' });
    // (a share to the basis point: the old app's thirds, copied as 33.33% and read back as they were)
    expect(cellText(e('t', { ps: 3333 }), 'ps', names)).toBe('33.33%');
    expect(readCell('ps', '33.33%', names)).toEqual({ value: '33.33' });
    expect(readCell('ps', '33.33 : 66.67', names)).toEqual({ value: '33.33' });
    expect(readCell('ps', '33.333', names)).toEqual({ error: '分担は0〜100で' });
    expect(readCell('ps', '100.01', names)).toEqual({ error: '分担は0〜100で' });
    expect(readCell('d', '2026/1/3', names)).toEqual({ value: '2026-01-03' });
    expect(readDate('２０２６年１１月３日')).toBe('2026-11-03');
    expect(readDate('11/3')).toBeNull();
    expect(readCell('payer', 'b', names)).toEqual({ value: 'B' });
    expect(readCell('payer', 'たろう', names)).toEqual({ error: '支払った人はウェイかうめで' });
    expect(readCell('k', '精算', names)).toEqual({ value: 's' });
    expect(readCell('k', '?', names)).toEqual({ error: '種別は支出か精算で' });
    expect(readCell('cat', '未分類', names)).toEqual({ value: '' });
    expect(readCell('desc', "'＝1+1", names)).toEqual({ value: '＝1+1' });
    expect(readCell('desc', 'a\nb', names)).toEqual({ value: 'a b' });
    expect(readCell('bal', '123', names)).toEqual({ skip: true });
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
    expect(readCell('desc', back[1][1], names)).toEqual({ value: '=SUM(A1)' });
    expect(readCell('desc', back[2][1], names)).toEqual({ value: '＠x' });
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
    expect(withoutTitles([['メモ'], ['x']])).toEqual([['メモ'], ['x']]);
    expect(withoutTitles([])).toEqual([]);
  });
});
