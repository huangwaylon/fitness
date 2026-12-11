// An action must show at once, in live mode (queued events through the model)
// (the demo runs the same model on generated rows: store/demo/rows.test.ts), and must not snap back between the server's ack and the next fetch.
import { beforeEach, describe, expect, it } from 'vitest';
import type { EventRow, SnapshotRows } from '#lib/contract/api.ts';
import { configureStorage, type KV } from '#lib/sync/storage.ts';
import { configureTransport } from '#lib/sync/transport.ts';
import { enqueue, flush, queued, unqueue, type QueuedEvent } from '#lib/sync/queue.ts';
import { applySnapshot, type SnapshotCache } from '#lib/sync/cache.ts';
import { setKey } from '#lib/sync/pairing.ts';
import { buildWeekView } from '#lib/model/week.ts';
import { composeModel, notInCache } from './view.ts';
import { asRecord } from '#lib/sync/fake-record.fixture.ts';
import { mergeRows } from '#lib/model/snapshot.ts';
import { reduce } from '#lib/model/state.ts';

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const NOW = Date.parse('2026-11-18T12:00:00.000Z'); // Wed 21:00 JST
const rows = (): SnapshotRows => ({
  metrics: [['2026-11-17T12:00:00.000Z', 'A', '2026-11-17', 'steps', 6000], ['2026-11-18T11:00:00.000Z', 'A', '2026-11-18', 'move_kcal', 450]],
  events: []
});
const ev = (id: string, type: QueuedEvent['type'], data: Record<string, unknown>): QueuedEvent => ({ id, type, data, queuedAt: NOW, tries: 0, nextAt: NOW });

function composeView(cache: SnapshotCache, queue: QueuedEvent[], now: number) {
  const m = composeModel(cache, queue, now);
  return buildWeekView(m.state, m.me, m.now);
}

beforeEach(() => {
  configureStorage({ local: new Mem() });
  configureTransport({ fetch: (async (_u: unknown, init?: RequestInit) => new Response(JSON.stringify(asRecord(() => ({ ok: true }))(JSON.parse(String(init?.body)))))) as typeof fetch, url: 'https://script.example/exec' });
  setKey('ab'.repeat(32), 'A');
});

describe('live optimistic view', () => {
  const cache = applySnapshot(null, { me: 'A', rev: 'r1', now: new Date(NOW).toISOString(), rows: rows() }, NOW);

  it('a new Move goal re-prices today’s 🍐 at once', () => {
    const before = composeView(cache, [], NOW);
    expect(before.people.A.rings.pear).toEqual({ today: 450, goal: 600, met: false, stretched: false });
    const after = composeView(cache, [ev('g1', 'pref', { key: 'moveGoal', value: 450 })], NOW);
    expect(after.people.A.rings.pear).toEqual({ today: 450, goal: 450, met: true, stretched: false });
    expect(after.people.A.today.bells).toBe(before.people.A.today.bells + 1);
  });

  it('keeps an acked event in the view until the server rows bring it back', async () => {
    enqueue('pref', { key: 'moveGoal', value: 450 }, NOW);
    const sent = queued();
    const r = await flush(() => NOW);
    expect(r.sent).toBe(1);
    expect(queued()).toEqual([]);
    // Before the fix the store composed only `queued()` here, so the change vanished until the reconcile fetch.
    const pending = notInCache(cache, sent);
    expect(composeView(cache, [...pending, ...queued()], NOW).people.A.moveGoal).toBe(450);
    const fetched = { ...cache, rows: mergeRows(cache.rows, { events: [['2026-11-18T12:00:01.000Z', 'A', sent[0].id, 'pref', JSON.stringify(sent[0].data)]] }) };
    expect(notInCache(fetched, sent)).toEqual([]);
  });

  it('holds an undoable event: it shows at once, is not sent in the window, and undo drops it', async () => {
    const held = enqueue('spend_void', { spendId: 's1' }, NOW, 5000);
    expect((await flush(() => NOW)).sent).toBe(0);
    expect(unqueue(held.id)).toBe(true);
    expect(queued()).toEqual([]);
    const later = enqueue('spend_void', { spendId: 's1' }, NOW, 5000);
    expect((await flush(() => NOW + 5000)).sent).toBe(1);
    expect(unqueue(later.id)).toBe(false);
  });

  it('queued events fold over the cached rows’ one reduce: the same State as a whole reduce, the base untouched', () => {
    const base = applySnapshot(null, { me: 'A', rev: 'r1', now: new Date(NOW).toISOString(), rows: {
      ...rows(),
      events: [
        ['2026-11-17T12:00:01.000Z', 'A', 'p0', 'pref', '{"key":"villagerName","value":"ウェイ"}'],
        ['2026-11-17T12:00:02.000Z', 'B', 'f0', 'find', '{"kind":"fish","id":"dab"}'],
        ['2026-11-17T12:00:03.000Z', 'A', 's0', 'spend', '{"spendId":"sp0","item":"snack","bells":20}']
      ]
    } }, NOW);
    const q = [
      ev('g1', 'pref', { key: 'moveGoal', value: 450 }), ev('n1', 'pref', { key: 'villagerName', value: 'うめ' }),
      ev('v1', 'spend_void', { spendId: 'sp0' }), ev('f1', 'find', { kind: 'bug', id: 'moth' }), ev('h1', 'harvest', { week: '2026-11-09' })
    ];
    const plain = composeModel(base, [], NOW);
    const snap = JSON.stringify(plain.state, (_k, v) => (v instanceof Map ? [...v] : v));
    const folded = composeModel(base, q, NOW, plain);
    expect(folded.state).not.toBe(plain.state);
    // the cached rows' State is reused (not reduced again) and never changed by the fold
    expect(composeModel(base, [], NOW).state).toBe(plain.state);
    expect(JSON.stringify(plain.state, (_k, v) => (v instanceof Map ? [...v] : v))).toBe(snap);
    expect(folded.state.metrics).toBe(plain.state.metrics);
    // …and the fold is exactly what reducing everything at once gives
    // (the queued rows as the fold stamped them: `from.extra` keys each by its id and stamp)
    const extra = folded.from!.extra.split(',').map((k): EventRow => {
      const [id, at] = k.split('|'), e = q.find((x) => x.id === id)!;
      return [new Date(Number(at)).toISOString(), 'A', id, e.type, JSON.stringify(e.data)];
    });
    const whole = { state: reduce({ ...base.rows, events: [...base.rows.events, ...extra] }, folded.from!.rev) };
    const norm = (s: unknown) => JSON.stringify(s, (_k, v) => (v instanceof Map ? [...v] : v));
    expect(norm(folded.state)).toBe(norm(whole.state));
    expect(folded.state.prefs.A.villagerName).toBe('うめ');
    expect(folded.state.spendVoids.map((x) => x.spendId)).toEqual(['sp0']);
    expect(plain.state.spendVoids).toEqual([]);
  });

  it('the recompute’s key is the queued rows’ identity: the same queue reuses the State, a held one’s data replaced (same id and stamp) folds again', () => {
    const base = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-17T12:00:00.000Z', rows: { metrics: [], events: [] } }, NOW);
    const g = ev('n1', 'pref', { key: 'villagerName', value: 'うめ' });
    const a = composeModel(base, [g], NOW);
    expect(a.from!.extra).not.toContain('villagerName');
    expect(composeModel(base, [g], NOW + 60_000, a).state).toBe(a.state);
    const b = composeModel(base, [{ ...g, data: { key: 'villagerName', value: 'もも' } }], NOW, a);
    expect(b.state).not.toBe(a.state);
    expect(b.state.prefs.A.villagerName).toBe('もも');
  });
});

// The stored ledgers (docs/backend.md#the-ledger, `hp` the かいがら): the cache's beside the rows; a queued shop row `unsent` until acked.
describe('the stored ledgers in the composed model', () => {
  it('the cache’s ledgers ride the state; only the unacked events’ shop rows are unsent; the same state while nothing changes', () => {
    const hp = (h: number, seq: number) => ({ seq, at: '2026-11-18T03:00:00.000Z', v: { h, p: [['fish:koi', 3]] } });
    const base = applySnapshot(null, { me: 'A', rev: 'r1', now: '2026-11-18T12:00:00.000Z', rows: {
      metrics: [], events: [['2026-11-18T03:00:00.000Z', 'A', 't0', 'tally', '{"date":"2026-11-18","counts":{"fish:koi":3}}']]
    }, ledgers: { A: { hp: hp(100, 2) } } }, NOW);
    const sell = (id: string) => ev(id, 'sell', { species: 'fish:koi', n: 1, v: 2000 });
    const q = [{ ...sell('s1'), ackedAt: NOW }, sell('s2')];
    const m = composeModel(base, q, NOW);
    expect(m.state.ledgers).toEqual({ A: { hp: hp(100, 2) } });
    expect(m.state.shop.map((r) => [r.queued, r.unsent])).toEqual([[true, undefined], [true, true]]);
    expect(composeModel(base, q, NOW, m).state).toBe(m.state);
    // a new part (an ack's): a new state
    const next = composeModel({ ...base, ledgers: { A: { hp: hp(2100, 3) } } }, q, NOW, m);
    expect(next.state).not.toBe(m.state);
    expect(next.state.ledgers?.A?.hp).toEqual(hp(2100, 3));
    // none (the demo, an older relay): no ledgers on the state
    expect(composeModel({ ...base, ledgers: undefined }, q, NOW).state.ledgers).toBeUndefined();
  });
});

// The Sunday harvest froze on its end card (the user, 2026-12-07): the ack put my 受け取る into the cache at the
// record's `at`, a few ms past the phone's server-clock `now` (the skew trails the server by the reply's latency) and
// past `since` (unmoved by own rows), so the model dropped it as a future row: 島へ戻る found the week still waiting on
// me and kept the overlay up until the minute tick.
describe('my own stored rows are never in the future', () => {
  const SUN = Date.parse('2026-12-06T11:00:00.000Z'); // Sun 20:00 JST: the week's harvest open
  const week = (): SnapshotRows => ({
    metrics: (['A', 'B'] as const).map((p): SnapshotRows['metrics'][number] => ['2026-12-01T12:00:00.000Z', p, '2026-12-01', 'steps', 12000]),
    events: []
  });
  const cache = applySnapshot(null, { me: 'A', rev: 'r1', now: new Date(SUN).toISOString(), rows: week() }, SUN);

  it('the harvest the record just stored counts for me at once, though its `at` is past the phone’s now', () => {
    expect(composeView(cache, [], SUN).harvest?.confirmedBy).toEqual([]);
    const stored = { ...cache, rows: mergeRows(cache.rows, { events: [[new Date(SUN + 40).toISOString(), 'A', 'h1', 'harvest', JSON.stringify({ week: '2026-11-30' })]] }) };
    expect(composeView(stored, [], SUN).harvest?.confirmedBy).toEqual(['A']);
    expect(composeModel(stored, [], SUN).now).toBe(SUN + 40);
  });
});
