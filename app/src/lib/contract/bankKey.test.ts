// A bank line's identity (contract/bankKey.ts): the readable key, the accounts. Made-up lines only.
import { describe, expect, it } from 'vitest';
import { ACCOUNTS, acctsOf, bankKey, isAcct, parseBankKey } from './bankKey.ts';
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

  it('knows its accounts, each with its format', () => {
    expect([isAcct('sony'), isAcct('visa'), isAcct('toString'), isAcct(1)]).toEqual([true, false, false, false]);
    expect(ACCOUNTS.sony).toEqual({ name: 'Sony Bank', fmt: 'sony-futsu', cur: 'JPY', complete: true });
    expect(acctsOf('sony-futsu')).toEqual(['sony']);
  });
});
