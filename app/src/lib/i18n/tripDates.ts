// A trip's dates in the reader's locale (the list, 日程's day headings, a row on another date): '2月11日（木）〜16日（火）';
// 'Feb 10'; '2/11'. (Beside format.ts, which the bots' pages load: their font subset holds none of this.)
import type { Locale } from './index.ts';
import { addDays } from '#lib/time/dates.ts';
import { md, weekdayOf } from './format.ts';

const intls = new Map<string, Intl.DateTimeFormat>();
/** `date` (noon UTC) in `locale` with `o`, each formatter made once. */
function intl(date: string, locale: Locale, o: Intl.DateTimeFormatOptions): string {
  const k = locale + JSON.stringify(o);
  let f = intls.get(k);
  if (!f) intls.set(k, (f = new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-US', { ...o, timeZone: 'UTC' })));
  return f.format(Date.parse(`${date}T12:00:00Z`));
}
const SHORT_DAY = { weekday: 'short', month: 'short', day: 'numeric' } as const;

/** A YYYY-MM-DD `dd` days on (−1, 1), without its weekday: 'Feb 10', '2/10'. */
export const dateOn = (date: string, dd: number, locale: Locale): string => intl(addDays(date, dd), locale, { month: locale === 'ja' ? 'numeric' : 'short', day: 'numeric' });

/** A trip's span in the list: '2月11日（木）〜16日（火）' (the month again when it changes), 'Thu, Feb 11 – Tue, Feb 16'. */
export function listSpan(start: string, end: string, locale: Locale): string {
  if (locale !== 'ja') return `${intl(start, 'en', SHORT_DAY)} – ${intl(end, 'en', SHORT_DAY)}`;
  const m1 = Number(start.slice(5, 7)), m2 = Number(end.slice(5, 7));
  return `${m1}月${Number(start.slice(8, 10))}日（${weekdayOf(start, 'ja')}）〜${m2 !== m1 ? `${m2}月` : ''}${Number(end.slice(8, 10))}日（${weekdayOf(end, 'ja')}）`;
}

/** A day's date in 日程's heading: '2/13（土）', 'Sat, Feb 13'. */
export const headDate = (date: string, locale: Locale): string => (locale === 'ja' ? `${md(date)}（${weekdayOf(date, 'ja')}）` : intl(date, 'en', SHORT_DAY));
