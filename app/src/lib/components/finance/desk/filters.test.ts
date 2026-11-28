import { describe, expect, it, vi } from 'vitest';
import type { FinEntry } from '#lib/contract/finance.ts';
import { finNet } from '#lib/contract/finance.ts';
import { NO_FILTER, matches, runningBalances, totalsOf, viewFromParams, viewRows, viewToParams, type DeskFilter } from './filters.ts';

const e = (id: string, d: string, amt: number, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d, amt, payer: 'A', ps: 5000, desc: '', cat: 'Groceries', ...over });
const F = (o: Partial<DeskFilter> = {}): DeskFilter => ({ ...NO_FILTER, ...o });

const list = [
  e('a', '2026-09-03', 1000, { desc: 'スーパー', cat: 'Groceries' }),
  e('b', '2026-10-01', 3000, { payer: 'B', desc: 'カフェ', cat: 'Dining' }),
  e('c', '2026-10-15', 500, { k: 's', ps: 0, payer: 'A', desc: '精算', cat: '' }),
  e('d', '2026-11-02', 2000, { desc: 'でんき', cat: 'Household', del: 1 }),
  e('e', '2026-11-03', 1234, { desc: 'Rent', cat: 'Rent', ps: 8000 })
];

describe('the URL', () => {
  it('round-trips every filter and the sort, leaving other params alone', () => {
    const f = F({ from: '2026-09', to: '2026-10', payer: 'B', cat: '', kind: 's', q: 'カフェ', del: true });
    const p = viewToParams(f, { key: 'amt', dir: 1 }, new URLSearchParams('tab=recur'));
    expect(p.get('tab')).toBe('recur');
    expect(viewFromParams(p)).toEqual({ filter: f, sort: { key: 'amt', dir: 1 } });
  });
  it('leaves the defaults out and ignores junk', () => {
    expect(viewToParams(F(), { key: 'd', dir: -1 }).toString()).toBe('');
    const v = viewFromParams(new URLSearchParams('from=2026-13&payer=G&kind=z&sort=nope.asc&del=yes'));
    expect(v).toEqual({ filter: F(), sort: { key: 'd', dir: -1 } });
  });
});

describe('matches', () => {
  it('hides the deleted unless asked', () => {
    expect(list.filter((x) => matches(x, F())).map((x) => x.id)).toEqual(['a', 'b', 'c', 'e']);
    expect(list.filter((x) => matches(x, F({ del: true }))).length).toBe(5);
  });
  it('filters by months inclusive, payer, category (none too) and kind', () => {
    expect(list.filter((x) => matches(x, F({ from: '2026-10', to: '2026-10' }))).map((x) => x.id)).toEqual(['b', 'c']);
    expect(list.filter((x) => matches(x, F({ payer: 'B' }))).map((x) => x.id)).toEqual(['b']);
    expect(list.filter((x) => matches(x, F({ cat: '' }))).map((x) => x.id)).toEqual(['c']);
    expect(list.filter((x) => matches(x, F({ kind: 's' }))).map((x) => x.id)).toEqual(['c']);
  });
  it('searches words in the description, category, date and amount, kana and width folded', () => {
    expect(list.filter((x) => matches(x, F({ q: 'かふぇ' }))).map((x) => x.id)).toEqual(['b']);
    expect(list.filter((x) => matches(x, F({ q: 'ＲＥＮＴ' }))).map((x) => x.id)).toEqual(['e']);
    expect(list.filter((x) => matches(x, F({ q: '1,234' }))).map((x) => x.id)).toEqual(['e']);
    expect(list.filter((x) => matches(x, F({ q: '2026-10 dining' }))).map((x) => x.id)).toEqual(['b']);
  });
  it('folds the query once a view and each entry once (a keystroke at 5k entries folded 10k strings)', () => {
    const many = Array.from({ length: 200 }, (_, i) => e(`m${i}`, '2026-10-01', 100 + i, { desc: `カフェ${i}` }));
    const bal = runningBalances(many);
    const spy = vi.spyOn(String.prototype, 'normalize');
    try {
      expect(viewRows(many, F({ q: 'かふぇ1' }), { key: 'd', dir: -1 }, bal).length).toBe(111);
      spy.mockClear();
      // the next keystroke: the query folded, no entry again
      expect(viewRows(many, F({ q: 'かふぇ19' }), { key: 'd', dir: -1 }, bal).length).toBe(11);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('balances and totals', () => {
  it('runs the all-time balance in date order, skipping the deleted, ending at finNet', () => {
    const bal = runningBalances(list);
    expect([...bal.keys()]).toEqual(['a', 'b', 'c', 'e']);
    expect(bal.get('a')).toBe(500);
    expect(bal.get('b')).toBe(500 - 1500);
    expect(bal.get('c')).toBe(-1000 + 500); // A settled ¥500 to B: A paid, covers none
    expect(bal.get('e')).toBe(-500 + 247); // ¥1,234 × 20 % owed by B: 246.8 → 247
    expect(bal.get('e')).toBe(finNet(list));
  });
  it('totals the view: spend, settlements, the balance moved, the deleted counted apart', () => {
    expect(totalsOf(list)).toEqual({ rows: 5, spend: 1000 + 3000 + 1234, settled: 500, net: finNet(list), deleted: 1 });
  });
  it('sorts by any key, ties newest first', () => {
    const bal = runningBalances(list);
    expect(viewRows(list, F(), { key: 'd', dir: -1 }, bal).map((x) => x.id)).toEqual(['e', 'c', 'b', 'a']);
    expect(viewRows(list, F(), { key: 'amt', dir: 1 }, bal).map((x) => x.id)).toEqual(['c', 'a', 'e', 'b']);
    expect(viewRows(list, F({ del: true }), { key: 'cat', dir: 1 }, bal).map((x) => x.id)).toEqual(['c', 'b', 'a', 'd', 'e']);
    // A's share: a 50, b (B paid 50) 50, c settlement (A paid, ps 0 → A 0), e 80; ties newest first
    expect(viewRows(list, F(), { key: 'ps', dir: -1 }, bal).map((x) => x.id)).toEqual(['e', 'b', 'a', 'c']);
  });
});
