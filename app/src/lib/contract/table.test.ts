// A file or a pasted block read as cells (contract/table.ts): bytes to text, the table's rows (a statement's and a
// grid paste's options), the one date reader and the one yen reader. Made-up rows only.
import { describe, expect, it } from 'vitest';
import { decodeBytes, delimOf, parseTable, readDate, readYen } from './table.ts';

describe('bytes', () => {
  it('UTF-8 (the BOM dropped), else Shift_JIS, else refused', () => {
    expect(decodeBytes(new TextEncoder().encode('﻿日付,メモ'))).toEqual({ text: '日付,メモ', enc: 'utf-8' });
    // 日付,ミドリ商店 in Shift_JIS
    const sjis = Uint8Array.from([0x93, 0xfa, 0x95, 0x74, 0x2c, 0x83, 0x7e, 0x83, 0x68, 0x83, 0x8a, 0x8f, 0xa4, 0x93, 0x58]);
    expect(decodeBytes(sjis)).toEqual({ text: '日付,ミドリ商店', enc: 'shift_jis' });
    expect(decodeBytes(Uint8Array.from([0xff, 0xff, 0xfd, 0x80]))).toHaveProperty('error');
  });
});

describe('a table', () => {
  it('CSV: quotes, doubled quotes, line breaks inside, CRLF; blank rows dropped, cells trimmed', () => {
    expect(parseTable('a,"b, c","say ""hi""",\r\n\r\n"two\nlines",x,,\n')).toEqual([['a', 'b, c', 'say "hi"', ''], ['two\nlines', 'x', '', '']]);
    expect(parseTable('﻿日付,金額\n 2026-11-01 , "1,200" ')).toEqual([['日付', '金額'], ['2026-11-01', '1,200']]);
  });

  it('TSV, and the bank export\'s four-space columns (eight: an empty cell between)', () => {
    expect(delimOf('a\tb\nc\td')).toBe('\t');
    expect(parseTable('a\t"b\tc"\t\nd\te\tf')).toEqual([['a', 'b\tc', ''], ['d', 'e', 'f']]);
    expect(delimOf('2026年9月1日    ミドリ商店    JPY        1500    98500')).toBe('spaces');
    expect(parseTable('2026年9月1日    ミドリ商店    JPY        1500    98500')).toEqual([['2026年9月1日', 'ミドリ商店', 'JPY', '', '1500', '98500']]);
  });

  it('a grid\'s paste: cells as typed, a blank row kept but at the end, rows padded', () => {
    const grid = { trim: false, blank: 'keep', pad: true } as const;
    expect(parseTable('a\tb\r\n"x\ty"\t"he said ""hi"""\r\n"two\nlines"\t3\r\n', grid)).toEqual([['a', 'b'], ['x\ty', 'he said "hi"'], ['two\nlines', '3']]);
    expect([parseTable('1', grid), parseTable('', grid)]).toEqual([[['1']], []]);
    expect(parseTable('a\tb\nc\n\n', grid)).toEqual([['a', 'b'], ['c', '']]);
    expect(parseTable('a\tb\n\nc\td', grid)).toEqual([['a', 'b'], ['', ''], ['c', 'd']]);
    expect(parseTable(' a \t b', grid)).toEqual([[' a ', ' b']]);
    expect(parseTable('﻿日付,金額\n2026-11-01,"1,200"\n２０２６－１１－０２,"￥１，２００"', grid)).toEqual([['日付', '金額'], ['2026-11-01', '1,200'], ['２０２６－１１－０２', '￥１，２００']]);
  });
});

describe('a date and an amount', () => {
  it('a date however a statement or a sheet writes it, on the calendar', () => {
    for (const s of ['2026-09-01', '2026/9/1', '2026.9.1', '2026年9月1日', '２０２６年９月１日', '20260901', '2026/09/01 12:30', '2026 / 9 / 1']) expect(readDate(s), s).toBe('2026-09-01');
    for (const s of ['2026年9月31日', '2026-02-29', '9/1', '11/3', 'soon', '']) expect(readDate(s), s).toBeNull();
  });

  it('whole yen: full-width, signs, grouping, the bank\'s zeros; a fraction, bad grouping, another currency refused', () => {
    expect(readYen('1,200')).toEqual({ yen: 1200, neg: false });
    expect(readYen('￥１，２００')).toEqual({ yen: 1200, neg: false });
    expect(readYen('1200円')).toEqual({ yen: 1200, neg: false });
    expect(readYen('1480.000000')).toEqual({ yen: 1480, neg: false });
    expect(readYen('JPY 1,200')).toEqual({ yen: 1200, neg: false });
    for (const s of ['-500', '−500', '△500', '▲500', '(500)', '¥-500']) expect(readYen(s), s).toEqual({ yen: 500, neg: true });
    expect(readYen('')).toBeNull();
    expect(readYen('12.50')).toMatchObject({ error: expect.stringMatching(/fraction/) });
    expect(readYen('1,20')).toMatchObject({ error: expect.stringMatching(/unreadable/) });
    for (const c of ['$1,200', '€30', '£5', 'US$12', '₩5000', '1200 EUR']) expect(readYen(c), c).toEqual({ error: `Amount in another currency (${c})` });
  });
});
