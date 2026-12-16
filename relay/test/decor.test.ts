// The record's decor ops (src/store.ts decorTarget): the island's decorations, the rooms' pieces and the outdoors'
// layout, each id's latest op by the contract's rules, the caps counting what stands.
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { LAYOUT_MAX } from '../../app/src/lib/contract/layout.ts';
import { buyPrice, stockOf } from '../../app/src/lib/contract/stock.ts';
import { SHARED_FROM } from '../../app/src/lib/contract/owned.ts';
import { sellPrice } from '../../app/src/lib/contract/shop.ts';
import { memSql, noWallets } from './sqlite.ts';
import { KEY_A, KEY_B, KEY_C, storeOf } from './fixtures.ts';

const T0 = Date.parse('2026-11-02T03:00:00.000Z');

let now: number;
let db: ReturnType<typeof memSql>;
let store: StoreCore;
const make = () => storeOf(db, () => now);

beforeEach(() => {
  now = T0;
  db = memSql();
  store = make();
});

let seq = 0;
const call = (body: object) => store.handle({ key: KEY_A, ...body }, 100) as Record<string, any>;
const decor = (data: object) => call({ action: 'event', id: `e${++seq}`, type: 'decor', data });
/** Many ops in batches of 50, the minute's rate limit kept. */
function many(datas: object[]): void {
  for (let i = 0; i < datas.length; i += 50) {
    now += 1000;
    const r = call({ action: 'events', events: datas.slice(i, i + 50).map((data) => ({ id: `e${++seq}`, type: 'decor', data })) });
    expect(r.results.every((x: { ok: boolean }) => x.ok)).toBe(true);
  }
}
const obj = (i: number | string, at: number) => ({ sc: 'o', id: `o${i}`, at, k: 'oak', x: 3, z: 3, f: 0 });

describe('the outdoors’ cap', () => {
  it('counts the pieces standing, not the removed ones’ rows: after LAYOUT_MAX removals a new piece still goes down', () => {
    // 2026-11-05 relay review O1 (reproduced): the tombstones counted, every placement after ~1,450 removals was full
    many(Array.from({ length: LAYOUT_MAX }, (_, i) => obj(i, T0 + i)));
    expect(decor(obj('x', T0 + 9e6))).toEqual({ ok: false, error: 'bad_request', detail: 'layout full' });
    many(Array.from({ length: LAYOUT_MAX }, (_, i) => ({ sc: 'o', id: `o${i}`, at: T0 + 5e6 + i, rm: true })));
    expect(decor(obj('x', T0 + 9e6))).toEqual({ ok: true });
    expect(decor(obj('y', T0 + 9e6))).toEqual({ ok: true });
    // a removal is never refused
    expect(decor({ sc: 'o', id: 'oz', at: T0 + 9e6, rm: true })).toEqual({ ok: true });
  }, 30_000);
});

describe('a decor op’s reads (O6)', () => {
  it('reads its own slots and the caps’ count, never every decor row; the count stays the rows’ through every kind of op', () => {
    // 2026-11-05 relay review O6: every decor op parsed every decor row
    many(Array.from({ length: 1000 }, (_, i) => obj(i, T0 + i)));
    many(Array.from({ length: 40 }, (_, i) => ({ sc: 't', id: `dpiece${String(i).padStart(3, '0')}`, at: T0 + i, item: 'f1', x: 0, z: 0, f: 0, p: T0 })));
    const before = db.reads();
    expect(decor(obj('new', T0 + 9e6))).toEqual({ ok: true });
    expect(db.reads() - before).toBeLessThan(20);
    // removals, a removed piece back, a room's pieces and a switch, the island's decorations, a move
    expect(decor({ sc: 'o', id: 'o1', at: T0 + 9e6, rm: true })).toEqual({ ok: true });
    expect(decor({ sc: 'o', id: 'o2', at: T0 + 9e6, rm: true })).toEqual({ ok: true });
    expect(decor(obj(2, T0 + 9e6 + 1))).toEqual({ ok: true });
    expect(decor(obj(3, T0 + 9e6 + 1))).toEqual({ ok: true }); // a move: no change
    expect(decor({ sc: 't', id: 'dpiece000', at: T0 + 9e6, rm: true })).toEqual({ ok: true });
    expect(decor({ sc: 't', id: 'dpiece001', at: T0 + 9e6, lt: 0 })).toEqual({ ok: true });
    expect(decor({ id: 'dlantern01', at: T0 + 9e6, item: 'stone-lantern', x: 10, z: 10, f: 0, p: T0 })).toEqual({ ok: true });
    expect(store.books.decorCheck()).toEqual({ ok: true, kept: { '': 1, t: 39, u: 0, v: 0, o: 1000 }, counted: { '': 1, t: 39, u: 0, v: 0, o: 1000 } });
    // a reset: everything before it void, the voided rows dropped (by their slots and `at`), counted again
    expect(decor({ sc: 'r', id: 'reset', at: T0 + 9e6 + 5 })).toEqual({ ok: true });
    expect(decor(obj('after', T0 + 9e6 + 6))).toEqual({ ok: true });
    expect(store.books.decorCheck()).toMatchObject({ counted: { '': 1, t: 39, o: 1 }, kept: { o: 1 } });
    expect(store.dumper.counts().events).toBeLessThan(60);
  }, 30_000);

  it('a load brings rows the counts never saw: within its batch they count, and afterwards they are counted again', () => {
    many(Array.from({ length: LAYOUT_MAX - 1 }, (_, i) => obj(i, T0 + i)));
    const at = (i: number) => new Date(T0 + 9e6 + i).toISOString();
    const r = store.load({ rows: { events: [
      [at(1), 'A', 'x1', 'decor', JSON.stringify(obj('l1', T0 + 9e6))],
      [at(2), 'A', 'x2', 'decor', JSON.stringify(obj('l2', T0 + 9e6))] // past the cap: only its id kept
    ] } });
    expect(r).toMatchObject({ ok: true, events: 1 });
    expect(decor(obj('x', T0 + 9e6 + 10))).toEqual({ ok: false, error: 'bad_request', detail: 'layout full' });
  }, 30_000);
});

describe('an op’s time (health A6, sync #3)', () => {
  it('a decor op over a day ahead is refused, a reset (the guest may send one) or a light’s switch too; within the day it is kept', () => {
    const day = 86_400_000;
    many([obj(1, T0), obj(2, T0)]);
    expect(decor({ sc: 'r', id: 'reset', at: T0 + 1000 * day })).toEqual({ ok: false, error: 'bad_request' });
    expect(decor(obj(3, now + day + 60_000))).toEqual({ ok: false, error: 'bad_request' });
    expect(decor({ id: 'dmh1abc2a', at: now + 2 * day, rm: true })).toEqual({ ok: false, error: 'bad_request' });
    expect(decor({ sc: 't', id: 'dmh1abc2a', at: now + 2 * day, lt: 1 })).toEqual({ ok: false, error: 'bad_request' });
    // the layout stands: a later placement of an object is kept
    expect(decor(obj(1, T0 + 5000))).toEqual({ ok: true });
    expect(decor(obj(4, now + day - 60_000))).toEqual({ ok: true });
  });
});


describe('every home’s room is anyone’s (2026-11-10)', () => {
  const keyOf = { A: KEY_A, B: KEY_B, G: KEY_C } as const;
  const as = (who: 'A' | 'B' | 'G', type: string, data: object) => noWallets(store.handle({ key: keyOf[who], action: 'event', id: `e${++seq}`, type, data }, 100));
  const piece = (sc: string, id: string, item: string, at: number, x = 2) => ({ sc, id, at, item, x, z: 3, f: 0, p: T0 });
  const room = (sc: string) => (store.handle({ key: KEY_A, action: 'snapshot' }, 100) as Record<string, any>).rows.events
    .filter((r: unknown[]) => r[3] === 'decor').map((r: unknown[]) => [r[1], JSON.parse(r[4] as string)]).filter(([, d]: [string, { sc?: string }]) => d.sc === sc);

  it('A arranges うめ’s room, the guest ウェイ’s, うめ the guest’s: placed, moved, turned, removed, the wallpaper and floor too', () => {
    expect(as('A', 'decor', piece('u', 'dpiecea1', 'f4081', T0 + 1))).toEqual({ ok: true });
    expect(as('B', 'decor', piece('u', 'dpiecea1', 'f4081', T0 + 2, 5))).toEqual({ ok: true }); // the owner moves it
    expect(as('G', 'decor', { ...piece('t', 'dpieceg1', 'f4081', T0 + 3), f: 2 })).toEqual({ ok: true });
    expect(as('B', 'decor', piece('v', 'dpieceb1', 'f4081', T0 + 4))).toEqual({ ok: true });
    expect(as('A', 'decor', { sc: 'v', id: 'dpieceb1', at: T0 + 5, rm: true })).toEqual({ ok: true });
    expect(as('G', 'decor', { sc: 'u', id: 'dtentwall', at: T0 + 6, item: 'w1', x: 0, z: 0, f: 0, p: T0 })).toEqual({ ok: true });
    expect(as('A', 'decor', { sc: 'v', id: 'dtentfloor', at: T0 + 7, item: 'g1', x: 0, z: 0, f: 0, p: T0 })).toEqual({ ok: true });
    expect(as('G', 'decor', { sc: 'u', id: 'dpiecea1', at: T0 + 8, lt: 0 })).toEqual({ ok: true });
    // each id's latest op, whoever sent it (the merge as ever: G over B over A at the same time)
    expect(room('u').map(([who, d]: [string, { id: string; x?: number }]) => [who, d.id, d.x])).toEqual(
      expect.arrayContaining([['B', 'dpiecea1', 5], ['G', 'dtentwall', 0], ['G', 'dpiecea1', undefined]])
    );
    expect(room('v').map(([who, d]: [string, { id: string; rm?: boolean }]) => [who, d.id, !!d.rm])).toEqual(expect.arrayContaining([['A', 'dpieceb1', true], ['A', 'dtentfloor', false]]));
    // two at once on one piece: the later wins, a tie G over A (tentBeats), a removal over both
    expect(as('A', 'decor', piece('t', 'dpieceg1', 'f4081', T0 + 9, 6))).toEqual({ ok: true });
    expect(as('G', 'decor', piece('t', 'dpieceg1', 'f4081', T0 + 9, 1))).toEqual({ ok: true });
    expect(as('A', 'decor', piece('t', 'dpieceg1', 'f4081', T0 + 9, 7))).toEqual({ ok: true, duplicate: true });
    expect(room('t').map(([who, d]: [string, { x: number }]) => [who, d.x])).toEqual([['G', 1]]);
    // a home's look stays its owner's
    expect(as('A', 'decor', { sc: 'h', id: 'hB', at: T0 + 10, m: 'log' })).toEqual({ ok: false, error: 'forbidden' });
  });

  it('from SHARED_FROM a piece is the island’s: anyone’s buy of a piece someone owns is refused `owned`, no かいがら moved', () => {
    now = Date.parse(`${SHARED_FROM}T00:00:00+09:00`);
    const D = SHARED_FROM, code = stockOf(D)[0], price = buyPrice(code)!, W = sellPrice('fish:whale-shark')!;
    const k = Math.ceil(price / W);
    for (const who of ['A', 'B'] as const) {
      as(who, 'tally', { date: D, counts: { 'fish:whale-shark': k } });
      expect(as(who, 'sell', { species: 'fish:whale-shark', n: k, v: k * W })).toEqual({ ok: true });
    }
    expect(as('B', 'buy', { item: code, price, d: D })).toEqual({ ok: true });
    expect(as('A', 'buy', { item: code, price, d: D })).toEqual({ ok: false, error: 'bad_request', detail: 'owned' });
    expect(as('G', 'buy', { item: code, price, d: D })).toEqual({ ok: false, error: 'bad_request', detail: 'owned' });
    // (A's かいがら untouched by the refusal: a piece nobody has goes through)
    const other = stockOf(D).find((c) => c !== code && buyPrice(c)! <= k * W)!;
    expect(as('A', 'buy', { item: other, price: buyPrice(other)!, d: D })).toEqual({ ok: true });
  });

  it('the pieces stay their owner’s: a piece うめ bought, put in ウェイ’s room and taken out by him, is still hers alone', () => {
    const D = '2026-11-02', code = stockOf(D)[0], price = buyPrice(code)!, W = sellPrice('fish:whale-shark')!;
    const k = Math.ceil(price / W);
    as('B', 'tally', { date: D, counts: { 'fish:whale-shark': k } });
    expect(as('B', 'sell', { species: 'fish:whale-shark', n: k, v: k * W })).toEqual({ ok: true });
    expect(as('B', 'buy', { item: code, price, d: D })).toEqual({ ok: true });
    expect(as('B', 'decor', piece('t', 'dbought1', code, T0 + 1))).toEqual({ ok: true });
    expect(as('A', 'decor', piece('t', 'dbought1', code, T0 + 2, 6))).toEqual({ ok: true });
    expect(as('A', 'decor', { sc: 't', id: 'dbought1', at: T0 + 3, rm: true })).toEqual({ ok: true });
    // placing and taking out spend nor give anything: うめ owns it still (a second buy is refused), ウェイ never did
    expect(as('B', 'buy', { item: code, price, d: D })).toEqual({ ok: false, error: 'bad_request', detail: 'owned' });
    expect(as('A', 'buy', { item: code, price, d: D })).toEqual({ ok: false, error: 'bad_request', detail: 'wallet short' });
  });
});
