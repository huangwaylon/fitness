// Japan's holidays (calendar/jpHolidays.ts) against the Cabinet Office's lists for 2026–2028: the fixed days, Happy
// Mondays, the equinoxes, 振替休日 and 国民の休日; both languages.
import { describe, expect, it } from 'vitest';
import { calDates } from '#lib/contract/calendar.ts';
import { jpHoliday } from './jpHolidays.ts';

const year = (y: number) => calDates(Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`)).filter((d) => jpHoliday(d)).map((d) => `${d.slice(5)} ${jpHoliday(d)!.ja}`);

describe('jpHoliday', () => {
  it('2026', () => {
    expect(year(2026)).toEqual(['01-01 元日', '01-12 成人の日', '02-11 建国記念の日', '02-23 天皇誕生日', '03-20 春分の日', '04-29 昭和の日', '05-03 憲法記念日', '05-04 みどりの日', '05-05 こどもの日',
      '05-06 振替休日', '07-20 海の日', '08-11 山の日', '09-21 敬老の日', '09-22 国民の休日', '09-23 秋分の日', '10-12 スポーツの日', '11-03 文化の日', '11-23 勤労感謝の日']);
  });
  it('2027', () => {
    expect(year(2027)).toEqual(['01-01 元日', '01-11 成人の日', '02-11 建国記念の日', '02-23 天皇誕生日', '03-21 春分の日', '03-22 振替休日', '04-29 昭和の日', '05-03 憲法記念日', '05-04 みどりの日',
      '05-05 こどもの日', '07-19 海の日', '08-11 山の日', '09-20 敬老の日', '09-23 秋分の日', '10-11 スポーツの日', '11-03 文化の日', '11-23 勤労感謝の日']);
  });
  it('2028', () => {
    expect(year(2028)).toEqual(['01-01 元日', '01-10 成人の日', '02-11 建国記念の日', '02-23 天皇誕生日', '03-20 春分の日', '04-29 昭和の日', '05-03 憲法記念日', '05-04 みどりの日', '05-05 こどもの日',
      '07-17 海の日', '08-11 山の日', '09-18 敬老の日', '09-22 秋分の日', '10-09 スポーツの日', '11-03 文化の日', '11-23 勤労感謝の日']);
  });
  it('names in English; a plain day none; the Olympic moves', () => {
    expect(jpHoliday('2027-01-11')).toEqual({ ja: '成人の日', en: 'Coming of Age Day' });
    expect(jpHoliday('2027-01-12')).toBeNull();
    expect(jpHoliday('2021-07-23')?.ja).toBe('スポーツの日');
    expect(jpHoliday('2021-08-09')?.ja).toBe('振替休日');
  });
});
