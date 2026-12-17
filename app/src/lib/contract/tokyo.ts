// Tokyo's calendar day of an instant, for the record's rules (contract/record.ts) and the app (time/dates.ts re-exports
// it). Asia/Tokyo is UTC+9 with no DST, so a fixed offset is exact. Pure.
import type { LocalDate } from '../types.ts';

export const ZONE_OFFSET_MS = 9 * 60 * 60 * 1000;
/** A day in ms (Tokyo's has no DST: every one this long). */
export const DAY_MS = 24 * 60 * 60 * 1000;
/** A minute in ms. */
export const MIN_MS = 60_000;

/** A UTC date's `YYYY-MM-DD`. */
export function ymd(d: Date): LocalDate {
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const LOCAL_DAY = new Map<number, LocalDate>();
/** Epoch ms → local date in Asia/Tokyo. */
export function localDateAt(ms: number): LocalDate {
  const day = Math.floor((ms + ZONE_OFFSET_MS) / DAY_MS);
  let d = LOCAL_DAY.get(day);
  if (d === undefined) LOCAL_DAY.set(day, (d = ymd(new Date(day * DAY_MS))));
  return d;
}

/** The first Tokyo midnight after `ms` (epoch ms): when the day holding it ends. */
export const tokyoMidnightAfter = (ms: number): number => (Math.floor((ms + ZONE_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - ZONE_OFFSET_MS;

/** Epoch ms → the clock in Asia/Tokyo, `02:41`; `pad: false` `2:41`. */
export function clockAt(ms: number, { pad = true }: { pad?: boolean } = {}): string {
  const s = new Date(ms + ZONE_OFFSET_MS).toISOString().slice(11, 16);
  return pad || s[0] !== '0' ? s : s.slice(1);
}

/** A `YYYY-MM-DD`'s day number (days since 1970-01-01): calendar arithmetic without Date's zone. */
export const dayNum = (d: string): number => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / DAY_MS);
/** dayNum's inverse. */
export const dateOfDayNum = (n: number): LocalDate => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** Tokyo's 00:00 on `date` (epoch ms). (live-protocol.ts keeps its own tokyoDayNum and dayStart: a change to that file's
 *  code is a LIVE_REV, compat.test.) */
export const tokyoMidnightOf = (date: LocalDate): number => dayNum(date) * DAY_MS - ZONE_OFFSET_MS;
/** Epoch ms of a Tokyo wall-clock time on `date` (no check of the date: time/dates.ts jstMs checks). */
export const tokyoMs = (date: LocalDate, hour: number, minute: number): number => tokyoMidnightOf(date) + (hour * 60 + minute) * MIN_MS;
const HOUR_MS = 60 * MIN_MS;
/** An instant's Tokyo hour count (hours since the epoch on Tokyo's clock: changes on the hour there). */
export const tokyoHourNum = (ms: number): number => Math.floor((ms + ZONE_OFFSET_MS) / HOUR_MS);
/** An instant's hour of the day in Tokyo, 0–23 (Date's getUTCHours of the shifted instant, before 1970 too). */
export const tokyoHour = (ms: number): number => ((tokyoHourNum(ms) % 24) + 24) % 24;

/** A month `YYYY-MM` `n` months on (n < 0: back), no check of the month (finance/dates.ts shiftMonth checks). */
export function addMonths(month: string, n: number): string {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((((i % 12) + 12) % 12) + 1).padStart(2, '0')}`;
}
/** A month's days, `YYYY-MM`: 28–31, February's by the Gregorian leap rule. */
export function daysInMonth(month: string): number {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  if (m === 2) return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}
/** The calendar day `n` days after `date` (n < 0: before); a date not `YYYY-MM-DD` throws. */
export function addDays(date: string, n: number): LocalDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid LocalDate: ${date}`);
  return dateOfDayNum(dayNum(date) + n);
}
/** ISO weekday of a `YYYY-MM-DD`: 1 = Monday … 7 = Sunday (1970-01-01, day 0, a Thursday). */
export const isoWeekday = (date: string): number => ((((dayNum(date) + 3) % 7) + 7) % 7) + 1;
/** The calendar day after `date`. */
export const nextDay = (date: string): LocalDate => addDays(date, 1);
/** The calendar day before `date`. */
export const prevDay = (date: string): LocalDate => addDays(date, -1);

/** A day of a month's calendar: its date, day of the month, and whether it is that month's (else a lead or tail). */
export interface MonthDay { date: LocalDate; d: number; inMonth: boolean }
/** A month's calendar (`YYYY-MM`; ボット's two, docs/bots.md): its whole weeks, Monday first. */
export function monthWeeks(month: string): MonthDay[][] {
  const first = dayNum(`${month}-01`);
  const weeks: MonthDay[][] = [];
  for (let n = first - ((first + 3) % 7); dateOfDayNum(n).slice(0, 7) <= month; n += 7) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const date = dateOfDayNum(n + i);
      return { date, d: Number(date.slice(8, 10)), inMonth: date.startsWith(month) };
    }));
  }
  return weeks;
}
/** A date's month and the next (`YYYY-MM` each): the calendars' 11月 · 12月. */
export function twoMonths(today: LocalDate): [string, string] {
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  return [today.slice(0, 7), m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`];
}
