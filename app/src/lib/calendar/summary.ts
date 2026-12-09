// The calendar's tallies (docs/calendar.md "The board"): a day's ○ · △ · ✕ · 未入力, its tint, ◎; the best days
// (候補日); who has answered; the dates as the board writes them. Pure (the locale handed in).
import { markAt, type CalData, type CalMark, type CalMember } from '#lib/contract/calendar.ts';
import type { Locale } from '#lib/i18n/state.svelte.ts';
import { formatDate, md, weekdayOf } from '#lib/i18n/format.ts';
import { pick } from '#lib/i18n/pair.ts';
import { jpHoliday } from './jpHolidays.ts';

export interface DayTally { o: number; a: number; x: number; none: number }

/** A day's counts over every member (未入力: no mark that day). */
export function dayTally(data: CalData, date: string): DayTally {
  const n: DayTally = { o: 0, a: 0, x: 0, none: 0 };
  for (const { id } of data.members) {
    const v = markAt(data.marks[id] ?? {}, date);
    if (v) n[v]++;
    else n.none++;
  }
  return n;
}

/** Everyone answered ○ (◎). */
export const allIn = (t: DayTally): boolean => t.o > 0 && t.a + t.x + t.none === 0;

/** A results cell's tint by the ○ share: 0 under half, 1 from half, 2 from three quarters, 3 everyone. */
export function tintOf(t: DayTally): 0 | 1 | 2 | 3 {
  const all = t.o + t.a + t.x + t.none, s = all ? t.o / all : 0;
  return s >= 1 ? 3 : s >= 0.75 ? 2 : s >= 0.5 ? 1 : 0;
}

export interface BestDay extends DayTally { date: string }

/** 候補日: the days from `today` on across every month, most ○ first, then most △, then the earliest; a day nobody
 *  answered ○ or △ is none. */
export function bestDays(data: CalData, dates: readonly string[], today: string, n = 5): BestDay[] {
  return dates
    .filter((d) => d >= today)
    .map((date) => ({ date, ...dayTally(data, date) }))
    .filter((d) => d.o + d.a > 0)
    .sort((p, q) => q.o - p.o || q.a - p.a || (p.date < q.date ? -1 : 1))
    .slice(0, n);
}

/** A mark as the board draws it (beside its colour; read out by its word, calboard.mark.*). */
export const MARK_SIGN: Readonly<Record<CalMark, string>> = { o: '○', a: '△', x: '✕' };

/** The days a member has marked. */
export const markedDays = (data: CalData, id: string): number => Object.values(data.marks[id] ?? {}).reduce((s, r) => s + r.replace(/-/g, '').length, 0);

/** The members who have marked a day at least, and those who haven't, each in the calendar's order. */
export function answered(data: CalData): { done: CalMember[]; todo: CalMember[] } {
  const done: CalMember[] = [], todo: CalMember[] = [];
  for (const m of data.members) (markedDays(data, m.id) ? done : todo).push(m);
  return { done, todo };
}

/** A member's mark on a day ('' none). */
export const myMark = (data: CalData, id: string | null, date: string): CalMark | '' => (id ? markAt(data.marks[id] ?? {}, date) : '');

/** `1/16（土）` / `1/16 (Sat)`. */
export const shortDay = (date: string, l: Locale): string => (l === 'ja' ? `${md(date)}（${weekdayOf(date, l)}）` : `${md(date)} (${weekdayOf(date, l)})`);

/** `1月11日（月）成人の日` / `Mon, Jan 11 · Coming of Age Day` (formatDate's, in the shown language). */
export function dayName(date: string, l: Locale): string {
  const h = jpHoliday(date);
  return h ? `${formatDate(date)}${l === 'ja' ? '' : ' · '}${pick(h, l)}` : formatDate(date);
}

let enMonth: Intl.DateTimeFormat | undefined;
/** `2027年1月` / `January 2027`. */
export const monthName = (month: string, l: Locale): string =>
  l === 'ja' ? `${month.slice(0, 4)}年${Number(month.slice(5))}月` : (enMonth ??= new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })).format(new Date(`${month}-01T00:00:00Z`));
