import { describe, expect, it } from 'vitest';
import type { ShopRowAt } from '#lib/contract/shop.ts';
import { STOCK_N, UNITS_FROM, buyPrice, stockOf } from '#lib/contract/stock.ts';
import { addDays } from '#lib/contract/tokyo.ts';
import { BUY } from '#lib/contract/buyPrices.ts';
import type { State } from '#lib/model/state.ts';
import { ITEMS } from '../tent/items.ts';
import { FROZEN } from '../tent/frozen.ts';
import { snowboyId } from '#lib/contract/snow.ts';
import { HOLD_MIN_MS, HOLD_MS, MAX_STARTS, buyAllOf, foundBefore, freePieces, islandComplete, islandOwnedAt, ownedOf, type StockState, holdDelay, packOf, shortBy, startsFill, startsFirst, stockAt } from './stock.ts';
import { SHARED_FROM } from '#lib/contract/owned.ts';

const at = (iso: string) => Date.parse(iso);
const NOW = at('2026-11-09T15:00:00+09:00');
const START = at('2026-11-09T00:00:00+09:00');
const catOf = (code: string) => ITEMS[code].cat!;
type S = Pick<State, 'finds' | 'shop'>;
/** A State of finds and buys (the rest empty: model/shop.ts reads the buys' times). */
const st = (x: S): StockState => ({ tallies: [], farm: [], wet: [], snowboys: [], ...x });
const find = (code: string, when: number, person: 'A' | 'B' | 'G' = 'A'): S['finds'][number] => ({ at: when, person, kind: 'item', id: catOf(code) });
const buy = (item: string, when: number, person: 'A' | 'B' | 'G' = 'B'): ShopRowAt => ({ type: 'buy', data: { item, price: buyPrice(item)!, d: '2026-11-08' }, at: when, person });

describe('かう’s stock', () => {
  const plain = stockOf('2026-11-09');
  /** The day's ずかん pieces (a balloon's find can be one) and the rest (the shop's alone: NH's whole catalogue). */
  const cats = plain.filter((c) => ITEMS[c].cat), rest = plain.filter((c) => !ITEMS[c].cat);

  it('is 24 pieces, none the island found (anyone’s ずかん finds) or I bought before the day', () => {
    const [f1, f2] = cats, [b1] = rest;
    const s = st({ finds: [find(f1, START - 60_000), find(f2, START - 1, 'G')], shop: [buy(b1, START - 3_600_000)] });
    expect(foundBefore(s, START, 'B')).toEqual(new Set([f1, f2, b1]));
    const stock = stockAt(s, NOW, 'B');
    expect(stock).toHaveLength(STOCK_N);
    for (const c of [f1, f2, b1]) expect(stock).not.toContain(c);
  });

  it('is each person’s own: the partner’s or the guest’s buy leaves my stock as it was (2026-11-16)', () => {
    const [b1, b2] = rest;
    const s = st({ finds: [find(cats[0], START - 1, 'B')], shop: [buy(b1, START - 60_000, 'B'), buy(b2, START - 60_000, 'G')] });
    // B's present is everyone's to place: out of every stock; a buy only out of its buyer's
    expect(foundBefore(s, START, 'A')).toEqual(new Set([cats[0]]));
    expect(foundBefore(s, START, 'B')).toEqual(new Set([cats[0], b1]));
    expect(foundBefore(s, START, 'G')).toEqual(new Set([cats[0], b2]));
    expect(stockAt(s, NOW, 'A')).toEqual(stockOf('2026-11-09', new Set([cats[0]])));
    expect(stockAt(s, NOW, 'A')).toContain(b1);
    expect(stockAt(s, NOW, 'A')).toContain(b2);
    expect(stockAt(s, NOW, 'B')).not.toContain(b1);
    expect(stockAt(s, NOW, 'B')).toContain(b2);
    expect(stockAt(s, NOW, 'G')).not.toContain(b2);
  });

  it('is the same on my phones all day: a find or a buy today changes nothing till tomorrow', () => {
    const a = st({ finds: [], shop: [] });
    const b = st({ finds: [find(cats[0], START + 3_600_000)], shop: [buy(rest[0], START + 7_200_000)] });
    expect(stockAt(a, NOW, 'B')).toEqual(plain);
    expect(stockAt(b, NOW, 'B')).toEqual(plain);
    expect(stockAt(b, at('2026-11-10T09:00:00+09:00'), 'B')).toEqual(stockOf('2026-11-10', new Set([cats[0], rest[0]])));
    expect(stockAt(b, at('2026-11-10T09:00:00+09:00'), 'A')).toEqual(stockOf('2026-11-10', new Set([cats[0]])));
  });

  it('a recipe or a catch is no piece; a found piece the shop never sells changes nothing', () => {
    const s = st({ finds: [{ at: START - 1, person: 'A', kind: 'recipe', id: catOf(cats[0]) }, { at: START - 1, person: 'A', kind: 'fish', id: 'koi' }], shop: [] });
    expect(stockAt(s, NOW, 'A')).toEqual(plain);
  });

  it('a perfect snowboy’s Frozen piece leaves its builder’s stock from the next day (tent/frozen.ts)', () => {
    const sb = { id: snowboyId('2026-11-08'), d: '2026-11-08', at: [100, 100] as [number, number], b: 100, h: 90, perfect: true };
    const today = { ...sb, id: snowboyId('2026-11-09'), d: '2026-11-09' };
    const s = { ...st({ finds: [], shop: [] }), snowboys: [{ ...sb, who: 'B' as const }, { ...today, who: 'B' as const }] };
    expect(foundBefore(s, START, 'B')).toEqual(new Set([FROZEN[0]]));
    expect(foundBefore(s, START, 'A')).toEqual(new Set());
  });

  it('sells out for whoever has every piece, only for them', () => {
    const s = st({ finds: [], shop: Object.keys(BUY).map((c) => buy(c, START - 1)) });
    expect(stockAt(s, NOW, 'B')).toEqual([]);
    expect(stockAt(s, NOW, 'A')).toEqual(plain);
  });
});

describe('かう’s stock from SHARED_FROM: the island’s pieces (the user, 12-16)', () => {
  const DAY = SHARED_FROM, S0 = at(`${DAY}T00:00:00+09:00`), NOON = at(`${DAY}T12:00:00+09:00`);
  const order = stockOf(DAY, new Set(), packOf, { never: freePieces() });
  const buyOn = (item: string, when: number, person: 'A' | 'B' | 'G'): ShopRowAt => ({ type: 'buy', data: { item, price: buyPrice(item)!, d: DAY }, at: when, person });

  it('one stock for all three: anyone’s buy before the day leaves everyone’s', () => {
    const [b1, b2] = order;
    const s = st({ finds: [], shop: [buyOn(b1, S0 - 60_000, 'B'), buyOn(b2, S0 - 60_000, 'G')] });
    const a = stockAt(s, NOON, 'A');
    expect(a).toEqual(stockAt(s, NOON, 'B'));
    expect(a).toEqual(stockAt(s, NOON, 'G'));
    expect(a.slice(0, 22)).not.toContain(b1);
    expect(a.slice(0, 22)).not.toContain(b2);
  });

  it('never a piece everyone places for free (the gym’s, the camp’s, anything that does something, rugs, walls, floors)', () => {
    const stock = stockAt(st({ finds: [], shop: [] }), NOON, 'A');
    expect(stock).toHaveLength(STOCK_N);
    for (const c of stock) expect(freePieces().has(c)).toBe(false);
  });

  it('a buy mid-day: the stock stays as it was all day, the piece had for everyone at once (持っている, never bought twice)', () => {
    const c = order[0];
    const before = st({ finds: [], shop: [] }), after = st({ finds: [], shop: [buyOn(c, NOON, 'B')] });
    expect(stockAt(after, NOON + 1, 'A')).toEqual(stockAt(before, NOON, 'A'));
    for (const who of ['A', 'B', 'G'] as const) expect(ownedOf(after, who, NOON + 1).has(c)).toBe(true);
    // the next day it's gone from the stock
    expect(stockAt(after, NOON + 86_400_000, 'A')).not.toContain(c);
  });

  it('everything had: still the day’s 24, each had (the shop says so)', () => {
    const s = st({ finds: [], shop: Object.keys(BUY).map((c) => buyOn(c, S0 - 1, 'A')) });
    const stock = stockAt(s, NOON, 'G');
    expect(stock).toHaveLength(STOCK_N);
    for (const c of stock) expect(ownedOf(s, 'G', NOON).has(c)).toBe(true);
  });

  it('a perfect snowboy’s Frozen piece is the island’s next, whoever built the one before', () => {
    const sb = (d: string, who: 'A' | 'B') => ({ id: snowboyId(d), d, at: [100, 100] as [number, number], b: 100, h: 90, perfect: true, who });
    const s = { ...st({ finds: [], shop: [] }), snowboys: [sb(addDays(DAY, -2), 'A'), sb(addDays(DAY, -1), 'B')] };
    expect([...islandOwnedAt(s, DAY).keys()].filter((c) => FROZEN.includes(c))).toEqual([FROZEN[0], FROZEN[1]]);
  });

  it('「すべてそろっています」 only when the island has every piece sold, not when today’s 24 are bought (T-01)', () => {
    const day24 = stockAt(st({ finds: [], shop: [] }), NOON, 'A');
    const boughtOut = st({ finds: [], shop: day24.map((c) => buyOn(c, NOON, 'A')) });
    expect(day24.every((c) => ownedOf(boughtOut, 'A', NOON + 1).has(c))).toBe(true);
    expect(islandComplete(boughtOut, 'A', NOON + 1)).toBe(false);
    const all = st({ finds: [], shop: Object.keys(BUY).map((c) => buyOn(c, S0 - 1, 'B')) });
    expect(islandComplete(all, 'G', NOON)).toBe(true);
    expect(islandComplete(st({ finds: [], shop: [] }), 'A', at('2026-11-09T12:00:00+09:00'))).toBe(false);
  });

  it('a buy that day never re-deals the Frozen pieces nor the day’s stock (T-02)', () => {
    const sb = (d: string, who: 'A' | 'B') => ({ id: snowboyId(d), d, at: [100, 100] as [number, number], b: 100, h: 90, perfect: true, who });
    const base = { ...st({ finds: [], shop: [] }), snowboys: [sb(addDays(DAY, -1), 'A')] };
    const bought = { ...base, shop: [buyOn(FROZEN[0], NOON, 'B')] };
    expect(foundBefore(bought, S0, 'A')).toEqual(foundBefore(base, S0, 'A'));
    expect(stockAt(bought, NOON + 1, 'A')).toEqual(stockAt(base, NOON, 'A'));
  });

  it('the day before SHARED_FROM keeps each person’s own stock', () => {
    const prev = addDays(DAY, -1), P0 = at(`${prev}T00:00:00+09:00`);
    const [b1] = stockOf(prev, new Set(), packOf);
    const s = st({ finds: [], shop: [buyOn(b1, P0 - 60_000, 'B')] });
    expect(stockAt(s, P0 + 3_600_000, 'A')).toContain(b1);
    expect(stockAt(s, P0 + 3_600_000, 'B')).not.toContain(b1);
  });
});

describe('かう’s packs', () => {
  it('a day’s stock is cut from few packs (each fetched whole): about a third of the days before UNITS_FROM', () => {
    const packs = (d: string, unit?: typeof packOf) => new Set(stockOf(d, new Set(), unit).flatMap((c) => packOf(c) ?? [])).size;
    const days = Array.from({ length: 60 }, (_, i) => addDays(UNITS_FROM, i));
    const mean = (f: (d: string) => number) => days.reduce((s, d) => s + f(d), 0) / days.length;
    const old = mean((d) => packs(d)), now = mean((d) => packs(d, packOf));
    expect(old).toBeGreaterThan(11);
    expect(now).toBeLessThan(old / 2.5);
    // (as many packed pieces as before: the same list, its packs' pieces side by side)
    const packed = (unit?: typeof packOf) => mean((d) => stockOf(d, new Set(), unit).filter((c) => packOf(c)).length);
    expect(packed(packOf)).toBeGreaterThan(packed() - 3);
  });
});

describe('かう’s tiles past my かいがら', () => {
  it('say how many short; none at the price or under it', () => {
    expect([shortBy(800, 271), shortBy(271, 271), shortBy(9, 271), shortBy(10_000, 0)]).toEqual([529, 0, 0, 10_000]);
  });
});

describe('苗 first (startsFirst): when the free plots want more starts than I hold', () => {
  it('first with plots to fill, after the stock with none (no field, full, or enough held)', () => {
    expect(startsFirst(4, 1)).toBe(true);
    expect(startsFirst(4, 4)).toBe(false);
    expect(startsFirst(0, 0)).toBe(false);
  });
});

describe('苗’s row tap (startsFill): a field of that crop', () => {
  it('the free plots less the starts of that crop I hold (another crop’s never count); at least one, at most MAX_STARTS', () => {
    expect(startsFill(38, 0)).toBe(38);
    expect(startsFill(38, 5)).toBe(33);
    // (r2's repro: 4 free plots and dug-up carrot starts held, wheat's row was 1; the carrots aren't wheat's: 4)
    expect(startsFill(4, 0)).toBe(4);
    expect(startsFill(0, 0)).toBe(1);
    expect(startsFill(10, 30)).toBe(1);
    expect(startsFill(500, 0)).toBe(MAX_STARTS);
  });
});

describe('苗’s + held down (holdDelay)', () => {
  it('400 ms to the first repeat, then 80 ms, quicker each step, never under 30 ms', () => {
    expect([0, 1, 2, 3].map(holdDelay)).toEqual([HOLD_MS, 80, 72, 65]);
    expect(holdDelay(100)).toBe(HOLD_MIN_MS);
    for (let k = 2; k < 40; k++) expect(holdDelay(k)).toBeLessThanOrEqual(holdDelay(k - 1));
    // (0 to 99 held: under 4 s)
    const ms = Array.from({ length: MAX_STARTS }, (_, k) => holdDelay(k)).reduce((a, b) => a + b, 0);
    expect(ms).toBeGreaterThan(3000);
    expect(ms).toBeLessThan(4000);
  });
});

describe('全部買う (buyAllOf)', () => {
  const P: Record<string, number> = { a: 500, b: 40, c: 900, d: 40, e: 10 };
  const price = (c: string) => P[c];
  const stock = ['a', 'b', 'c', 'd', 'e'];
  it('covered: every piece I don’t have', () => {
    expect(buyAllOf(stock, ['c'], 10_000, price)).toEqual({ items: ['e', 'b', 'd', 'a'], total: 590, of: 4, short: 0 });
  });
  it('short: the most pieces my かいがら cover, cheapest first (ties in the stock’s order)', () => {
    expect(buyAllOf(stock, [], 100, price)).toEqual({ items: ['e', 'b', 'd'], total: 90, of: 5, short: 0 });
    expect(buyAllOf(stock, [], 89, price)).toMatchObject({ items: ['e', 'b'], total: 50 });
  });
  it('none affordable: how far the cheapest is; all owned or no stock: nothing, short 0', () => {
    expect(buyAllOf(stock, [], 4, price)).toEqual({ items: [], total: 0, of: 5, short: 6 });
    expect(buyAllOf(stock, stock, 9999, price)).toEqual({ items: [], total: 0, of: 0, short: 0 });
    expect(buyAllOf([], [], 9999, price)).toEqual({ items: [], total: 0, of: 0, short: 0 });
  });
  it('on a real day’s stock and prices: within the wallet, cheapest first', () => {
    const real = stockOf('2026-11-09');
    const r = buyAllOf(real, [], 1000);
    expect(r.total).toBeLessThanOrEqual(1000);
    const ps = r.items.map((c) => buyPrice(c)!);
    expect(ps).toEqual([...ps].sort((x, y) => x - y));
    expect(r.of).toBe(real.length);
  });
});
