// The money app's months, on Tokyo's calendar (contract/tokyo.ts): an entry's date is a plain `YYYY-MM-DD`, a month a
// `YYYY-MM` (contract/finance.ts isMonthKey), and every step here is string or number arithmetic, never a Date in the
// device's zone (a local Date shifts a day west of UTC). Pure.
import { isMonthKey } from '../contract/finance.ts';
import { addMonths, daysInMonth } from '../contract/tokyo.ts';

const pad = (n: number): string => String(n).padStart(2, '0');

/** A month's number, 1–12 (a template's `months` list holds these), or null for anything not a month. */
export const monthNumber = (month: unknown): number | null => (isMonthKey(month) ? Number(month.slice(5, 7)) : null);

/** A month `n` months on (n < 0: back); '' for anything not a month. */
export const shiftMonth = (month: string, n: number): string => (isMonthKey(month) ? addMonths(month, n) : '');

/** A day of a month as its date, clamped to the month's last (a template's 31st is February's 28th or 29th, never
 *  March's 3rd); a day that isn't an integer is the 1st. '' for anything not a month. */
export function dayInMonth(month: string, day: number): string {
  if (!isMonthKey(month)) return '';
  const d = Math.min(Math.max(Number.isInteger(day) ? day : 1, 1), daysInMonth(month));
  return `${month}-${pad(d)}`;
}
