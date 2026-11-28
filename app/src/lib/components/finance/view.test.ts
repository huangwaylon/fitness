// お金's screens' pure logic (components/finance/view.ts): the people as the old app named them, a row's title and
// meta, the labels, the split control's transitions and what it saves, the entry and template drafts in and out.
import { describe, expect, it } from 'vitest';
import type { FinEntry, FinTemplate } from '#lib/contract/finance.ts';
import {
  dayLabel, draftOf, draftOfRecurring, entryOf, metaOf, monthLabel, newDraft, newTemplate, nextSplit, peopleOf, savedShare, shownSplit, splitAtPercent,
  templateOf, templateProblem, titleOf, toSplit, tplDraftOf
} from './view.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const cfg = { cats: ['食費', '外食'], split: { A: 8000, B: 5000 }, notes: [] };
const t = (k: string, p?: Record<string, string | number>) => `${k}${p ? JSON.stringify(p) : ''}`;
const e = (o: Partial<FinEntry> = {}): FinEntry => ({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: 'スーパー', cat: '食費', ...o });

describe('people and rows', () => {
  it('names the viewer あなた and the other by name, in each form', () => {
    const p = peopleOf(names, 'A', t);
    expect([p.label('A'), p.label('B'), p.possessive('B'), p.independent('A'), p.name('A')]).toEqual(['fin.you', 'うめ', 'fin.namePossessive{"name":"うめ"}', 'fin.yourIndependent', 'ウェイ']);
  });
  it('a title: a settlement’s 精算, else the note, else the category, else 支出', () => {
    expect(titleOf(e({ k: 's' }), t)).toBe('fin.entry.settled');
    expect(titleOf(e(), t)).toBe('スーパー');
    expect(titleOf(e({ desc: '' }), t)).toBe('食費');
    expect(titleOf(e({ desc: '', cat: '' }), t)).toBe('fin.entry.expense');
  });
  it('a meta line: the category only beside a note, the viewer’s share only when not even', () => {
    expect(metaOf(e(), 'A')).toEqual({ settlement: false, category: '食費', percent: null });
    expect(metaOf(e({ desc: '', ps: 8000 }), 'B')).toEqual({ settlement: false, category: '', percent: 20 });
    expect(metaOf(e({ k: 's', ps: 0 }), 'A').settlement).toBe(true);
  });
});

describe('labels', () => {
  it('a month with its year only when it isn’t this year; a day as 今日, 昨日, else with its weekday', () => {
    expect(monthLabel('2026-11', '2026-11')).toBe('11月');
    expect(monthLabel('2025-12', '2026-11')).toBe('2025年12月');
    const L = { today: '今日', yesterday: '昨日' };
    expect(dayLabel('2026-11-28', '2026-11-28', L)).toBe('今日');
    expect(dayLabel('2026-11-27', '2026-11-28', L)).toBe('昨日');
    expect(dayLabel('2026-12-31', '2027-01-01', L)).toBe('昨日');
    expect(dayLabel('2026-08-05', '2026-11-28', L)).toBe('8月5日(水)');
    expect(dayLabel('2025-08-05', '2026-11-28', L)).toBe('2025年8月5日(火)');
  });
});

describe('the split control', () => {
  it('reads a stored share: blank → default, half → even, else custom (exact)', () => {
    expect(toSplit(null, 8000)).toEqual({ mode: 'default', pct: 80, ps: null });
    expect(toSplit(5000)).toEqual({ mode: 'even', pct: 50, ps: 5000 });
    expect(toSplit(3333)).toEqual({ mode: 'custom', pct: 33, ps: 3333 });
  });
  it('custom starts on the configured share, even at half; the slider pins a whole percent', () => {
    expect(nextSplit('custom', 5000)).toEqual({ mode: 'custom', pct: 50, ps: 5000 });
    expect(nextSplit('even', 8000)).toEqual({ mode: 'even', pct: 50, ps: 5000 });
    expect(nextSplit('default', 8000)).toEqual({ mode: 'default', pct: 80, ps: null });
    expect(splitAtPercent(70)).toEqual({ mode: 'custom', pct: 70, ps: 7000 });
  });
  it('an entry following its payer’s default shows (and saves) that share; a template’s default saves blank', () => {
    expect(shownSplit(null, 8000)).toEqual({ mode: 'custom', pct: 80, ps: 8000 });
    expect(savedShare(shownSplit(null, 5000))).toBe(5000);
    expect(savedShare(toSplit(null, 8000))).toBeNull();
  });
});

describe('the entry form', () => {
  it('a new draft: mine, the first category, following the default; saved with the payer’s default share', () => {
    const d = newDraft('B', '2026-11-20', cfg);
    expect(d).toMatchObject({ payer: 'B', cat: '食費', held: null });
    expect(entryOf({ ...d, amt: '1,200' }, 'x1', cfg)).toEqual({ id: 'x1', k: 'x', d: '2026-11-20', amt: 1200, payer: 'B', ps: 5000, desc: '', cat: '食費' });
    expect(entryOf({ ...d, payer: 'A', amt: '1000' }, 'x1', cfg)?.ps).toBe(8000);
  });
  it('refuses a missing, zero or junk amount', () => {
    const d = newDraft('A', '2026-11-20', cfg);
    for (const amt of ['', '0', 'abc', '-5']) expect(entryOf({ ...d, amt }, 'x', cfg)).toBeNull();
  });
  it('an edit keeps its share pinned (a payer switch keeps it) and drops the import mark and a delete', () => {
    const d = draftOf(e({ ps: 7000, imp: 1, del: 5 }), cfg);
    expect(d.held).toEqual({ mode: 'custom', pct: 70, ps: 7000 });
    expect(entryOf({ ...d, payer: 'B' }, 'e1', cfg)).toEqual({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'B', ps: 7000, desc: 'スーパー', cat: '食費' });
  });
  it('a settlement saves share 0 and no category', () => {
    const d = draftOf(e({ k: 's', ps: 0, desc: '', cat: '' }), cfg);
    expect(entryOf(d, 'e1', cfg)).toMatchObject({ k: 's', ps: 0, cat: '' });
  });
  it('a recurring month opens empty when variable, following the default when blank', () => {
    const d = draftOfRecurring({ id: 't#2026-11', k: 'x', d: '2026-11-15', amt: 0, payer: 'B', ps: null, desc: '電気代', cat: '光熱費' }, cfg);
    expect(d).toMatchObject({ amt: '', desc: '電気代', cat: '光熱費', held: null });
  });
});

describe('the template form', () => {
  const tpl: FinTemplate = { id: 't1', desc: '家賃', cat: '食費', payer: 'A', amt: 98000, ps: null, months: [1, 4], day: 27, from: '2026-01', to: null };
  it('refuses, in order: no name, a typed amount that isn’t whole yen (blank is variable), a day out of 1–31', () => {
    expect(templateProblem({ desc: ' ', amt: 'x', day: '0' })).toBe('desc');
    expect(templateProblem({ desc: '家賃', amt: '22o00', day: '1' })).toBe('amt');
    expect(templateProblem({ desc: '家賃', amt: '', day: '32' })).toBe('day');
    expect(templateProblem({ desc: '家賃', amt: '', day: '31' })).toBeNull();
  });
  it('writes six fields back, the schedule untouched; default stays blank, a blank amount is variable', () => {
    const d = tplDraftOf(tpl, cfg);
    expect(d.held.mode).toBe('default');
    expect(templateOf(tpl, { ...d, amt: '', day: '5' })).toEqual({ ...tpl, amt: null, day: 5, ps: null });
    expect(templateOf(tpl, { ...d, held: toSplit(5000) }).ps).toBe(5000);
  });
  it('a new cost: mine, from this month, every month, on the 1st', () => {
    expect(newTemplate('t2', 'B', '2026-11', cfg)).toEqual({ id: 't2', desc: '', cat: '食費', payer: 'B', amt: null, ps: null, months: [], day: 1, from: '2026-11', to: null });
  });
});
