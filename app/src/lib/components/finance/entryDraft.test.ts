// The entry draft both forms share (components/finance/entryDraft.ts): the phone's EntryForm and the desk's
// EntryDialog. Defaults on open, a payer switch, reading what's typed, what a save refuses, the fin_e built (the phone's
// outputs as before; the desk's as its old dialog made them where the two agreed).
import { describe, expect, it } from 'vitest';
import { finSplit, type FinEntry } from '#lib/contract/finance.ts';
import { amountMessage, typedAmount, draftOf, draftProblems, draftShare, draftYen, entryFromDraft, groupedAmount, newDraft, sameTyped, settleDraft, shareText, withShareText } from './entryDraft.ts';
import { t } from '#lib/i18n/index.ts';

const cfg = { cats: ['食費', '外食'], split: { A: 8000, B: 5000 }, notes: [] };
const e = (o: Partial<FinEntry> = {}): FinEntry => ({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'A', ps: 5000, desc: 'スーパー', cat: '食費', ...o });

describe('the entry form (the phone’s outputs, unchanged)', () => {
  it('a new draft: mine, the first category, following the default; saved with the payer’s default share', () => {
    const d = newDraft('B', '2026-11-20', cfg);
    expect(d).toMatchObject({ payer: 'B', cat: '食費', held: null });
    expect(entryFromDraft({ ...d, amt: '1,200' }, 'x1', cfg)).toEqual({ id: 'x1', k: 'x', d: '2026-11-20', amt: 1200, payer: 'B', ps: 5000, desc: '', cat: '食費' });
    expect(entryFromDraft({ ...d, payer: 'A', amt: '1000' }, 'x1', cfg)?.ps).toBe(8000);
  });
  it('refuses a missing, zero, junk or over-1億 amount; takes the bounds and a typed comma', () => {
    const d = newDraft('A', '2026-11-20', cfg);
    for (const amt of ['', '0', 'abc', '-5', '100,000,001']) expect(entryFromDraft({ ...d, amt }, 'x', cfg)).toBeNull();
    expect(['1', '100,000,000', ' 1,250 ', '￥１，２００'].map(draftYen)).toEqual([1, 100_000_000, 1250, 1200]);
  });
  it('a note saved trimmed; no category configured: blank', () => {
    expect(entryFromDraft({ ...newDraft('A', '2026-11-20', cfg), amt: '5', desc: '  ランチ ' }, 'x', cfg)?.desc).toBe('ランチ');
    expect(newDraft('A', '2026-11-20', { cats: [] }).cat).toBe('');
  });
  it('an edit keeps its share pinned (a payer switch keeps it) and drops a delete', () => {
    const d = draftOf({ from: 'entry', e: e({ ps: 7000, del: 5 }) }, cfg);
    expect(d.held).toEqual({ mode: 'custom', pct: 70, ps: 7000 });
    expect(entryFromDraft({ ...d, payer: 'B' }, 'e1', cfg)).toEqual({ id: 'e1', k: 'x', d: '2026-11-03', amt: 1000, payer: 'B', ps: 7000, desc: 'スーパー', cat: '食費' });
  });
  it('a settlement saves share 0 and no category', () => {
    const d = draftOf({ from: 'entry', e: e({ k: 's', ps: 0, desc: '', cat: '' }) }, cfg);
    expect(entryFromDraft(d, 'e1', cfg)).toMatchObject({ k: 's', ps: 0, cat: '' });
  });
  it('a refund (the desk\'s negative expense): its size in the box, marked refund; saved negative, edits and all; an expense never marked', () => {
    const d = draftOf({ from: 'entry', e: e({ amt: -1200, ps: 7000 }) }, cfg);
    expect(d).toMatchObject({ amt: '1200', refund: true, held: { ps: 7000 } });
    expect(draftProblems(d)).toEqual([]);
    expect(entryFromDraft(d, 'e1', cfg)).toEqual({ id: 'e1', k: 'x', d: '2026-11-03', amt: -1200, payer: 'A', ps: 7000, desc: 'スーパー', cat: '食費' });
    expect(entryFromDraft({ ...d, amt: '900', payer: 'B' }, 'e1', cfg)).toMatchObject({ amt: -900, payer: 'B' });
    expect(entryFromDraft({ ...d, amt: '-900' }, 'e1', cfg)).toBeNull();
    expect('refund' in draftOf({ from: 'entry', e: e() }, cfg)).toBe(false);
  });
  it('a recurring month opens empty when variable, following the default when blank', () => {
    const d = draftOf({ from: 'instance', d: { id: 't#2026-11', k: 'x', d: '2026-11-15', amt: 0, payer: 'B', ps: null, desc: '電気代', cat: '外食' } }, cfg);
    expect(d).toMatchObject({ amt: '', desc: '電気代', cat: '外食', held: null });
    // its category gone from Settings (removed or renamed, the cost left on it): the first one, never the gone one (a
    // save of it is refused); an add the record refused for it alike, a refund's size marked
    expect(draftOf({ from: 'instance', d: { id: 't#2026-11', k: 'x', d: '2026-11-15', amt: 0, payer: 'B', ps: null, desc: '電気代', cat: '光熱費' } }, cfg).cat).toBe('食費');
    expect(draftOf({ from: 'instance', d: e({ amt: -800, cat: '光熱費' }) }, cfg)).toMatchObject({ amt: '800', refund: true, cat: '食費' });
    // a fixed one with a pinned share: both shown, saved under the month's instance id
    const f = draftOf({ from: 'instance', d: { id: 't#2026-11', k: 'x', d: '2026-11-05', amt: 1490, payer: 'B', ps: 7000, desc: '動画', cat: '' } }, cfg);
    expect(f).toMatchObject({ amt: '1490', cat: '食費', held: { mode: 'custom', ps: 7000 } });
    expect(entryFromDraft(f, 't#2026-11', cfg)).toMatchObject({ id: 't#2026-11', amt: 1490, ps: 7000, d: '2026-11-05' });
  });
});

describe('the payer switch', () => {
  it('keeps every typed field; an unset share follows the new payer’s default, a set one stays the payer’s', () => {
    const typed = { ...newDraft('A', '2026-11-20', cfg), amt: '1200', desc: 'ランチ', cat: '外食', d: '2026-10-02' };
    const switched = { ...typed, payer: 'B' as const };
    expect(switched).toMatchObject({ amt: '1200', desc: 'ランチ', cat: '外食', d: '2026-10-02' });
    expect([draftShare(typed, cfg), draftShare(switched, cfg)]).toEqual([8000, 5000]);
    const set = withShareText(typed, '70')!;
    expect(draftShare({ ...set, payer: 'B' }, cfg)).toBe(7000);
  });
});

describe('the desk’s share box and its settlement', () => {
  it('a share shown exact to its basis points; typed whole, with %, full-width or to two decimals; junk refused', () => {
    expect([8000, 3333, 5000, 0, 10000].map(shareText)).toEqual(['80', '33.33', '50', '0', '100']);
    const d = newDraft('A', '2026-11-20', cfg);
    expect(['60', '60%', '６０％', '33.33', ' 0 ', '100'].map((s) => draftShare(withShareText(d, s)!, cfg))).toEqual([6000, 6000, 6000, 3333, 0, 10000]);
    for (const s of ['', 'abc', '101', '-5', '33.333', '50,5']) expect(withShareText(d, s)).toBeNull();
  });
  it('a default share never rounded through the box (3333 stays 3333: the old dialog saved 3300)', () => {
    const c = { ...cfg, split: { A: 3333, B: 5000 } };
    const d = { ...newDraft('A', '2026-11-20', c), amt: '1000' };
    expect(entryFromDraft(withShareText(d, shareText(draftShare(d, c)))!, '', c)?.ps).toBe(3333);
  });
  it('the old dialog’s outputs where it agreed: default share, the payer’s share typed, a settlement', () => {
    const d = { ...newDraft('A', '2026-11-04', cfg), amt: '￥１，２００', desc: 'ランチ', cat: '' };
    expect(entryFromDraft(d, '', { split: { A: 6000, B: 5000 } })).toEqual({ id: '', k: 'x', d: '2026-11-04', amt: 1200, payer: 'A', ps: 6000, desc: 'ランチ', cat: '' });
    expect(entryFromDraft(withShareText({ ...d, payer: 'B' }, '30')!, '', cfg)).toMatchObject({ payer: 'B', ps: 3000 });
    const s = settleDraft({ payer: 'B', amt: 4321 }, 'A', '2026-11-04', '精算');
    expect(entryFromDraft(s, '', cfg)).toEqual({ id: '', k: 's', d: '2026-11-04', amt: 4321, payer: 'B', ps: 0, desc: '精算', cat: '' });
    expect(settleDraft(null, 'A', '2026-11-04', '精算')).toMatchObject({ payer: 'A', amt: '', k: 's' });
  });
  it('the yen breakdown is finSplit of the saved share (the two parts add back)', () => {
    const d = withShareText({ ...newDraft('A', '2026-11-04', cfg), amt: '1001' }, '33.33')!;
    const p = finSplit(draftYen(d.amt)!, draftShare(d, cfg));
    expect(p).toEqual({ payerYen: Math.round(1001 * 3333 / 10000), otherYen: 1001 - Math.round(1001 * 3333 / 10000) });
  });
});

describe('what a save refuses', () => {
  it('the amount, then the date, in the form’s order; none: saved', () => {
    const d = newDraft('A', '2026-11-20', cfg);
    expect(draftProblems(d)).toEqual(['amt']);
    expect(draftProblems({ ...d, d: '' })).toEqual(['amt', 'd']);
    expect(draftProblems({ ...d, amt: '5', d: '2026-02-30' })).toEqual(['d']);
    expect(entryFromDraft({ ...d, amt: '5', d: '' }, 'x', cfg)).toBeNull();
    expect(draftProblems({ ...d, amt: '5' })).toEqual([]);
  });
});

describe('the amount box (both phone forms)', () => {
  it('grouped off focus; anything not an amount as typed', () => {
    expect(['7300', '７３００', '¥7,300', '100000000', '', 'abc', '100,000,001'].map(groupedAmount)).toEqual(['7,300', '7,300', '7,300', '100,000,000', '', 'abc', '100,000,001']);
    // typed on after the grouping: never a comma read as a decimal point (`7,3001` is ¥7 to parseYen)
    expect(['7,3001', '7,300', '¥12,000', '73001', '1,2', 'a,b'].map(typedAmount)).toEqual(['73001', '7,300', '¥12,000', '73001', '12', 'a,b']);
  });
  it('a refusal past 1億 is its own (the form says the bound), any other is bad', () => {
    const max = t('fin.form.amountMax'), bad = t('fin.form.amountError', { example: '1250' });
    expect(['100000001', '100,000,002', 'abc', '0', ''].map((a) => amountMessage(a))).toEqual([max, max, bad, bad, bad]);
    expect([amountMessage('100000001', true), amountMessage('abc', true)]).toEqual([max, t('fin.err.tplAmount')]);
  });
  it('the discard question’s measure: the grouping alone is no change', () => {
    const d = newDraft('A', '2026-11-20', cfg);
    expect(sameTyped({ ...d, amt: '7,300' }, { ...d, amt: '7300' })).toBe(true);
    expect(sameTyped({ ...d, amt: '7,301' }, { ...d, amt: '7300' })).toBe(false);
  });
});
