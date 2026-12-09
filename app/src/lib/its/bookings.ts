// ボット → 保養所's bookings (docs/bots.md): one row a stay and facility still ahead (要対応 · 申込中 · 仮押さえ · 予約確定),
// what a person must do (the hold's deadline, the mail) and the human_needed codes in words. Pure but for t().
import { HOLD_SEC, HUMAN_NEEDED_DETAILS, daysUntil, normName, type BookingEntry, type ItsEvent, type ItsStatus } from './contract.ts';
import { t } from '#lib/i18n/index.ts';
import '#lib/i18n/its.ts';
import '#lib/i18n/bots.ts';
import { neverOr } from '#lib/i18n/when.ts';
import { DAY_MS, MIN_MS } from '#lib/contract/tokyo.ts';

/** `13:10` on `today` (Tokyo), else `11/12（木）8:00` (i18n/when.ts); none: まだ. */
export const timeOn = (ms: number | null, today: string): string => neverOr(ms, Date.parse(`${today}T12:00:00+09:00`));

export type BookingState = 'action' | 'applying' | 'hold' | 'confirmed' | 'lapsed';
const STATE_ORDER: Record<BookingState, number> = { action: 0, applying: 1, hold: 2, confirmed: 3, lapsed: 4 };
/** The human_needed codes the page words: the runner's (the contract's list, the push's too) and an older runner's. */
const NEEDS = [...HUMAN_NEEDED_DETAILS, 'leg_failed', 'bookings_unsynced', 'queue_failed'];
/** Why a person must finish the mail's 申込 (the runner held it but didn't apply). */
const BY_MAIL = ['near_date', 'auto_off', 'not_wanted', 'lease_stale', 'confirming_unacked', 'unmapped', 'fill_rejected', 'browser_busy', 'queue_failed', 'run_ended'];
/** A human_needed detail as the page words it: the code (an older runner's 「unmapped: 事業所名」 or 「leg_room_taken」
 *  read as its code), `other` when unknown. */
export function needOf(detail: string): string {
  const head = detail.split(':')[0].trim();
  const code = NEEDS.includes(head) ? head : head.startsWith('leg_') && NEEDS.includes(head.slice(4)) ? head.slice(4) : head;
  return NEEDS.includes(code) ? code : 'other';
}

export interface BookingRow {
  key: string; state: BookingState; date: string; hotel: string; label: string; detail: string;
  /** A live hold's time left (「あと18分ごろで無効」) or 「期限切れ」; null without one. */
  left: string | null;
  expired: boolean;
  /** What to do, a line a step (the mail). */
  steps: string[];
  /** What it costs, a line each, under the steps (doing nothing is free; a near stay's paid cancellation). */
  notes: string[];
}

/** 要対応 · 申込中 · 仮押さえ · 予約確定, one row a stay and facility still ahead: 要対応 for a failed leg or a
 *  human_needed event newer than any 予約確定 for it within the last 24 h (with why), else its furthest step. A hold
 *  not yet applied for shows its deadline (its `at` + HOLD_SEC), and a 要対応 one to finish by mail, the steps. A
 *  second hold on a night already 予約確定 elsewhere, once lapsed, is quiet: 期限切れ (「確定済みの日・期限切れ」),
 *  nothing to do. */
export function bookingRows(s: ItsStatus, today: string, now: number = s.now): BookingRow[] {
  const pairs = new Map<string, { date: string; hotel: string; entries: BookingEntry[]; need: ItsEvent | null }>();
  const pair = (date: string, hotel: string) => {
    const k = `${date}\n${normName(hotel)}`;
    let p = pairs.get(k);
    if (!p) pairs.set(k, (p = { date, hotel, entries: [], need: null }));
    return p;
  };
  for (const b of s.bookings) if (daysUntil(b.date, s.now) >= 0) pair(b.date, b.hotel).entries.push(b);
  for (const e of s.events) {
    if (e.kind !== 'human_needed' || !e.date || !e.hotel || daysUntil(e.date, s.now) < 0 || s.now - e.t > DAY_MS) continue;
    const p = pair(e.date, e.hotel);
    if (!p.need || e.t > p.need.t) p.need = e;
  }
  const confirmedNights = new Set(s.bookings.filter((b) => b.kind === 'confirmed').map((b) => b.date));
  const rows: BookingRow[] = [];
  for (const [key, p] of pairs) {
    const latest = (k: BookingEntry['kind']) => p.entries.filter((b) => b.kind === k).reduce<BookingEntry | null>((m, b) => (m && m.at >= b.at ? m : b), null);
    const done = latest('confirmed'), failed = latest('failed'), applying = latest('confirming'), hold = latest('hold');
    const since = done?.at ?? -Infinity;
    const needAt = Math.max(p.need && p.need.t > since ? p.need.t : -Infinity, failed && failed.at > since && s.now - failed.at <= DAY_MS ? failed.at : -Infinity);
    let state: BookingState, detail: string, why = '';
    if (needAt > -Infinity) {
      state = 'action';
      why = p.need && p.need.t === needAt ? needOf(p.need.detail ?? '') : 'leg_failed';
      detail = t(`its.need.${why}`);
    } else if (done) {
      state = 'confirmed';
      detail = done.number ? t('its.booking.number', { number: done.number }) : timeOn(done.at, today);
    } else if (applying) {
      state = 'applying';
      detail = timeOn(applying.at, today);
    } else if (hold) {
      state = 'hold';
      detail = t('its.booking.heldAt', { time: timeOn(hold.at, today) });
    } else continue;
    // a hold's deadline, while nothing came after it (applying, a number, a failure)
    const open = hold && !done && !(applying && applying.at >= hold.at) && !(failed && failed.at >= hold.at) && (state === 'hold' || BY_MAIL.includes(why));
    const end = open ? hold.at + HOLD_SEC * 1000 : null;
    const expired = end !== null && now >= end;
    if (expired && !done && confirmedNights.has(p.date)) {
      rows.push({ key, state: 'lapsed', date: p.date, hotel: p.hotel, label: t('its.booking.lapsed'), detail: t('its.booking.lapsedNight'), left: null, expired: true, steps: [], notes: [] });
      continue;
    }
    const left = end === null ? null : expired ? t('its.hold.expired') : t('its.hold.left', { n: Math.max(1, Math.ceil((end - now) / MIN_MS)) });
    const mail = state === 'action' && end !== null && !expired;
    const steps = mail ? [t('its.hold.mail', { hotel: p.hotel })] : [];
    const notes = mail ? [t('its.hold.free'), ...(daysUntil(p.date, now) < 10 ? [t('its.hold.paid')] : [])] : [];
    rows.push({ key, state, date: p.date, hotel: p.hotel, label: t(`its.booking.${state}`), detail, left, expired, steps, notes });
  }
  return rows.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.date.localeCompare(b.date) || a.hotel.localeCompare(b.hotel));
}
