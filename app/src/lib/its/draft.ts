// ボット → 保養所's draft (docs/bots.md): what the page edits, how it becomes a PUT /its/settings body, the stays (one
// at a time, or 日付's calendar: a month's nights, a weekday's column), 設定's folded rows and the facilities' 探す
// switches. Pure but for t().
import { GUESTS_MAX, GUESTS_MIN, MAX_DATES, MAX_DAYS_AHEAD, daysUntil, isDate, normName, type IntervalSec, type ItsSettings, type ItsSettingsInput } from './contract.ts';
import type { BookingRow, BookingState } from './bookings.ts';
import type { HotelParts, HotelRow } from './hotels.ts';
import { t } from '#lib/i18n/index.ts';
import '#lib/i18n/its.ts';
import { shortDay } from '#lib/i18n/when.ts';
import { localDateAt, monthWeeks, type MonthDay } from '#lib/contract/tokyo.ts';

// ---- The draft ----
/** What the page edits (paused is 開始 / 停止's, at once). */
export interface Draft {
  intervalSec: IntervalSec;
  dates: string[];
  guests: number;
  /** The allow-list: the facilities searched (a name in `skip` too is not). */
  search: string[];
  skip: string[];
  autoConfirm: boolean;
}

/** The saved settings as a draft. */
export function draftOf(s: ItsSettings): Draft {
  return { intervalSec: s.intervalSec, dates: [...s.dates], guests: s.guests, search: [...(s.search ?? [])], skip: [...s.skip], autoConfirm: s.autoConfirm };
}

/** Names unique by normName, the first spelling kept. */
function uniq(xs: readonly string[]): string[] {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = normName(x);
    return k !== '' && !seen.has(k) && (seen.add(k), true);
  });
}

const sortedNorm = (xs: string[]) => [...new Set(xs.map(normName))].sort().join('\n');
/** The same settings: dates, skips and the allow-list as sets (names by normName). */
export function sameDraft(a: Draft, b: Draft): boolean {
  return a.intervalSec === b.intervalSec && a.guests === b.guests && a.autoConfirm === b.autoConfirm
    && [...new Set(a.dates)].sort().join() === [...new Set(b.dates)].sort().join()
    && sortedNorm(a.skip) === sortedNorm(b.skip) && sortedNorm(a.search) === sortedNorm(b.search);
}

/** The PUT body: dates sorted, any that passed while the draft was open dropped (the Worker refuses those); the
 *  allow-list less the skipped (skipping wins); no priority (the app ranks no facility: every one searched alike; the
 *  Worker still wants the list, empty). */
export function toInput(d: Draft, baseUpdatedAt: number | null, now: number): ItsSettingsInput & { search: string[] } {
  const dates = [...new Set(d.dates)].filter((x) => daysUntil(x, now) >= 0).sort();
  const skipped = new Set(d.skip.map(normName));
  return {
    intervalSec: d.intervalSec, dates, guests: Math.min(GUESTS_MAX, Math.max(GUESTS_MIN, d.guests)), search: uniq(d.search).filter((n) => !skipped.has(normName(n))),
    skip: [...d.skip], priority: [], autoConfirm: d.autoConfirm, baseUpdatedAt
  };
}

// ---- The stays ----
type AddWhy = 'bad' | 'past' | 'far' | 'dup' | 'full';
/** A date added, or why not. */
export function addDate(d: Draft, date: string, now: number): { ok: true; draft: Draft } | { ok: false; why: AddWhy } {
  if (!isDate(date)) return { ok: false, why: 'bad' };
  const n = daysUntil(date, now);
  if (n < 0) return { ok: false, why: 'past' };
  if (n > MAX_DAYS_AHEAD) return { ok: false, why: 'far' };
  // a stay already past in Tokyo is hidden and never sent (toInput): it doesn't count, and goes from the draft here
  const live = d.dates.filter((x) => daysUntil(x, now) >= 0);
  if (live.includes(date)) return { ok: false, why: 'dup' };
  if (live.length >= MAX_DATES) return { ok: false, why: 'full' };
  return { ok: true, draft: { ...d, dates: [...live, date].sort() } };
}

export const removeDate = (d: Draft, date: string): Draft => ({ ...d, dates: d.dates.filter((x) => x !== date) });


/** The draft with these dates added (past ones let go, as addDate), up to MAX_DATES (`over`: how many didn't fit). */
export function addDates(d: Draft, dates: readonly string[], now: number): { draft: Draft; over: number } {
  const live = d.dates.filter((x) => daysUntil(x, now) >= 0);
  const add = dates.filter((x) => !live.includes(x) && daysUntil(x, now) >= 0 && daysUntil(x, now) <= MAX_DAYS_AHEAD);
  const room = Math.max(0, MAX_DATES - live.length);
  return { draft: { ...d, dates: [...live, ...add.slice(0, room)].sort() }, over: Math.max(0, add.length - room) };
}

// ---- 日付's calendar: this month or next, a cell a night (ジム's calendar's look) ----
/** A night's cell (contract/tokyo.ts monthWeeks): `on` in the draft; `live` settable (this month's, from tonight, not too
 *  far; else faint or blank, inert); `mark` what a booking says of it (要対応 action, 仮押さえ · 申込中 hold, 予約確定
 *  booked); `label` for VoiceOver. */
export interface NightCell extends MonthDay { today: boolean; live: boolean; on: boolean; mark: 'action' | 'hold' | 'booked' | null; label: string }
const MARK: Record<BookingState, NightCell['mark']> = { action: 'action', applying: 'hold', hold: 'hold', confirmed: 'booked', lapsed: null };
const MARK_RANK: NightCell['mark'][] = ['action', 'hold', 'booked'];
/** A month's whole weeks, Monday first, a cell a day (past nights faint, the months either side blank). */
export function nightGrid(month: string, d: Draft, now: number, rows: readonly BookingRow[] = []): NightCell[][] {
  const today = localDateAt(now);
  const on = new Set(d.dates);
  const marks = new Map<string, NightCell['mark']>();
  for (const b of rows) {
    const m = MARK[b.state], was = marks.get(b.date);
    if (m && (!was || MARK_RANK.indexOf(m) < MARK_RANK.indexOf(was))) marks.set(b.date, m);
  }
  return monthWeeks(month).map((w) => w.map((c): NightCell => {
    const n = daysUntil(c.date, now);
    const mark = marks.get(c.date) ?? null;
    const label = [shortDay(c.date), ...(c.date === today ? [t('its.cal.today')] : []), ...(on.has(c.date) ? [t('its.cal.on')] : []), ...(mark ? [t(`its.cal.mark.${mark}`)] : [])].join('、');
    return { ...c, today: c.date === today, live: c.inMonth && n >= 0 && n <= MAX_DAYS_AHEAD, on: on.has(c.date), mark, label };
  }));
}

/** A night tapped: in the draft, out of it; else added (or why not: 20 at most). */
export function toggleNight(d: Draft, date: string, now: number): { ok: true; draft: Draft } | { ok: false; why: AddWhy } {
  return d.dates.includes(date) ? { ok: true, draft: removeDate(d, date) } : addDate(d, date, now);
}

/** A weekday's column (0 = 月) tapped: any of its settable nights in the draft, all of them out (so a column the
 *  20-stay cap cut short still comes out at the next tap); else all added (up to 20). */
export function toggleColumn(d: Draft, grid: readonly NightCell[][], col: number, now: number): { draft: Draft; over: number } {
  const dates = grid.map((w) => w[col]).filter((c) => c.live).map((c) => c.date);
  if (dates.some((x) => d.dates.includes(x))) return { draft: { ...d, dates: d.dates.filter((x) => !dates.includes(x)) }, over: 0 };
  return addDates(d, dates, now);
}

/** 設定's folded rows' summaries (docs/bots.md): 施設 「探す12・除外4」, 間隔と人数 「15秒・2人」, 通知 「オフ・自動で確定」
 *  (this phone's push, `push`, then 自動で確定 while on). */
export function settingsSummary(d: Draft, p: Pick<HotelParts, 'search' | 'off'>, push: boolean): { hotels: string; detail: string; notify: string } {
  const every = d.intervalSec < 60 ? t('its.interval.s', { n: d.intervalSec }) : t('its.interval.m', { n: d.intervalSec / 60 });
  return {
    hotels: t('its.set.hotels', { n: p.search.length, off: p.off.length }), detail: [every, t('its.guestsN', { n: d.guests })].join('・'),
    notify: [t(push ? 'its.set.on' : 'its.set.off'), ...(d.autoConfirm ? [t('its.set.auto')] : [])].join('・')
  };
}

/** Which of 設定's rows a draft changed from where it began (each folded row says 未保存). */
export function changedParts(a: Draft, b: Draft): { dates: boolean; hotels: boolean; detail: boolean; notify: boolean } {
  const only = (x: Partial<Draft>) => sameDraft({ ...b, ...x }, b);
  return {
    dates: !only({ dates: a.dates }),
    hotels: !only({ search: a.search, skip: a.skip }),
    detail: !only({ intervalSec: a.intervalSec, guests: a.guests }),
    notify: a.autoConfirm !== b.autoConfirm
  };
}

/** Searched (on) or not (off), a facility at a time: off skips it; on lists it and un-skips it. */
export function setSearch(d: Draft, names_: readonly string[], on: boolean): Draft {
  const keys = new Set(names_.map(normName));
  const search = d.search.filter((s) => !keys.has(normName(s)));
  const skip = d.skip.filter((s) => !keys.has(normName(s)));
  return on
    ? { ...d, search: [...search, ...names_], skip }
    : { ...d, search, skip: [...skip, ...names_] };
}
export const toggleSearch = (d: Draft, r: Pick<HotelRow, 'name' | 'search'>): Draft => setSearch(d, [r.name], !r.search);
