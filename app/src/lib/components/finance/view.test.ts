// お金's screens' pure logic (components/finance/view.ts): the balance's words, the labels, the form's draft in and out,
// the split's presets and breakdown, the recurring states, the chart's bars.
import { describe, expect, it } from 'vitest';
import { FIN_CFG_DEFAULT, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { balanceOf } from '#lib/finance/balance.ts';
import { breakdown, chartBars, dayLabel, draftErrors, draftOf, entryOf, monthLabel, monthRange, myPercent, newDraft, recurRows, settleDraft, splitPickOf, splitPresets, balanceWords } from './view.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const cfg = { split: { A: 8000, B: 5000 } };
const e = (o: Partial<FinEntry> = {}): FinEntry => ({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: 'スーパー', cat: '食費', ...o });

describe('the balance in words', () => {
  it('says who owes whom and how much, the figure in the debtor’s colour; settled, no colour', () => {
    const w = balanceWords(balanceOf([e({ amt: 2500 })]), names, (n) => `¥${n}`);
    expect(w).toEqual({ line: { key: 'fin.owes', params: { debtor: 'うめ', creditor: 'ウェイ' } }, say: { key: 'fin.owesSay', params: { debtor: 'うめ', creditor: 'ウェイ', amt: '¥1250' } }, amt: 1250, who: 'B' });
    const s = balanceWords(balanceOf([e(), e({ id: 'e2', k: 's', payer: 'B', ps: 0, amt: 500 })]), names, String);
    expect(s).toEqual({ line: { key: 'fin.settled' }, say: { key: 'fin.settledSay' }, amt: 0, who: null });
  });
});

describe('labels', () => {
  it('a month this year by its name, another year’s with the year; a day with its weekday, on the plain date', () => {
    expect(monthLabel('2026-11', '2026-11')).toBe('11月');
    expect(monthLabel('2025-12', '2026-11')).toBe('2025年12月');
    expect(dayLabel('2026-11-28')).toBe('11/28(土)');
  });
  it('the switcher runs from the oldest month with data to this month, never past it', () => {
    expect(monthRange(['2026-11', '2026-09'], '2026-11')).toEqual({ first: '2026-09', last: '2026-11' });
    expect(monthRange([], '2026-11')).toEqual({ first: '2026-11', last: '2026-11' });
  });
});

describe('the form’s draft', () => {
  it('a new expense: mine, today, the payer’s default share resolved on save (forward only)', () => {
    const d = { ...newDraft('B', '2026-11-04'), amt: '1,200', cat: '食費', desc: '  コンビニ ' };
    expect(entryOf(d, 'id1', cfg)).toEqual({ id: 'id1', k: 'x', d: '2026-11-04', amt: 1200, payer: 'B', ps: 5000, desc: 'コンビニ', cat: '食費' });
    expect(entryOf({ ...d, payer: 'A' }, 'id1', cfg)?.ps).toBe(8000);
  });
  it('says what’s missing: an amount (whole yen in range), a category on an expense only', () => {
    expect(draftErrors(newDraft('A', '2026-11-04'))).toEqual({ amt: true, cat: true });
    expect(draftErrors({ ...newDraft('A', '2026-11-04'), amt: '0', cat: 'x' }).amt).toBe(true);
    expect(draftErrors({ ...newDraft('A', '2026-11-04'), amt: '100000001', cat: 'x' }).amt).toBe(true);
    expect(entryOf(newDraft('A', '2026-11-04'), 'x', cfg)).toBeNull();
    expect(draftErrors({ ...settleDraft(balanceOf([]), 'A', '2026-11-04'), amt: '500' })).toEqual({ amt: false, cat: false });
  });
  it('a settlement squares the balance: the debtor pays what’s owed, its share 0, no category', () => {
    const b = balanceOf([e({ amt: 3000 })]);
    const d = settleDraft(b, 'A', '2026-11-04');
    expect(d).toMatchObject({ k: 's', amt: '1500', payer: 'B', ps: 0 });
    const s = entryOf(d, 's1', cfg)!;
    expect(s).toMatchObject({ k: 's', ps: 0, cat: '', amt: 1500, payer: 'B' });
    expect(balanceOf([e({ amt: 3000 }), s]).net).toBe(0);
  });
  it('an edit keeps the stored share and never carries `del` or the import’s mark', () => {
    const old = e({ ps: 7000, imp: 1, del: 5 });
    const out = entryOf(draftOf(old), old.id, cfg)!;
    expect(out).toEqual({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 7000, desc: 'スーパー', cat: '食費' });
  });
});

describe('the split', () => {
  it('presets: いつもの, 半分, all the payer’s, all the other’s; an odd stored share stays picked', () => {
    expect(splitPresets(null).map((p) => [p.id, p.ps])).toEqual([['def', null], ['half', 5000], ['payer', 10000], ['other', 0]]);
    expect(splitPickOf(7000)).toBe('own');
    expect(splitPresets(7000).at(-1)).toEqual({ id: 'own', ps: 7000 });
    expect(splitPickOf(0)).toBe('other');
  });
  it('the breakdown adds back to the amount, by person whoever paid', () => {
    expect(breakdown(1001, 5000, 'A')).toEqual({ A: 501, B: 500 });
    expect(breakdown(1001, 5000, 'B')).toEqual({ A: 500, B: 501 });
    for (const amt of [1, 45, 999, 12345]) for (const ps of [0, 3333, 7000, 10000]) {
      const b = breakdown(amt, ps, 'A');
      expect(b.A + b.B).toBe(amt);
    }
  });
  it('a row’s share is the viewer’s side', () => {
    expect(myPercent(e({ ps: 8000 }), 'A')).toBe(80);
    expect(myPercent(e({ ps: 8000 }), 'B')).toBe(20);
  });
});

describe('recurring rows', () => {
  const t = (o: Partial<FinTemplate> = {}): FinTemplate => ({ id: 'rent', desc: '家賃', cat: '家賃', payer: 'A', amt: 98000, ps: null, months: [], day: 27, from: '2026-01', to: null, ...o });
  it('due with a one-tap entry (its instance id, the payer’s default share), recorded once its instance exists (deleted too)', () => {
    const [r] = recurRows([t()], new Set(), '2026-11', cfg);
    expect(r.state).toBe('due');
    expect(r.entry).toEqual({ id: 'rent#2026-11', k: 'x', d: '2026-11-27', amt: 98000, payer: 'A', ps: 8000, desc: '家賃', cat: '家賃' });
    expect(recurRows([t()], new Set(['rent#2026-11']), '2026-11', cfg)[0].state).toBe('recorded');
  });
  it('a variable amount opens the form (no one-tap entry); out of its months: off; past its end: stopped', () => {
    const [v] = recurRows([t({ amt: null })], new Set(), '2026-11', cfg);
    expect([v.state, v.entry, v.draft?.id]).toEqual(['due', null, 'rent#2026-11']);
    expect(recurRows([t({ months: [1, 4, 7, 10] })], new Set(), '2026-11', cfg)[0].state).toBe('off');
    expect(recurRows([t({ to: '2026-09' })], new Set(), '2026-11', cfg)[0].state).toBe('stopped');
  });
});

describe('the chart', () => {
  it('the biggest five and the rest as one past six, each against the biggest bar', () => {
    const by = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((cat, i) => ({ cat, amt: 700 - i * 100 }));
    const bars = chartBars(by);
    expect(bars.map((b) => b.cat)).toEqual(['a', 'b', 'c', 'd', 'e', null]);
    expect(bars.at(-1)).toEqual({ cat: null, amt: 300, frac: 300 / 700 });
    expect(chartBars(by.slice(0, 6)).map((b) => b.cat)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(chartBars([])).toEqual([]);
  });
});

it('the default config’s split is even (a fresh record)', () => expect(FIN_CFG_DEFAULT.split).toEqual({ A: 5000, B: 5000 }));
