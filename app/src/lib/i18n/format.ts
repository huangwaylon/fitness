// Date and time formatting, one place for each shape. Dates are `YYYY-MM-DD` strings (calendar days, read
// in UTC so they never shift); stamps (sync, buys) are shown in Tokyo time.
import { i18n, t, type Locale } from './index.ts';
import { addDays, dateMs, isoWeekday, localDateAt } from '#lib/time/dates.ts';

/** `水` / `Wed`. */
export const weekdayOf = (d: string, locale: Locale = i18n.locale): string => t(`weekday.${isoWeekday(d)}`, undefined, locale);
/** `10/28` (both locales). */
export const md = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** A stamp's `10/28` on the phone's own clock, not Tokyo's (a saved offline map's date: read abroad). */
export const localMd = (ms: number): string => `${new Date(ms).getMonth() + 1}/${new Date(ms).getDate()}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A month's name (1…12): `3月` / `Mar`; `long` its English name in full (`March`). */
export const monthName = (m: number, { long = false }: { long?: boolean } = {}): string =>
  i18n.locale === 'ja' ? `${m}月` : long ? MONTHS[m - 1] : MONTHS[m - 1].slice(0, 3);
/** A month of a `YYYY-MM(-DD)`: `2027年3月` / `Mar 2027`; `year: false` `3月` / `Mar`; `long` its English name in full (a
 *  heading: `March 2027`, `March`). */
export function monthLabel(d: string, { year = true, long = false }: { year?: boolean; long?: boolean } = {}): string {
  const y = d.slice(0, 4), name = monthName(Number(d.slice(5, 7)), { long });
  if (!year) return name;
  return i18n.locale === 'ja' ? `${y}年${name}` : `${name} ${y}`;
}
/** A month `YYYY-MM` as お金's heading (MonthNav, 定期's hint): `11月` / `November`, with the year when it isn't
 *  `thisMonth`'s (`2025年11月` / `November 2025`). */
export const monthHeading = (month: string, thisMonth: string): string =>
  monthLabel(month, { year: month.slice(0, 4) !== thisMonth.slice(0, 4), long: true });
/** A week from its Monday: `10/26–11/1`. */
export const weekRange = (wk: string): string => t('kiroku.range', { a: md(wk), b: md(addDays(wk, 6)) });

let enDate: Intl.DateTimeFormat | undefined, enDateY: Intl.DateTimeFormat | undefined;
/** `10月28日（水）` / `Wed, Oct 28`; `year`: `2025年12月30日（火）` / `Tue, Dec 30, 2025`. */
export function formatDate(d: string, { year = false }: { year?: boolean } = {}): string {
  if (i18n.locale === 'ja') return `${year ? `${d.slice(0, 4)}年` : ''}${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日（${weekdayOf(d)}）`;
  const f = year
    ? (enDateY ??= new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }))
    : (enDate ??= new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }));
  return f.format(new Date(dateMs(d)));
}

/** A link's expiry (an ISO instant) as Tokyo's day: `2027/11/20` / `Nov 20, 2027`; '' for none. */
export function untilDate(exp: string, locale: Locale): string {
  const ms = Date.parse(exp);
  if (Number.isNaN(ms)) return '';
  const d = localDateAt(ms);
  return locale === 'ja' ? `${d.slice(0, 4)}/${md(d)}` : (enUntil ??= new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })).format(new Date(dateMs(d)));
}
let enUntil: Intl.DateTimeFormat | undefined;


const ZONE = 'Asia/Tokyo';
const hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONE });
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }); // YYYY-MM-DD
/** A stamp's 24 h Tokyo time: `21:04`. */
const timeOf = (at: number | string | Date): string => hm.format(new Date(at));

/** A sync time: 24 h Tokyo, prefixed with the date when it isn't `today`. */
export function formatSyncTime(iso: string | Date | null, today?: string): string {
  if (!iso) return t('sync.never');
  const dt = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(dt.getTime())) return t('sync.never');
  const day = ymd.format(dt);
  if (!today || day === today) return timeOf(dt);
  return `${formatDate(day)} ${timeOf(dt)}`;
}

/** A person's data counts as late (the tree popup's soft dot) once their last sync is this old. */
export const SYNC_LATE_MS = 6 * 3600_000;

/** When a person's data last arrived, for the tree popup's nameplate: `short` 「15:24」 today, 「きのう 21:10」, else
 *  「10/29」 (「—」 never); `text` the same in words for VoiceOver (「15:24 に とどいた」); `late` once older than
 *  SYNC_LATE_MS. */
export function lastSyncLine(iso: string | null, now: Date): { text: string; short: string; late: boolean } {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return { text: t('tree.neverSynced'), short: '—', late: true };
  const day = ymd.format(at), today = ymd.format(now);
  const late = now.getTime() - at.getTime() > SYNC_LATE_MS;
  if (day === today) return { text: t('tree.synced', { time: timeOf(at) }), short: timeOf(at), late };
  const y = t('tree.syncedYesterday', { time: timeOf(at) });
  if (day === addDays(today, -1)) return { text: t('tree.syncedOn', { when: y }), short: y, late };
  return { text: t('tree.syncedOn', { when: md(day) }), short: md(day), late };
}
