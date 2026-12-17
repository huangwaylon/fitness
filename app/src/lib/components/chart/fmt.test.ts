import { afterEach, describe, expect, it } from 'vitest';
import { rangeFor } from '#lib/model/health.ts';
import { loadEnglish, setLocale } from '#lib/i18n/index.ts';
import '#lib/i18n/kenkou.ts';
import { aheadGeo, deltaText, pctText, rangeLabel, signed, spokenRange, weekdayRow, xLabels } from './fmt.ts';

// 2026-11-14 is a Saturday; the plot ~285 pt wide (a 390-pt screen)
const TODAY = '2026-11-14';
const W = 285;

afterEach(() => setLocale('ja'));

describe('xLabels: the dates and weekdays under the axis', () => {
  it('1週: a weekday under every bar, the dates at their own cadence, today marked', () => {
    const l = xLabels(rangeFor('week', TODAY), W, TODAY);
    expect(l.map((x) => x.i)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(l.map((x) => x.wd)).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    expect(l.map((x) => x.text)).toEqual(['11/8', '', '11/10', '', '11/12', '', '11/14']);
    expect(l.map((x) => x.dow)).toEqual([7, undefined, undefined, undefined, undefined, undefined, 6]);
    expect(l.filter((x) => x.now).map((x) => x.i)).toEqual([6]);
  });
  it('1週 at 320 pt (~215 wide): still every weekday', () => {
    expect(xLabels(rangeFor('week', TODAY), 215, TODAY).filter((x) => x.wd)).toHaveLength(7);
  });
  it('1か月: a step of whole weeks from the newest, each by its date alone (no 「土」 under every one), today marked', () => {
    const l = xLabels(rangeFor('month', TODAY), W, TODAY);
    expect(l.map((x) => x.i)).toEqual([1, 8, 15, 22, 29]);
    expect(l.map((x) => x.text)).toEqual(['10/17', '10/24', '10/31', '11/7', '11/14']);
    expect(l.some((x) => x.wd !== undefined || x.dow !== undefined)).toBe(false);
    expect(l.filter((x) => x.now).map((x) => x.i)).toEqual([29]);
    expect([weekdayRow(rangeFor('week', TODAY)), weekdayRow(rangeFor('month', TODAY))]).toEqual([true, false]);
  });
  it('3か月 / 1年: no weekdays', () => {
    for (const p of ['quarter', 'year'] as const) {
      const l = xLabels(rangeFor(p, TODAY), W, TODAY);
      expect(l.length).toBeGreaterThan(1);
      expect(l.some((x) => x.wd !== undefined || x.dow !== undefined || x.now)).toBe(false);
    }
  });
  it('en: Sat, Sun', async () => {
    setLocale('en');
    await loadEnglish(); // (the switch's load awaited, not polled: waitUntil's 1 s deadline races a loaded machine)
    const l = xLabels(rangeFor('week', TODAY), W, TODAY);
    expect([l[0].wd, l[6].wd]).toEqual(['Sun', 'Sat']);
  });
});

describe('spokenRange: the chart’s range in words', () => {
  it('days with their weekdays (ja, en); weeks and months as shown', async () => {
    expect(spokenRange(rangeFor('week', '2026-11-13'), '2026-11-13')).toBe('11月7日（土）〜11月13日（金）');
    expect(spokenRange(rangeFor('quarter', TODAY), TODAY)).toMatch(/^\d+\/\d+〜11\/\d+$/);
    expect(spokenRange(rangeFor('year', TODAY), TODAY)).toBe('2025年12月〜2026年11月');
    // the years as rangeLabel's: across a year, or not this year's
    const cross = { ...rangeFor('week', '2026-01-05'), from: '2025-12-30' };
    expect(spokenRange(cross, TODAY)).toBe('2025年12月30日（火）〜2026年1月5日（月）');
    expect(rangeLabel(cross, TODAY)).toBe('2025/12/30〜2026/1/5');
    expect(spokenRange(rangeFor('week', '2025-11-13'), TODAY)).toBe('2025年11月7日（金）〜11月13日（木）');
    setLocale('en');
    await loadEnglish(); // (the switch's load awaited, not polled: waitUntil's 1 s deadline races a loaded machine)
    expect(spokenRange(rangeFor('week', '2026-11-13'), '2026-11-13')).toBe('Sat, Nov 7 to Fri, Nov 13');
    expect(spokenRange(cross, TODAY)).toBe('Tue, Dec 30, 2025 to Mon, Jan 5, 2026');
  });
});

describe('aheadGeo: 体重’s projection to the axis’s own time scale', () => {
  const a = { from: { date: '2026-11-12', kg: 70 }, to: { date: '2026-11-27', kg: 69.2 }, weeks: 2 };
  it('the room past the range is the days to its end (1か月: a bucket a day; 3か月: a week), no quarter-width cap; the points drawn are the extent’s', () => {
    const m = aheadGeo(rangeFor('month', TODAY), a), q = aheadGeo(rangeFor('quarter', TODAY), a);
    expect([m.room, q.room, m.pts, aheadGeo(rangeFor('month', TODAY), null)]).toEqual([13, 13 / 7, [a.from, a.to], { room: 0, pts: [] }]);
  });
});

describe('signed: a change with a true minus', () => {
  it('−, + or ± by the rounded number, then its size as asked', () => {
    expect([signed(-3), signed(2), signed(0), signed(-0)]).toEqual(['−3', '+2', '±0', '±0']);
    expect(signed(-0.4, (a) => a.toFixed(1))).toBe('−0.4');
    expect([pctText(0.124), pctText(-0.08), pctText(0.004)]).toEqual(['+12%', '−8%', '±0%']);
    expect([deltaText('weight', -0.04), deltaText('weight', null)]).toEqual([`±${deltaText('weight', 0).slice(1)}`, '–']); // (−0.04 rounds to 0: ±)
  });
});
