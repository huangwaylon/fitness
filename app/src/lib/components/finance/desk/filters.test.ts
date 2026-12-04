import { describe, expect, it, vi } from 'vitest';
import type { FinEntry } from '#lib/contract/finance.ts';
import { finNet } from '#lib/contract/finance.ts';
import { isBankId, NO_FILTER, matches, runningBalances, sortFor, totalsOf, viewFromParams, viewRows, viewToParams, type DeskFilter, type DeskSort } from './filters.ts';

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
    const f = F({ from: '2026-09', to: '2026-10', payer: 'B', cat: '', kind: 's', q: 'カフェ', del: true, bank: true });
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
  it('Imported from bank: a bank row\'s id (the import\'s UUID v5), never a phone\'s or the desk\'s random one', () => {
    const bankId = '886313e1-3b8a-5372-9b90-0c9aee199e5d';
    expect([bankId, '0b9f7a52-3c1e-4d8a-9f00-1a2b3c4d5e6f', '0b9f7a523c1e4d8a9f001a2b3c4d5e6f', 'e2e-00', 'rent#2026-11'].map(isBankId)).toEqual([true, false, false, false, false]);
    expect([e(bankId, '2026-11-03', 100), e('a', '2026-11-03', 100)].map((x) => matches(x, F({ bank: true })))).toEqual([true, false]);
  });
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
  it('a day’s entries in id order; a deleted one moves nothing; B’s settlement brings it back', () => {
    const l = [
      e('z', '2026-10-01', 1000), // A paid, B owes 500
      e('y', '2026-10-01', 400, { payer: 'B' }), // B paid, A owes 200
      e('x', '2026-10-01', 9999, { del: 3 }),
      e('w', '2026-10-02', 300, { k: 's', ps: 0, payer: 'B' }) // B settles 300 to A
    ];
    expect([...runningBalances(l)]).toEqual([['y', -200], ['z', 300], ['w', 0]]);
    expect(finNet(l)).toBe(0);
  });
  it('totals an empty view, a view of the deleted only', () => {
    expect(totalsOf([])).toEqual({ rows: 0, spend: 0, settled: 0, net: 0, deleted: 0 });
    expect(totalsOf([list[3]])).toEqual({ rows: 1, spend: 0, settled: 0, net: 0, deleted: 1 });
  });
});

describe('the sort, column by column', () => {
  // same-day ties, Japanese and full-width text, a settlement, a deleted row
  const rows = [
    e('t1', '2026-10-01', 500, { desc: 'カフェ', cat: 'Dining', payer: 'B' }),
    e('t2', '2026-10-01', 500, { desc: 'かふぇ', cat: 'Dining' }),
    e('t3', '2026-09-30', 500, { desc: '喫茶', cat: '', k: 's', ps: 0 }),
    e('t4', '2026-10-02', 800, { desc: 'Apple', cat: 'Other', del: 7 }),
    e('t5', '2026-10-02', 200, { desc: 'ａｐｐｌｅ', cat: 'Other', ps: 9000 })
  ];
  const bal = runningBalances(rows);
  const ids = (key: DeskSort['key'], dir: 1 | -1) => viewRows(rows, F({ del: true }), { key, dir }, bal).map((x) => x.id);

  it('text by code point, the same in every browser (never localeCompare): Latin, hiragana, katakana, kanji, full-width', () => {
    expect(ids('desc', 1)).toEqual(['t4', 't2', 't1', 't3', 't5']);
    expect(ids('desc', -1)).toEqual(['t5', 't3', 't1', 't2', 't4']);
    // 未分類 ('') first ascending
    expect(ids('cat', 1)).toEqual(['t3', 't2', 't1', 't5', 't4']);
  });
  it('ties newest first whichever way the column runs (date, then id)', () => {
    expect(ids('amt', 1)).toEqual(['t5', 't2', 't1', 't3', 't4']);
    expect(ids('amt', -1)).toEqual(['t4', 't2', 't1', 't3', 't5']);
    expect(ids('d', 1)).toEqual(['t3', 't2', 't1', 't5', 't4']);
  });
  it('payer, state and balance', () => {
    expect(ids('payer', 1)).toEqual(['t5', 't4', 't2', 't3', 't1']);
    expect(ids('del', -1)).toEqual(['t4', 't5', 't2', 't1', 't3']); // the deleted first
    // a deleted row has no balance: last when the largest come first
    expect(ids('bal', -1).at(-1)).toBe('t4');
  });
  it('Split by the payer’s share, as the cell shows it (payer : other), never A’s', () => {
    const two = [e('x', '2026-10-01', 100, { payer: 'A', ps: 3000 }), e('y', '2026-10-02', 100, { payer: 'B', ps: 7000 })];
    expect(viewRows(two, F(), { key: 'ps', dir: 1 }, new Map()).map((r) => r.id)).toEqual(['x', 'y']);
    expect(viewRows(two, F(), { key: 'ps', dir: -1 }, new Map()).map((r) => r.id)).toEqual(['y', 'x']);
  });
  it('by 状態 only with the deleted rows shown (else by date, newest first)', () => {
    expect(sortFor({ del: false }, { key: 'del', dir: 1 })).toEqual({ key: 'd', dir: -1 });
    expect(sortFor({ del: true }, { key: 'del', dir: 1 })).toEqual({ key: 'del', dir: 1 });
    expect(viewRows(rows, F(), { key: 'del', dir: -1 }, bal).map((x) => x.id)).toEqual(viewRows(rows, F(), { key: 'd', dir: -1 }, bal).map((x) => x.id));
  });
  it('every key, both ways: each row in order by its key, ties newest first', () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      e(`m${String(i).padStart(2, '0')}`, `2026-${String(9 + (i % 3)).padStart(2, '0')}-0${1 + (i % 4)}`, 100 * (1 + (i % 5)), {
        desc: ['ア', 'あ', 'A', '亜'][i % 4], cat: ['', 'Rent', 'Dining'][i % 3], payer: i % 2 ? 'B' : 'A', k: i % 7 ? 'x' : 's', ps: i % 7 ? 2500 * (i % 5) : 0, ...(i % 9 ? {} : { del: i })
      }));
    const b = runningBalances(many);
    const keyOf: Record<DeskSort['key'], (x: FinEntry) => string | number> = {
      d: (x) => x.d, desc: (x) => x.desc, cat: (x) => x.cat, payer: (x) => x.payer, ps: (x) => x.ps, amt: (x) => x.amt,
      del: (x) => x.del ?? 0, bal: (x) => b.get(x.id) ?? -Infinity
    };
    for (const key of Object.keys(keyOf) as DeskSort['key'][])
      for (const dir of [1, -1] as const) {
        const out = viewRows(many, F({ del: true }), { key, dir }, b);
        expect(out.length).toBe(many.length);
        for (let i = 1; i < out.length; i++) {
          const [x, y] = [keyOf[key](out[i - 1]), keyOf[key](out[i])];
          const c = x < y ? -1 : x > y ? 1 : 0;
          if (c) expect(c * dir, `${key} ${dir} at ${i}`).toBe(-1);
          else expect(out[i - 1].d > out[i].d || (out[i - 1].d === out[i].d && out[i - 1].id > out[i].id), `${key} tie at ${i}`).toBe(true);
        }
      }
  });
});

describe('every filter', () => {
  const ids = (f: Partial<DeskFilter>) => list.filter((x) => matches(x, F(f))).map((x) => x.id);
  it('a month range open at either end, a category by name, filters together', () => {
    expect(ids({ from: '2026-10' })).toEqual(['b', 'c', 'e']);
    expect(ids({ to: '2026-10' })).toEqual(['a', 'b', 'c']);
    expect(ids({ from: '2026-11', to: '2026-09' })).toEqual([]);
    expect(ids({ cat: 'Dining' })).toEqual(['b']);
    expect(ids({ cat: 'Household' })).toEqual([]);
    expect(ids({ cat: 'Household', del: true })).toEqual(['d']);
    expect(ids({ payer: 'A', kind: 'x' })).toEqual(['a', 'e']);
    expect(ids({ payer: 'A', kind: 'x', from: '2026-11' })).toEqual(['e']);
  });
  it('the search folds width, case, kana and the yen sign; words in any order, a full-width space between', () => {
    expect(ids({ q: 'ｶﾌｪ' })).toEqual(['b']); // half-width katakana
    expect(ids({ q: 'すーぱー' })).toEqual(['a']);
    expect(ids({ q: '¥3,000' })).toEqual(['b']);
    expect(ids({ q: '３０００' })).toEqual(['b']);
    expect(ids({ q: 'rent' })).toEqual(['e']);
    expect(ids({ q: 'dining　2026-10' })).toEqual(['b']);
    expect(ids({ q: '2026-10 カフェ スーパー' })).toEqual([]);
    expect(ids({ q: '   ' })).toEqual(['a', 'b', 'c', 'e']);
    expect(ids({ q: 'でんき' })).toEqual([]);
    expect(ids({ q: 'デンキ', del: true })).toEqual(['d']);
  });
});

describe('the URL, every param', () => {
  it('each sort key both ways; an empty cat= is 未分類, none is all; a blank q left out; junk months ignored', () => {
    for (const key of ['d', 'desc', 'cat', 'payer', 'ps', 'amt', 'del', 'bal'] as const)
      for (const dir of [1, -1] as const) expect(viewFromParams(viewToParams(F({ del: true }), { key, dir })).sort).toEqual({ key, dir });
    // (an old link's Type sort, and 状態's with the deleted rows hidden: the default)
    expect(viewFromParams(new URLSearchParams('sort=k.asc')).sort).toEqual({ key: 'd', dir: -1 });
    expect(viewFromParams(new URLSearchParams('sort=del.asc')).sort).toEqual({ key: 'd', dir: -1 });
    expect(viewFromParams(new URLSearchParams('cat=')).filter.cat).toBe('');
    expect(viewFromParams(new URLSearchParams('')).filter.cat).toBeNull();
    expect(viewToParams(F({ cat: '' }), { key: 'd', dir: -1 }).toString()).toBe('cat=');
    expect(viewToParams(F({ q: '  ' }), { key: 'd', dir: -1 }).has('q')).toBe(false);
    expect(viewFromParams(new URLSearchParams('sort=amt')).sort).toEqual({ key: 'amt', dir: -1 });
    expect(viewFromParams(new URLSearchParams('to=2026-1&from=26-10&del=1')).filter).toEqual(F({ del: true }));
  });
  it('a search in Japanese and with symbols survives the trip', () => {
    const f = F({ q: 'カフェ & ¥1,000 #2', cat: 'R&D' });
    expect(viewFromParams(new URLSearchParams(viewToParams(f, { key: 'd', dir: -1 }).toString())).filter).toEqual(f);
  });
});
