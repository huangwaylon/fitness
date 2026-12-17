import { describe, expect, it } from 'vitest';
import { lastSyncLine, shortDay, SYNC_LATE_MS, untilDate, weekdayOf } from './format.ts';
import { monthHeading, monthLabel, monthName } from './month.ts';
import { i18n, loadEnglish, setLocale } from './index.ts';

// Tokyo is UTC+9: 2026-10-31T06:24Z = 15:24 JST on 10/31.
const now = new Date('2026-10-31T06:24:00Z');

describe('lastSyncLine (the tree popup)', () => {
  it('today: the time; yesterday: きのう and the time; older: the date; never: まだ', () => {
    expect(lastSyncLine('2026-10-31T05:10:00Z', now)).toEqual({ short: '14:10', late: false });
    expect(lastSyncLine('2026-10-30T12:10:00Z', now)).toEqual({ short: 'きのう 21:10', late: true });
    expect(lastSyncLine('2026-10-28T23:00:00Z', now)).toEqual({ short: '10/29', late: true });
    expect(lastSyncLine(null, now)).toEqual({ short: '—', late: true });
  });
  it('is late once the data is older than SYNC_LATE_MS', () => {
    expect(lastSyncLine(new Date(now.getTime() - SYNC_LATE_MS).toISOString(), now).late).toBe(false);
    expect(lastSyncLine(new Date(now.getTime() - SYNC_LATE_MS - 60_000).toISOString(), now).late).toBe(true);
  });
});

describe('monthLabel, monthName and monthHeading (one spelling: health, 記録, けっこんしき, お金)', () => {
  it('ja: 2027年3月, 3月; en: Mar 2027, Mar, a heading March 2027', async () => {
    setLocale('ja');
    expect([monthLabel('2027-03-14'), monthLabel('2027-03', { year: false }), monthLabel('2027-03', { long: true })]).toEqual(['2027年3月', '3月', '2027年3月']);
    expect([monthName(3), monthName(12, { long: true })]).toEqual(['3月', '12月']);
    setLocale('en');
    await loadEnglish(); // (the switch's load awaited, not polled: waitUntil's 1 s deadline races a loaded machine)
    expect([monthLabel('2027-03-14'), monthLabel('2027-09', { year: false }), monthLabel('2027-03', { long: true }), monthLabel('2027-03', { year: false, long: true })]).toEqual(['Mar 2027', 'Sep', 'March 2027', 'March']);
    expect([monthName(3), monthName(12, { long: true })]).toEqual(['Mar', 'December']);
    expect(weekdayOf('2026-11-09', 'ja')).toBe('月');
    // a short day: the date first in both
    expect([shortDay('2027-01-16'), shortDay('2027-01-16', 'ja')]).toEqual(['1/16 (Sat)', '1/16（土）']);
    setLocale('ja');
  });
  it('お金’s heading (MonthNav, 定期’s hint): the name in full, the year when it isn’t this one’s', async () => {
    setLocale('ja');
    expect([monthHeading('2026-11', '2026-12'), monthHeading('2025-11', '2026-12')]).toEqual(['11月', '2025年11月']);
    setLocale('en');
    await loadEnglish(); // (the switch's load awaited, not polled: waitUntil's 1 s deadline races a loaded machine)
    expect([monthHeading('2026-11', '2026-12'), monthHeading('2025-11', '2026-12')]).toEqual(['November', 'November 2025']);
    setLocale('ja');
  });
  it('a part’s own language (お金’s) over the app’s: `locale`', () => {
    setLocale('ja');
    expect([monthHeading('2025-11', '2026-12', 'en'), monthLabel('2027-03', { locale: 'en' }), monthName(3, { locale: 'en' })]).toEqual(['November 2025', 'Mar 2027', 'Mar']);
    expect(i18n.locale).toBe('ja');
  });
});

describe('untilDate (a link\'s expiry)', () => {
  it('Tokyo\'s day of the instant, in the locale; nothing for no date', () => {
    expect(untilDate('2027-11-19T16:00:00Z', 'ja')).toBe('2027/11/20');
    expect(untilDate('2027-11-19T14:59:00Z', 'en')).toBe('Nov 19, 2027');
    expect(untilDate('', 'ja')).toBe('');
    expect(untilDate('soon', 'en')).toBe('');
  });
});
