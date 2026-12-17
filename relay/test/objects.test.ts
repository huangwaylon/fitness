// The Durable Objects' shells (src/storeObject.ts IslandStore, src/logObject.ts IslandLog, src/roomObject.ts IslandRoom)
// over a fake state: node:sqlite for their SQL (test/sqlite.ts), an in-memory key-value storage and alarm, `waitUntil`
// collecting its promises, the other objects as stubs. What each adds to its core: the RPC surface, the log events, the
// signed admin ops' dispatch, the alarms.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: unknown;
    env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  }
}));

import { IslandRoom, type Env } from '../src/index.ts';
import { SILENT_MS } from '../src/room.ts';
import { LIVE_V } from '../../app/src/lib/contract/live-protocol.ts';
import { IslandStore, twice } from '../src/storeObject.ts';
import { IslandLog } from '../src/logObject.ts';
import { newUsageCache, USAGE_CACHE, USAGE_TTL_MS } from '../src/cfUsage.ts';
import { CAPS_SAVE_MS, LogCore, type RelayEvent } from '../src/log.ts';
import { adminSecret, adminSig, PLACES_OPS, placesSecret } from '../src/sign.ts';
import { resetLogRoute } from '../src/logRoute.ts';
import { memSql } from './sqlite.ts';
import { SCHEMA_V } from '../src/store.ts';
import { slotOf } from '../src/archive.ts';
import { fakeGitHub, TOKEN, withApp } from './github.ts';
import { testKey } from '../../its/worker/test/ghKey.ts';
import { forgetTokens } from '../../its/worker/src/ghApp.ts';
import { generateX25519Identity, identityToRecipient } from 'age-encryption';
import { fakePushService, phoneKeys, vapidPair } from '../../its/worker/test/pushKit.ts';
import { fireAt } from '../../app/src/lib/contract/todoDue.ts';

const KEY_A = 'a1'.repeat(16);
const KEY_B = 'b2'.repeat(16);
const NOW = Date.parse('2026-11-02T03:00:00.000Z');
const DAY = 86_400_000;

type Calls = { [k: string]: unknown[][] };
let calls: Calls;
const rec = (name: string, ...args: unknown[]) => (calls[name] ??= []).push(args);
let room: Record<string, (...a: never[]) => unknown>;
let store: Record<string, (...a: never[]) => unknown>;
let log: Record<string, (...a: never[]) => unknown>;
let promises: Promise<unknown>[];
/** The log's answer to the record's budget ask (log.ts reads). */
let reads = { n: 0, pct: 0, shed: false, rshed: false, logsShed: false };
const settle = async () => {
  while (promises.length) await Promise.allSettled(promises.splice(0));
};
/** A few microtasks (the hello's weather fetch, not one the log waits on). */
const ticks = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const added = () => (calls['LOG.add'] ?? []).flatMap((a) => a[0] as RelayEvent[]);

const ns = (stub: () => object) => ({ idFromName: (n: string) => n, get: () => stub() });
const envOf = (extra: Partial<Env> = {}): Env => ({
  ROOM: ns(() => room),
  STORE: ns(() => store),
  LOG: ns(() => log),
  ALLOWED_ORIGINS: '',
  KEY_A,
  KEY_B,
  ...extra
}) as unknown as Env;

/** A Durable Object's state: SQLite, a key-value map, one alarm. */
function fakeState(o: { sockets?: () => unknown[] } = {}) {
  const db = memSql();
  const kv = new Map<string, unknown>();
  let alarm: number | null = null;
  const storage = {
    sql: db.sql,
    transactionSync: db.tx,
    // (as Durable Objects': an array of keys answers a Map of those it has)
    get: (k: string | string[]) => Promise.resolve(Array.isArray(k) ? new Map(k.filter((x) => kv.has(x)).map((x) => [x, kv.get(x)])) : kv.get(k)),
    put: (k: string, v: unknown) => (kv.set(k, structuredClone(v)), Promise.resolve()),
    delete: (k: string | string[]) => Promise.resolve(Array.isArray(k) ? k.filter((x) => kv.delete(x)).length : kv.delete(k)),
    list: ({ prefix }: { prefix: string }) => Promise.resolve(new Map([...kv].filter(([k]) => k.startsWith(prefix)))),
    getAlarm: () => Promise.resolve(alarm),
    setAlarm: (t: number) => ((alarm = t), Promise.resolve()),
    deleteAlarm: () => ((alarm = null), Promise.resolve()),
    getCurrentBookmark: () => Promise.resolve('bm-now'),
    getBookmarkForTime: (t: number) => Promise.resolve(`bm-${t}`),
    onNextSessionRestoreBookmark: (b: string) => (rec('restoreBookmark', b), Promise.resolve()),
    // (the synchronous key-value storage: 共有's friends' day)
    kv: { get: (k: string) => kv.get(`kv:${k}`), put: (k: string, v: unknown) => void kv.set(`kv:${k}`, structuredClone(v)) }
  };
  const ctx = {
    storage,
    waitUntil: (p: Promise<unknown>) => void promises.push(p),
    blockConcurrencyWhile: <T>(fn: () => Promise<T>) => {
      const p = fn();
      promises.push(p);
      return p;
    },
    abort: (why: string) => rec('abort', why),
    setWebSocketAutoResponse: (pair: unknown) => rec('autoResponse', pair),
    getWebSockets: o.sockets ?? (() => []),
    getWebSocketAutoResponseTimestamp: () => null,
    acceptWebSocket: () => {}
  };
  return { ctx, kv, storage, alarm: () => alarm, state: ctx as unknown as DurableObjectState };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  resetLogRoute();
  calls = {};
  promises = [];
  reads = { n: 0, pct: 0, shed: false, rshed: false, logsShed: false };
  room = {
    notify: (...a: never[]) => (rec('ROOM.notify', ...a), Promise.resolve(1)),
    wxAdmin: (o: never) => (rec('ROOM.wxAdmin', o), Promise.resolve({ ok: true, wx: null })),
    restoring: () => (rec('ROOM.restoring'), Promise.resolve())
  };
  store = { restored: () => (rec('STORE.restored'), Promise.resolve({ ok: true, rev: 'e2' })) };
  log = {
    add: (evs: never) => (rec('LOG.add', evs), Promise.resolve({ ok: true, kept: 1 })),
    query: (q: never) => (rec('LOG.query', q), Promise.resolve({ rows: [] })),
    stats: () => Promise.resolve({ ok: true, n: 0 }),
    meter: (m: never) => (rec('LOG.meter', m), Promise.resolve()),
    reads: () => Promise.resolve(reads),
    purge: (o: never) => (rec('LOG.purge', o), Promise.resolve({ ok: true, deleted: 0 }))
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('IslandStore', () => {
  const make = (extra: Partial<Env> = {}) => new IslandStore(fakeState().state, envOf(extra));
  const sign = async (o: unknown, t = String(NOW)) => {
    const body = JSON.stringify(o);
    return [body, t, await adminSig((await adminSecret({ KEY_A, KEY_B }))!, t, body)] as const;
  };
  const admin = async (s: IslandStore, o: unknown) => {
    const r = await s.adminSigned(...(await sign(o)));
    return { status: r.status, body: r.status === 200 ? (JSON.parse(r.body) as Record<string, unknown>) : r.body };
  };

  it('over the day\'s read budget: an optional op 429 `budget` (a dump, places, the logs), the repairs and /api served; the log not answering counts as over (2026-11-25)', async () => {
    const s = make();
    reads = { n: 3_100_000, pct: 62, shed: true, rshed: true, logsShed: true };
    for (const op of ['dump', 'places_status', 'places_ingest', 'logs', 'logstats', 'decorcheck']) {
      const r = await s.adminSigned(...(await sign({ op })));
      expect([op, r.status, JSON.parse(r.body)]).toEqual([op, 429, { ok: false, error: 'budget', pct: 62 }]);
    }
    expect((await admin(s, { op: 'counts' })).status).toBe(200);
    expect((await admin(s, { op: 'rev' })).body).toMatchObject({ ok: true });
    expect(JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'whoami' }))).body)).toMatchObject({ ok: true, me: 'A' });
    // the cron's places tick waits it out
    expect(await s.placesTick()).toEqual({ ok: true, full: false, ms: 0 });
    // the log's own queries alone over theirs: logs refused, a dump served
    reads = { n: 1_200_000, pct: 24, shed: false, rshed: false, logsShed: true };
    expect((await s.adminSigned(...(await sign({ op: 'logs' })))).status).toBe(429);
    expect((await admin(s, { op: 'dump' })).status).toBe(200);
    // over the write guard alone (#41): the ops that write refused, the reads served
    reads = { n: 1_200_000, pct: 24, shed: true, rshed: false, logsShed: false };
    for (const op of ['places_details', 'decorcheck', 'dump']) expect([op, (await s.adminSigned(...(await sign({ op })))).status]).toEqual([op, 429]);
    for (const op of ['places_status', 'places_ids', 'logs']) expect([op, (await admin(s, { op })).status]).toEqual([op, 200]);
    expect((await s.adminSigned(...(await sign({ op: 'places_ingest' })))).status).not.toBe(429);
    // the log down: optional ops refused
    log.reads = () => Promise.reject(new Error('Exceeded allowed rows read'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    calls = {};
    expect((await s.adminSigned(...(await sign({ op: 'dump' })))).status).toBe(429);
    await settle();
    // (said, never silently: the console and a warn do.error)
    expect(warn).toHaveBeenCalledWith('budget', 'Error');
    expect(added().filter((e) => e.e === 'do.error')).toEqual([{ e: 'do.error', l: 2, d: { where: 'budget', name: 'Error', msg: 'Exceeded allowed rows read' } }]);
  });

  it('every budget tripped at once (reads past SHED_PCT, writes past 80 %): each optional op 429 `budget`, never a 500; the essential ones never refused; the phones\' /api (ingest, a batch, a snapshot) served', async () => {
    const s = make();
    reads = { n: 4_000_000, pct: 80, shed: true, rshed: true, logsShed: true };
    log.writes = () => Promise.resolve({ n: 85_000, pct: 85, shed: true });
    const ops = (s as unknown as { ops: Record<string, { gate: string }> }).ops;
    const optional = Object.keys(ops).filter((k) => ops[k].gate !== 'essential');
    expect(optional.length).toBeGreaterThan(10);
    for (const op of optional) {
      const r = await s.adminSigned(...(await sign({ op })));
      expect([op, r.status, (JSON.parse(r.body) as { error?: string }).error]).toEqual([op, 429, 'budget']);
    }
    for (const op of Object.keys(ops).filter((k) => ops[k].gate === 'essential')) {
      const r = await s.adminSigned(...(await sign({ op })));
      expect([op, r.status === 429 || r.status >= 500]).toEqual([op, false]);
    }
    const api = async (o: object) => JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, ...o }))).body) as Record<string, unknown>;
    expect(await api({ action: 'ingest', dates: 'Nov 1, 2026', steps: '4321' })).toMatchObject({ ok: true });
    expect(await api({ action: 'events', events: Array.from({ length: 50 }, (_, i) => ({ id: `shed${i}`, type: 'todo', data: { t: 'x' } })) })).toMatchObject({ ok: true });
    expect(await api({ action: 'snapshot' })).toMatchObject({ ok: true });
  });

  it('the money\'s history feed asks the read budget: over it `budget`, one row\'s history still served, the log down counts as over; other bodies never ask', async () => {
    const s = make();
    const api = async (o: object) => JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'finlog', ...o }))).body);
    let asked = 0;
    log.reads = () => (asked++, Promise.resolve(reads));
    expect(await api({})).toEqual({ ok: true, rows: [] });
    reads = { n: 3_100_000, pct: 62, shed: true, rshed: true, logsShed: true };
    for (const o of [{}, { type: 'fin_e' }, { who: 'A' }, { g: 'x' }, { desc: true, after: 5 }]) expect(await api(o), JSON.stringify(o)).toEqual({ ok: false, error: 'budget' });
    expect(await api({ id: 'e1' })).toEqual({ ok: true, rows: [] });
    // (over the write guard alone: served, the feed only reads)
    reads = { n: 1_200_000, pct: 24, shed: true, rshed: false, logsShed: false };
    expect(await api({})).toEqual({ ok: true, rows: [] });
    log.reads = () => Promise.reject(new Error('down'));
    expect(await api({})).toEqual({ ok: false, error: 'budget' });
    log.reads = () => (asked++, Promise.resolve(reads));
    const n = asked;
    expect(JSON.parse((s.apiMeta(JSON.stringify({ key: KEY_A, action: 'whoami' })) as { body: string }).body)).toMatchObject({ ok: true });
    expect(asked).toBe(n);
    const { meta } = await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'finlog', who: 'B' }));
    expect(meta).toMatchObject({ action: 'finlog', st: 'ok' });
  });

  it('a bulk write (an events group past EVENTS_MAX) asks the write guard: past it `budget`, the log down too; a phone\'s batch of 50 never asks; a keyed health says the rows, a keyless one the schema alone', async () => {
    const s = make();
    let writes: { n: number; pct: number; shed: boolean } | Error = { n: 40_000, pct: 40, shed: false }, asked = 0;
    log.writes = () => (asked++, writes instanceof Error ? Promise.reject(writes) : Promise.resolve(writes));
    const ev = (i: number, group?: string) => ({ id: `bulk${i}`, type: 'todo', data: { t: 'x' }, ...(group ? { group } : {}) });
    const api = async (o: object) => JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, ...o }))).body) as Record<string, unknown>;
    const bulk = { action: 'events', events: Array.from({ length: 60 }, (_, i) => ev(i, 'g1')) };
    expect(await api(bulk)).not.toMatchObject({ error: 'budget' });
    expect(asked).toBe(1);
    writes = { n: 81_000, pct: 81, shed: true };
    expect(await api(bulk)).toEqual({ ok: false, error: 'budget' });
    expect(await api({ action: 'health' })).toMatchObject({ ok: true, schema_v: SCHEMA_V, rows: { n: 81_000, cap: 100_000, shedPct: 80 } });
    // (a phone's batch: EVENTS_MAX, the guard never asked, kept)
    const n = asked;
    expect(await api({ action: 'events', events: Array.from({ length: 50 }, (_, i) => ev(100 + i)) })).toMatchObject({ ok: true });
    expect(JSON.parse((await s.apiMeta(JSON.stringify({ action: 'health' }))).body)).toEqual({ ok: true, build: 'dev', schema_v: SCHEMA_V, schema_ok: true });
    expect(asked).toBe(n);
    // the log down: a bulk write refused, the health without rows
    writes = new Error('down');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await api(bulk)).toEqual({ ok: false, error: 'budget' });
    expect(await api({ action: 'health' })).not.toHaveProperty('rows');
  });

  it('answers /api as its core does, with the meta for the log, and tells the room of a write', async () => {
    const s = make({ COMMIT: 'abc1234' });
    // `build`: the deployed commit
    expect(JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'whoami' }))).body)).toEqual({ ok: true, me: 'A', build: 'abc1234' });
    expect(JSON.parse((await s.apiMeta(JSON.stringify({ action: 'health' }))).body)).toEqual({ ok: true, build: 'abc1234', schema_v: SCHEMA_V, schema_ok: true });
    const { body, meta } = (await s.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' })));
    expect(JSON.parse(body)).toEqual({ ok: true, metrics: 1 });
    expect(meta).toMatchObject({ action: 'ingest', st: 'ok', role: 'B' });
    await settle();
    expect(calls['ROOM.notify']).toEqual([[expect.objectContaining({ what: 'ingest', who: 'B' }), true, undefined]]);
  });

  it('the rows no request carries (the admin’s, the cron’s) are told the log’s counts: a write at once, reads in a lump or at the tick', async () => {
    const s = make();
    (await s.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' })));
    await admin(s, { op: 'adjust', id: 'adj-1', who: 'A', v: 1, note: 'x' });
    await settle();
    // (the schema's first rows at the first look, then the admin's write)
    expect(calls['LOG.meter'].map((a) => (a[0] as { rw: number }).rw > 0)).toEqual([true, true]);
    calls = {};
    await admin(s, { op: 'counts' });
    await settle();
    expect(calls['LOG.meter']).toBeUndefined();
    await s.armCheck();
    await settle();
    expect(calls['LOG.meter']).toEqual([[{ rw: 0, rr: expect.any(Number) }]]);
  });

  it('the push subscriptions’ rows and the jobs’ keys are counted too: the log’s meter hears of them (2026-12-08 review)', async () => {
    const vapid = await vapidPair();
    const s = new IslandStore(fakeState().state, envOf({ VAPID_PUBLIC: vapid.publicKey, VAPID_PRIVATE: vapid.privateKey }));
    await admin(s, { op: 'counts' }); // (the schema's first rows told)
    await settle();
    calls = {};
    const k = await phoneKeys();
    expect((await s.pushOp('subscribe', 'A', { endpoint: 'https://web.push.apple.com/3/device/a', keys: { p256dh: k.p256dh, auth: k.auth }, lang: 'ja' })).ok).toBe(true);
    await settle();
    // (pusher.ts's INSERT into pushsub: on the raw sql it was never counted)
    expect(calls['LOG.meter']).toEqual([[{ rw: 1, rr: expect.any(Number) }]]);
    calls = {};
    await s.jobsTick({ t: NOW, ms: 5, wx: null, places: null });
    await settle();
    // (jobs|since and jobs|tick: a row each)
    expect(calls['LOG.meter']).toEqual([[{ rw: 2, rr: expect.any(Number) }]]);
  });

  it('the friends’ routes meter lazily (no log-object request a friends’ request: past 50 rows written, 1,000 read or 10 min); a mark’s write guard asked once a minute, the log down not shed', async () => {
    const s = make({ SHARE_ORIGINS: 'https://umeway.github.io' });
    let writes: { n: number; shed: boolean } | Error = { n: 10, shed: false }, asked = 0;
    log.writes = () => (asked++, writes instanceof Error ? Promise.reject(writes) : Promise.resolve(writes));
    const c = JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'cal_save', title: 'x', months: ['2026-12'], members: [{ name: 'a' }] }))).body) as { cal: { id: string; members: { id: string }[] }; share: { token: string } };
    await admin(s, { op: 'counts' }); // (the schema's and the save's rows told)
    await settle();
    calls = {};
    const m = c.cal.members[0].id;
    const mark = (i: number, ip = `198.51.100.${i % 200}`) => s.shareMark({ t: c.share.token, m, c: [[`2026-12-${String((i % 28) + 1).padStart(2, '0')}`, i % 2 ? 'o' : 'x']], ip });
    for (let i = 0; i < 10; i++) expect((await mark(i)).reply.ok).toBe(true);
    for (let i = 0; i < 5; i++) expect((await s.shareRead({ t: c.share.token, self: false, ip: `192.0.2.${i}`, ua: 'x', cc: '' })).status).toBe(200);
    await settle();
    expect(calls['LOG.meter']).toBeUndefined();
    expect(asked).toBe(1);
    // the guard held 60 s: a shed answer read at the next minute refuses (busy 503), the log down counts as not shed
    vi.setSystemTime(NOW + 60_000);
    writes = { n: 90_000, shed: true };
    expect(await mark(11)).toEqual({ status: 503, reply: { ok: false, error: 'busy' } });
    vi.setSystemTime(NOW + 120_000);
    writes = new Error('down');
    expect((await mark(12)).reply.ok).toBe(true);
    expect(asked).toBe(3);
    // past 50 rows written: told
    for (let i = 13; i < 60 && !calls['LOG.meter']; i++) {
      await mark(i);
      await settle();
    }
    expect((calls['LOG.meter']?.[0]?.[0] as { rw: number }).rw).toBeGreaterThanOrEqual(50);
  });

  it('the meter on a cold start, unprimed: a new instance over an existing record tells nothing at its first reads (only past the rows or METER_MS)', async () => {
    const st = fakeState();
    new IslandStore(st.state, envOf()); // (the record made by an earlier instance)
    await settle();
    calls = {};
    const s = new IslandStore(st.state, envOf());
    s.imgGet('food', 'a'.repeat(32));
    await s.shareRead({ t: 'A'.repeat(22), self: false, ip: '192.0.2.1', ua: 'x', cc: '' });
    await settle();
    expect(calls['LOG.meter']).toBeUndefined();
    vi.setSystemTime(NOW + 10 * 60_000);
    s.imgGet('food', 'b'.repeat(32));
    await settle();
    expect(calls['LOG.meter']).toHaveLength(1);
  });

  it('concurrent marks share one ask of the write guard (writesCached holds the ask under way)', async () => {
    const s = make();
    let asked = 0, answer: (v: unknown) => void = () => {};
    log.writes = () => (asked++, new Promise((r) => (answer = r)));
    const c = JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'cal_save', title: 'x', months: ['2026-12'], members: [{ name: 'a' }] }))).body) as { cal: { members: { id: string }[] }; share: { token: string } };
    const all = Promise.all(Array.from({ length: 5 }, (_, i) => s.shareMark({ t: c.share.token, m: c.cal.members[0].id, c: [['2026-12-01', 'o']], ip: `198.51.100.${i}` })));
    await ticks();
    answer({ n: 10, shed: false });
    expect((await all).map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(asked).toBe(1);
  });

  it('a room that fails twice is only a warning', async () => {
    room.notify = () => Promise.reject(new Error('reset'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    make().apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' }));
    await settle();
    expect(warn).toHaveBeenCalledWith('notify', 'Error');
    expect(added()).toContainEqual({ e: 'do.error', l: 2, d: { where: 'notify', name: 'Error', msg: 'reset' } });
  });

  it('fin_import (retired 2026-12-06) and fin_reset (retired at the go-live, 2026-12-07): refused, nothing written or deleted', async () => {
    const s = make();
    const rows = [{ type: 'fin_e', data: { id: 'i1', k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 5000, desc: '', cat: '' } }];
    log.writes = () => Promise.resolve({ pct: 0 });
    expect(await admin(s, { op: 'fin_import', rows })).toEqual({ status: 200, body: { ok: false, error: 'bad_request' } });
    expect(await admin(s, { op: 'fin_reset', confirm: 'reset-the-money-pre-go-live' })).toEqual({ status: 200, body: { ok: false, error: 'bad_request' } });
    expect(JSON.parse((await s.adminSigned(...(await sign({ op: 'fincheck' })))).body)).toMatchObject({ ok: true, n: 0 });
  });

  it('restored() starts a new epoch', async () => {
    const s = make();
    const a = s.restored(), b = s.restored();
    expect(a).toEqual({ ok: true, rev: expect.stringMatching(/^e\d+$/) });
    expect(b.rev).not.toBe(a.rev);
    expect((await admin(s, { op: 'counts' })).body).toMatchObject({ ok: true, rev: b.rev });
  });

  it('places: an answer in hand waits for the tick under way, then is read; the cron’s gets the tick under way', async () => {
    const s = make();
    const text = readFileSync(`${import.meta.dirname}/fixtures/places-list.txt`, 'utf8');
    const pull = s.placesTick(true, { status: 200, loc: '', body: new Response(text).body });
    const cron = s.placesTick();
    const pull2 = s.placesTick(false, { status: 200, loc: '', body: new Response(text).body });
    expect(await cron).toBe(await pull);
    expect(await pull).toMatchObject({ ok: true, full: true, n: 24, added: 24 });
    expect(await pull2).toMatchObject({ ok: true, full: false, n: 24, added: 0 });
    expect(s.placesStatus()).toMatchObject({ count: 24 });
    // the cron's alone: the categories only
    expect(await s.placesTick()).toEqual({ ok: true, full: false, ruled: 0, ai: 0, aiFail: 0, ms: expect.any(Number) });
  });

  it('nightly() runs the stored ledgers’ check: a drift from the rows’ fold logged `ledger.drift` (an error), a seed `ledger.seed`; the day’s line once', async () => {
    const st = fakeState();
    const s = new IslandStore(st.state, envOf());
    expect((await admin(s, { op: 'adjust', id: 'adj-1', who: 'A', v: 100, note: 'x' })).body).toMatchObject({ ok: true, before: 0, after: 100 });
    // (a load brings a day's tally the ledger never saw: a load never moves one)
    await admin(s, { op: 'load', rows: { events: [['2026-11-01T00:00:00.000Z', 'A', 't-1', 'tally', '{"date":"2026-11-01","counts":{"fish:koi":2}}']] } });
    expect((await admin(s, { op: 'wallet' })).body).toMatchObject({ ok: true, A: { h: 100, fold: 100 } });
    calls = {};
    // (the prunes wait for this slot's backup)
    expect(await s.nightly()).toEqual({ ok: true, ran: ['ledgercheck', 'fincheck', 'sharesweep'], failed: [], left: ['islandprune', 'ledgerprune', 'tombprune'] });
    await st.storage.put('archive', { ok: slotOf(NOW), okAt: NOW, fails: 0, lastAt: NOW });
    // (nor past the write guard: a prune's catch-up deletes thousands of rows a tick; code review 2026-11-27)
    reads = { n: 1_200_000, pct: 24, shed: true, rshed: false, logsShed: false };
    expect(await s.nightly(true)).toEqual({ ok: true, ran: [], failed: [], left: ['islandprune', 'ledgerprune', 'tombprune'] });
    reads = { n: 1_200_000, pct: 24, shed: false, rshed: false, logsShed: false };
    expect(await s.nightly(true)).toEqual({ ok: true, ran: ['islandprune', 'ledgerprune', 'tombprune'], failed: [], left: [] });
    await settle();
    expect(added().filter((x) => x.e === 'ledger.drift').map((x) => [x.l, x.d?.part])).toEqual([[3, 'p'], [3, 'z']]);
    expect(added().filter((x) => x.e === 'ledger.seed').map((x) => x.d?.who)).toEqual(['B', 'G']);
    expect(added().filter((x) => x.e === 'cron.nightly')).toEqual([{ e: 'cron.nightly', l: 1, d: { drift: 2, fin: 0, swept: 0, island: 0, ledger: 0, tomb: 0, late: true, ms: 0 } }]);
    // done today: a tick's catch-up runs nothing and says nothing; /health/log's ages
    calls = {};
    expect(await s.nightly(true)).toMatchObject({ ran: [], left: [] });
    await settle();
    expect(calls['LOG.add']).toBeUndefined();
    vi.setSystemTime(NOW + 3 * 3_600_000);
    expect(await s.nightlyStatus()).toEqual({ nightlyH: 3, nightly: { ledgercheck: 3, fincheck: 3, sharesweep: 3, islandprune: 3, ledgerprune: 3, tombprune: 3 }, finDrift: 0 });
  });

  it('the dead-man\'s switch: /health/log\'s read noted (at most every 30 min); at 03:00 unread for 3 h one issue opened with the App\'s token; off without HEALTH_TOKEN', async () => {
    const posted: string[] = [];
    const app = await withApp(async (url, init) => {
      posted.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`);
      return init.method === 'POST' ? Response.json({ number: 12 }, { status: 201 }) : Response.json([]);
    });
    forgetTokens();
    vi.stubGlobal('fetch', app.fetch);
    const f = fakeState();
    expect(await new IslandStore(f.state, envOf(app.env)).healthWatch()).toBe('off');
    const s = new IslandStore(f.state, envOf({ ...app.env, HEALTH_TOKEN: 'h'.repeat(32) }));
    await s.nightlyStatus();
    expect(f.kv.get('health|read')).toBe(NOW);
    vi.setSystemTime(NOW + 10 * 60_000);
    await s.nightlyStatus();
    expect(f.kv.get('health|read')).toBe(NOW);
    expect(await s.healthWatch()).toBe('ok');
    vi.setSystemTime(NOW + 4 * 3_600_000);
    expect(await s.healthWatch()).toBe('opened');
    expect(posted).toEqual(['GET /repos/waymu/fitness/issues', 'POST /repos/waymu/fitness/issues']);
    expect(f.kv.get('health|issue')).toBe(12);
    vi.unstubAllGlobals();
    forgetTokens();
  });

  it('the backup: the record’s dump up first, then the bots’ state; a bot failing is a warning of its own, never the record’s', async () => {
    const gh = fakeGitHub(), app = await withApp(gh.fetch);
    forgetTokens();
    vi.stubGlobal('fetch', app.fetch);
    const asked: string[] = [];
    const env = {
      ...app.env, ARCHIVE_REPO: 'o/r', ARCHIVE_RELEASE: 'dumps', ARCHIVE_RECIPIENT: await identityToRecipient(await generateX25519Identity()),
      ITS_BOT: { fetch: () => Promise.reject(new TypeError('binding down')) },
      GYM_BOT: { fetch: (u: string, i: RequestInit) => (asked.push(`${u} ${(i.headers as Record<string, string>).Authorization === 'Bearer gt' ? 'token' : 'none'}`), Promise.resolve(Response.json({ version: 3 }))) },
      GYM_TOKEN: ' gt\n'
    } as unknown as Partial<Env>;
    const s = make(env);
    (await s.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' })));
    await admin(s, { op: 'adjust', id: 'adj-1', who: 'A', v: 1, note: 'x' });
    calls = {};
    expect((await admin(s, { op: 'backup' })).body).toMatchObject({ ok: true, st: 'ok', state: { ok: '2026-11-02', fails: 0 } });
    await settle();
    expect(asked).toEqual(['https://gym-bot/gym/state token']);
    expect(gh.names()).toEqual(['gym-2026-11-02.json.age', 'island-record-2026-11-02.json.gz.age']);
    const line = added().find((e) => e.e === 'cron.backup')!;
    expect(line).toMatchObject({ l: 2, d: { ok: true, st: 'ok', its: 'TypeError', gym: 'ok', gymV: 3 } });
    // no bindings (the test copy): `none`, the line info
    const s2 = make({ ...env, ITS_BOT: undefined, GYM_BOT: undefined });
    s2.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' }));
    await admin(s2, { op: 'adjust', id: 'adj-1', who: 'A', v: 1, note: 'x' });
    calls = {};
    await admin(s2, { op: 'backup' });
    await settle();
    expect(added().find((e) => e.e === 'cron.backup')).toMatchObject({ l: 1, d: { ok: true, its: 'none', gym: 'none' } });
    vi.unstubAllGlobals();
  });

  it('the backup’s GitHub token: the App’s, narrowed to the archive repo’s contents and kept in storage; a failed mint: no token, no backup (`no_token`, why the mint failed)', async () => {
    forgetTokens();
    const gh = fakeGitHub(), mints: unknown[] = [];
    let mint = 201;
    const real = (url: string, init: RequestInit) => {
      if (!url.startsWith('https://api.github.com/app/')) return gh.fetch(url, init);
      mints.push([url, JSON.parse(String(init.body))]);
      return Promise.resolve(mint === 201 ? Response.json({ token: TOKEN, expires_at: new Date(NOW + 3_600_000).toISOString() }, { status: 201 }) : new Response('no', { status: mint }));
    };
    vi.stubGlobal('fetch', real);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { pem } = await testKey();
    const base = { ARCHIVE_REPO: 'o/r', ARCHIVE_RELEASE: 'dumps', ARCHIVE_RECIPIENT: await identityToRecipient(await generateX25519Identity()), GH_APP_ID: '5', GH_APP_INSTALLATION_ID: '9' };
    const st = fakeState();
    // (fakeGitHub takes TOKEN only: every upload carries the App's)
    const s = new IslandStore(st.state, envOf({ ...base, GH_APP_KEY_RELAY: pem }));
    (await s.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' })));
    await admin(s, { op: 'adjust', id: 'adj-1', who: 'A', v: 1, note: 'x' });
    calls = {};
    expect((await admin(s, { op: 'backup' })).body).toMatchObject({ ok: true, st: 'ok' });
    await settle();
    expect(mints).toEqual([['https://api.github.com/app/installations/9/access_tokens', { repositories: ['r'], permissions: { contents: 'write' } }]]);
    expect(st.kv.get('gh_token')).toMatchObject({ token: TOKEN });
    expect(added().find((e) => e.e === 'cron.backup')).toMatchObject({ d: { ok: true, by: 'app' } });
    // GitHub refusing the kept token (401): dropped, so the next run mints another
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => (url.startsWith('https://api.github.com/app/') ? real(url, init) : Promise.resolve(new Response('no', { status: 401 }))));
    expect((await admin(s, { op: 'backup' })).body).toMatchObject({ ok: false, http: 401 });
    expect(st.kv.get('gh_token')).toMatchObject({ token: '' });
    vi.stubGlobal('fetch', real);
    expect((await admin(s, { op: 'backup' })).body).toMatchObject({ ok: true, st: 'ok' });
    expect(mints).toHaveLength(2);
    // the App refusing: no token, nothing uploaded
    forgetTokens();
    st.kv.delete('gh_token');
    mint = 401;
    const s2 = new IslandStore(fakeState().state, envOf({ ...base, GH_APP_KEY_RELAY: pem }));
    s2.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' }));
    await admin(s2, { op: 'adjust', id: 'adj-1', who: 'A', v: 1, note: 'x' });
    calls = {};
    const uploads = gh.names().length;
    expect((await admin(s2, { op: 'backup' })).body).toMatchObject({ ok: false, st: 'no_token' });
    await settle();
    expect(gh.names()).toHaveLength(uploads);
    // (and why the App's failed: the mint's code and GitHub's status)
    const line = added().find((e) => e.e === 'cron.backup')!;
    expect(line).toMatchObject({ d: { ok: false, st: 'no_token', appErr: 'mint_failed', appHttp: 401 } });
    expect(line.d).not.toHaveProperty('by');
    vi.unstubAllGlobals();
  });

  it('one alarm, two duties: the earlier of the backup and the next reminder; a todo write re-arms; the backup still runs', async () => {
    const vapid = await vapidPair();
    const st = fakeState();
    const s = new IslandStore(st.state, envOf({ VAPID_PUBLIC: vapid.publicKey, VAPID_PRIVATE: vapid.privateKey }));
    const k = await phoneKeys();
    const ph = { ...k, endpoint: 'https://web.push.apple.com/3/device/a' };
    const svc = fakePushService(vapid.publicKey, [ph]);
    s.pushDeps = { hosts: ['web.push.apple.com'], fetch: svc.fetch };
    expect(await s.pushOp('subscribe', 'A', { endpoint: ph.endpoint, keys: { p256dh: k.p256dh, auth: k.auth }, lang: 'ja' })).toMatchObject({ ok: true, push: { on: true, subs: { A: true } } });
    // today's backup not up (no state): the alarm is now
    expect(st.alarm()).toBe(NOW);
    const ev = (id: string, data: object) => s.apiMeta(JSON.stringify({ key: KEY_B, action: 'event', id, type: 'todo', data }));
    ev('e2', { id: 'ditem01', at: NOW, text: '牛乳', ord: 0, done: 0, due: '2026-11-02T15:00', rem: 'at', to: ['A'] });
    await settle();
    expect(st.alarm()).toBe(NOW);
    // the alarm: no reminder due yet, the backup run (no token here: skipped for the day), then the reminder's minute
    await s.alarm();
    await settle();
    expect(added().find((e) => e.e === 'cron.backup')).toMatchObject({ d: { st: 'no_token' } });
    const fire = fireAt('2026-11-02T15:00', 'at')!;
    expect(st.alarm()).toBe(fire);
    // an edit moves it; the cron's kick leaves the earlier reminder be
    ev('e3', { id: 'ditem01', at: NOW + 1, text: '牛乳', ord: 0, done: 0, due: '2026-11-02T14:00', rem: 'b10', to: ['A'] });
    await settle();
    const f2 = fireAt('2026-11-02T14:00', 'b10')!;
    expect(st.alarm()).toBe(f2);
    expect(await s.archiveKick()).toEqual({ due: 'done' });
    expect(st.alarm()).toBe(f2);
    vi.setSystemTime(f2);
    calls = {};
    await s.alarm();
    await settle();
    expect(svc.delivered.map((d) => d.message)).toEqual([expect.objectContaining({ kind: 'todo', title: '牛乳', body: '14:00（10分後）' })]);
    expect(added()).toEqual([expect.objectContaining({ e: 'todo.push', l: 1, d: expect.objectContaining({ op: 'send', who: 'A', code: 'ok', status: 201 }) })]);
    // nothing pending, the day's backup done: the next slot's start (03:00 Tokyo), never none
    const slot = Date.parse('2026-11-02T18:00:00.000Z');
    expect(st.alarm()).toBe(slot);
    // the tick's backstop: an alarm in the future left be (its time only read); a lost one, or one long past, set again
    calls = {};
    expect(await s.armCheck()).toEqual({ armed: false });
    await st.storage.deleteAlarm();
    expect(await s.armCheck()).toEqual({ armed: true });
    expect(st.alarm()).toBe(slot);
    await st.storage.setAlarm(f2 - 10 * 60_000);
    expect(await s.armCheck()).toEqual({ armed: true });
    expect(st.alarm()).toBe(slot);
    // (each lost one in the log: do.alarm, 2026-11-24)
    await settle();
    expect(added().filter((e) => e.e === 'do.alarm')).toEqual([
      { e: 'do.alarm', l: 2, d: { why: 'missing' } },
      { e: 'do.alarm', l: 2, d: { why: 'late', lateS: Math.round((Date.now() - (f2 - 10 * 60_000)) / 1000) } }
    ]);
    vi.setSystemTime(NOW + DAY);
    expect(await s.archiveKick()).toEqual({ due: 'run' });
    expect(st.alarm()).toBe(NOW + DAY);
  });

  it('ARCHIVE_AUTO "0" (the test copy): no backup on its own, no slot armed; the admin `backup` still runs one', async () => {
    const gh = fakeGitHub(), app = await withApp(gh.fetch);
    forgetTokens();
    vi.stubGlobal('fetch', app.fetch);
    const st = fakeState();
    const s = new IslandStore(st.state, envOf({ ARCHIVE_AUTO: '0', ...app.env, ARCHIVE_REPO: 'o/r', ARCHIVE_RELEASE: 'dumps-test', ARCHIVE_RECIPIENT: await identityToRecipient(await generateX25519Identity()) }));
    (await s.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' })));
    await admin(s, { op: 'adjust', id: 'adj-1', who: 'A', v: 1, note: 'x' });
    calls = {};
    await s.armCheck();
    expect(st.alarm()).toBeNull();
    // (none wanted, none set: nothing lost, nothing said)
    await settle();
    expect(added().filter((e) => e.e === 'do.alarm')).toEqual([]);
    await st.storage.setAlarm(NOW);
    await s.alarm();
    await settle();
    expect(gh.names()).toEqual([]);
    expect(st.alarm()).toBeNull();
    expect((await admin(s, { op: 'backup' })).body).toMatchObject({ ok: true, st: 'ok' });
    expect(gh.names()).toEqual(['island-record-2026-11-02.json.gz.age']);
    vi.unstubAllGlobals();
  });

  it('refuses an unsigned or badly signed admin body with its status', async () => {
    const s = make();
    expect(await s.adminSigned('{"op":"counts"}', null, null)).toEqual({ status: 401, body: 'unauthorized' });
    const [body, t, sig] = await sign({ op: 'counts' });
    expect(await s.adminSigned(body, t, sig.replace(/^./, (c) => (c === '0' ? '1' : '0')))).toEqual({ status: 401, body: 'unauthorized' });
    expect(await s.adminSigned(body, String(NOW - 600_000), sig)).toEqual({ status: 401, body: 'unauthorized' });
    expect(await admin(s, [1])).toEqual({ status: 400, body: 'bad request' });
    expect(await s.adminSigned(...(await sign({ op: 'rev' })))).toMatchObject({ status: 200 });
    const again = await sign({ op: 'rev' });
    expect(await s.adminSigned(...again)).toEqual({ status: 409, body: 'replayed' });
  });

  it('PLACES_KEY signs the places ops only, each signature once; off without it', async () => {
    const PLACES_KEY = 'd4'.repeat(32);
    const s = make({ PLACES_KEY });
    const bySecret = async (o: unknown, t = String(NOW)) => {
      const body = JSON.stringify(o);
      return [body, t, await adminSig((await placesSecret({ PLACES_KEY }))!, t, body)] as const;
    };
    const run = async (o: unknown, t?: string) => {
      const r = await s.adminSigned(...(await bySecret(o, t)));
      return { status: r.status, body: r.status === 200 ? (JSON.parse(r.body) as Record<string, unknown>) : r.body };
    };
    expect(PLACES_OPS).toEqual(['places_status', 'places_ingest', 'places_ids', 'places_details']);
    expect(await run({ op: 'places_details', rows: [['1', null]] })).toEqual({ status: 200, body: { ok: true, n: 0, changed: 0, missed: 0, skipped: 1, bad: 0 } });
    expect(await run({ op: 'places_ids' })).toEqual({ status: 200, body: { ok: true, ids: [] } });
    expect(await run({ op: 'places_status' })).toMatchObject({ status: 200, body: { count: 0 } });
    expect((await run({ op: 'places_ingest', full: false, text: 'junk' })).status).toBe(200);
    // every other op refused before it runs (nothing dispatched)
    const ops = ['counts', 'dump', 'restore', 'load', 'rev', 'bookmark', 'walletset', 'wallet', 'adjust', 'unadjust', 'inbody', 'held', 'promote', 'logs', 'logstats', 'logpurge', 'imgdump', 'imgload', 'img-set', 'imggc', 'backup', 'wx', 'places', 'places_due', 'places_osm', 'shopcheck', 'ledger', 'nope'];
    for (const op of ops) expect(await run({ op, bookmark: 'bm-1' }, String(NOW - 1)), op).toEqual({ status: 403, body: 'forbidden' });
    expect([calls.restoreBookmark, calls['LOG.query'], calls['LOG.purge'], calls['ROOM.wxAdmin']]).toEqual([undefined, undefined, undefined, undefined]);
    // a replay of the same signature, a bad one, a stale one
    const once = await bySecret({ op: 'places_status' }, String(NOW - 2));
    expect((await s.adminSigned(...once)).status).toBe(200);
    expect(await s.adminSigned(...once)).toEqual({ status: 409, body: 'replayed' });
    const [b, t, sig] = await bySecret({ op: 'places_status' }, String(NOW - 3));
    expect(await s.adminSigned(b, t, sig.replace(/^./, (c) => (c === '0' ? '1' : '0')))).toEqual({ status: 401, body: 'unauthorized' });
    expect(await s.adminSigned(b.replace('status', 'due'), t, sig)).toEqual({ status: 401, body: 'unauthorized' });
    expect(await s.adminSigned(...(await bySecret({ op: 'places_status' }, String(NOW - 600_000))))).toEqual({ status: 401, body: 'unauthorized' });
    // the raw key as a secret, or the admin secret's label under it: neither signs
    expect(await s.adminSigned(b, t, await adminSig(PLACES_KEY, t, b))).toEqual({ status: 401, body: 'unauthorized' });
    // the member keys still sign everything; the audit says which secret signed
    expect((await admin(s, { op: 'counts' })).status).toBe(200);
    await settle();
    expect(added().filter((e) => e.e === 'admin').map((e) => e.d)).toContainEqual(expect.objectContaining({ op: 'places_details', st: 'ok', by: 'places' }));
    // (places-pull's status and places-details' ids are reads: never audited when they succeed)
    expect(added().filter((e) => e.e === 'admin' && (e.d?.op === 'places_status' || e.d?.op === 'places_ids'))).toEqual([]);
    // unset: off
    const off = make();
    expect(await off.adminSigned(...(await bySecret({ op: 'places_status' }, String(NOW - 4))))).toEqual({ status: 401, body: 'unauthorized' });
  });

  it('runs a signed op and audits it (a read only when it fails): counts, rev, a check, an unknown op refused', async () => {
    const s = make();
    expect(await admin(s, { op: 'counts' })).toEqual({ status: 200, body: { ok: true, counts: expect.any(Object), rev: expect.any(String), newest: null, schema_v: expect.any(Number) } });
    expect((await admin(s, { op: 'rev' })).body).toEqual({ ok: true, rev: expect.stringMatching(/^e\d+$/) });
    expect((await admin(s, { op: 'nope' })).body).toEqual({ ok: false, error: 'bad_request' });
    await admin(s, { op: 'decorcheck' });
    await admin(s, { op: 'decorcheck', fix: true });
    await settle();
    expect(added().map((e) => [e.e, e.l, (e.d as { op: string; st: string }).op, (e.d as { st: string }).st])).toEqual([
      ['admin', 1, 'rev', 'ok'], ['admin', 2, 'nope', 'bad_request'], ['admin', 1, 'decorcheck', 'ok']
    ]);
  });

  it('an op’s audit says the record’s rows it wrote and read, its time and the tool (via); places_ingest only when it fails (2026-11-24)', async () => {
    const s = make();
    (await s.apiMeta(JSON.stringify({ key: KEY_B, action: 'ingest', dates: 'Oct 1, 2026', steps: '4000' })));
    calls = {};
    await s.adminSigned(...(await sign({ op: 'adjust', id: 'adj-1', who: 'A', v: 2, note: 'x' })), 'record:adjust');
    await s.adminSigned(...(await sign({ op: 'island_prune', dry: true })), 'a bad label!');
    await admin(s, { op: 'places_ingest', full: false, text: 'junk' });
    await settle();
    const audits = added().filter((e) => e.e === 'admin').map((e) => e.d);
    expect(audits[0]).toEqual({ op: 'adjust', st: 'ok', rw: expect.any(Number), rr: expect.any(Number), ms: expect.any(Number), via: 'record:adjust' });
    expect(audits[0]!.rw).toBeGreaterThan(0);
    expect(audits[1]).toEqual({ op: 'island_prune', st: 'ok', rw: expect.any(Number), rr: expect.any(Number), ms: expect.any(Number) });
    expect(audits.slice(2).map((d) => [d!.op, d!.st])).toEqual([['places_ingest', expect.not.stringMatching(/^ok$/)]]);
  });

  it('dispatches the other ops to the core, the log and the room', async () => {
    const s = make();
    expect((await admin(s, { op: 'bookmark', ms: 60_000 })).body).toEqual({ ok: true, now: 'bm-now', ago: `bm-${NOW - 60_000}` });
    expect((await admin(s, { op: 'bookmark' })).body).toMatchObject({ ago: `bm-${NOW - 3_600_000}` });
    expect((await admin(s, { op: 'held' })).body).toEqual({ ok: true, rows: [] });
    expect((await admin(s, { op: 'held', person: 'A' })).body).toEqual({ ok: true, rows: [] });
    expect((await admin(s, { op: 'dump' })).body).toMatchObject({ rev: expect.any(String) });
    for (const op of ['promote', 'shopcheck', 'decorcheck', 'load']) {
      const r = await admin(s, { op });
      expect([r.status, typeof r.body], op).toEqual([200, 'object']);
    }
    expect((await admin(s, { op: 'logs', lvl: 3 })).body).toEqual({ ok: true, rows: [] });
    expect(calls['LOG.query']).toEqual([[{ op: 'logs', lvl: 3 }]]);
    expect((await admin(s, { op: 'logstats' })).body).toEqual({ ok: true, n: 0 });
    expect((await admin(s, { op: 'logpurge', role: 'A' })).body).toEqual({ ok: true, deleted: 0 });
    expect((await admin(s, { op: 'wx', refresh: true })).body).toEqual({ ok: true, wx: null });
    expect(calls['ROOM.wxAdmin']).toEqual([[{ op: 'wx', refresh: true }]]);
  });

  it('restore: needs a bookmark, freezes the record, tells the room, and restarts after its reply', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(NOW);
    const s = make();
    expect((await admin(s, { op: 'restore' })).body).toEqual({ ok: false, error: 'bad_request' });
    expect((await admin(s, { op: 'restore', bookmark: 'bm-1' })).body).toMatchObject({ ok: true, restoring: 'bm-1', note: expect.stringContaining('by itself') });
    expect([calls.restoreBookmark, calls['ROOM.restoring']]).toEqual([[['bm-1']], [[]]]);
    expect(JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'whoami' }))).body)).toMatchObject({ ok: false, error: 'unavailable' });
    expect(calls.abort).toBeUndefined();
    vi.advanceTimersByTime(200);
    expect(calls.abort).toEqual([['restoring a bookmark']]);
    // a room that wasn't told: the note says to start the epoch by hand
    room.restoring = () => Promise.reject(new Error('reset'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await admin(make(), { op: 'restore', bookmark: 'bm-2' })).body).toMatchObject({ ok: true, note: expect.stringContaining('op:"rev"') });
  });

  it('an op that throws is `unavailable` (a restore that failed thaws the record)', async () => {
    const st = fakeState();
    // (its detail the class and the scrubbed message: never a URL, an id or a number it quotes)
    st.storage.onNextSessionRestoreBookmark = () => Promise.reject(new Error('no such bookmark 0000018f2a3b4c5d6e7f at https://x.example/a?k=1 (row 42)'));
    const s = new IslandStore(st.state, envOf());
    expect((await admin(s, { op: 'restore', bookmark: 'bm-1' })).body).toEqual({ ok: false, error: 'unavailable', detail: 'Error: no such bookmark <id> at <url> (row #)' });
    expect(JSON.parse((await s.apiMeta(JSON.stringify({ key: KEY_A, action: 'whoami' }))).body)).toMatchObject({ ok: true, me: 'A' });
    log.stats = () => Promise.reject(new TypeError('reset'));
    expect((await admin(s, { op: 'logstats' })).body).toMatchObject({ ok: false, error: 'unavailable' });
    await settle();
    expect(added().map((e) => (e.d as { st: string }).st)).toEqual(['unavailable', 'unavailable']);
  });
});

describe('IslandLog', () => {
  it('arms the daily prune when no alarm is set, and leaves one that is', async () => {
    const st = fakeState();
    new IslandLog(st.state, envOf());
    await settle();
    expect(st.alarm()).toBe(NOW + 60_000);
    await st.storage.setAlarm(NOW + 5 * DAY);
    new IslandLog(st.state, envOf());
    await settle();
    expect(st.alarm()).toBe(NOW + 5 * DAY);
  });

  it('passes its RPCs through to the log’s core', async () => {
    const l = new IslandLog(fakeState().state, envOf());
    await settle();
    expect(l.add([{ e: 'cron.wx', l: 1, d: { ok: true } }])).toMatchObject({ ok: true, kept: 1 });
    expect(l.query({}).rows).toHaveLength(1);
    expect(l.ingest(JSON.stringify({ v: 1, key: KEY_A, b: 'bt000001', s: 'sess0001', build: '2026-11-05.abc1234', os: 'ios27.1', es: [] }))).toMatchObject({ ok: true });
    expect([l.spend('stt:A', 1), l.spend('stt:A', 1)]).toEqual([true, false]);
    expect(l.stats()).toMatchObject({ ok: true });
    expect(l.purge({})).toMatchObject({ ok: true });
  });

  it('its alarm prunes and comes back a day later, or in an hour while there is more', async () => {
    const st = fakeState();
    const l = new IslandLog(st.state, envOf());
    await settle();
    await l.alarm();
    expect(st.alarm()).toBe(NOW + DAY);
    vi.spyOn(LogCore.prototype, 'prune').mockReturnValue({ deleted: 500, more: true });
    await l.alarm();
    expect(st.alarm()).toBe(NOW + 3_600_000);
  });

  it('a write has the caps\' counts written by a timer in the instance within CAPS_SAVE_MS, one write for a burst', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(NOW);
    const st = fakeState();
    const l = new IslandLog(st.state, envOf());
    await settle();
    l.stats(); // (the day read)
    const saves = vi.spyOn(LogCore.prototype, 'saveCaps');
    for (let i = 0; i < 5; i++) l.add([{ e: 'cron.wx', l: 1, d: { ok: true } }]);
    expect(saves).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CAPS_SAVE_MS);
    expect(saves).toHaveBeenCalledTimes(1);
    // written: a new object (after an eviction) reads them back
    expect(new IslandLog(st.state, envOf()).stats().today).toBe(5);
  });

  it('a failed usage read keeps the own rows since the last good reading (it re-anchored the old figure to now)', async () => {
    Object.assign(USAGE_CACHE, newUsageCache()); // (the isolate's copy: another test's reading)
    let fail = false;
    const reply = () => Response.json({ data: { viewer: { accounts: [{ w: [], r: [], d: [{ sum: { rowsRead: 1_000_000, rowsWritten: 50_000 }, dimensions: { namespaceId: 'x' } }] }] } } });
    vi.stubGlobal('fetch', () => Promise.resolve(fail ? new Response('no', { status: 502 }) : reply()));
    try {
      const l = new IslandLog(fakeState().state, envOf({ CF_ANALYTICS_TOKEN: 't' }));
      await settle();
      l.writes();
      await settle();
      expect([l.writes().n, l.reads().n]).toEqual([50_000, 1_000_000]);
      l.meter({ rw: 20_000, rr: 500_000 });
      // ten minutes on, Cloudflare 502s: cfUsage hands back the day's last good figure (50k / 1M)
      vi.setSystemTime(NOW + USAGE_TTL_MS + 1);
      fail = true;
      l.writes();
      await settle();
      expect(l.writes().n).toBeGreaterThanOrEqual(70_000);
      expect(l.reads().n).toBeGreaterThanOrEqual(1_500_000);
    } finally {
      vi.unstubAllGlobals();
      Object.assign(USAGE_CACHE, newUsageCache());
    }
  });
});

describe('IslandRoom', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocketRequestResponsePair', class {
      constructor(readonly request: string, readonly response: string) {}
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const make = async (o: Parameters<typeof fakeState>[0] = {}, extra: Partial<Env> = {}) => {
    const st = fakeState(o);
    const r = new IslandRoom(st.state, envOf(extra));
    await settle();
    return { r, st };
  };

  it('answers the heartbeat by the runtime, refuses a request that isn’t a WebSocket, and notifies nobody when empty', async () => {
    const { r } = await make();
    expect(calls.autoResponse).toHaveLength(1);
    expect((await r.fetch(new Request('https://relay.example/room'))).status).toBe(426);
    expect(r.notify({ what: 'ingest', who: 'A', at: '2026-11-01T01:02:03.456Z', rev: 'mhf0a1b2c3' })).toBe(0);
  });

  it('catches a socket message whose handling throws, and logs `do.error` (its class and scrubbed message)', async () => {
    const ws = { deserializeAttachment: () => { throw new RangeError('bad attachment'); }, serializeAttachment() {}, send() {}, close() {} };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { r } = await make({ sockets: () => [ws] });
    expect(() => r.webSocketMessage(ws as unknown as WebSocket, '{"kind":"hello"}')).not.toThrow();
    await settle();
    expect(err).toHaveBeenCalledWith('ws.message', 'RangeError');
    expect(added()).toEqual([{ e: 'do.error', l: 3, d: { where: 'ws.message', name: 'RangeError', msg: 'bad attachment' } }]);
  });

  it('a hello: logged (ws.hello: its page\'s build, none here), the ghosts\' watch armed, the weather fetched (here failing) and the presence kept', async () => {
    let meta: unknown = { who: null, opened: NOW };
    const sent: string[] = [];
    const ws = { deserializeAttachment: () => meta, serializeAttachment: (m: unknown) => void (meta = m), send: (d: string) => void sent.push(d), close() {} };
    const { r, st } = await make({ sockets: () => [ws] });
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (u: string) => (fetched.push(u), Promise.reject(new Error('offline'))));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'hello', key: KEY_A, b: '2026-11-22.ab12cd3', pr: 1 }));
    await settle();
    expect(meta).toMatchObject({ who: 'A', pv: { b: '2026-11-22.ab12cd3', pr: 1 } });
    expect(JSON.parse(sent[0])).toMatchObject({ kind: 'welcome' });
    expect(added()).toEqual([{ e: 'ws.hello', l: 1, role: 'A', d: { b: '2026-11-22.ab12cd3', pr: 1, socks: 1 } }]);
    expect(st.alarm()).toBe(NOW + SILENT_MS);
    expect(fetched).toHaveLength(1);
    await ticks();
    expect(st.kv.get('wx')).toMatchObject({ fails: 1 });
    r.webSocketClose(ws as unknown as WebSocket, 1000);
    expect(st.kv.get('gone')).toEqual({ A: NOW });
  });

  it('the record\'s marks: one key a notify; the close says no rows written (the room\'s are Cloudflare\'s, R9c RB-L1)', async () => {
    let meta: unknown = { who: null, opened: NOW };
    const ws = { deserializeAttachment: () => meta, serializeAttachment: (m: unknown) => void (meta = m), send() {}, close() {} };
    const { r, st } = await make({ sockets: () => [ws] });
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.notify({ what: 'event', who: 'B', at: '2026-11-02T02:59:00.000Z', rev: 'e1' });
    r.notify({ what: 'event', who: 'B', at: '2026-11-02T02:59:01.000Z', rev: 'e1' });
    // one key for both marks (was two rows a notify)
    expect([st.kv.has('rec'), st.kv.has('rec-g'), st.kv.get('marks')]).toEqual([false, false, { rec: { at: '2026-11-02T02:59:01.000Z', rev: 'e1' }, recG: { at: '2026-11-02T02:59:01.000Z', rev: 'e1' } }]);
    r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'hello', key: KEY_A }));
    await ticks();
    r.webSocketClose(ws as unknown as WebSocket, 1000);
    await settle();
    expect(added().find((e) => e.e === 'room.close')?.d).not.toHaveProperty('rw');
  });

  it('すごろく: a move a row of its own (never the ring), the game back after a restart', async () => {
    let meta: unknown = { who: null, opened: NOW };
    const sent: string[] = [];
    const ws = { deserializeAttachment: () => meta, serializeAttachment: (m: unknown) => void (meta = m), send: (d: string) => void sent.push(d), close() {} };
    const st = fakeState({ sockets: () => [ws] });
    const old = { kind: 'sg', g: 'abcdefghij', i: 0, a: 'start', s: 'A2B1', l: 's', v: LIVE_V, who: 'B', t: NOW - 1000 };
    st.kv.set('sg:abcdefghij:0', old);
    const r = new IslandRoom(st.state, envOf());
    await settle();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'hello', key: KEY_A }));
    r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'sg', g: 'abcdefghij', i: 1, a: 'roll', c: 1 }));
    await settle();
    expect(st.kv.get('sg:abcdefghij:1')).toMatchObject({ a: 'roll', who: 'A', c: 1 });
    expect(st.kv.get('ring') ?? []).toEqual([]);
    meta = { who: null, opened: NOW };
    sent.length = 0;
    const again = new IslandRoom(st.state, envOf());
    await settle();
    again.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'hello', key: KEY_B, since: 0 }));
    await ticks();
    const replay = sent.map((d) => JSON.parse(d) as { kind: string; es?: { a: string }[] }).find((m) => m.kind === 'replay');
    expect(replay?.es?.map((e) => e.a)).toEqual(['start', 'roll']);
  });

  it('すごろく’s rows are read when a message needs them (a hello, a move), once a wake; never by a wake that doesn’t', async () => {
    let meta: unknown = { who: 'A', opened: NOW };
    const ws = { deserializeAttachment: () => meta, serializeAttachment: (m: unknown) => void (meta = m), send() {}, close() {} };
    const st = fakeState({ sockets: () => [ws] });
    const lists = vi.spyOn(st.storage, 'list');
    const r = new IslandRoom(st.state, envOf());
    await settle();
    await r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'ping', c: 1 }));
    await r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'world', op: 'watered', id: 'fl:1:2' }));
    expect(lists.mock.calls.filter(([o]) => o.prefix === 'sg:')).toHaveLength(0);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    meta = { who: null, opened: NOW };
    await r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'hello', key: KEY_A }));
    await r.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: LIVE_V, kind: 'sg', g: 'abcdefghij', i: 0, a: 'start', s: 'A2B1', l: 's', c: 2 }));
    await settle();
    expect(lists.mock.calls.filter(([o]) => o.prefix === 'sg:')).toHaveLength(1);
  });

  it('a closing socket is logged as `room.close` and closed with a clean code', async () => {
    const closed: unknown[][] = [];
    const ws = { deserializeAttachment: () => ({ who: 'A', opened: NOW - 30_000 }), serializeAttachment() {}, send() {}, close: (...a: unknown[]) => closed.push(a) };
    const { r } = await make({ sockets: () => [ws] });
    r.webSocketClose(ws as unknown as WebSocket, 1006);
    r.webSocketError(ws as unknown as WebSocket);
    await settle();
    expect(closed).toEqual([[1000, 'bye']]);
    expect(added()).toEqual([{ e: 'room.close', l: 1, role: 'A', d: { code: 1006, secs: 30, socks: 0 } }]);
  });

  it('the weather: how it is, a fixture timeline, a refused one, and a fetch that failed', async () => {
    const { r, st } = await make();
    expect(await r.wxAdmin({})).toMatchObject({ ok: true, wx: null });
    expect(await r.wxAdmin({ s: 'x!' })).toEqual({ ok: false, error: 'bad_request' });
    expect(await r.wxAdmin({ s: 'rrhh', fx: [1] })).toMatchObject({ ok: true, wx: { s: 'rrhh', fx: [1], src: 'fx' }, heard: 0 });
    expect(st.kv.get('wx')).toMatchObject({ wx: { s: 'rrhh' } });
    expect(r.wxHealth()).toMatchObject({ src: 'fx' });
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await r.wxAdmin({ refresh: true })).toMatchObject({ ok: false, fetched: true, fail: 'fetch_Error', heard: 0 });
  });

  it('the cron’s heartbeat: cronAt kept in the weather’s row when the cron ticks (its fetch, or hourly with none due), never by a hello', async () => {
    const { r, st } = await make();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await r.weatherTick(); // a hello's
    expect(r.wxHealth()).toMatchObject({ fails: 1, cronAt: null });
    const t1 = NOW + 31 * 60_000;
    vi.setSystemTime(t1);
    await r.weatherTick(false, true);
    expect(st.kv.get('wx')).toMatchObject({ fails: 2, cronAt: t1 });
    // a fixture (a fresh timeline: no fetch due) keeps it; a tick with none due puts it only an hour on
    await r.wxAdmin({ s: 'rrhh' });
    vi.setSystemTime(t1 + 10 * 60_000);
    await r.weatherTick(false, true);
    expect(r.wxHealth().cronAt).toBe(t1);
    vi.setSystemTime(t1 + 61 * 60_000);
    await r.wxAdmin({ s: 'rrhh' });
    await r.weatherTick(false, true);
    expect(st.kv.get('wx')).toMatchObject({ wx: { s: 'rrhh' }, cronAt: t1 + 61 * 60_000 });
  });

  it('a restore due: the alarm tells the record (restored) and lets the entry go', async () => {
    const { r, st } = await make();
    await r.restoring();
    expect(st.kv.get('restore')).toEqual({ due: NOW + 5_000, tries: 0 });
    expect(st.alarm()).toBe(NOW + 5_000);
    await r.alarm(); // not due yet: kept, the alarm on it
    expect([calls['STORE.restored'], st.kv.has('restore'), st.alarm()]).toEqual([undefined, true, NOW + 5_000]);
    vi.setSystemTime(NOW + 5_000);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await r.alarm();
    expect([calls['STORE.restored'], st.kv.has('restore')]).toEqual([[[]], false]);
  });

  it('a restore begun while the alarm told the record of the last one is kept, and the alarm never put later', async () => {
    // 2026-12-08 review: the alarm deleted RESTORE after its await (a new restore's entry lost) and setAlarm(next)
    // moved a sooner alarm set meanwhile later
    const { r, st } = await make();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await st.storage.put('restore', { due: NOW, tries: 0 });
    store.restored = async () => {
      vi.setSystemTime(NOW + 1_000);
      await r.restoring(); // another bookmark, during the call: due NOW + 6 s
      await st.storage.setAlarm(NOW + 2_000); // a hello's sweep, sooner
      return { ok: true, rev: 'e2' };
    };
    await r.alarm();
    expect(st.kv.get('restore')).toEqual({ due: NOW + 6_000, tries: 0 });
    expect(st.alarm()).toBe(NOW + 2_000);
    // that alarm (nothing to sweep): on to the restore's due
    vi.setSystemTime(NOW + 2_000);
    await r.alarm();
    expect(st.alarm()).toBe(NOW + 6_000);
    store.restored = () => (rec('STORE.restored'), Promise.resolve({ ok: true, rev: 'e3' }));
    vi.setSystemTime(NOW + 6_000);
    await r.alarm();
    expect([calls['STORE.restored'], st.kv.has('restore')]).toEqual([[[]], false]);
  });

  it('a restore that fails is retried 30 s on, up to its tenth try', async () => {
    const { r, st } = await make();
    store.restored = () => Promise.reject(new Error('reset'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await st.storage.put('restore', { due: NOW, tries: 0 });
    await r.alarm();
    expect(st.kv.get('restore')).toEqual({ due: NOW + 30_000, tries: 1 });
    expect(st.alarm()).toBe(NOW + 30_000);
    await st.storage.put('restore', { due: NOW, tries: 9 });
    await r.alarm();
    expect(st.kv.has('restore')).toBe(false);
  });
});

describe('twice', () => {
  it('tries a failed call once more, then gives up with its error', async () => {
    let n = 0;
    expect(await twice(async () => (++n === 1 ? Promise.reject(new Error('reset')) : 'ok'))).toBe('ok');
    expect(n).toBe(2);
    n = 0;
    await expect(twice(async () => (++n, Promise.reject(new Error(`no ${n}`))))).rejects.toThrow('no 2');
  });
});
