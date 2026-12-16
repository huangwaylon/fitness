// contract/tokyo.ts's calendar arithmetic: day numbers across months, years and a leap day; a month's weeks.
import { describe, expect, it, test } from 'vitest';
import { DAY_MS, ZONE_OFFSET_MS, addDays, addMonths, clockAt, dayNum, dateOfDayNum, daysInMonth, isoWeekday, localDateAt, monthWeeks, nextDay, prevDay, tokyoHour, tokyoHourNum, tokyoMidnightAfter, tokyoMidnightOf, tokyoMs, twoMonths } from './tokyo.ts';
import { mulberry32 } from '../random.ts';

test('dayNum and dateOfDayNum round-trip; next and previous days cross months, years and 29 February', () => {
  expect([dayNum('1970-01-01'), dayNum('2026-11-09')]).toEqual([0, 20766]);
  for (const d of ['1999-12-31', '2024-02-29', '2026-11-09']) expect(dateOfDayNum(dayNum(d))).toBe(d);
  expect([nextDay('2024-02-28'), nextDay('2024-02-29'), nextDay('2025-02-28'), nextDay('2026-12-31')]).toEqual(['2024-02-29', '2024-03-01', '2025-03-01', '2027-01-01']);
  expect([prevDay('2027-01-01'), prevDay('2024-03-01')]).toEqual(['2026-12-31', '2024-02-29']);
});

test('monthWeeks: a month’s whole weeks, Monday first, the lead and tail marked; twoMonths: this and next', () => {
  const nov = monthWeeks('2026-11');
  expect(nov.length).toBe(6); // 11/1 is a Sunday: 10/26–12/6
  expect([nov[0][0], nov[0][6], nov[5][6]]).toEqual([{ date: '2026-10-26', d: 26, inMonth: false }, { date: '2026-11-01', d: 1, inMonth: true }, { date: '2026-12-06', d: 6, inMonth: false }]);
  expect(monthWeeks('2027-02').length).toBe(4); // 2/1 a Monday, 2/28 a Sunday
  const leap = monthWeeks('2028-02'); // a leap February: 2/29 a Tuesday, 3/1–5 its tail
  expect([leap.length, leap[4][1], leap[4][2].inMonth]).toEqual([5, { date: '2028-02-29', d: 29, inMonth: true }, false]);
  expect(monthWeeks('2026-12').at(-1)![6].date).toBe('2027-01-03');
  expect([twoMonths('2026-11-14'), twoMonths('2026-12-31')]).toEqual([['2026-11', '2026-12'], ['2026-12', '2027-01']]);
});

test('isoWeekday (Monday 1 … Sunday 7), addDays refuses a malformed date, Tokyo midnight after an instant, clockAt padded or not', () => {
  expect(['2026-11-09', '2026-11-14', '2026-11-15', '1970-01-01', '1969-12-29'].map(isoWeekday)).toEqual([1, 6, 7, 4, 1]);
  for (const bad of ['2026-11-9', '', '2026/11/09', '2026-11-09T00:00', ' 2026-11-09', 'abcd-ef-gh']) expect(() => addDays(bad, 1), bad).toThrow();
  const noon = Date.parse('2026-11-09T12:00:00+09:00'), midnight = Date.parse('2026-11-10T00:00:00+09:00');
  expect([tokyoMidnightAfter(noon), tokyoMidnightAfter(midnight)]).toEqual([midnight, midnight + DAY_MS]);
  const early = Date.parse('2026-11-09T02:41:00+09:00');
  expect([clockAt(early), clockAt(early, { pad: false }), clockAt(noon, { pad: false })]).toEqual(['02:41', '2:41', '12:00']);
});

// S-05: the helpers the stragglers moved onto, each against the expression it replaced, at the edges that matter
// (JST midnight = 15:00 UTC, month and year ends, the leap rule's centuries) and over seeded random instants.
describe('the Tokyo helpers are the expressions they replaced (property, seeded)', () => {
  const r = mulberry32(20261216);
  const HOUR = 3_600_000;
  /** Instants around every edge: a JST midnight ±1 ms, month and year ends, 1970..2101, plus random ones. */
  const instants: number[] = [];
  for (const y of [1970, 1999, 2000, 2024, 2026, 2027, 2099, 2100, 2101])
    for (let m = 0; m < 12; m++) {
      const jstMid = Date.UTC(y, m, 1) - ZONE_OFFSET_MS;
      instants.push(jstMid - 1, jstMid, jstMid + 1, jstMid + HOUR - 1, Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1) - 1);
    }
  for (let i = 0; i < 4000; i++) instants.push(Math.floor(r() * Date.UTC(2101, 0, 1)));
  const dates = [...new Set(instants.map(localDateAt))];

  it('tokyoMidnightOf(date) = Date.UTC(y, m - 1, d) - ZONE_OFFSET_MS, and opens the day localDateAt says', () => {
    for (const d of dates) {
      const t = tokyoMidnightOf(d);
      expect(t).toBe(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - ZONE_OFFSET_MS);
      expect([localDateAt(t), localDateAt(t - 1)]).toEqual([d, prevDay(d)]);
    }
  });

  it('tokyoMs(date, h, m) = Date.UTC(y, m - 1, d, h, m) - ZONE_OFFSET_MS (todoDue’s), every hour and quarter', () => {
    for (const d of dates.slice(0, 300))
      for (let h = 0; h < 24; h++)
        for (const mi of [0, 15, 59]) expect(tokyoMs(d, h, mi)).toBe(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), h, mi) - ZONE_OFFSET_MS);
  });

  it('tokyoHour/tokyoHourNum = the hand-written hour (stars, weather, species), localDateAt the toISOString date', () => {
    for (const t of instants) {
      const shifted = new Date(t + ZONE_OFFSET_MS);
      expect(tokyoHour(t)).toBe(shifted.getUTCHours());
      // (stars' hand-written hour: the same for every instant since its epoch, Tokyo's 1970-01-01 09:00)
      if (t >= -ZONE_OFFSET_MS) expect(tokyoHour(t)).toBe(Math.floor((t + ZONE_OFFSET_MS) / 3_600_000) % 24);
      expect(tokyoHourNum(t)).toBe(Math.floor((t + ZONE_OFFSET_MS) / HOUR));
      expect(localDateAt(t)).toBe(shifted.toISOString().slice(0, 10));
      // (species' hourKey: the date of a Tokyo hour count)
      const h = tokyoHourNum(t);
      expect(dateOfDayNum(Math.floor(h / 24))).toBe(localDateAt(h * HOUR - ZONE_OFFSET_MS));
    }
  });

  it('addMonths = finance’s and health’s month steps; daysInMonth = Date.UTC’s and the leap rule, at every month', () => {
    const health = (d: string, k: number) => {
      const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 + k;
      return `${y + Math.floor(m / 12)}-${String((((m % 12) + 12) % 12) + 1).padStart(2, '0')}-01`;
    };
    for (let y = 1999; y <= 2101; y++)
      for (let m = 1; m <= 12; m++) {
        const month = `${y}-${String(m).padStart(2, '0')}`;
        expect(daysInMonth(month)).toBe(new Date(Date.UTC(y, m, 0)).getUTCDate());
        for (const k of [-25, -13, -12, -1, 0, 1, 11, 12, 13, 25]) expect(`${addMonths(month, k)}-01`).toBe(health(`${month}-15`, k));
      }
    expect([daysInMonth('1900-02'), daysInMonth('2000-02'), daysInMonth('2024-02'), daysInMonth('2100-02')]).toEqual([28, 29, 29, 28]);
    expect([addMonths('2026-12', 1), addMonths('2027-01', -1), addMonths('2026-01', -13)]).toEqual(['2027-01', '2026-12', '2024-12']);
  });
});
