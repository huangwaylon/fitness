// A bank line's contract (contract/finBank.ts): facts and decision read, the link's sign and payer, the meaning.
// Made-up lines only.
import { describe, expect, it } from 'vitest';
import { bankMeaning, finBankOf, linkAgrees } from './finBank.ts';
import { finValid } from './finance.ts';
import { validEvent } from './shopCheck.ts';

/** A line, its key its own facts' (bankKey.ts) unless `o` names one. */
const line = (o: Record<string, unknown> = {}): Record<string, unknown> => {
  const f = { acct: 'sony', d: '2026-11-03', yen: -700, ...o };
  return { id: `A:sony:${String(f.d)}:${String(f.yen)}:0`, bal: 99_300, memo: 'OK STORE', ...f };
};

describe('a bank line', () => {
  it('reads facts alone (pending), linked, personal with a category, not spending, gone; a null balance', () => {
    expect(finBankOf(line())).toEqual(line());
    expect(finBankOf(line({ x: 'e1' }))).toMatchObject({ x: 'e1' });
    expect(finBankOf(line({ v: 'p', cat: '外食', note: 'mine' }))).toMatchObject({ v: 'p', cat: '外食', note: 'mine' });
    expect(finBankOf(line({ v: 'n', yen: 250_000 }))).toMatchObject({ v: 'n' });
    expect(finBankOf(line({ gone: 1_800_000_000_000, bal: null }))).toMatchObject({ gone: 1_800_000_000_000, bal: null });
    expect(validEvent('fin_b', line(), Date.now())).toBe(true);
    expect(finValid('fin_b', line())).toBe(false);
  });

  it('a key names its own account, date and yen; a line kept before the readable keys (a UUID) still reads; the memo NFKC', () => {
    expect(finBankOf(line({ id: 'A:sony:2026-11-03:-700:3' }))).toMatchObject({ id: 'A:sony:2026-11-03:-700:3' });
    for (const id of ['A:sony:2026-11-04:-700:0', 'A:sony:2026-11-03:700:0', 'B:sony:2026-11-03:-700:0x']) expect(finBankOf(line({ id })), id).toEqual(id.endsWith('x') ? line({ id }) : null);
    expect(finBankOf(line({ id: 'A:0b9f7a52-3c1e-5d8a-9f00-1a2b3c4d5e6f' }))).toMatchObject({ id: 'A:0b9f7a52-3c1e-5d8a-9f00-1a2b3c4d5e6f' });
    expect(finBankOf(line({ memo: 'Visaデビット 12 345678 OK STORE' }))).not.toBeNull();
    expect(finBankOf(line({ memo: 'ＯＫ ＳＴＯＲＥ' }))).toBeNull();
  });

  it('refuses an id without its owner, an unknown account, yen 0 or past the cap, x with v, a category off a personal line, imp, unknown keys', () => {
    for (const bad of [line({ id: 'k1' }), line({ id: 'G:k1' }), line({ acct: 'visa' }), line({ yen: 0 }), line({ yen: 1.5 }), line({ yen: -100_000_001 }), line({ bal: '1' }),
      line({ memo: ' x' }), line({ x: 'e1', v: 'p' }), line({ v: 'x' }), line({ cat: '外食' }), line({ v: 'n', cat: '外食' }), line({ gone: -1 }), line({ imp: 1 }), line({ amt: 700 })]) {
      expect(finBankOf(bad), JSON.stringify(bad)).toBeNull();
      expect(validEvent('fin_b', bad, Date.now())).toBe(false);
    }
  });
});

describe('a link: the sign and the payer agree', () => {
  const e = (k: 'x' | 's', amt: number, payer: 'A' | 'B') => ({ k, amt, payer });
  it('money out: the owner\'s expense or a settlement the owner paid', () => {
    expect([linkAgrees('A', -700, e('x', 700, 'A')), linkAgrees('A', -700, e('s', 700, 'A'))]).toEqual([true, true]);
    expect([linkAgrees('A', -700, e('x', 700, 'B')), linkAgrees('A', -700, e('x', -700, 'A')), linkAgrees('A', -700, e('s', 700, 'B'))]).toEqual([false, false, false]);
  });
  it('money in: the owner\'s refund or a settlement the other paid', () => {
    expect([linkAgrees('A', 700, e('x', -700, 'A')), linkAgrees('A', 700, e('s', 700, 'B'))]).toEqual([true, true]);
    expect([linkAgrees('A', 700, e('x', 700, 'A')), linkAgrees('A', 700, e('s', 700, 'A')), linkAgrees('A', 700, e('x', -700, 'B'))]).toEqual([false, false, false]);
  });
  it('the meaning, read from the entry: shared, refund, settlement; personal, not spending, pending', () => {
    expect([bankMeaning({ x: 'e' }, e('x', 7, 'A')), bankMeaning({ x: 'e' }, e('x', -7, 'A')), bankMeaning({ x: 'e' }, e('s', 7, 'B')), bankMeaning({ v: 'p' }, undefined), bankMeaning({ v: 'n' }, undefined), bankMeaning({}, undefined)])
      .toEqual(['shared', 'refund', 'settle', 'personal', 'notspend', 'pending']);
  });
});
