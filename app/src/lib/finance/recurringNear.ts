// The recurring months a bank line may be (the bank import's suggestion, import/prepare.ts): recurring.ts's months,
// near a day. Apart from recurring.ts so the phones' first load (which carries that module whole) never carries this. Pure.
import { isMonthKey, type FinEntry, type FinTemplate } from '../contract/finance.ts';
import { shiftMonth } from './dates.ts';
import { fitsAmount, recurringRows, type FinDraft, type Ids } from './recurring.ts';

/** The days from `a` to `b` (`YYYY-MM-DD` each; negative when `b` is earlier), on the calendar, never a zone. @public
 *  (import/prepare.ts) */
export const daysBetween = (a: string, b: string): number => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

/** A month still to record near a day: the template, the month, its due date and how far the day is from it. */
export interface RecurringDue {
  template: FinTemplate;
  month: string;
  due: string;
  /** |days| from the due date to the day asked about. */
  off: number;
  draft: FinDraft;
  /** Its instance deleted (an import undone): recording it writes over that slot. */
  deleted: FinEntry | null;
}

/**
 * The recurring months not yet recorded whose due date is within `days` of `d` (a bank line's day: the month of `d` and
 * the ones either side, so a charge on the 2nd finds the 31st's), nearest first. `ids` as
 * recurringRows'; `yen`, when given, keeps only the costs it fits (fitsAmount: a variable cost fits any). The bank
 * import's suggestion. @public (import/prepare.ts)
 */
export function recurringNear(templates: readonly FinTemplate[], ids: Ids, d: string, days: number, yen?: number): RecurringDue[] {
  const m = d.slice(0, 7);
  if (!isMonthKey(m)) return [];
  const out: RecurringDue[] = [];
  for (const month of [shiftMonth(m, -1), m, shiftMonth(m, 1)])
    for (const r of recurringRows(templates, ids, month)) {
      if (!r.draft || (yen !== undefined && !fitsAmount(r.template, yen))) continue;
      const off = Math.abs(daysBetween(r.draft.d, d));
      if (off <= days) out.push({ template: r.template, month, due: r.draft.d, off, draft: r.draft, deleted: r.deleted });
    }
  return out.sort((a, b) => a.off - b.off);
}

