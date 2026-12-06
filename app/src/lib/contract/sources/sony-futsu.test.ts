// ソニー銀行's 普通預金 statement read as lines (contract/sources/sony-futsu.ts), and a table's format told
// (sources/index.ts). MADE-UP rows only: no real statement, shop or person.
import { describe, expect, it } from 'vitest';
import { parseTable } from '../table.ts';
import { detectSource, SOURCES } from './index.ts';
import { sonyFutsu } from './sony-futsu.ts';

const HEAD = '"取引日","摘要","参考情報","通貨","預入額","引出額","差引残高"';
const CSV = [
  HEAD,
  '"2026年9月1日","給与 カブシキガイシャレイ","","JPY","100000.0","","100000.0"',
  '"2026年9月2日","Visaデビット　12　345678　OK STORE","","JPY","","1000.0","99000.0"',
  '"2026年9月3日","振込 ヤマダ","ﾒﾓ","JPY","5000.0","","104000.0"',
  '"2026年9月4日","ATM","","USD","","10.5","104000.0"'
].join('\r\n');
const bank = (d: string, shop: string, out: string | number, bal: string | number, note = '', inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal), note].join('\t');

describe('a Sony statement', () => {
  it('signed yen (out < 0), the balance after, the memo as printed (Visa prefix and all; the 参考情報 after a middle dot); the header counted as other', () => {
    const { lines, other } = sonyFutsu.read(parseTable(CSV));
    expect(other).toBe(1);
    expect(lines.slice(0, 3).map((l) => [l.row, l.d, l.yen, l.bal, l.memo, l.bad])).toEqual([
      [2, '2026-09-01', 100_000, 100_000, '給与 カブシキガイシャレイ', []],
      [3, '2026-09-02', -1000, 99_000, 'Visaデビット 12 345678 OK STORE', []],
      [4, '2026-09-03', 5000, 104_000, '振込 ヤマダ · メモ', []]
    ]);
    // (another currency, a fraction of a yen: said, never read as yen)
    expect(lines[3].bad.length).toBeGreaterThan(0);
  });

  it('the export\'s four-space columns: debits, a credit, the bank\'s decimals; another currency and a fraction refused', () => {
    const t = parseTable([
      '入出金明細', bank('2026年9月1日', 'Visa デビット 1234 5678 ミドリ商店', 1500, 98500), bank('2026年9月2日', 'サクラ食堂', '1400.000000', 97100, '昼'),
      bank('2026年9月3日', '給与', '', 297100, '', 200000), ['2026年9月4日', 'Example Mart', 'USD', '', '12', '100'].join('\t'), bank('2026年9月5日', 'カフェ', '480.5', 96000)
    ].join('\n'));
    const { lines, other } = sonyFutsu.read(t);
    expect(other).toBe(1);
    expect(lines.map((r) => [r.row, r.d, r.memo, r.yen, r.bad.length])).toEqual([
      [2, '2026-09-01', 'Visa デビット 1234 5678 ミドリ商店', -1500, 0], [3, '2026-09-02', 'サクラ食堂', -1400, 0], [4, '2026-09-03', '給与', 200000, 0],
      [5, '2026-09-04', 'Example Mart', -12, 1], [6, '2026-09-05', 'カフェ', null, 1]
    ]);
    expect(lines[3].bad[0]).toMatch(/Amount in USD, not yen/);
    expect(lines[4].bad[0]).toMatch(/fraction/);
  });

  it('the same rows pasted from a sheet with notes and a balance after: the same lines, never a note or a sheet\'s balance in them', () => {
    const csv = [HEAD, '"2026年9月1日","Visa デビット 1234 ミドリ商店","ﾐﾄﾞﾘ","JPY","","1,500","98,500"', '"2026年9月2日","利息","","JPY","12","","98,512"'].join('\r\n');
    const a = sonyFutsu.read(parseTable(csv));
    expect(a.lines.map((r) => [r.d, r.memo, r.yen, r.bal, r.bad.length])).toEqual([['2026-09-01', 'Visa デビット 1234 ミドリ商店 · ミドリ', -1500, 98500, 0], ['2026-09-02', '利息', 12, 98512, 0]]);
    const sheet = [`${HEAD},"Notes","Balance"`, '"2026年9月1日","Visa デビット 1234 ミドリ商店","ﾐﾄﾞﾘ","JPY","","1,500","98,500","groceries","-300"', '"2026年9月2日","利息","","JPY","12","","98,512","","-300"'].join('\n');
    expect(sonyFutsu.read(parseTable(sheet)).lines).toEqual(a.lines);
  });

  it('money in and out on one row, or neither: refused', () => {
    const { lines } = sonyFutsu.read([['2026年9月1日', 'x', 'JPY', '5', '5', '10'], ['2026年9月2日', 'y', 'JPY', '', '', '10'], ['2026年9月3日', 'z', '', '']]);
    expect(lines.map((l) => [l.yen, l.bad])).toEqual([[-5, ['Amount: money in and out on one row']], [null, ['Amount missing']], [null, ['No currency column']]]);
  });

  it('its traits; told from its rows, other tables none', () => {
    expect([sonyFutsu.order, sonyFutsu.balance, sonyFutsu.wholeDays]).toEqual(['asc', true, true]);
    expect(SOURCES['sony-futsu']).toBe(sonyFutsu);
    expect(detectSource(parseTable(CSV))).toBe(sonyFutsu);
    expect(detectSource(parseTable('取引日,摘要,お支払金額,お預り金額,残高\n2026/09/01,ミドリ商店,1500,,98500'))).toBeNull();
    expect(detectSource(parseTable('日付,メモ,金額\n2026-09-01,パン,300'))).toBeNull();
  });
});
