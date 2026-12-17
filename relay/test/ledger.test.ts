// The stored ledger in shadow (docs/backend.md#the-ledger, storeShop.ts ledgerReady / ledgerNote / ledgerCheck,
// ledger.ts): seeded from the running ledger at a person's first op, stepped by every op the record keeps, the same
// numbers as the running one and the rows after every step (no drift), its log chained; a give-back after a sale
// owes nothing (its only difference, by the user's rule of 2026-11-24); a dump's ledger loads as it was.
import { describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { sellPrice } from '../../app/src/lib/contract/shop.ts';
import { buyPrice, stockOf } from '../../app/src/lib/contract/stock.ts';
import { FARM } from '../../app/src/lib/contract/farm.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, KEY_B, KEY_C, keyOf, storeOf } from './fixtures.ts';

type W = 'A' | 'B' | 'G';
const WHO: W[] = ['A', 'B', 'G'];
const T0 = Date.parse('2026-11-04T03:00:00.000Z');
const DAY = 86_400_000;
const K = sellPrice('fish:koi')!;
const tokyo = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(0, 10);

function rand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setup() {
  const box = { now: T0 };
  const db = memSql();
  const logs: { e: string; d: Record<string, unknown> }[] = [];
  const store = storeOf(db, () => (box.now += 10), { log: (e, d) => logs.push({ e, d }) });
  let n = 0;
  const send = (who: W, type: string, data: object) => store.handle({ key: keyOf[who], action: 'event', id: `l${++n}`, type, data }, 100) as Record<string, any>;
  const read = () => store.shop.ledgerRead() as Record<string, any>;
  return { box, db, store, send, read, logs };
}

describe('the stored ledger', () => {
  for (const seed of [1, 2, 3, 4, 5, 6])
    it(`seed ${seed}: 200 random ops leave it the rows' fold after every step, its log chained`, () => {
      const r = rand(seed);
      const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
      const t = setup();
      const species = ['fish:koi', 'fish:whale-shark', 'bug:common-butterfly', 'item:froggy-chair'];
      const tallies: Record<string, Record<string, number>> = {};
      const plots = ['fd:f.0.0', 'fd:f.1.0', 'fd:f.2.0'];
      const adjusts: [string, number][] = [];
      let adjN = 0;
      for (let step = 0; step < 200; step++) {
        t.box.now += 5000;
        const who = pick(WHO), today = tokyo(t.box.now + 20), x = r();
        if (x < 0.3) {
          const key = `${who}|${today}`, s = pick(species), c = (tallies[key] ??= {});
          c[s] = (c[s] ?? 0) + 1 + Math.floor(r() * 4);
          // (sometimes a stale lower resend first: it adds nothing)
          if (r() < 0.2) t.send(who, 'tally', { date: today, counts: { [s]: 1 } });
          t.send(who, 'tally', { date: today, counts: { ...c } });
        } else if (x < 0.5) {
          const s = pick(species.slice(0, 3)), k = 1 + Math.floor(r() * 3);
          t.send(who, 'sell', { species: s, n: k, v: k * sellPrice(s)! });
        } else if (x < 0.6) {
          const item = pick(stockOf(today).slice(0, 6));
          t.send(who, 'buy', { item, price: buyPrice(item)!, d: today });
        } else if (x < 0.66) {
          t.send(who, 'buy_starts', { crop: 'tomato', n: 2, v: 2 * FARM.startBuy });
        } else if (x < 0.76) {
          // (anyone's plot: the field is shared)
          const p = pick(plots), o = pick(['plant', 'plant', 'harvest', 'water', 'dig']);
          t.send(who, 'farm', { ops: [o === 'plant' ? { o, p, c: 'tomato', src: 'start' } : o === 'harvest' ? { o, p, n: 1 } : { o, p }] });
        } else if (x < 0.84) {
          const to = WHO.filter(() => r() < 0.6);
          if (to.length) t.send(who, 'sg_reward', { g: `sg-game-${String(Math.floor(r() * 5)).padStart(4, '0')}`, v: 1 + Math.floor(r() * 900), to, d: today });
        } else if (x < 0.9) {
          const id = `adj-${seed}-${++adjN}`, v = (r() < 0.5 ? -1 : 1) * (1 + Math.floor(r() * 3000));
          t.store.shop.adjust({ id, who, v, note: 'p' });
          adjusts.push([id, v]);
        } else if (x < 0.93) {
          // (a correction undone: another of −v)
          if (adjusts.length) {
            const [id, v] = adjusts.splice(Math.floor(r() * adjusts.length), 1)[0];
            t.store.shop.adjust({ id: `un-${id}`, who: pick(WHO), v: -v, note: 'p' });
          }
        } else if (x < 0.96) {
          t.store.shop.walletSet({ id: `ws-${seed}-${step}`, who, h: Math.floor(r() * 5000), note: 'p' });
        } else t.box.now += DAY;
        const c = t.store.shop.ledgerCheck();
        expect(c.drift, `seed ${seed} step ${step}`).toEqual([]);
        // the stored かいがら are the served ledgers' (a snapshot carries no `wallets` since 2026-12-11)
        const served = t.store.handle({ key: KEY_A, action: 'snapshot' }, 100) as Record<string, any>;
        const l = t.read();
        expect(served.wallets).toBeUndefined();
        for (const w of WHO) if (l[w]) expect(served.ledgers[w].hp.v.h, `seed ${seed} step ${step} ${w}`).toBe(l[w].hp.v.h);
      }
      expect(t.logs.filter((x) => x.e === 'ledger.drift')).toEqual([]);
      expect(t.logs.filter((x) => x.e === 'ledger.seed').length).toBeGreaterThan(0);
    });

  it('seeds a person from the running ledger at their first op, before the op goes in, and logs its ops', () => {
    const t = setup();
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3, 'item:froggy-chair': 1 } });
    expect(t.read().A.hp.v).toEqual({ h: 0, p: [['fish:koi', 3]] });
    expect(t.read().A.z.v).toEqual([['fish:koi', 3], ['item:froggy-chair', 1]]);
    expect(t.send('A', 'sell', { species: 'fish:koi', n: 2, v: 2 * K }).ok).toBe(true);
    expect(t.read().A.hp).toMatchObject({ seq: 3, v: { h: 2 * K, p: [['fish:koi', 1]] } });
    // (z untouched by a sale: its seq still the seed's and the tally's)
    expect(t.read().A.z.seq).toBe(2);
    const log = (t.store.shop.ledgerRead({ log: 'A' }) as { log: { type: string; h0: number; h1: number }[] }).log;
    expect(log.map((x) => [x.type, x.h0, x.h1])).toEqual([['sell', 0, 2 * K], ['tally', 0, 0]]);
    expect(t.logs.filter((x) => x.e === 'ledger.seed')).toEqual([{ e: 'ledger.seed', d: { who: 'A', h: 0, p: 0, w: 0, z: 0 } }]);
  });

  it('the daily check seeds a person with none stored from their rows, and finds it their fold', () => {
    const t = setup();
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 2 } });
    t.db.db.exec('DELETE FROM ledger; DELETE FROM ledger_log');
    expect(t.store.shop.ledgerCheck()).toEqual({ ok: true, drift: [], pruned: 0 });
    expect(t.read().A.hp.v).toEqual({ h: 0, p: [['fish:koi', 2]] });
    expect(t.read().B.hp.v).toEqual({ h: 0, p: [] });
  });

  it('a record from before it: each person seeded from what is kept (the かいがら as stored), not refolded', () => {
    const t = setup();
    t.send('B', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 2 } });
    t.send('B', 'sell', { species: 'fish:koi', n: 1, v: K });
    // (as a relay before the ledger left it: no ledger rows)
    t.db.db.exec('DELETE FROM ledger; DELETE FROM ledger_log');
    t.send('B', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } });
    expect(t.read().B.hp.v).toEqual({ h: K, p: [['fish:koi', 2]] });
    expect(t.read().B.z.v).toEqual([['fish:koi', 3]]);
    expect(t.store.shop.ledgerCheck().drift).toEqual([]);
  });

  it('a give-back after a sale floors the pocket, and a later day\'s catch adds to it: the daily check takes the pocket between the fold and the fold with no give-back (no drift), outside it a drift', () => {
    const t = setup();
    t.send('G', 'tally', { date: '2026-11-04', counts: { 'fish:whale-shark': 3 } });
    t.send('G', 'sell', { species: 'fish:whale-shark', n: 1, v: sellPrice('fish:whale-shark')! });
    t.send('G', 'tally_back', { date: '2026-11-04', counts: { 'fish:whale-shark': 3 } });
    t.box.now += 2 * DAY;
    t.send('G', 'tally', { date: tokyo(t.box.now), counts: { 'fish:whale-shark': 2 } });
    expect(t.read().G.hp.v.p).toEqual([['fish:whale-shark', 2]]);
    expect(t.store.shop.ledgerCheck().drift).toEqual([]);
    // (the fold: 5 caught, 3 given back, 1 sold, 1; with no give-back taken, 4: the pocket held anywhere in 1..4 is no
    // drift, 0 or 5 is)
    const pocket = (n: number) => t.db.db.exec(`UPDATE ledger SET v = json_set(v, '$.p', json('${n ? `[["fish:whale-shark",${n}]]` : '[]'}')) WHERE who = 'G' AND part = 'hp'`);
    for (const [n, drift] of [[1, false], [4, false], [0, true], [5, true]] as const) {
      pocket(n);
      expect(t.store.shop.ledgerCheck().drift, `pocket ${n}`).toEqual(drift ? [{ who: 'G', part: 'p', stored: n, fold: 1, keys: ['fish:whale-shark'] }] : []);
    }
  });

  it('a give-back after the sale owes nothing: the pocket stays empty, the かいがら stay (the user, 2026-11-24)', () => {
    const t = setup();
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 1 } });
    t.send('A', 'sell', { species: 'fish:koi', n: 1, v: K });
    expect(t.send('A', 'tally_back', { date: '2026-11-04', counts: { 'fish:koi': 1 } }).ok).toBe(true);
    expect(t.read().A.hp.v).toEqual({ h: K, p: [] });
    expect(t.read().A.z.v).toEqual([]);
    expect(t.store.shop.ledgerCheck().drift).toEqual([]);
    // (the snapshot's ledgers: the same かいがら)
    expect((t.store.handle({ key: KEY_A, action: 'snapshot' }, 100) as Record<string, any>).ledgers.A.hp.v.h).toBe(K);
  });

  it('the clock at start reads the ledger and its log (LM-03): a walletset the newest write, a restart on a slower clock, a later sale still after it', () => {
    const t = setup();
    t.send('B', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } });
    t.box.now += 1000;
    const ws = t.store.shop.walletSet({ id: 'ws-1', who: 'A', h: 500, note: 'fix' }) as { at: string };
    // a restart, 60 s behind
    t.box.now -= 60_000;
    const again = storeOf(t.db, () => t.box.now);
    const r = again.handle({ key: keyOf.B, action: 'event', id: 'lm3-sell', type: 'sell', data: { species: 'fish:koi', n: 3, v: 3 * K } }, 100) as { ok: boolean };
    expect(r.ok).toBe(true);
    const sold = (t.db.db.prepare("SELECT at FROM events WHERE id = 'lm3-sell'").get() as { at: string }).at;
    expect(sold > ws.at).toBe(true);
  });

  it('an adjust that would take more than the balance is refused (LM-02): nothing floors, so its documented undo (−v) is exact', () => {
    const t = setup();
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } });
    t.send('A', 'sell', { species: 'fish:koi', n: 3, v: 3 * K });
    const h = t.read().A.hp.v.h;
    expect(t.store.shop.adjust({ id: 'adj-x', who: 'A', v: -(h + 1), note: 'mistake' })).toEqual({ ok: false, error: 'bad_request', detail: 'below 0', h });
    expect(t.read().A.hp.v.h).toBe(h);
    expect(t.db.db.prepare("SELECT count(*) AS n FROM events WHERE type = 'shop_adjust'").get()).toEqual({ n: 0 });
    // the whole balance may go, and come back exactly
    expect(t.store.shop.adjust({ id: 'adj-y', who: 'A', v: -h, note: 'all' })).toMatchObject({ ok: true, before: h, after: 0 });
    expect(t.store.shop.adjust({ id: 'adj-y2', who: 'A', v: h, note: 'undo' })).toMatchObject({ ok: true, before: 0, after: h });
  });

  it('a load into a record that holds its ledger (LM-01): its ledger part refused whole, nothing written (an older dump would roll every balance back); `force` takes it, said', () => {
    const t = setup();
    expect(t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows' }).ok).toBe(true);
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 50 } });
    t.send('A', 'sell', { species: 'fish:koi', n: 10, v: 10 * K });
    const dump = t.store.dumper.dump();
    t.send('A', 'sell', { species: 'fish:koi', n: 30, v: 30 * K });
    const held = JSON.stringify(t.read());
    const events = t.db.db.prepare('SELECT count(*) AS n FROM events').get();
    expect(t.store.load({ rows: dump.rows })).toEqual({ ok: false, error: 'bad_request', detail: 'ledger held' });
    expect(JSON.stringify(t.read())).toBe(held);
    expect(t.db.db.prepare('SELECT count(*) AS n FROM events').get()).toEqual(events);
    // the rows alone (no ledger part): recovered as ever
    const { ledger: _l, ledger_log: _g, ledger_only: _o, ...rows } = dump.rows as Record<string, unknown>;
    expect(t.store.load({ rows })).toMatchObject({ ok: true });
    expect(JSON.stringify(t.read())).toBe(held);
    // a restore drill, said so: the dump's ledger taken
    expect(t.store.load({ rows: dump.rows, force: true })).toMatchObject({ ok: true, forced: true });
    expect(t.read().A.hp.v.h).toBe(10 * K);
    // an older dump where a person had nothing (blank parts) over one who has: refused too
    const blankA = (dump.rows.ledger as unknown[][]).map((r) => (r[0] === 'A' && r[1] === 'hp' ? [r[0], r[1], r[2], r[3], '{"h":0,"p":[]}'] : r));
    expect(t.store.load({ rows: { ledger: blankA } })).toMatchObject({ ok: false, detail: 'ledger held' });
    // a fresh record whose nightly check seeded everyone empty: none held, the dump's taken
    const u = setup();
    u.store.shop.ledgerCheck();
    expect(u.read().A.hp.v).toEqual({ h: 0, p: [] });
    expect(u.store.load({ rows: dump.rows })).toMatchObject({ ok: true });
    expect(u.read().A.hp.v.h).toBe(10 * K);
  });

  it('a dump’s ledger loads as it was; a load into an empty record without one seeds again from the loaded rows', () => {
    const t = setup();
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 2 } });
    t.send('A', 'sell', { species: 'fish:koi', n: 1, v: K });
    const dump = t.store.dumper.dump().rows;
    expect(dump.ledger.length).toBe(4);
    expect(dump.ledger_log.length).toBe(2);
    const u = setup();
    expect(u.store.load({ rows: dump })).toMatchObject({ ok: true });
    expect(u.read()).toEqual(t.read());
    // (loaded again, a retried chunk's way: the log once, its chain unbroken)
    expect(u.store.load({ rows: dump })).toMatchObject({ ok: true });
    expect(u.store.dumper.counts().ledger_log).toBe(2);
    expect(u.store.shop.ledgerCheck().drift).toEqual([]);
    const v = setup();
    expect(v.store.load({ rows: { events: dump.events } })).toMatchObject({ ok: true });
    expect(v.read().A).toBeUndefined();
    v.store.handle({ key: KEY_A, action: 'event', id: 'after-load', type: 'tally', data: { date: '2026-11-04', counts: { 'fish:koi': 3 } } }, 100);
    expect(v.read().A.hp.v).toEqual({ h: K, p: [['fish:koi', 2]] });
  });

  it('an ack carries the parts its ops moved, each its seq; a snapshot every part on a first fetch, else those changed since; anyone’s, the guest’s phone too', () => {
    const t = setup();
    const ack = (who: W, type: string, data: object) => t.store.handle({ key: keyOf[who], action: 'events', events: [{ id: `x-${type}-${Math.random()}`, type, data }] }, 100) as Record<string, any>;
    // (the first op of A's seeds the whole: every part, then the tally's two again)
    expect(ack('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 2 } }).ledgers).toEqual({
      A: { hp: { seq: 2, at: expect.any(String), v: { h: 0, p: [['fish:koi', 2]] } }, z: { seq: 2, at: expect.any(String), v: [['fish:koi', 2]] }, w: { seq: 1, at: expect.any(String), v: [] }, g: { seq: 1, at: expect.any(String), v: [] } }
    });
    expect(ack('A', 'sell', { species: 'fish:koi', n: 1, v: K }).ledgers).toEqual({ A: { hp: { seq: 3, at: expect.any(String), v: { h: K, p: [['fish:koi', 1]] } } } });
    // (refused: nothing moved, the かいがら and pocket as they are)
    expect(ack('A', 'sell', { species: 'fish:koi', n: 5, v: 5 * K }).ledgers).toEqual({ A: { hp: { seq: 3, at: expect.any(String), v: { h: K, p: [['fish:koi', 1]] } } } });
    expect(ack('A', 'pref', { key: 'moveGoal', value: 500 }).ledgers).toBeUndefined();
    const first = t.store.handle({ key: KEY_C, action: 'snapshot' }, 100) as Record<string, any>;
    expect(Object.keys(first.ledgers.A).sort()).toEqual(['g', 'hp', 'w', 'z']);
    expect(first.ledgers.A.hp.v).toEqual({ h: K, p: [['fish:koi', 1]] });
    const since = first.rows.events.at(-1)[0];
    expect((t.store.handle({ key: KEY_B, action: 'snapshot', since }, 100) as Record<string, any>).ledgers).toEqual({});
    t.send('B', 'tally', { date: '2026-11-04', counts: { 'bug:ant': 1 } });
    const later = t.store.handle({ key: KEY_C, action: 'snapshot', since }, 100) as Record<string, any>;
    expect(Object.keys(later.ledgers)).toEqual(['B']);
    // (paged: on the last page only, read with its rows)
    let page = t.store.handle({ key: KEY_A, action: 'snapshot', page: 1 }, 100) as Record<string, any>;
    expect(page.ledgers).toBeUndefined();
    while (page.next) page = t.store.handle({ key: KEY_A, action: 'snapshot', page: 1, after: page.next }, 100) as Record<string, any>;
    expect(Object.keys(page.ledgers).sort()).toEqual(['A', 'B']);
  });

  it('ledger_retire: with its confirm and no drift, the shop’s rows and the day tallies past 36 days go (ids kept), a new epoch; then the daily prune keeps 2 days', () => {
    const t = setup();
    const count = (type: string) => (t.db.db.prepare('SELECT COUNT(*) AS n FROM events WHERE type = ?').get(type) as { n: number }).n;
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } });
    expect(t.send('A', 'sell', { species: 'fish:koi', n: 1, v: K }).ok).toBe(true);
    t.store.shop.adjust({ id: 'adj-1', who: 'B', v: 50, note: 'x' });
    // (a ベル spend as a load brings it, and a pref: never the retire's)
    t.store.load({ rows: { events: [['2026-11-03T00:00:00.000Z', 'A', 'sp-1', 'spend', JSON.stringify({ spendId: 'sp-1', item: 'snack', bells: 300, day: '2026-11-03' })]] } });
    t.send('A', 'pref', { key: 'moveGoal', value: 500 });
    // (an old day's tally, as a load brings it: past the 36 days)
    t.store.load({ rows: { events: [['2026-09-01T00:00:00.000Z', 'B', 'old-t', 'tally', JSON.stringify({ date: '2026-09-01', counts: { 'bug:ant': 1 } })]] } });
    expect(t.store.shop.ledgerRetire({})).toMatchObject({ ok: false, error: 'bad_request' });
    // (the loaded tally is a drift: B's totals never took it; the retire waits for the check)
    expect(t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows' })).toMatchObject({ ok: false, detail: 'drift' });
    t.store.shop.walletSet({ id: 'ws', who: 'B', h: 50, note: 'x' });
    t.db.db.exec(`UPDATE ledger SET v = '[["bug:ant",1]]' WHERE who = 'B' AND part = 'z'`);
    t.db.db.exec(`UPDATE ledger SET v = '{"h":50,"p":[["bug:ant",1]]}' WHERE who = 'B' AND part = 'hp'`);
    expect(t.store.shop.ledgerCheck().drift).toEqual([]);
    expect(t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows', dry: true })).toEqual({ ok: true, dry: true, shop: 2, tallies: 1 });
    expect(count('sell')).toBe(1);
    const rev = t.store.rev(), spends = count('spend');
    expect(spends).toBe(1);
    const r = t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows' }) as Record<string, any>;
    expect(r).toMatchObject({ ok: true, shop: 2, tallies: 1 });
    expect(r.rev).not.toBe(rev);
    expect([count('sell'), count('shop_adjust'), count('tally'), count('spend'), count('pref')]).toEqual([0, 0, 1, 1, 1]);
    // (the ids stay: a late retry is a duplicate)
    expect(t.store.handle({ key: KEY_A, action: 'event', id: 'l2', type: 'sell', data: { species: 'fish:koi', n: 1, v: K } }, 100)).toMatchObject({ ok: true, duplicate: true });
    // the stored ledger judges on alone, no fold checked
    expect(t.send('A', 'sell', { species: 'fish:koi', n: 2, v: 2 * K }).ok).toBe(true);
    expect(t.send('A', 'sell', { species: 'fish:koi', n: 1, v: K })).toMatchObject({ ok: false, detail: 'pocket short' });
    expect(t.store.shop.ledgerCheck().drift).toEqual([]);
    expect(t.read().A.hp.v).toEqual({ h: 3 * K, p: [] });
    // the daily prune: a new sale stays 2 days
    expect(t.store.shop.ledgerPrune()).toEqual({ shop: 0, tallies: 0, more: false });
    t.box.now += 3 * DAY;
    expect(t.store.shop.ledgerPrune()).toEqual({ shop: 1, tallies: 0, more: false });
  });

  it('the daily prune does nothing before the retire', () => {
    const t = setup();
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } });
    t.send('A', 'sell', { species: 'fish:koi', n: 1, v: K });
    t.box.now += 60 * DAY;
    expect(t.store.shop.ledgerPrune()).toEqual({ shop: 0, tallies: 0, more: false });
  });

  for (const retired of [false, true])
    it(`another relay's farm rules at start (its meta key): ${retired ? 'the record ledger-only (production since 11-27): the field kept as it is, never folded from rows it no longer has' : 'the rows kept: the field folded again from them, ours marked'}`, () => {
      const t = setup();
      const P = 'fd:f.0.0';
      t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:whale-shark': 1 } });
      t.send('A', 'sell', { species: 'fish:whale-shark', n: 1, v: sellPrice('fish:whale-shark')! });
      t.send('A', 'buy_starts', { crop: 'tomato', n: 1, v: FARM.startBuy });
      if (retired) expect(t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows' }).ok).toBe(true);
      expect(t.send('A', 'farm', { ops: [{ o: 'plant', p: P, c: 'tomato', src: 'start' }] }).ok).toBe(true);
      const field = () => t.db.db.prepare("SELECT seq, v FROM ledger WHERE who = 'F'").get() as { seq: number; v: string };
      const before = field();
      // (a relay of other rules left its key: a rollback, an older build)
      t.db.db.exec("DELETE FROM meta WHERE k LIKE 'farm|%'; INSERT INTO meta (k, v) VALUES ('farm|t1d', 'x')");
      storeOf(t.db, () => (t.box.now += 10));
      const after = field();
      const keys = (t.db.db.prepare("SELECT k FROM meta WHERE k LIKE 'farm|%' ORDER BY k").all() as { k: string }[]).map((r) => r.k);
      if (retired) {
        expect(after).toEqual(before);
        expect(keys).toEqual([]);
      } else {
        expect([after.seq, after.v]).toEqual([before.seq + 1, before.v]);
        expect(keys).toEqual(['farm|t6h']);
      }
    });

  it('the field is stored: a farm row steps it, an ack and a snapshot carry it (by its seq), the retire takes the farm rows too', () => {
    const t = setup();
    const P = 'fd:f.0.0';
    t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:whale-shark': 1 } });
    t.send('A', 'sell', { species: 'fish:whale-shark', n: 1, v: sellPrice('fish:whale-shark')! });
    t.send('A', 'buy_starts', { crop: 'tomato', n: 1, v: FARM.startBuy });
    const ack = t.store.handle({ key: KEY_A, action: 'event', id: 'f1', type: 'farm', data: { ops: [{ o: 'plant', p: P, c: 'tomato', src: 'start' }] } }, 100) as Record<string, any>;
    // (ripe FARM.growMs after the row's `at`, the field's own)
    expect(ack.field).toMatchObject({ seq: 2, v: [[P, { c: 'tomato', t: Date.parse(ack.field.at) + FARM.growMs }]] });
    expect(ack.ledgers.A.hp.v.p).toEqual([]);
    const first = t.store.handle({ key: KEY_C, action: 'snapshot' }, 100) as Record<string, any>;
    expect(first.field).toEqual(ack.field);
    expect((t.store.handle({ key: KEY_C, action: 'snapshot', since: first.rows.events.at(-1)[0] }, 100) as Record<string, any>).field).toBeUndefined();
    expect(t.store.shop.shopCheck()).toEqual({ ok: true, farm: 'same' });
    expect(t.store.shop.ledgerCheck().drift).toEqual([]);
    const count = () => (t.db.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'farm'").get() as { n: number }).n;
    expect(count()).toBe(1);
    expect(t.store.shop.ledgerRetire({ confirm: 'retire-ledger-rows' })).toMatchObject({ ok: true, shop: 3 });
    expect(count()).toBe(0);
    // (the field as kept: its plant still there, dug up by its op judged against it)
    expect(t.send('A', 'farm', { ops: [{ o: 'dig', p: P }] }).ok).toBe(true);
    expect(t.read().A.hp.v.p).toEqual([['goods:tomato-start', 1]]);
    expect(t.store.shop.shopCheck()).toEqual({ ok: true, farm: 'kept' });
  });
});

describe('a stored value that isn’t JSON (2026-12-08 review)', () => {
  const make = (throwOn?: RegExp) => {
    const db = memSql(), told: string[] = [];
    let armed = false;
    const sql = { exec: (q: string, ...b: never[]) => { if (armed && throwOn?.test(q)) throw new Error('SQLITE_CORRUPT'); return db.sql.exec(q, ...b); } } as typeof db.sql;
    const store = new StoreCore({ sql, tx: db.tx, keys: { KEY_A, KEY_B, KEY_C }, now: () => T0, notify: () => {}, corrupt: (w) => void told.push(w) });
    let n = 0;
    const send = (who: W, type: string, data: object) => store.handle({ key: keyOf[who], action: 'event', id: `c${++n}`, type, data }, 100) as Record<string, any>;
    return { db, store, told, send, arm: () => (armed = true) };
  };

  it('a person’s stored かいがら damaged: the snapshot leaves that part out, never a throw', () => {
    const t = make();
    expect(t.send('B', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 2 } }).ok).toBe(true);
    t.db.db.exec("UPDATE ledger SET v = 'not json' WHERE who = 'B' AND part = 'hp'");
    const s = t.store.handle({ key: KEY_A, action: 'snapshot' }, 100) as Record<string, any>;
    expect(s.ok).toBe(true);
    expect(s.ledgers.B.hp).toBeUndefined();
    expect(s.ledgers.B.z.v).toEqual([['fish:koi', 2]]);
    // (told once: store.corrupt `ledger`)
    expect(t.told).toEqual(['ledger']);
  });

  it('the stored field damaged: told, never folded over (the shared farm kept for the admin), the op unavailable, a snapshot still served', () => {
    const t = make();
    expect(t.send('A', 'farm', { ops: [{ o: 'dig', p: 'fd:f.0.0' }] }).error).not.toBe('unavailable');
    t.db.db.exec("UPDATE ledger SET v = 'not json' WHERE who = 'F' AND part = 'field'");
    const r = t.send('B', 'farm', { ops: [{ o: 'water', p: 'fd:f.0.0' }] });
    expect([r.ok, r.error]).toEqual([false, 'unavailable']);
    expect(t.db.db.prepare("SELECT v FROM ledger WHERE who = 'F'").get()).toEqual({ v: 'not json' });
    expect(t.told).toContain('field');
    const s = t.store.handle({ key: KEY_A, action: 'snapshot' }, 100) as Record<string, any>;
    expect([s.ok, s.field]).toEqual([true, undefined]);
  });

  it('the ledger parts read after the commit throwing: the op still ok (kept), the reply without them', () => {
    const t = make(/^SELECT who, part, seq, at, v FROM ledger WHERE at > \?/); // (ledgersMoved's read alone)
    expect(t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 1 } }).ok).toBe(true);
    t.arm();
    const r = t.send('A', 'tally', { date: '2026-11-04', counts: { 'fish:koi': 3 } });
    expect([r.ok, r.error, r.ledgers]).toEqual([true, undefined, undefined]);
    expect(t.told).toEqual(['shop']);
    const b = t.store.handle({ key: KEY_A, action: 'events', events: [{ id: 'c9', type: 'tally', data: { date: '2026-11-04', counts: { 'fish:koi': 4 } } }] }, 100) as Record<string, any>;
    expect([b.ok, b.results[0].ok, b.ledgers]).toEqual([true, true, undefined]);
    // (kept: the day's tally slot holds the last one)
    expect(t.db.db.prepare("SELECT id FROM events WHERE type = 'tally'").all()).toEqual([{ id: 'c9' }]);
  });
});
