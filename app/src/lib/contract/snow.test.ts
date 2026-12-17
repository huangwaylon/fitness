// A snowboy's record (contract/snow.ts): the perfect verdict (both balls ≥ 85, the head 80–95 % of the body), its
// melting stage (its day 0 … 3, gone on the fourth), its data's shape.
import { describe, expect, it } from 'vitest';
import { buildGift, snowboyOf, snowboyPerfect, snowboyStage, talkGift } from './snow.ts';

describe('snowboy', () => {
  it('is perfect with two large balls, the head a little smaller', () => {
    expect(snowboyPerfect(100, 90)).toBe(true);
    expect(snowboyPerfect(100, 85)).toBe(true);
    expect(snowboyPerfect(100, 96)).toBe(false); // too alike
    expect(snowboyPerfect(100, 100)).toBe(false);
    expect(snowboyPerfect(100, 84)).toBe(false); // the head too small
    expect(snowboyPerfect(90, 85)).toBe(true);
    expect(snowboyPerfect(88, 85)).toBe(false); // 97 %
    expect(snowboyPerfect(60, 50)).toBe(false);
  });

  it('melts a stage a day and is gone on the fourth', () => {
    expect(['2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'].map((d) => snowboyStage('2027-01-10', d))).toEqual([null, 0, 1, 2, 3, null]);
  });

  it('reads its six keys, its day’s id, the verdict right', () => {
    const d = { id: 'sb-2027-01-10', d: '2027-01-10', at: [300, 400], b: 95, h: 86, perfect: true };
    expect(snowboyOf(d)).toEqual(d);
    expect(snowboyOf({ ...d, perfect: false })).toBeNull();
    expect(snowboyOf({ ...d, id: 'sb-1' })).toBeNull();
    expect(snowboyOf({ ...d, x: 1 })).toBeNull();
    // the record's clock: its day yesterday to tomorrow
    expect(snowboyOf(d, Date.parse('2027-01-12T03:00:00Z'))).toBeNull();
    expect(snowboyOf(d, Date.parse('2027-01-11T03:00:00Z'))).toEqual(d);
  });

  it('a large snowflake: a perfect one\'s or my first to the builder; a perfect one\'s each of the three days after', () => {
    expect([buildGift(true, 3), buildGift(false, 0), buildGift(false, 1)]).toEqual([true, true, false]);
    expect([0, 1, 2, 3, 4].map((st) => talkGift(true, st))).toEqual([false, true, true, true, false]);
    expect(talkGift(false, 1)).toBe(false);
  });
});
