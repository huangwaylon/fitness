// The months on Tokyo's calendar (finance/dates.ts), ported from the shared-expense app's dates tests.
import { describe, expect, it } from 'vitest';
import { dayInMonth, monthAt, monthNumber, shiftMonth } from './dates.ts';
import { isLocalDate } from '#lib/contract/api.ts';

describe('months', () => {
  it('shifts across years both ways, and never out of a short month', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-01', -13)).toBe('2024-12');
    expect(shiftMonth('2026-01', 25)).toBe('2028-02');
    expect(shiftMonth('2026-03', -1)).toBe('2026-02');
    expect(shiftMonth('2026-05', 0)).toBe('2026-05');
    for (const bad of ['', '2026-13', '2026-1', '2026-08-01', 'x']) expect(shiftMonth(bad, 1), bad).toBe('');
  });

  it('answers a month’s number, null for anything not a month', () => {
    expect([monthNumber('2026-01'), monthNumber('2026-12')]).toEqual([1, 12]);
    for (const bad of ['2026-00', '2026-13', '2026-08-01', '', null, undefined, 202608]) expect(monthNumber(bad), String(bad)).toBeNull();
  });

  it('clamps a day to the month’s last, February and leap years included', () => {
    expect(dayInMonth('2026-08', 5)).toBe('2026-08-05');
    expect(dayInMonth('2026-08', 31)).toBe('2026-08-31');
    expect(dayInMonth('2026-02', 31)).toBe('2026-02-28');
    expect(dayInMonth('2028-02', 31)).toBe('2028-02-29');
    expect(dayInMonth('2100-02', 29)).toBe('2100-02-28');
    expect(dayInMonth('2000-02', 30)).toBe('2000-02-29');
    expect(dayInMonth('2026-04', 31)).toBe('2026-04-30');
    expect([dayInMonth('2026-08', 0), dayInMonth('2026-08', 1.5), dayInMonth('2026-08', NaN)]).toEqual(['2026-08-01', '2026-08-01', '2026-08-01']);
    for (const bad of ['', '2026-13', '2026-08-01']) expect(dayInMonth(bad, 5)).toBe('');
  });
});

describe('the calendar, against the record’s own (a property over every month of three centuries)', () => {
  it('a template’s day is always a real date of its month, the 31st the month’s last; months shift as UTC dates do', () => {
    for (let y = 1900; y <= 2100; y++) {
      for (let m = 1; m <= 12; m++) {
        const month = `${y}-${String(m).padStart(2, '0')}`;
        const days = Array.from({ length: 31 }, (_, i) => dayInMonth(month, i + 1));
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        for (const [i, d] of days.entries()) {
          if (!isLocalDate(d) || d.slice(0, 7) !== month || Number(d.slice(8)) !== Math.min(i + 1, last)) throw new Error(`${month} ${i + 1}: ${d}`);
        }
        if (shiftMonth(shiftMonth(month, 13), -13) !== month || shiftMonth(month, 1) !== new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7)) throw new Error(month);
      }
    }
  });

  it('Tokyo’s month of an instant, not the device’s: it turns at 15:00 UTC on the last day, the year’s too', () => {
    expect(monthAt(Date.parse('2026-12-31T14:59:59.999Z'))).toBe('2026-12');
    expect(monthAt(Date.parse('2026-12-31T15:00:00.000Z'))).toBe('2027-01');
    expect(monthAt(Date.parse('2028-02-29T15:00:00.000Z'))).toBe('2028-03');
  });
});
