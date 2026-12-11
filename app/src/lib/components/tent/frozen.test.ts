import { describe, expect, it } from 'vitest';
import { FROZEN, frozenGifts, frozenOn } from './frozen.ts';
import { ITEMS } from './items.ts';
import { BUY } from '#lib/contract/buyPrices.ts';
import { snowboyId, snowboyPerfect, type SnowboyOp } from '#lib/contract/snow.ts';
import type { LocalDate, Who } from '#lib/types.ts';

const boy = (d: LocalDate, who: Who, perfect = true): SnowboyOp & { who: Who } => {
  const [b, h] = perfect ? [100, 90] : [60, 40];
  expect(snowboyPerfect(b, h)).toBe(perfect);
  return { id: snowboyId(d), d, at: [100, 100], b, h, perfect, who };
};
const day = (d: string) => Date.parse(`${d}T00:00:00+09:00`);
const none = new Set<string>();

describe('the Frozen series, a perfect snowboy’s reward', () => {
  it('gives one piece per perfect snowboy of mine, in NH’s order, from its day', () => {
    const rows = [boy('2027-01-10', 'A'), boy('2027-01-11', 'B'), boy('2027-01-12', 'A', false), boy('2027-01-13', 'A')];
    expect(frozenGifts(rows, 'A', none)).toEqual([[FROZEN[0], day('2027-01-10')], [FROZEN[1], day('2027-01-13')]]);
    expect(frozenGifts(rows, 'B', none)).toEqual([[FROZEN[0], day('2027-01-11')]]);
    expect(frozenGifts(rows, 'G', none)).toEqual([]);
  });

  it('counts a day once (its last row), the guest’s too', () => {
    const rows = [boy('2027-01-10', 'G'), boy('2027-01-10', 'G'), boy('2027-01-11', 'G', false), boy('2027-01-11', 'G')];
    expect(frozenGifts(rows, 'G', none).map(([c]) => c)).toEqual(FROZEN.slice(0, 2));
    // the day rebuilt plain: no piece for it
    expect(frozenGifts([boy('2027-01-10', 'A'), boy('2027-01-10', 'A', false)], 'A', none)).toEqual([]);
  });

  it('skips what I have, never gives one twice, and stops at the whole series', () => {
    const days = Array.from({ length: FROZEN.length + 3 }, (_, i) => `2027-01-${String(10 + i).padStart(2, '0')}` as LocalDate);
    const rows = days.map((d) => boy(d, 'A'));
    const owned = new Set([FROZEN[0], FROZEN[2]]);
    const got = frozenGifts(rows, 'A', owned).map(([c]) => c);
    expect(got).toEqual(FROZEN.filter((c) => !owned.has(c)));
    expect(new Set(got).size).toBe(got.length);
  });

  it('before a day: only the days before it (the shop’s stock at the day’s start)', () => {
    const rows = [boy('2027-01-10', 'A'), boy('2027-01-11', 'A')];
    expect(frozenGifts(rows, 'A', none, '2027-01-11')).toEqual([[FROZEN[0], day('2027-01-10')]]);
  });

  it('frozenOn: the piece a new perfect snowboy gives, null for a plain one or with the series had', () => {
    const rows = [boy('2027-01-10', 'A')];
    expect(frozenOn(rows, 'A', none, boy('2027-01-11', 'A'))).toBe(FROZEN[1]);
    expect(frozenOn(rows, 'B', none, boy('2027-01-11', 'B'))).toBe(FROZEN[0]);
    expect(frozenOn(rows, 'A', none, boy('2027-01-11', 'A', false))).toBeNull();
    expect(frozenOn([], 'A', new Set(FROZEN), boy('2027-01-11', 'A'))).toBeNull();
  });

  it('every piece has its NH model and no ずかん id, and costs NH’s sell price × 4 ÷ 20 (no NH buy price: craft only)', () => {
    // nookipedia.com/wiki/Frozen_Series: each piece's sell price (Bells)
    const SELL = [9000, 9000, 6200, 7000, 5800, 7400, 6200, 6600, 8200, 5400, 8200, 7420];
    expect(FROZEN.length).toBe(SELL.length);
    FROZEN.forEach((c, i) => {
      expect(ITEMS[c]?.pk, c).toBeTruthy();
      expect(ITEMS[c].cat, c).toBeUndefined();
      expect(BUY[c], c).toBe(Math.round((SELL[i] * 4) / 20));
    });
  });
});
