import { expect, test } from 'vitest';
import { dateOn, headDate, listSpan } from './tripDates.ts';

test('a trip\'s dates: dateOn a day on, no weekday; listSpan the month again only when it changes; headDate 日程\'s heading', () => {
  expect([dateOn('2027-02-28', 1, 'ja'), dateOn('2027-02-28', 1, 'en'), dateOn('2027-01-01', -1, 'en')]).toEqual(['3/1', 'Mar 1', 'Dec 31']);
  expect(listSpan('2027-02-11', '2027-02-16', 'ja')).toBe('2月11日（木）〜16日（火）');
  expect(listSpan('2027-02-27', '2027-03-02', 'ja')).toBe('2月27日（土）〜3月2日（火）');
  expect(listSpan('2027-02-11', '2027-02-16', 'en')).toBe('Thu, Feb 11 – Tue, Feb 16');
  expect([headDate('2027-02-13', 'ja'), headDate('2027-02-13', 'en')]).toEqual(['2/13（土）', 'Sat, Feb 13']);
});
