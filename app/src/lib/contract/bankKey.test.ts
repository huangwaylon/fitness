// A statement line's identity and reading (contract/bankKey.ts): the key, the file's n, the chain, the Visa memo and
// the merchant key. Made-up lines only.
import { describe, expect, it } from 'vitest';
import { bankKey, chainBreak, fold, isAcct, keyLines, merchantKey, NS_V2, splitMemo, uuid5 } from './bankKey.ts';

describe('the key', () => {
  it('a UUID v5 as Python makes it (uuid.uuid5(NAMESPACE_DNS, "python.org"))', () => {
    expect(uuid5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('`<P>:` + uuid5(NS_V2, acct|d|yen|n): stable, the owner, the sign and n tell lines apart; never the memo', () => {
    const k = bankKey('A', 'sony', '2026-11-03', -700, 0);
    expect(k).toBe(`A:${uuid5('sony|2026-11-03|-700|0', NS_V2)}`);
    expect(k).toMatch(/^A:[0-9a-f-]{36}$/);
    expect(new Set([k, bankKey('B', 'sony', '2026-11-03', -700, 0), bankKey('A', 'sony', '2026-11-03', 700, 0), bankKey('A', 'sony', '2026-11-03', -700, 1), bankKey('A', 'sony', '2026-11-04', -700, 0)]).size).toBe(5);
  });

  it('n counts the file\'s lines of the same date and yen before each (0-based): a re-export keys alike', () => {
    const lines = [{ d: '2026-11-03', yen: -700 }, { d: '2026-11-03', yen: -500 }, { d: '2026-11-03', yen: -700 }, { d: '2026-11-04', yen: -700 }];
    const keys = keyLines('A', 'sony', lines);
    expect(keys).toEqual([bankKey('A', 'sony', '2026-11-03', -700, 0), bankKey('A', 'sony', '2026-11-03', -500, 0), bankKey('A', 'sony', '2026-11-03', -700, 1), bankKey('A', 'sony', '2026-11-04', -700, 0)]);
    expect(keyLines('A', 'sony', lines)).toEqual(keys);
    // (an overlapping export starting on a whole day keys the shared days alike)
    expect(keyLines('A', 'sony', lines.slice(3))).toEqual(keys.slice(3));
  });

  it('knows its accounts', () => {
    expect([isAcct('sony'), isAcct('visa'), isAcct('toString'), isAcct(1)]).toEqual([true, false, false, false]);
  });
});

describe('the chain', () => {
  const l = (d: string, yen: number, bal: number | null) => ({ d, yen, bal });
  it('each balance the one before plus its yen; a break named by its line', () => {
    const lines = [l('2026-11-01', 100_000, 100_000), l('2026-11-02', -700, 99_300), l('2026-11-02', -300, 99_000)];
    expect(chainBreak(lines)).toBe(-1);
    expect(chainBreak([...lines, l('2026-11-03', -1000, 97_000)])).toBe(3);
    expect(chainBreak([lines[0], lines[2]])).toBe(1);
  });

  it('the first line chains onto a stored line of up to 7 days before; none stored before it: nothing to chain onto', () => {
    const next = [l('2026-11-05', -500, 98_500), l('2026-11-06', -500, 98_000)];
    expect(chainBreak(next, [l('2026-11-02', 0, 99_000)])).toBe(-1);
    expect(chainBreak(next, [l('2026-11-02', 0, 99_100)])).toBe(0);
    expect(chainBreak(next, [l('2026-12-01', 0, 1)])).toBe(-1);
    // (a gap longer than the look-back: refused, a line may be missing)
    expect(chainBreak(next, [l('2026-10-01', 0, 99_000)])).toBe(0);
  });

  it('no balance column: no chain to check; one line without in a file with them breaks', () => {
    expect(chainBreak([l('2026-11-01', -1, null), l('2026-11-02', -1, null)])).toBe(-1);
    expect(chainBreak([l('2026-11-01', -1, 10), l('2026-11-02', -1, null)])).toBe(1);
  });
});

describe('the memo', () => {
  it('a Visa debit\'s prefix and approval number dropped, the number apart; anything else as it is', () => {
    expect(splitMemo('Visaデビット　12　345678　OK STORE')).toEqual({ memo: 'OK STORE', apv: '345678' });
    expect(splitMemo('ＶＩＳＡ')).toEqual({ memo: 'VISA', apv: null });
    expect(splitMemo(' 振込 ヤマダ ')).toEqual({ memo: '振込 ヤマダ', apv: null });
  });

  it('the merchant key: folded, no digits or dates, so a shop\'s lines match across exports', () => {
    expect(merchantKey('Visaデビット 12 345678 オーケー 戸越店')).toBe(merchantKey('オーケー戸越店'));
    expect(merchantKey('AMAZON.CO.JP 2026/11/03 #1234')).toBe(merchantKey('Amazon co jp'));
    expect(merchantKey('オーケー')).not.toBe(merchantKey('オケ'));
    expect(fold('ｱｲｳ ぁ')).toBe('アイウア');
  });
});
