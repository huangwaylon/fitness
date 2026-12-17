// THE statement reader (contract/statement.ts) and THE balance chain (contract/chain.ts): a file decoded, told, read
// oldest first, its readable lines keyed (an unreadable one takes no n: the n-shift bug); the chain onto the stored
// line just before (no day cap) and into the one after. Made-up rows only.
import { describe, expect, it } from 'vitest';
import { chainOf } from './chain.ts';
import { keyStatement, readStatement, type Statement } from './statement.ts';
import type { SourceLine } from './sources/index.ts';

const HEAD = '"取引日","摘要","参考情報","通貨","預入額","引出額","差引残高"';
const row = (d: string, memo: string, inn: string, out: string, bal: string) => `"${d}","${memo}","","JPY","${inn}","${out}","${bal}"`;
const L = (row: number, d: string | null, yen: number | null, bad: string[] = []): SourceLine => ({ row, d, yen, bal: null, memo: 'SHOP', bad });

describe('keyStatement', () => {
  it('n counts the readable lines of the same date and yen before each (0-based): a re-export keys alike', () => {
    const lines = [L(1, '2026-11-03', -700), L(2, '2026-11-03', -500), L(3, '2026-11-03', -700), L(4, '2026-11-04', -700)];
    const keys = keyStatement({ order: 'asc' }, 'A', 'sony', lines).map((l) => l.key);
    expect(keys).toEqual(['A:sony:2026-11-03:-700:0', 'A:sony:2026-11-03:-500:0', 'A:sony:2026-11-03:-700:1', 'A:sony:2026-11-04:-700:0']);
    // (an overlapping export starting on a whole day keys the shared days alike)
    expect(keyStatement({ order: 'asc' }, 'A', 'sony', lines.slice(3)).map((l) => l.key)).toEqual(keys.slice(3));
  });

  it('an unreadable line has no key and shifts no n (the old relay keyed it: the n-shift bug); newest-first files turned round', () => {
    const lines = [L(1, '2026-11-03', -700, ['Amount unreadable']), L(2, '2026-11-03', -700), L(3, null, null)];
    expect(keyStatement({ order: 'asc' }, 'B', 'sony', lines).map((l) => l.key)).toEqual([null, 'B:sony:2026-11-03:-700:0', null]);
    expect(keyStatement({ order: 'desc' }, 'B', 'sony', lines).map((l) => [l.row, l.key])).toEqual([[3, null], [2, 'B:sony:2026-11-03:-700:0'], [1, null]]);
  });
});

describe('readStatement', () => {
  const csv = [HEAD, row('2026年9月1日', '給与 カブシキガイシャレイ', '100000.0', '', '100000.0'), row('2026年9月2日', 'OK STORE', '', '1000.0', '99000.0')].join('\r\n');
  it('a text or its bytes (UTF-8, Shift_JIS): the format, the account, the lines keyed; why not in words', () => {
    const st = readStatement(csv, 'A') as Statement;
    expect([st.src.fmt, st.acct, st.enc, st.other, st.lines.map((l) => l.key)]).toEqual(['sony-futsu', 'sony', 'text', 1, ['A:sony:2026-09-01:100000:0', 'A:sony:2026-09-02:-1000:0']]);
    expect((readStatement(new TextEncoder().encode(csv), 'B', 'sony') as Statement).enc).toBe('utf-8');
    expect(readStatement('', 'A')).toEqual({ error: 'No rows found' });
    expect(readStatement('a,b\n1,2', 'A')).toHaveProperty('error', expect.stringMatching(/^Can’t read this file: not a statement this app reads \(Sony Bank/));
  });
});

describe('chainOf', () => {
  const l = (d: string, yen: number, bal: number | null, row?: number) => ({ d, yen, bal, row });
  const o = { balance: true, wholeDays: false };
  it('each balance the one before plus its yen; a break named by its line', () => {
    const lines = [l('2026-11-01', 100_000, 100_000), l('2026-11-02', -700, 99_300), l('2026-11-02', -300, 99_000, 4)];
    expect(chainOf(lines, [], o)).toEqual({ chain: 'ok', at: -1, why: '' });
    expect(chainOf([...lines, l('2026-11-03', -1000, 97_000, 5)], [], o)).toMatchObject({ chain: 'broken', at: 3, why: expect.stringContaining('row 5') });
    expect(chainOf([lines[0], lines[2]], [], o)).toMatchObject({ chain: 'broken', at: 1 });
  });

  it('the first line chains onto the stored line just before it, however long before (no day cap); the last into the one after (tail)', () => {
    const next = [l('2026-11-05', -500, 98_500), l('2026-11-06', -500, 98_000)];
    expect(chainOf(next, [l('2026-11-02', 0, 99_000)], o).chain).toBe('ok');
    expect(chainOf(next, [l('2026-10-01', 0, 99_000)], o).chain).toBe('ok');
    expect(chainOf(next, [l('2026-11-02', 0, 99_100)], o)).toMatchObject({ chain: 'broken', at: 0, why: expect.stringContaining('2026-11-02') });
    expect(chainOf(next, [l('2026-12-01', -1, 97_999)], o).chain).toBe('ok');
    expect(chainOf(next, [l('2026-12-01', -1, 1)], o)).toMatchObject({ chain: 'tail', at: -1 });
  });

  it('whole days: the stored lines of the file\'s own days are its own (never chained onto)', () => {
    const next = [l('2026-11-05', -500, 98_500)];
    expect(chainOf(next, [l('2026-11-05', 0, 1)], { balance: true, wholeDays: true }).chain).toBe('ok');
    expect(chainOf(next, [l('2026-11-05', 0, 1)], o).chain).toBe('broken');
  });

  it('no balances (none printed, or the format has none): none; one line without in a file with them breaks', () => {
    expect(chainOf([l('2026-11-01', -1, null), l('2026-11-02', -1, null)], [], o).chain).toBe('none');
    expect(chainOf([l('2026-11-01', -1, 10)], [], { ...o, balance: false }).chain).toBe('none');
    expect(chainOf([l('2026-11-01', -1, 10), l('2026-11-02', -1, null)], [], o)).toMatchObject({ chain: 'broken', at: 1 });
  });
});
