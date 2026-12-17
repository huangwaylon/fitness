// The record's slot and ledger rules (docs/backend.md#the-record) under seeded phone traffic: two devices a person,
// out of order, batches and groups, lost acks resent, the clock stepping back; the invariants checked after each
// delivery are listed at their asserts. A twin in production's ledger-only mode must answer the same.
import { describe, expect, it } from 'vitest';
import { sellPrice } from '../../app/src/lib/contract/shop.ts';
import { buyPrice, stockOf } from '../../app/src/lib/contract/stock.ts';
import { FARM } from '../../app/src/lib/contract/farm.ts';
import { memSql } from './sqlite.ts';
import { keyOf, storeOf } from './fixtures.ts';

type W = 'A' | 'B' | 'G';
type Op = { id: string; type: string; data: Record<string, unknown>; group?: string };
const WHO: W[] = ['A', 'B', 'G'];
const T0 = Date.parse('2026-11-04T03:00:00.000Z');
const DAY = 86_400_000;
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

function run(seed: number, steps: number) {
  const r = rand(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const box = { now: T0 };
  const db = memSql();
  let store = storeOf(db, () => box.now);
  // production's mode (since 2026-11-27): the shop's rows retired, the stored ledger the record's alone, its rows
  // pruned nightly; fed the same ops, it must answer and keep its ledgers exactly as the record with every row
  // (both seeded alike first: the retire seeds every person, so the record does too, by its daily check)
  const twinDb = memSql();
  let twin = storeOf(twinDb, () => box.now);
  expect(store.shop.ledgerCheck().drift).toEqual([]);
  expect(twin.shop.ledgerRetire({ confirm: 'retire-ledger-rows' }).ok).toBe(true);
  const both = (body: Record<string, unknown>, at: string): Record<string, unknown> => {
    const a = store.handle(body, 100) as Record<string, unknown>, b = twin.handle(body, 100) as Record<string, unknown>;
    expect(b, `${at} twin`).toEqual(a);
    return a;
  };
  const ledgerRows = (d: typeof db) => JSON.stringify(d.db.prepare('SELECT who, part, seq, at, v FROM ledger ORDER BY who, part').all());
  const q = <T,>(s: string, ...b: (string | number)[]) => db.db.prepare(s).all(...b) as T[];
  const one = (s: string) => JSON.stringify(q(s));
  const species = ['fish:koi', 'fish:whale-shark', 'bug:common-butterfly', 'item:froggy-chair'];
  const plots = ['fd:f.0.0', 'fd:f.1.0'];
  // each device's queue (two a person), the ops acked once (resent later: a lost ack), what each tally day was sent
  const queues = new Map<string, Op[]>(WHO.flatMap((w) => [[`${w}1`, []], [`${w}2`, []]]));
  const acked: { who: W; op: Op }[] = [];
  const tallySent = new Map<string, Record<string, number>>();
  let n = 0;
  const id = () => `f${seed}-${++n}`;

  const make = (who: W): Op[] => {
    const today = tokyo(box.now), x = r();
    // a give-back (a claim race lost after the tally): some of a day's catch, up to what it holds (else `tally short`)
    if (x < 0.05) {
      const day = tallySent.get(`${who}|${today}`), s = day ? pick(Object.keys(day)) : undefined;
      if (s) return [{ id: id(), type: 'tally_back', data: { date: today, counts: { [s]: 1 + Math.floor(r() * day![s]) } } }];
    }
    if (x < 0.3) {
      const s = pick(species), c: Record<string, number> = {};
      // (a device's count of the day: either phone may send a higher or a lower one than the other)
      c[s] = 1 + Math.floor(r() * 6);
      return [{ id: id(), type: 'tally', data: { date: today, counts: c } }];
    }
    if (x < 0.48) {
      const s = pick(species.slice(0, 3)), k = 1 + Math.floor(r() * 3);
      return [{ id: id(), type: 'sell', data: { species: s, n: k, v: k * sellPrice(s)! } }];
    }
    if (x < 0.6) {
      // the shop's ぜんぶ かう: a group of buys, all or none
      const items = [...new Set([pick(stockOf(today).slice(0, 6)), pick(stockOf(today).slice(0, 6))])];
      const g = id();
      return items.map((item, i) => ({ id: i ? id() : g, type: 'buy', data: { item, price: buyPrice(item)!, d: today }, group: g }));
    }
    if (x < 0.66) return [{ id: id(), type: 'buy_starts', data: { crop: 'tomato', n: 1, v: FARM.startBuy } }];
    if (x < 0.78) {
      const p = pick(plots), o = pick(['plant', 'harvest', 'water', 'dig']);
      return [{ id: id(), type: 'farm', data: { ops: [o === 'plant' ? { o, p, c: 'tomato', src: 'start' } : o === 'harvest' ? { o, p, n: 1 } : { o, p }] } }];
    }
    // a game's reward, sent by any player for those who played (the same game again from the other phone: paid once)
    const to = WHO.filter(() => r() < 0.6);
    return to.length ? [{ id: id(), type: 'sg_reward', data: { g: `sg-game-${String(Math.floor(r() * 4)).padStart(4, '0')}`, v: 1 + Math.floor(r() * 500), to, d: today } }] : [];
  };

  const noteAcked = (who: W, op: Op, res: Record<string, unknown>) => {
    if (!res.ok || res.duplicate) return;
    acked.push({ who, op });
    if (op.type === 'tally') {
      const k = `${who}|${String(op.data.date)}`, m = (tallySent.get(k) ?? {}) as Record<string, number>;
      for (const [s, c] of Object.entries(op.data.counts as Record<string, number>)) m[s] = Math.max(m[s] ?? 0, c);
      tallySent.set(k, m);
    }
  };

  // a poller per person: `since` its newest row's `at`, every row it was sent, by id
  // (its `since` the newest `at` it got, the ledgers' too, as the phones take it: app sync/cache.ts; the parts it holds
  // each the highest seq it heard)
  const polled = new Map<W, { since: string; ids: Set<string>; parts: Map<string, { seq: number; v: unknown }> }>(WHO.map((w) => [w, { since: '', ids: new Set(), parts: new Map() }]));
  const poll = (w: W) => {
    const p = polled.get(w)!;
    const body = { key: keyOf[w], action: 'snapshot', ...(p.since ? { since: p.since } : {}) };
    const s = store.handle(body, 100) as { ok: boolean; rows: { events: string[][]; metrics: string[][] }; ledgers?: Record<string, Record<string, { seq: number; at: string; v: unknown }>> };
    // (the twin read alike: a read's `now` is taken on the record's clock, so both clocks stay in step)
    twin.handle(body, 100);
    expect(s.ok).toBe(true);
    for (const e of s.rows.events) {
      p.ids.add(e[2]);
      if (e[0] > p.since) p.since = e[0];
    }
    for (const [who, parts] of Object.entries(s.ledgers ?? {})) for (const [part, x] of Object.entries(parts)) {
      const k = `${who}|${part}`, had = p.parts.get(k);
      if (!had || x.seq > had.seq) p.parts.set(k, { seq: x.seq, v: x.v });
      if (x.at > p.since) p.since = x.at;
    }
  };

  for (let step = 0; step < steps; step++) {
    const at = `seed ${seed} step ${step}`;
    // the record's clock: on, a day now and then, or back up to 90 s (another machine's clock)
    const c = r();
    // (2-day jumps: a run crosses the 35/36-day tally and games prunes)
    box.now += c < 0.08 ? -Math.floor(r() * 90_000) : c < 0.14 ? 2 * DAY : 1000 + Math.floor(r() * 20_000);
    // the object let go and made again (a restart: the clock and the ledger read back from the record), both copies
    if (r() < 0.04) {
      store = storeOf(db, () => box.now);
      twin = storeOf(twinDb, () => box.now);
    }
    // an admin correction or a balance set, on both copies alike, the same answer (an adjust never below 0: LM-02)
    if (r() < 0.04) {
      const w = pick(WHO), aid = id(), adj = r() < 0.7;
      const v = (r() < 0.5 ? -1 : 1) * (1 + Math.floor(r() * 3000)), h = Math.floor(r() * 5000);
      const run = (x: typeof store) => (adj ? x.shop.adjust({ id: aid, who: w, v, note: 'fuzz' }) : x.shop.walletSet({ id: aid, who: w, h, note: 'fuzz' }));
      const a = run(store);
      expect(run(twin), `${`seed ${seed} step ${step}`} admin twin`).toEqual(a);
      if (adj && a.ok === false) expect(a.detail, 'only a floor refuses an adjust').toBe('below 0');
    }
    const who = pick(WHO), dev = `${who}${pick(['1', '2'])}`;
    const x = r();
    if (x < 0.45) {
      queues.get(dev)!.push(...make(who));
      continue;
    }
    if (x < 0.55 && acked.length) {
      // a lost ack: the op sent again, by id; nothing changes
      const a = pick(acked);
      const before = [one('SELECT count(*) AS n FROM events'), one('SELECT * FROM ledger ORDER BY who, part'), one('SELECT count(*) AS n FROM ledger_log')];
      const res = both({ key: keyOf[a.who], action: 'event', ...a.op }, at);
      expect(res, at).toMatchObject({ ok: true, duplicate: true });
      expect([one('SELECT count(*) AS n FROM events'), one('SELECT * FROM ledger ORDER BY who, part'), one('SELECT count(*) AS n FROM ledger_log')], at).toEqual(before);
      continue;
    }
    const queue = queues.get(dev)!;
    if (!queue.length) continue;
    // out of order: a random op of the queue (a group's ops together), or the queue's head as a batch
    let batch: Op[];
    if (r() < 0.5) {
      const head = queue[Math.floor(r() * queue.length)];
      batch = head.group ? queue.filter((o) => o.group === head.group) : [head];
    } else batch = queue.slice(0, 1 + Math.floor(r() * 5));
    const asEvent = batch.length === 1 && !batch[0].group && r() < 0.5;
    const replies: Record<string, unknown>[] = asEvent
      ? [both({ key: keyOf[who], action: 'event', ...batch[0] }, at)]
      : ((both({ key: keyOf[who], action: 'events', events: batch }, at) as { results: Record<string, unknown>[] }).results);
    expect(replies.length, at).toBe(batch.length);
    const known = (i: string) => q('SELECT 1 FROM ids WHERE id = ?', i).length > 0;
    for (const [i, op] of batch.entries()) {
      const res = replies[i];
      noteAcked(who, op, res);
      // an op answered is off the queue (a refusal too: the phone drops it); a lost ack later resends acked ones
      queue.splice(queue.indexOf(op), 1);
      // an id is known exactly when it was kept or acknowledged (never a refused one)
      expect(known(op.id), `${at} ${op.type} ${JSON.stringify(res)}`).toBe(res.ok === true);
    }
    // a group all or none: its ops all kept, or none (a piece owned already refused alone)
    const groups = new Set(batch.map((o) => o.group).filter(Boolean));
    for (const g of groups) {
      const ops = batch.filter((o) => o.group === g), rs = ops.map((o) => replies[batch.indexOf(o)]);
      const others = rs.filter((x) => !(x.ok === false && x.detail === 'owned'));
      expect(others.every((x) => x.ok) || others.every((x) => !x.ok), at).toBe(true);
    }

    // the stored ledger is the rows' fold, its log chained; the retired twin's the same (its chain alone checked)
    expect(store.shop.ledgerCheck().drift, at).toEqual([]);
    expect(twin.shop.ledgerCheck().drift, at).toEqual([]);
    expect(ledgerRows(twinDb), `${at} twin ledger`).toBe(ledgerRows(db));
    // (the twin's nightly prune now and then: its old shop rows and tallies go, its judgements stay the ledger's)
    if (r() < 0.05) twin.shop.ledgerPrune();
    // `at` strictly increasing in write order, the clock's steps back or not (the ledger's log: an op's rows share
    // its `at`, a reward's one a recipient)
    for (const [t, strict] of [['events', true], ['ledger_log', false]] as const) {
      const ats = q<{ at: string }>(`SELECT at FROM ${t} ORDER BY seq`).map((z) => z.at);
      for (let k = 1; k < ats.length; k++) expect(strict ? ats[k] > ats[k - 1] : ats[k] >= ats[k - 1], `${at} ${t} ${k}`).toBe(true);
    }
    const l = store.shop.ledgerRead() as Record<string, Record<string, { v: unknown }>>;
    for (const w of WHO) {
      if (!l[w]) continue;
      const hp = l[w].hp.v as { h: number; p: [string, number][] };
      expect(hp.h, at).toBeGreaterThanOrEqual(0);
      for (const [, k] of hp.p) expect(k, at).toBeGreaterThan(0);
      // a piece once
      const items = (l[w].w?.v as [string, number][] | undefined ?? []).map(([i]) => i);
      expect(new Set(items).size, at).toBe(items.length);
    }
    // a game pays a person once (the ledger's log: one sg_reward a game and person)
    const paid = new Map<string, number>();
    for (const z of q<{ who: string; d: string }>("SELECT who, d FROM ledger_log WHERE type = 'sg_reward'")) {
      const k = `${z.who}|${(JSON.parse(z.d) as { g: string }).g}`;
      paid.set(k, (paid.get(k) ?? 0) + 1);
    }
    for (const [k, v] of paid) expect(v, `${at} ${k}`).toBe(1);
    // a day's tally: each entry the largest any device sent
    for (const [k, m] of tallySent) {
      const row = q<{ data: string }>('SELECT data FROM events WHERE slot = ?', `tally|${k}`)[0];
      expect(row && (JSON.parse(row.data) as { counts: unknown }).counts, `${at} ${k}`).toEqual(m);
    }
    if (r() < 0.3) poll(pick(WHO));
  }

  // every poller, caught up, holds each row of a full snapshot (none missed by `since`)
  for (const w of WHO) {
    poll(w);
    const full = store.handle({ key: keyOf[w], action: 'snapshot' }, 100) as unknown as { rows: { events: string[][] } };
    const missed = full.rows.events.filter((e) => !polled.get(w)!.ids.has(e[2])).map((e) => e[2]);
    expect(missed, `seed ${seed} ${w}`).toEqual([]);
    // and the ledgers as the record has them now: each part the poller holds the full snapshot's (none missed by the
    // `since` it took from them, restarts and the clock's steps back included: LM-03)
    const fl = (full as unknown as { ledgers: Record<string, Record<string, { seq: number; v: unknown }>> }).ledgers;
    for (const [who, parts] of Object.entries(fl)) for (const [part, x] of Object.entries(parts)) {
      expect(polled.get(w)!.parts.get(`${who}|${part}`), `seed ${seed} ${w} ${who}|${part}`).toEqual({ seq: x.seq, v: x.v });
    }
  }
  return { acked: acked.length, events: q<{ n: number }>('SELECT count(*) AS n FROM events')[0].n };
}

describe('the record under phones’ retries and interleavings (seeded)', () => {
  for (const seed of [11, 12, 13, 14, 15, 16, 17, 18])
    it(`seed ${seed}: 300 steps keep every slot and ledger rule`, () => {
      const out = run(seed, 300);
      // (the run did real work: ops kept and rows held)
      expect(out.acked).toBeGreaterThan(20);
      expect(out.events).toBeGreaterThan(10);
    });
});
