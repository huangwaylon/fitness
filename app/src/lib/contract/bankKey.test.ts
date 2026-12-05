// A bank line's identity (contract/bankKey.ts): the readable key, the file's n, the accounts, the chain. Made-up
// lines only.
import { describe, expect, it } from 'vitest';
import { ACCOUNTS, acctsOf, bankKey, chainBreak, isAcct, keyLines, parseBankKey } from './bankKey.ts';
import { isFinId } from './finSlot.ts';

describe('the key', () => {
  it('`<P>:<acct>:<d>:<signed yen>:<n>`: readable, stable; the owner, the sign and n tell lines apart; never the memo', () => {
    const k = bankKey('A', 'sony', '2026-11-03', -1480, 0);
    expect(k).toBe('A:sony:2026-11-03:-1480:0');
    expect(new Set([k, bankKey('B', 'sony', '2026-11-03', -1480, 0), bankKey('A', 'sony', '2026-11-03', 1480, 0), bankKey('A', 'sony', '2026-11-03', -1480, 1), bankKey('A', 'sony', '2026-11-04', -1480, 0)]).size).toBe(5);
  });

  it('reads back to its parts; a key fits the record\'s id rule at the largest yen and n', () => {
    expect(parseBankKey('A:sony:2026-11-03:-1480:0')).toEqual({ owner: 'A', acct: 'sony', d: '2026-11-03', yen: -1480, n: 0 });
    expect(parseBankKey('B:sony:2026-11-03:250000:12')).toEqual({ owner: 'B', acct: 'sony', d: '2026-11-03', yen: 250_000, n: 12 });
    const big = bankKey('A', 'sony', '2026-11-03', -100_000_000, 9999);
    expect([isFinId(big), parseBankKey(big)?.yen]).toEqual([true, -100_000_000]);
    for (const bad of ['A:0b9f7a52-3c1e-5d8a-9f00-1a2b3c4d5e6f', 'G:sony:2026-11-03:-1:0', 'A:sony:2026-11-03:0:0', 'A:sony:2026-11-03:-01:0', 'A:sony:2026-11-03:-1:01', 'A:Sony:2026-11-03:-1:0', 'A:sony:2026-11-3:-1:0', 'A:sony:2026-11-03:-1', 1, null])
      expect(parseBankKey(bad), String(bad)).toBeNull();
  });

  it('n counts the file\'s lines of the same date and yen before each (0-based): a re-export keys alike', () => {
    const lines = [{ d: '2026-11-03', yen: -700 }, { d: '2026-11-03', yen: -500 }, { d: '2026-11-03', yen: -700 }, { d: '2026-11-04', yen: -700 }];
    const keys = keyLines('A', 'sony', lines);
    expect(keys).toEqual(['A:sony:2026-11-03:-700:0', 'A:sony:2026-11-03:-500:0', 'A:sony:2026-11-03:-700:1', 'A:sony:2026-11-04:-700:0']);
    // (an overlapping export starting on a whole day keys the shared days alike)
    expect(keyLines('A', 'sony', lines.slice(3))).toEqual(keys.slice(3));
  });

  it('knows its accounts, each with its format', () => {
    expect([isAcct('sony'), isAcct('visa'), isAcct('toString'), isAcct(1)]).toEqual([true, false, false, false]);
    expect(ACCOUNTS.sony).toEqual({ fmt: 'sony-futsu', cur: 'JPY', complete: true });
    expect([acctsOf('sony-futsu'), acctsOf('visa-card')]).toEqual([['sony'], []]);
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
