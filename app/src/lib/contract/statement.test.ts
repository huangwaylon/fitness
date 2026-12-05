// A bank statement's lines read from its table (contract/statement.ts bankLines): the Sony format, made-up rows only.
import { describe, expect, it } from 'vitest';
import { bankLines, parseTable } from './statement.ts';

const CSV = [
  '"取引日","摘要","参考情報","通貨","預入額","引出額","差引残高"',
  '"2026年9月1日","給与 カブシキガイシャ","","JPY","100000.0","","100000.0"',
  '"2026年9月2日","Visaデビット　12　345678　OK STORE","","JPY","","1000.0","99000.0"',
  '"2026年9月3日","振込 ヤマダ","ﾒﾓ","JPY","5000.0","","104000.0"',
  '"2026年9月4日","ATM","","USD","","10.5","104000.0"'
].join('\r\n');

describe('a statement\'s lines', () => {
  it('signed yen (out < 0), the balance after, the memo and the Visa approval number apart; the header counted as other', () => {
    const { lines, other } = bankLines(parseTable(CSV));
    expect(other).toBe(1);
    expect(lines.slice(0, 3).map((l) => [l.n, l.d, l.yen, l.bal, l.memo, l.apv, l.bad])).toEqual([
      [2, '2026-09-01', 100_000, 100_000, '給与 カブシキガイシャ', null, []],
      [3, '2026-09-02', -1000, 99_000, 'OK STORE', '345678', []],
      [4, '2026-09-03', 5000, 104_000, '振込 ヤマダ メモ', null, []]
    ]);
    // (another currency, a fraction of a yen: said, never read as yen)
    expect(lines[3].bad.length).toBeGreaterThan(0);
  });
});
