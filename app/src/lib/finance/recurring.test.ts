// Recurring costs (finance/recurring.ts): the instance id and its
// draft, what a month says about each template (scheduled, recorded while live, a deleted one to record again, the draft), the one-tap record
// with the payer's default, retiring through `to`.
import { describe, expect, it } from 'vitest';
import { recurringNear } from './recurringNear.ts';
import { finTemplateOf, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
import { dueDate, fitsAmount, instanceDraft, instanceOf, isRecurringInstance, scheduledIn, isRetired, recordableEntry, recurringRows, restoredTemplate, retiredTemplate, unpaidRecurring } from './recurring.ts';

const tpl = (extra: Partial<FinTemplate> = {}): FinTemplate => ({ id: 'rent', desc: 'Rent', cat: 'Home', payer: 'A', amt: 90000, ps: null, months: [], day: 27, from: '2026-01', to: null, ...extra });
const entry = (id: string, extra: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-09-27', amt: 90000, payer: 'A', ps: 5000, desc: '', cat: 'Home', ...extra });
const T = Date.parse('2026-09-28T00:00:00Z');
/** The ledger's entries by id (recurring.ts Ids), each live. */
const idsOf = (ids: Iterable<string> = []) => new Map([...ids].map((id): [string, FinEntry] => [id, entry(id)]));

describe('the instance', () => {
  it('takes its id from the template and the month, never from what a person edits', () => {
    expect(instanceDraft(tpl({ desc: 'Rent (Aug)' }), '2026-09').id).toBe('rent#2026-09');
  });

  it('is the shape the form opens on, its day clamped to the month, a variable amount empty', () => {
    expect(instanceDraft(tpl({ ps: 8000 }), '2026-09')).toEqual({ id: 'rent#2026-09', k: 'x', d: '2026-09-27', amt: 90000, payer: 'A', ps: 8000, desc: 'Rent', cat: 'Home' });
    expect(instanceDraft(tpl({ day: 31 }), '2026-02').d).toBe('2026-02-28');
    expect(instanceDraft(tpl({ amt: null }), '2026-09').amt).toBe(0);
  });

  it('is told apart by its id alone, the last # deciding', () => {
    for (const id of ['rent#2026-09', 'gym#1999-01', 'a#b#2026-12']) expect(isRecurringInstance({ id }), id).toBe(true);
    for (const id of ['rent', '#2026-09', 'rent#2026-13', 'rent#2026-09-01', 'rent#', 'rent-2026-09', '0b9f7a52-3c1e-4d8a-9f00-1a2b3c4d5e6f']) expect(isRecurringInstance({ id }), id).toBe(false);
  });
});

describe('recurringRows', () => {
  const templates = [tpl(), tpl({ id: 'gym', desc: 'Gym', amt: 8000, payer: 'B', day: 1 })];
  const draftIds = (ids: Iterable<string>, month: string) => unpaidRecurring(templates, idsOf(ids), month).map((d) => d.id);

  it('answers for every template in order, even for a month that isn’t one', () => {
    expect(recurringRows(templates, idsOf(), '2026-09').map((r) => r.template.id)).toEqual(['rent', 'gym']);
    expect(recurringRows([], idsOf(), '2026-09')).toEqual([]);
    for (const month of ['', '2026-13', '2026-09-01']) {
      const rows = recurringRows(templates, idsOf(), month);
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => !r.scheduled && !r.recorded && !r.draft)).toBe(true);
    }
  });

  it('offers what the month has no entry for, before its day, past and future months alike', () => {
    expect(draftIds([], '2026-09')).toEqual(['rent#2026-09', 'gym#2026-09']);
    const [rent] = recurringRows(templates, idsOf(), '2026-09');
    expect(rent).toMatchObject({ scheduled: true, recorded: false });
    expect(rent.draft).toEqual(instanceDraft(templates[0], '2026-09'));
    expect(draftIds([], '2099-10')).toEqual(['rent#2099-10', 'gym#2099-10']);
  });

  it('counts a month recorded while its instance is live, unsent or not; a deleted one (an import undone) to record again over it; another month’s doesn’t', () => {
    const live = entry('rent#2026-09'), gone = entry('rent#2026-09', { del: T });
    expect(recurringRows(templates, new Map([[live.id, live]]), '2026-09')[0]).toMatchObject({ recorded: true, deleted: null, draft: null });
    const [again] = recurringRows(templates, new Map([[gone.id, gone]]), '2026-09');
    expect(again).toMatchObject({ recorded: false, deleted: gone, draft: { id: 'rent#2026-09' } });
    expect(recurringNear(templates, new Map([[gone.id, gone]]), '2026-09-27', 5, 90000).map((r) => [r.draft.id, r.deleted?.id])).toEqual([['rent#2026-09', 'rent#2026-09']]);
    expect(draftIds(['gym#2026-09'], '2026-09')).toEqual(['rent#2026-09']);
    expect(draftIds(['rent#2026-08'], '2026-09')).toContain('rent#2026-09');
  });

  it('honours the window (inclusive, as months) and the months list; a retired template stays listed', () => {
    const bounded = tpl({ from: '2026-04', to: '2026-08' });
    const at = (t: FinTemplate, m: string) => recurringRows([t], idsOf(), m)[0].scheduled;
    expect(['2026-03', '2026-04', '2026-08', '2026-09'].map((m) => at(bounded, m))).toEqual([false, true, true, false]);
    const quarterly = tpl({ months: [1, 4, 7, 10] });
    expect(['2026-01', '2026-04', '2026-02', '2026-12'].map((m) => at(quarterly, m))).toEqual([true, true, false, false]);
    const [state] = recurringRows([tpl({ to: '2026-08' })], idsOf(), '2026-09');
    expect(state).toMatchObject({ scheduled: false, draft: null, template: { id: 'rent' } });
    expect(at(tpl({ del: T }), '2026-09')).toBe(false);
  });
});

describe('recordableEntry', () => {
  const config = { split: { A: 8000, B: 2000 }, cats: ['Home', 'Food'] };

  it('takes a blank share from the PAYER’s default, keeps a pinned one (0 too)', () => {
    expect(recordableEntry(instanceDraft(tpl(), '2026-09'), config)?.ps).toBe(8000);
    expect(recordableEntry(instanceDraft(tpl({ payer: 'B' }), '2026-09'), config)?.ps).toBe(2000);
    expect(recordableEntry(instanceDraft(tpl({ ps: 0 }), '2026-09'), config)?.ps).toBe(0);
    expect(recordableEntry(instanceDraft(tpl(), '2026-09'), config)).toMatchObject({ id: 'rent#2026-09', d: '2026-09-27' });
  });

  it('refuses a variable cost (to the form), no category, a month that isn’t one', () => {
    expect(recordableEntry(instanceDraft(tpl({ amt: null }), '2026-09'), config)).toBeNull();
    expect(recordableEntry(instanceDraft(tpl({ cat: '' }), '2026-09'), config)).toBeNull();
    expect(recordableEntry(instanceDraft(tpl(), '2026-13'), config)).toBeNull();
  });

  it('refuses a category Settings no longer has (removed or renamed, the costs left on it): the form, to pick one, never a write the record refuses', () => {
    expect(recordableEntry(instanceDraft(tpl({ cat: 'Housing' }), '2026-09'), config)).toBeNull();
  });
});

describe('retiring and restoring', () => {
  it('a window over the new year, a months list across it, a cost retired in its first month (never ran)', () => {
    const at = (t: FinTemplate, m: string) => recurringRows([t], idsOf(), m)[0].scheduled;
    const winter = tpl({ from: '2025-11', to: '2026-02', months: [1, 12] });
    expect(['2025-11', '2025-12', '2026-01', '2026-02', '2026-12', '2027-01'].map((m) => at(winter, m))).toEqual([false, true, true, false, false, false]);
    const born = tpl({ from: '2026-09' });
    const gone = retiredTemplate(born, '2026-09');
    expect(gone.to).toBe('2026-08');
    expect(finTemplateOf(gone as unknown as Record<string, unknown>)).toEqual(gone);
    expect(['2026-08', '2026-09', '2026-10'].map((m) => at(gone, m))).toEqual([false, false, false]);
    expect(['2026-09', '2026-10'].map((m) => at(restoredTemplate(gone), m))).toEqual([true, true]);
  });

  it('a retired cost keeps every month it posted recorded, and the month before still offers its draft until recorded', () => {
    const t = retiredTemplate(tpl({ day: 31 }), '2026-03');
    const ids = idsOf(['rent#2026-01']);
    expect(recurringRows([t], ids, '2026-01')[0]).toMatchObject({ scheduled: true, recorded: true, draft: null });
    expect(recurringRows([t], ids, '2026-02')[0].draft).toMatchObject({ id: 'rent#2026-02', d: '2026-02-28' });
    expect(recurringRows([t], ids, '2026-03')[0]).toMatchObject({ scheduled: false, draft: null });
  });

  it('ends the template as of last month, keeping its id; restores by clearing `to`; never mutates', () => {
    const t = tpl();
    const r = retiredTemplate(t, '2026-09');
    expect(r).toEqual({ ...t, to: '2026-08' });
    expect(isRetired(r)).toBe(true);
    expect(retiredTemplate(t, '2026-01').to).toBe('2025-12');
    expect(restoredTemplate(r)).toEqual(t);
    expect(isRetired(t)).toBe(false);
    expect(t.to).toBeNull();
  });
});

describe('for the bank import’s suggestions', () => {
  it('an instance id read back; a due date clamped; a variable cost fits any amount', () => {
    expect(instanceOf('rent#2026-09')).toEqual({ tpl: 'rent', month: '2026-09' });
    expect(instanceOf('a#b#2026-09')).toEqual({ tpl: 'a#b', month: '2026-09' });
    for (const id of ['rent', '#2026-09', 'rent#2026-13', 'rent#202609']) expect(instanceOf(id), id).toBeNull();
    expect([dueDate(tpl({ day: 31 }), '2026-02'), dueDate(tpl({ day: 31 }), '2028-02'), dueDate(tpl(), '2026-09')]).toEqual(['2026-02-28', '2028-02-29', '2026-09-27']);
    expect([fitsAmount(tpl(), 90000), fitsAmount(tpl(), 90001), fitsAmount(tpl({ amt: null }), 1234)]).toEqual([true, false, true]);
    expect([scheduledIn(tpl({ from: '2026-10' }), '2026-09'), scheduledIn(tpl({ months: [3, 9] }), '2026-09'), scheduledIn(tpl({ to: '2026-08' }), '2026-09')]).toEqual([false, true, false]);
  });
  it('the months still to record near a day, nearest first: either side of a month’s turn, recorded or out of schedule none', () => {
    const rent = tpl(), gas = tpl({ id: 'gas', desc: 'Gas', amt: null, day: 1 }), q = tpl({ id: 'q', day: 28, months: [3, 6, 9, 12] });
    const near = recurringNear([rent, gas, q], idsOf(), '2026-09-29', 5);
    expect(near.map((r) => [r.draft.id, r.due, r.off])).toEqual([['q#2026-09', '2026-09-28', 1], ['rent#2026-09', '2026-09-27', 2], ['gas#2026-10', '2026-10-01', 2]]);
    // (recorded: never again; an amount given: only the costs it fits)
    expect(recurringNear([rent, gas], idsOf(['rent#2026-09']), '2026-09-29', 5).map((r) => r.draft.id)).toEqual(['gas#2026-10']);
    expect(recurringNear([rent, gas, q], idsOf(), '2026-09-29', 5, 1234).map((r) => r.draft.id)).toEqual(['gas#2026-10']);
    // (a charge early in the month finds last month's 31st)
    expect(recurringNear([tpl({ day: 31 })], idsOf(), '2026-11-02', 5).map((r) => r.month)).toEqual(['2026-10']);
    expect(recurringNear([rent], idsOf(), 'nope', 5)).toEqual([]);
  });
});
