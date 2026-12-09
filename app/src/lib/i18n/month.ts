// Month names and headings (お金's MonthNav is on /money's first load: kept apart from format.ts, which would
// bring every date shape with it). `locale`: the app's language, else a part's own (お金's: components/finance/
// lang.svelte.ts).
import { i18n, type Locale } from './index.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A month's name (1…12): `3月` / `Mar`; `long` its English name in full (`March`). */
export const monthName = (m: number, { long = false, locale = i18n.locale }: { long?: boolean; locale?: Locale } = {}): string =>
  locale === 'ja' ? `${m}月` : long ? MONTHS[m - 1] : MONTHS[m - 1].slice(0, 3);
/** A month of a `YYYY-MM(-DD)`: `2027年3月` / `Mar 2027`; `year: false` `3月` / `Mar`; `long` its English name in full (a
 *  heading: `March 2027`, `March`). */
export function monthLabel(d: string, { year = true, long = false, locale = i18n.locale }: { year?: boolean; long?: boolean; locale?: Locale } = {}): string {
  const y = d.slice(0, 4), name = monthName(Number(d.slice(5, 7)), { long, locale });
  if (!year) return name;
  return locale === 'ja' ? `${y}年${name}` : `${name} ${y}`;
}
/** A month `YYYY-MM` as お金's heading (MonthNav, 定期's hint): `11月` / `November`, with the year when it isn't
 *  `thisMonth`'s (`2025年11月` / `November 2025`). */
export const monthHeading = (month: string, thisMonth: string, locale: Locale = i18n.locale): string =>
  monthLabel(month, { year: month.slice(0, 4) !== thisMonth.slice(0, 4), long: true, locale });
