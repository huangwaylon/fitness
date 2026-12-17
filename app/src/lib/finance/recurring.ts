// Recurring costs: what a month says about each declaration (contract/finance.ts `fin_t`), never a schedule anything
// runs: every instance is an entry someone records, its id the template's and the month's (finInstanceId), so a second
// tap is a no-op; a deleted instance leaves its month to record again (written over the deleted slot). Pure.
import { finInstanceId, isFinYen, isMonthKey, type FinConfig, type FinEntry, type FinTemplate } from '../contract/finance.ts';
import { dayInMonth, monthNumber, shiftMonth } from './dates.ts';
import { defaultSplitFor } from './split.ts';

/** A month's entry a template would post: the form's draft. `amt` 0 for a variable cost (the form opens empty and a
 *  one-tap record refuses it: recordableEntry); `ps` null for "the payer's default". */
export type FinDraft = Omit<FinEntry, 'amt' | 'ps'> & { amt: number; ps: number | null };

/** Whether an entry is some month's instance of a recurring cost: its id `<template id>#YYYY-MM`. The id, not the
 *  templates (a deleted template's instances are still fixed costs). */
export const isRecurringInstance = (e: Pick<FinEntry, 'id'>): boolean => instanceOf(e.id) !== null;

/** An instance id's template and month (`<template id>#YYYY-MM`), or null for an id that isn't one. @public (the bank
 *  import's suggestions, lib/finance/import/prepare.ts) */
export function instanceOf(id: string): { tpl: string; month: string } | null {
  const j = id.lastIndexOf('#');
  return j > 0 && isMonthKey(id.slice(j + 1)) ? { tpl: id.slice(0, j), month: id.slice(j + 1) } : null;
}

/** A template's due date in a month: its day, clamped to the month's last (dates.ts dayInMonth). @public (import/) */
export const dueDate = (t: Pick<FinTemplate, 'day'>, month: string): string => dayInMonth(month, t.day);

/** Whether an amount is what a template costs: any for a variable cost (`amt` null), else exactly its own.
 *  @public (recurringNear.ts) */
export const fitsAmount = (t: Pick<FinTemplate, 'amt'>, yen: number): boolean => t.amt === null || t.amt === yen;

/** The entry a template would post for a month. */
export function instanceDraft(t: FinTemplate, month: string): FinDraft {
  return { id: finInstanceId(t.id, month), k: 'x', d: dueDate(t, month), amt: t.amt ?? 0, payer: t.payer, ps: t.ps, desc: t.desc, cat: t.cat };
}

/** Whether a template applies to a month: within `from`…`to` (inclusive; months compare as strings), then its months
 *  ([] every month). A deleted template applies to none. @public (import/) */
export function scheduledIn(t: FinTemplate, month: string): boolean {
  if (t.del !== undefined || !isMonthKey(month) || month < t.from || (t.to !== null && month > t.to)) return false;
  return t.months.length === 0 || t.months.includes(monthNumber(month)!);
}

/** What a month says about one template: whether it applies (`scheduled`), whether its instance is live
 *  (`recorded`), the instance deleted (`deleted`: recording it writes over that slot), and the draft to record (null:
 *  nothing to). */
export interface RecurringRow {
  template: FinTemplate;
  scheduled: boolean;
  recorded: boolean;
  deleted: FinEntry | null;
  draft: FinDraft | null;
}

/** The entries the ledger holds by id: the ledger's map itself (ledger.ts Ledger `all`), or the phone's unsent too. */
export type Ids = { get(id: string): FinEntry | undefined };

/**
 * Every template with what the month says about it, in the templates' order: the one derivation of what a month has
 * and hasn't recorded. `ids`: every entry the ledger holds, deleted ones too (a deleted instance is the slot a record
 * writes over: an import undone, or a record taken back, leaves the month to record again), and the phone's unsent
 * ones (a second tap can't duplicate). The template's day gates nothing: a cost is recordable all its month, the day
 * only dates the instance.
 */
export function recurringRows(templates: readonly FinTemplate[], ids: Ids, month: string): RecurringRow[] {
  return templates.map((template) => {
    const scheduled = scheduledIn(template, month);
    const e = isMonthKey(month) ? ids.get(finInstanceId(template.id, month)) : undefined;
    const recorded = !!e && e.del === undefined, deleted = e && !recorded ? e : null;
    return { template, scheduled, recorded, deleted, draft: scheduled && !recorded ? instanceDraft(template, month) : null };
  });
}

/** The drafts a month is still missing, in the templates' order: drafts, not entries (no total counts them). */
export const unpaidRecurring = (templates: readonly FinTemplate[], ids: Ids, month: string): FinDraft[] =>
  recurringRows(templates, ids, month).flatMap((r) => (r.draft ? [r.draft] : []));

/** The entry one tap would write, its share the template's or else the PAYER's default (never an even split on an
 *  80/20 config); null when the form has to open instead (a variable amount, a bad date, no category or one Settings
 *  no longer has: Settings' "rows as they are" leaves a cost on a removed or renamed one, and the record refuses a new
 *  entry of it, contract/finCats.ts). */
export function recordableEntry(draft: FinDraft, config: Pick<FinConfig, 'split' | 'cats'>): FinEntry | null {
  if (!isFinYen(draft.amt) || !config.cats.includes(draft.cat) || !draft.d) return null;
  return { ...draft, ps: draft.ps ?? defaultSplitFor(config, draft.payer) };
}

/** A template retired as of `month` (its last month the one before: `to` is inclusive), never deleted: a new id
 *  would read every month it already posted as unrecorded. */
export const retiredTemplate = (t: FinTemplate, month: string): FinTemplate => ({ ...t, to: shiftMonth(month, -1) });
/** A retired template brought back. */
export const restoredTemplate = (t: FinTemplate): FinTemplate => ({ ...t, to: null });
/** Whether a cost was stopped (not the same as "not this month": a quarterly cost out of its quarter isn't). */
export const isRetired = (t: FinTemplate): boolean => t.to !== null;
