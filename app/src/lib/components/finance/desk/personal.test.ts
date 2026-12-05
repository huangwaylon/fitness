// The Personal tab's logic (personal.ts): monthly totals by category beside the member's share of the shared, and a
// line switched personal ↔ shared in one group. Made-up lines only.
import { describe, expect, it } from 'vitest';
import { finBankOf, type FinBank } from '#lib/contract/finBank.ts';
import { finEntryOf, type FinEntry } from '#lib/contract/finance.ts';
import { personalMonths, toPersonal, toShared, withCat } from './personal.ts';

const b = (id: string, o: Partial<FinBank> = {}): FinBank => ({ id: `A:${id}`, acct: 'sony', d: '2026-11-03', yen: -1000, bal: 5000, memo: 'shop', ...o });
const e = (id: string, o: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-04', amt: 3000, payer: 'A', ps: 8000, desc: 'x', cat: '食費', ...o });

describe('the Personal tab', () => {
  it('a month\'s personal by category (refunds less, gone lines out) beside my share of the shared, newest first', () => {
    const lines = [b('1', { v: 'p', cat: '外食' }), b('2', { v: 'p', cat: '外食', yen: -500 }), b('3', { v: 'p', yen: 200, cat: '外食' }), b('4', { v: 'p', d: '2026-10-01', yen: -700 }), b('5', { v: 'n', yen: 9000 }), b('6', { v: 'p', gone: 1, yen: -99 }), b('7', { x: 'e1' })];
    const months = personalMonths(lines, [e('e1'), e('e2', { payer: 'B', ps: 5000, amt: 1000 }), e('s', { k: 's', ps: 0 }), e('d', { del: 1 })], 'A');
    expect(months).toEqual([
      { month: '2026-11', personal: 1300, byCat: [['外食', 1300]], shared: 2400 + 500 },
      { month: '2026-10', personal: 700, byCat: [['', 700]], shared: 0 }
    ]);
  });

  it('personal → shared: a new expense at my default split and the line linked, one group; shared → personal: the entry deleted, the line personal', () => {
    const line = b('1', { v: 'p', cat: '外食' });
    const ops = toShared(line, 'A', { split: { A: 7000, B: 5000 } }, 'n1');
    expect(ops.map((o) => o.type)).toEqual(['fin_e', 'fin_b']);
    expect(ops[0].after).toEqual({ id: 'n1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 7000, desc: 'shop', cat: '外食' });
    expect(finBankOf(ops[1].after)).toEqual(b('1', { x: 'n1' }));
    const back = toPersonal(finBankOf(ops[1].after)!, finEntryOf(ops[0].after)!, 9);
    expect([back[0].after.del, finBankOf(back[1].after)]).toEqual([9, b('1', { v: 'p', cat: '外食' })]);
    expect(finBankOf(withCat(line, ' 日用品 ')[0].after)?.cat).toBe('日用品');
    expect(finBankOf(withCat(line, '')[0].after)?.cat).toBeUndefined();
  });
});
