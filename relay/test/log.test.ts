// The log (src/log.ts on node:sqlite, src/logRoute.ts, src/reqMeta.ts): a phone's batch is taken by the registry's
// rules (its key gives the role, never kept), once per batch id, within the day's caps; the relay's own events; the
// admin's query; retention; and no key, health value, food name, name or free text ever reaches a stored row.
import { beforeEach, describe, expect, it } from 'vitest';
import { CAPS_SAVE_MS, REQ_SAMPLE, LOG_CAPS, LOG_KEEP_DAYS, LOG_READS_MAX, LogCore, SHED_PCT, WRITE_SHED_PCT, type RelayEvent } from '../src/log.ts';
import { logHealthRoute, logRoute, relaySink, resetLogRoute, type LogRoom } from '../src/logRoute.ts';
import { apiWithMeta, countingSql } from '../src/reqMeta.ts';
import { apiRoute, type StoreRoom } from '../src/storeRoute.ts';
import { StoreCore } from '../src/store.ts';
import { keyOwner } from '../src/auth.ts';
import { memSql } from './sqlite.ts';
import type { Sql } from '../src/sql.ts';
import { API_SLOW_MS } from '../../app/src/lib/contract/log.ts';
import { ALL_LOG_EVENTS } from '../../app/src/lib/contract/logRelay.ts';

const KEY_A = '3f9a'.repeat(16), KEY_B = 'b2'.repeat(32), KEY_C = 'c3'.repeat(32);
const keys = { KEY_A, KEY_B, KEY_C };
const T0 = Date.parse('2026-11-05T03:00:00.000Z');
const DAY = 86_400_000;

let now: number;
let db: ReturnType<typeof memSql>;
let log: LogCore;
const make = () => new LogCore({ sql: db.sql, tx: db.tx, keys, now: () => now });
beforeEach(() => {
  now = T0;
  db = memSql();
  log = make();
  resetLogRoute();
});

let bseq = 0;
const batch = (es: unknown[], o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, key: KEY_A, b: `bt${(bseq++).toString(36).padStart(6, '0')}`, s: 'sess0001', build: '2026-11-05.abc1234', os: 'ios27.1', es, ...o });
const ev = (e: string, d: object = {}, l = 1, extra: object = {}) => ({ t: now, l, e, q: 1, d, ...extra });
const rows = () => log.query({ since: 0, limit: 1000 }).rows;

describe('a phone’s batch', () => {
  it('is kept by the registry: the role from the key, the session, build and os, each event cleaned', () => {
    const r = log.ingestText(batch([ev('api.fail', { action: 'events', err: 'busy', ms: 812.34, junk: 'x' }, 2, { r: 'rq12345678' }), ev('nope'), ev('req', { st: 'ok' }), ev('js.error', { msg: 'boom 68.4', kind: 'error' }, 3)]));
    expect(r).toEqual({ ok: true, kept: 2, dropped: 2 });
    const got = rows().map(({ id: _id, ts, ...x }) => ({ ...x, ts: ts - T0 }));
    expect(got).toEqual([
      { ct: T0, lvl: 2, ev: 'api.fail', src: 'c', role: 'A', sid: 'sess0001', rid: 'rq12345678', q: 1, build: '2026-11-05.abc1234', os: 'ios27.1', d: { action: 'events', err: 'busy', ms: 812.3 }, ts: 0 },
      { ct: T0, lvl: 3, ev: 'js.error', src: 'c', role: 'A', sid: 'sess0001', rid: null, q: 1, build: '2026-11-05.abc1234', os: 'ios27.1', d: { msg: 'boom #', kind: 'error' }, ts: 0 }
    ]);
  });

  it('refuses a bad key, a bad shape or version; a batch id is taken once', () => {
    const bad = [
      log.ingestText(batch([], { key: 'c'.repeat(64) })), log.ingestText(batch([], { key: undefined })), log.ingestText('{oops'),
      log.ingestText(batch([], { v: 2 })), log.ingestText(batch([], { b: 'x' })), log.ingestText(batch(Array(51).fill(ev('app.show'))))
    ];
    expect(bad.map((r) => r.error)).toEqual(['unauthorized', 'unauthorized', 'bad_request', 'bad_request', 'bad_request', 'bad_request']);
    const once = batch([ev('app.show', { awayS: 3 })]);
    expect([log.ingestText(once), log.ingestText(once)]).toEqual([{ ok: true, kept: 1, dropped: 0 }, { ok: true, dup: true, kept: 0, dropped: 0 }]);
    expect(rows().length).toBe(1);
  });

  it('a phone’s clock far off is not kept (the receipt time is); the guest is G', () => {
    log.ingestText(batch([{ ...ev('app.show'), t: now - 3 * DAY }], { key: KEY_C }));
    expect(rows().map((r) => [r.role, r.ct])).toEqual([['G', null]]);
  });

  it('caps a role’s day (errors apart), says when it opens, logs log.cap once; a restart remembers', () => {
    const fifty = (l: number) => Array.from({ length: 50 }, () => ev('app.show', {}, l));
    for (let i = 0; i < LOG_CAPS.client / 50; i++) log.ingestText(batch(fifty(1)));
    const over = log.ingestText(batch(fifty(1)));
    expect(over).toEqual({ ok: true, kept: 0, dropped: 50, closed: T0 - (T0 % DAY) + DAY });
    expect(log.ingestText(batch([ev('js.error', { msg: 'x' }, 3)]))).toMatchObject({ kept: 1 });
    expect(log.ingestText(batch(fifty(1), { key: KEY_B }))).toMatchObject({ kept: 50 });
    log = make(); // the object restarted: the caps are the table's
    expect(log.ingestText(batch(fifty(1)))).toMatchObject({ kept: 0 });
    expect(log.query({ since: 0, ev: 'log.cap' }).rows.map((r) => r.d)).toEqual([{ bucket: 'c:A:i' }]);
    now += DAY; // a new UTC day
    expect(log.ingestText(batch(fifty(1)))).toMatchObject({ kept: 50 });
  });
});

describe('the relay’s events, the query, retention', () => {
  it('relay events are kept by the same rules; a phone may not send them', () => {
    const r = log.add([{ e: 'req', l: 2, role: 'B', rid: 'rq12345678', sid: 'sess0001', d: { action: 'events', st: 'ok', rej: 1, why: 'buy.pocket_short', ms: 41 } }, { e: 'app.show' as never, l: 1 }]);
    expect(r).toEqual({ ok: true, kept: 1 });
    expect(rows().map((x) => [x.src, x.role, x.rid, x.d])).toEqual([['r', 'B', 'rq12345678', { action: 'events', st: 'ok', rej: 1, why: 'buy.pocket_short', ms: 41 }]]);
  });

  it("an admin op's audit keeps which secret signed it (`by: places`, PLACES_KEY's)", () => {
    log.add([{ e: 'admin', l: 1, d: { op: 'places_ingest', st: 'ok', by: 'places' } }, { e: 'admin', l: 1, d: { op: 'counts', st: 'ok', by: 'other' } }]);
    expect(rows().map((x) => x.d)).toEqual([{ op: 'places_ingest', st: 'ok', by: 'places' }, { op: 'counts', st: 'ok' }]);
  });

  it('a fast ok req is kept 1 in REQ_SAMPLE an action, weighed `sw`; its rows written and read counted whole', () => {
    const fast = (action: string, rw = 7): RelayEvent => ({ e: 'req', l: 1, role: 'A', d: { action, st: 'ok', ms: 30, rw, rr: 5 } });
    for (let i = 0; i < 25; i++) log.add([fast('ingest')]);
    for (let i = 0; i < 3; i++) log.add([fast('snapshot', 0)]);
    const kept = rows().filter((r) => r.ev === 'req');
    // (the 1st, 11th and 21st ingest, the 1st snapshot: each its own action's run)
    expect(kept.map((r) => [r.d.action, r.d.sw])).toEqual([['ingest', REQ_SAMPLE], ['ingest', REQ_SAMPLE], ['ingest', REQ_SAMPLE], ['snapshot', REQ_SAMPLE]]);
    log.saveCaps();
    // (the guards' figures: every request's rows, the dropped ones' too)
    expect(log.stats()).toMatchObject({ rowsStore: 25 * 7, readStore: 28 * 5 });
  });

  it('a phone\'s request (its rid) is picked by its id: the same ones whatever instance hears them, about 1 in REQ_SAMPLE (XT-01)', () => {
    const rids = Array.from({ length: 2000 }, (_, i) => `rq${i.toString(36).padStart(8, '0')}`);
    const send = (lg: LogCore, rid: string) => lg.add([{ e: 'req', l: 1, rid, d: { action: 'snapshot', st: 'ok', ms: 30 } }]);
    for (const rid of rids.slice(0, 1000)) send(log, rid);
    const kept1 = rows().filter((r) => r.ev === 'req').map((r) => r.rid);
    // (another instance, a restart: its picks are the same ids', not its own first)
    const again = make();
    for (const rid of rids.slice(0, 1000)) send(again, rid);
    const all = rows().filter((r) => r.ev === 'req').map((r) => r.rid);
    expect(all).toEqual([...kept1, ...kept1]);
    expect(kept1.length).toBeGreaterThan(60);
    expect(kept1.length).toBeLessThan(140);
  });

  it('capsPct scales every day cap (the test copy’s 15 %): the relay’s 600, then capped', () => {
    const lg = new LogCore({ sql: db.sql, tx: db.tx, keys, now: () => now, capsPct: 15 });
    for (let i = 0; i < 650; i++) lg.add([{ e: 'cron.wx', l: 1, d: { ok: true } }]);
    const rs = lg.query({ since: 0, limit: 1000 }).rows;
    expect([rs.filter((r) => r.ev === 'cron.wx').length, rs.filter((r) => r.ev === 'log.cap').length]).toEqual([LOG_CAPS.relay * 0.15, 1]);
    expect(lg.stats()).toMatchObject({ capped: ['r:i'], budgetPct: 50 });
  });

  it('keeps the relay’s room.close only for an unclean close: a 1000 is the phone’s ws.close’s twin', () => {
    log.add([{ e: 'room.close', l: 1, role: 'A', d: { code: 1000, secs: 16 } }, { e: 'room.close', l: 1, role: 'B', d: { code: 1006, secs: 53 } }, { e: 'room.close', l: 1, d: { code: 4001 } }]);
    expect(rows().filter((r) => r.ev === 'room.close').map((r) => r.d.code)).toEqual([1006, 4001]);
  });

  it('never samples a req that is not ok, slow, a money read, refused, a rare action (whoami: the smoke reads its own back), a warning or an error', () => {
    const base = { action: 'events', st: 'ok', ms: 30 };
    const odd = [{ st: 'unavailable' }, { ms: API_SLOW_MS }, { k: 'fin' }, { rej: 1, why: 'buy.pocket_short' }, { exc: 'TypeError' }, { action: 'whoami' }, {}];
    for (let n = 0; n < 3; n++) for (const [i, o] of odd.entries()) log.add([{ e: 'req', l: (i === odd.length - 1 ? 2 + (n % 2) : 1) as RelayEvent['l'], d: { ...base, ...o } }]);
    const kept = rows().filter((r) => r.ev === 'req');
    expect(kept).toHaveLength(21);
    expect(kept.every((r) => r.d.sw === undefined)).toBe(true);
  });

  it('filters and pages (by time, level, name or prefix, role, session, request), newest first too', () => {
    log.ingestText(batch([ev('app.open'), ev('api.fail', { err: 'offline' }, 2, { r: 'rqaaaaaaaa' }), ev('js.error', {}, 3)]));
    now += 3_600_000;
    log.ingestText(batch([ev('api.ok', {}, 1, { r: 'rqbbbbbbbb' })], { key: KEY_B, s: 'sess0002' }));
    log.add([{ e: 'req', l: 1, rid: 'rqbbbbbbbb', role: 'B', d: { st: 'ok' } }]);
    const evs = (q: object) => log.query({ since: 0, ...q }).rows.map((r) => r.ev);
    expect(evs({ lvl: 2 })).toEqual(['api.fail', 'js.error']);
    expect(evs({ ev: 'api.' })).toEqual(['api.fail', 'api.ok']);
    expect(evs({ ev: 'js.*' })).toEqual(['js.error']);
    expect(evs({ role: 'B' })).toEqual(['api.ok', 'req']);
    expect(evs({ rid: 'rqbbbbbbbb' })).toEqual(['api.ok', 'req']);
    expect(evs({ sid: 'sess0002' })).toEqual(['api.ok']);
    expect(evs({ since: T0 + 1000 })).toEqual(['api.ok', 'req']);
    expect(evs({ desc: true, limit: 2 })).toEqual(['req', 'api.ok']);
    const p1 = log.query({ since: 0, limit: 2 });
    expect([p1.rows.length, evs({ after: p1.next! })]).toEqual([2, ['js.error', 'api.ok', 'req']]);
  });

  it('pages on one bound each way: the cursor folded into the window, so a page seeks to it (not from `since` each time)', () => {
    const seen: [string, unknown[]][] = [];
    const spy = { exec: (q: string, ...b: (string | number | null)[]) => (/^SELECT \* FROM log/.test(q) && seen.push([q, b]), db.sql.exec(q, ...b)) } as unknown as Sql;
    const lg = new LogCore({ sql: spy, tx: db.tx, keys, now: () => now });
    for (let i = 0; i < 5; i++) lg.add([{ e: 'req', l: 1, d: { st: 'ok' } }]), (now += 1);
    const all: string[] = [];
    let after: number | undefined;
    for (;;) {
      const p = lg.query({ since: 0, limit: 2, ...(after ? { after } : {}) });
      all.push(...p.rows.map((r) => String(r.id)));
      if (!p.next) break;
      after = p.next;
    }
    expect(new Set(all).size).toBe(5);
    for (const [q, b] of seen) {
      expect(q.match(/\bid [<>]=? \?/g)).toEqual(['id >= ?', 'id < ?']);
      expect(b.length).toBe(3);
    }
    // (a later page's lower bound is its cursor + 1; newest first, the upper bound is `before`)
    expect(seen.slice(1).map(([, b]) => Number(b[0]))).toEqual(all.filter((_, i) => i % 2 === 1).slice(0, 2).map((id) => Number(id) + 1));
    seen.length = 0;
    const top = lg.query({ since: 0, desc: true, limit: 2 });
    lg.query({ since: 0, desc: true, limit: 2, before: top.next! });
    expect(Number(seen[1][1][1])).toBe(top.next);
  });

  it('crit6h: each data-integrity event of the last 6 h counts alone (a write thrown away or parked, a row unreadable, a drift, a job failed); info drops and old ones do not', () => {
    log.ingestText(batch([ev('queue.drop', { type: 'event', err: 'bad_request' }, 3), ev('queue.poison', { n: 1 }, 3), ev('queue.drop', { type: 'sg_reward', err: 'reward_paid' }, 1)]));
    log.add([{ e: 'store.corrupt', l: 3, d: { where: 'shop' } }, { e: 'ledger.drift', l: 3, d: { who: 'A', part: 'p', stored: 1, fold: 0, keys: 1 } }, { e: 'do.error', l: 3, d: { where: 'nightly' } }, { e: 'req', l: 3, d: { st: 'unavailable' } }]);
    expect(log.stats()).toMatchObject({ crit6h: 5 });
    now += 7 * 3_600_000;
    expect(log.stats()).toMatchObject({ crit6h: 0 });
  });

  it('rowsReadPct is the account’s share of the Free plan’s reads once Cloudflare has said (the 11-25 kind: others’ reads), else this copy’s', () => {
    log.add([{ e: 'req', l: 1, d: { action: 'snapshot', st: 'ok', rr: 50_000 } }]);
    // (this copy's own: the record's 50k and the log's few)
    const own = log.stats();
    expect([Math.floor(Number(own.rowsRead) / 1000), own.rowsReadPct]).toEqual([50, 1]);
    log.account(new Date(now).toISOString().slice(0, 10), 10_000, 4_000_000);
    expect(log.stats()).toMatchObject({ rowsReadPct: 80 });
  });

  it('prunes past 30 days in chunks, and the batch ids past two; stats count the window', () => {
    log.ingestText(batch([ev('js.error', {}, 3), ev('app.show', {}, 2)]));
    now += (LOG_KEEP_DAYS + 1) * DAY;
    log.ingestText(batch([ev('js.error', { leaving: true }, 3)]));
    log.add([{ e: 'req', l: 3, d: { st: 'unavailable' } }]);
    expect(log.prune()).toEqual({ deleted: 2, more: false });
    expect(rows().map((r) => r.ev)).toEqual(['js.error', 'req']);
    expect(db.db.prepare('SELECT count(*) AS n FROM batches').get()).toEqual({ n: 1 });
    expect(log.stats()).toMatchObject({ e1h: 2, e6h: 1, w6h: 0, unavailable6h: 1, phones24h: 1, oldestDays: 0 });
  });

  it('counts the day\'s rows written by object (the Free plan\'s 100k): the log\'s own, the record\'s `req` rw', () => {
    log.ingestText(batch([ev('app.show'), ev('app.show')]));
    // 2 events + the batch id (the caps' rows not yet: CAPS_SAVE_MS)
    expect(log.stats()).toMatchObject({ rowsLog: 3, rowsStore: 0, rowsPct: 0 });
    log.add([{ e: 'req', l: 1, d: { action: 'events', st: 'ok', rw: 40_000 } }, { e: 'room.close', l: 1, d: { code: 1006 } }, { e: 'room.close', l: 1, role: 'A', d: { code: 1006 } }]);
    // + 3 events
    expect(log.stats()).toMatchObject({ rowsLog: 6, rowsStore: 40_000, rowsPct: 40 });
    // written once CAPS_SAVE_MS passed (here by the object's timer): 3 caps rows (c:A:i, r:i, all); kept across a
    // restart, and the next UTC day starts again
    log.saveCaps();
    log = make();
    expect(log.stats()).toMatchObject({ rowsLog: 9, rowsStore: 40_000 });
    log.add([{ e: 'cron.wx', l: 1, d: { ok: true } }]);
    expect(log.stats()).toMatchObject({ rowsLog: 10 });
    now += DAY;
    expect(log.stats()).toMatchObject({ rowsLog: 0, rowsStore: 0, rowsPct: 0 });
    // a log from before the column: it is added, the old rows kept
    const old = memSql();
    old.sql.exec('CREATE TABLE caps (day TEXT NOT NULL, bucket TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, bucket)) WITHOUT ROWID');
    old.sql.exec("INSERT INTO caps (day, bucket, n) VALUES (?, 'all', 7)", new Date(now).toISOString().slice(0, 10));
    const was = new LogCore({ sql: old.sql, tx: old.tx, keys, now: () => now });
    expect(was.stats()).toMatchObject({ today: 7, rowsLog: 0 });
  });

  it('counts the day\'s rows read (the Free plan\'s 5M): the log\'s own, the record\'s `req` and backup rr, its meter', () => {
    log.ingestText(batch([ev('app.show'), ev('app.show')]));
    const base = log.stats().readLog as number;
    log.add([{ e: 'req', l: 1, d: { action: 'snapshot', st: 'ok', rr: 1_000_000 } }, { e: 'cron.backup', l: 1, d: { ok: true, st: 'ok', rw: 0, rr: 400_000 } }]);
    log.meter({ rw: 5, rr: 100_000 });
    log.meter({ rr: 'x' });
    expect(log.stats()).toMatchObject({ readStore: 1_500_000, rowsStore: 5, rowsReadPct: 30 });
    expect(log.query({ since: 0 }).rows.length).toBe(4);
    // (the query's own reads: the log's)
    expect(log.stats().readLog).toBeGreaterThan(base);
    // kept with the next write's caps row, across a restart; the next UTC day starts again
    log.saveCaps();
    log = make();
    expect(log.stats()).toMatchObject({ readStore: 1_500_000, rowsRead: expect.any(Number) });
    now += DAY;
    expect(log.stats()).toMatchObject({ readStore: 0, rowsReadPct: 0 });
  });

  it('sheds past the budget (2026-11-25: the account hit 5M and every object threw): reads() at SHED_PCT, its own queries past LOG_READS_MAX, the stats\' scan skipped; a lower share for the test copy', () => {
    log.ingestText(batch([ev('app.show'), ev('api.ok'), ev('api.fail')]));
    expect(log.reads()).toMatchObject({ shed: false, logsShed: false });
    log.meter({ rr: SHED_PCT * 50_000 - 100_000 });
    expect(log.reads().shed).toBe(false);
    log.meter({ rr: 100_000 });
    expect(log.reads()).toMatchObject({ shed: true, logsShed: true });
    expect(log.stats()).toMatchObject({ shed: true, e1h: -1, phones24h: -1 });
    // the log's own reads alone past LOG_READS_MAX: its queries refused, the rest not
    now += DAY;
    log.add([{ e: 'req', l: 1, d: { action: 'snapshot', st: 'ok', rr: 1 } }]);
    expect(log.reads().shed).toBe(false);
    (log as unknown as { rw: { rLog: number } }).rw.rLog = LOG_READS_MAX;
    expect(log.reads()).toMatchObject({ shed: false, logsShed: true });
    // the test copy's own share
    const test = new LogCore({ sql: db.sql, tx: db.tx, keys, now: () => now, shedPct: 10 });
    test.meter({ rr: 500_000 });
    expect(test.reads().shed).toBe(true);
  });

  it('the write guard (#41: the account at 82 % of the 100k rows written a day): past WRITE_SHED_PCT, the account\'s when Cloudflare says, else its own, the log keeps only errors (closed till midnight UTC) and the optional work is refused; the reads go on', () => {
    expect(log.writes()).toMatchObject({ shed: false });
    // the account's count (other objects, the test copy, the bots), and this copy's own since it was said
    const day = new Date(now).toISOString().slice(0, 10);
    log.account(day, WRITE_SHED_PCT * 1000 - 500);
    expect(log.writes().shed).toBe(false);
    log.meter({ rw: 500 });
    expect(log.writes()).toMatchObject({ n: WRITE_SHED_PCT * 1000, shed: true });
    expect(log.reads()).toMatchObject({ shed: true, rshed: false, logsShed: false });
    expect(log.stats()).toMatchObject({ wshed: true, rowsPct: WRITE_SHED_PCT, rowsStore: 500, e1h: 0 });
    const r = log.ingestText(batch([ev('app.show'), ev('js.error', {}, 3)]));
    expect(r).toMatchObject({ ok: true, kept: 1, dropped: 1, closed: (Math.floor(now / DAY) + 1) * DAY });
    expect(log.add([{ e: 'req', l: 1, d: { action: 'snapshot', st: 'ok' } }, { e: 'do.error', l: 3, d: { where: 'x' } }])).toMatchObject({ kept: 1, closed: expect.any(Number) });
    expect(log.query({ since: 0 }).rows.map((x) => x.ev).sort()).toEqual(['do.error', 'js.error']);
    // another day's count is none; the next UTC day starts again
    log.account('2000-01-01', 99_000);
    now += DAY;
    expect(log.writes().shed).toBe(false);
    // no account count: its own (the test copy's lower share)
    const test = new LogCore({ sql: db.sql, tx: db.tx, keys, now: () => now, writeShedPct: 20 });
    test.meter({ rw: 20_000 });
    expect(test.writes().shed).toBe(true);
  });

  it('the read guard is the account\'s (2026-12-10: each copy counted only its own, 60 % + the test\'s 55 % past the 5M wall, the bots in neither): Cloudflare\'s figure with this copy\'s own since, else its own', () => {
    const day = new Date(now).toISOString().slice(0, 10);
    const base = log.reads().n;
    expect(log.reads()).toMatchObject({ rshed: false });
    // the other objects' reads (the test copy, the bots, a scan the cursors missed) count
    log.account(day, -1, SHED_PCT * 50_000 - 1_000);
    expect(log.reads()).toMatchObject({ rshed: false });
    expect(log.writes()).toMatchObject({ n: 0 }); // (no written figure given: the write guard's own)
    log.meter({ rr: 1_000 });
    expect(log.reads()).toMatchObject({ rshed: true, shed: true, logsShed: true });
    expect(log.reads().n - SHED_PCT * 50_000).toBeLessThan(50);
    // a lower figure than this copy's own never lowers it; another day's is none
    log.account(day, -1, 10);
    expect(log.reads().n - base).toBeLessThan(1_100);
    log.account('2000-01-01', -1, 4_900_000);
    expect(log.reads().rshed).toBe(false);
    // the test copy yields first, on the same account figure
    const test = new LogCore({ sql: db.sql, tx: db.tx, keys, now: () => now, shedPct: 60 });
    test.account(day, -1, 3_000_000);
    expect([test.reads().rshed, SHED_PCT > 60]).toEqual([true, true]);
    // no account figure (the test copy without a token): its own reads against its own, lower share
    const lone = new LogCore({ sql: db.sql, tx: db.tx, keys, now: () => now, shedPct: 60, ownShedPct: 20 });
    lone.meter({ rr: 999_000 });
    expect(lone.reads().rshed).toBe(false);
    lone.meter({ rr: 2_000 });
    expect(lone.reads().rshed).toBe(true);
    lone.account(day, -1, 1_500_000);
    expect(lone.reads().rshed).toBe(false); // (the account's 1.5M of 60 %: its own share no more)
    expect(LOG_READS_MAX).toBe(2_000_000);
  });

  it('an event\'s rows by its index (log_ev): an exact name and a prefix read only theirs', () => {
    log.ingestText(batch([ev('app.show'), ev('api.ok'), ev('api.fail'), ev('apix'), ev('js.error')]));
    expect(log.query({ since: 0, ev: 'api.ok' }).rows.map((r) => r.ev)).toEqual(['api.ok']);
    expect(log.query({ since: 0, ev: 'api.' }).rows.map((r) => r.ev).sort()).toEqual(['api.fail', 'api.ok']);
    expect(log.query({ since: 0, ev: 'js.*' }).rows.map((r) => r.ev)).toEqual(['js.error']);
    const plan = (db.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM log INDEXED BY log_ev WHERE id >= 0 AND ev = 'api.ok' ORDER BY id").all() as { detail: string }[]).map((r) => r.detail).join(' ');
    expect(plan).toMatch(/log_ev/);
  });

  it('writes the caps\' rows at most every CAPS_SAVE_MS (2026-11-10: on every write they were ~2/3 of the account\'s rows), at once when one fills', () => {
    const capsWrites = () => Number((db.db.prepare('SELECT count(*) AS n FROM caps').get() as { n: number }).n);
    for (let i = 0; i < 100; i++) {
      log.add([{ e: 'req', l: 1, d: { action: 'events', st: 'ok', rw: 3 } }]);
      now += 100;
    }
    // 100 requests: 100 rows, the caps none yet (a timer is asked for)
    expect([capsWrites(), log.stats().rowsLog, log.pending()]).toEqual([0, 100, T0 + CAPS_SAVE_MS]);
    now = T0 + CAPS_SAVE_MS;
    log.add([{ e: 'req', l: 1, d: { action: 'events', st: 'ok' } }]);
    expect([capsWrites(), log.pending()]).toEqual([2, null]);
    // (before: 3 rows a request, 303 in all; now 101 + 2)
    expect(log.stats()).toMatchObject({ rowsLog: 103, rowsStore: 300, today: 101 });
    // a bucket that fills: its `log.cap` and the counts at once
    now += 1000;
    log.add(Array.from({ length: LOG_CAPS.relay - 101 }, () => ({ e: 'cron.wx' as const, l: 1 as const, d: { ok: true } })));
    expect(log.query({ since: 0, ev: 'log.cap' }).rows.map((r) => r.d)).toEqual([{ bucket: 'r:i' }]);
    expect(log.pending()).toBe(null);
  });

  it('purges by time and role', () => {
    log.ingestText(batch([ev('app.show')]));
    log.ingestText(batch([ev('app.show')], { key: KEY_B }));
    expect(log.purge({ role: 'A' })).toEqual({ ok: true, deleted: 1 });
    expect(rows().map((r) => r.role)).toEqual(['B']);
  });
});

describe('/log and /health/log (the Worker)', () => {
  const room = (): LogRoom & { calls: number } => {
    const r = { calls: 0, ingest: (t: string) => (r.calls++, log.ingestText(t)), add: (e: RelayEvent[]) => log.add(e), stats: () => log.stats() };
    return r;
  };
  const env = (o = {}) => ({ allowed: 'https://island-fund.pages.dev', off: false, roleOf: (k: unknown) => (typeof k === 'string' ? keyOwner(k, keys) : null), now: () => now, ...o });
  const post = (body: string, origin = 'https://island-fund.pages.dev') => new Request('https://r/log', { method: 'POST', body, headers: { Origin: origin, 'Content-Type': 'text/plain' } });

  it('checks the key before the object; capped days are answered here; the off switch keeps nothing', async () => {
    const r = room();
    const res = async (req: Request, e = env()) => (await logRoute(req, e, () => r)).json();
    expect(await res(post(batch([], { key: 'f'.repeat(64) })))).toEqual({ ok: false, error: 'unauthorized' });
    expect(await res(post('{x'))).toEqual({ ok: false, error: 'bad_request' });
    expect((await logRoute(post('{}', 'https://evil.example'), env(), () => r)).status).toBe(403);
    // the preflight (auth.ts preflight): POST with Content-Type, a day's cache, never the object
    const pre = await logRoute(new Request('https://r/log', { method: 'OPTIONS', headers: { Origin: 'https://island-fund.pages.dev' } }), env(), () => r);
    expect([pre.status, pre.headers.get('Access-Control-Allow-Methods'), pre.headers.get('Access-Control-Allow-Headers'), pre.headers.get('Access-Control-Max-Age'), pre.headers.get('Cache-Control')]).toEqual([204, 'POST', 'Content-Type', '86400', 'no-store']);
    expect(r.calls).toBe(0);
    expect(await res(post(batch([ev('app.show')])))).toEqual({ ok: true, kept: 1, dropped: 0 });
    expect(await res(post(batch([ev('app.show')])), env({ off: true }))).toEqual({ ok: true, off: true });
    expect(r.calls).toBe(1);
    for (let i = 0; i < LOG_CAPS.client / 50; i++) await res(post(batch(Array.from({ length: 50 }, () => ev('app.show')))));
    const calls = r.calls;
    expect(await res(post(batch([ev('app.show')])))).toMatchObject({ kept: 0, closed: expect.any(Number) });
    expect(r.calls).toBe(calls); // answered by the Worker
    expect(await res(post(batch([ev('js.error', {}, 3)])))).toMatchObject({ kept: 1 }); // an error still goes on
  });

  it('/health/log only with the token', async () => {
    const token = 'k'.repeat(40);
    const get = (auth?: string) => logHealthRoute(new Request('https://r/health/log', { headers: auth ? { Authorization: auth } : {} }), token, () => room());
    expect([(await get()).status, (await get('Bearer nope')).status, (await logHealthRoute(new Request('https://r/health/log'), undefined, () => room())).status]).toEqual([404, 404, 404]);
    expect(await (await get(`Bearer ${token}`)).json()).toMatchObject({ ok: true, e1h: 0 });
    // the record's part beside the log's (the saved places' list's age)
    const withMore = await logHealthRoute(new Request('https://r/health/log', { headers: { Authorization: `Bearer ${token}` } }), token, () => room(), async () => ({ placesH: 4 }));
    expect(await withMore.json()).toMatchObject({ ok: true, e1h: 0, placesH: 4 });
  });

  it('the relay’s sink: in the background, only errors once its day is capped', async () => {
    const waits: Promise<unknown>[] = [];
    const sent: RelayEvent[][] = [];
    const sink = relaySink(() => ({ ingest: () => ({}), stats: () => ({}), add: (e) => (sent.push(e), { ok: true, kept: e.length, closed: now + 1000 }) }), (p) => waits.push(p), () => now);
    sink([{ e: 'req', l: 1 }]);
    await Promise.all(waits);
    sink([{ e: 'req', l: 1 }, { e: 'do.error', l: 3 }]);
    await Promise.all(waits);
    expect(sent.map((s) => s.map((e) => e.e))).toEqual([['req'], ['do.error']]);
    // (code review 2026-11-27) the rows a request wrote and read still go, stripped to them: the read guard keeps moving
    sent.length = 0;
    sink([{ e: 'req', l: 1, role: 'A', d: { action: 'snapshot', st: 'ok', rw: 2, rr: 900 } }, { e: 'admin', l: 1, d: { rr: 5 } }]);
    await Promise.all(waits);
    expect(sent).toEqual([[{ e: 'req', l: 1, d: { rw: 2, rr: 900 } }]]);
  });

  it('a capped day still counts the record\'s rows read: the read guard reaches SHED_PCT after the relay\'s bucket fills', () => {
    const big = (n: number) => Array.from({ length: n }, () => ({ e: 'req' as const, l: 1 as const, d: { action: 'snapshot', st: 'ok' } }));
    let r = log.add(big(100));
    for (let i = 0; i < 100 && r.closed === undefined; i++) r = log.add(big(100));
    expect(r.closed).toEqual(expect.any(Number));
    expect(log.reads().rshed).toBe(false);
    expect(log.add([{ e: 'req', l: 1, d: { rw: 0, rr: SHED_PCT * 50_000 } }])).toMatchObject({ kept: 0 });
    expect(log.reads().rshed).toBe(true);
  });
});

describe('/api’s req meta', () => {
  const store = () => new StoreCore({ sql: memSql().sql, tx: (fn) => fn(), keys, now: () => now, notify: () => {} });
  const roleOf = (k: unknown) => (typeof k === 'string' ? keyOwner(k, keys) : null);

  it('the action, role, status, ids; a batch’s refusals and its first rule; an ingest’s counts; the reply as handleText', () => {
    const s = store();
    const call = (o: object) => apiWithMeta(s, JSON.stringify(o), roleOf);
    const ok = call({ key: KEY_A, action: 'whoami', rid: 'rq12345678', sid: 'sess0001' });
    expect(ok.body).toBe(s.handleText(JSON.stringify({ key: KEY_A, action: 'whoami' })));
    expect(ok.meta).toMatchObject({ action: 'whoami', st: 'ok', role: 'A', rid: 'rq12345678', sid: 'sess0001' });
    const evs = call({ key: KEY_B, action: 'events', events: [{ id: 'e1', type: 'harvest', data: { week: '2026-10-26' } }, { id: 'e2', type: 'spend_void', data: { spendId: 'nope' } }] });
    expect(evs.meta).toMatchObject({ action: 'events', st: 'ok', role: 'B', n: 2, rej: 1, dup: 0, why: 'spend_void.no_such_spend' });
    const ing = call({ key: KEY_A, action: 'ingest', dates: 'Oct 1, 2026\nOct 2, 2026', steps: '4000\n99999999', weight: '68.4\n' });
    expect(ing.meta).toMatchObject({ action: 'ingest', st: 'ok', m: expect.any(Number) });
    expect(JSON.stringify(ing.meta)).not.toMatch(/68\.4|4000|99999999/);
    // a snapshot's page size (0: an app from before paging asked for every row at once)
    expect([call({ key: KEY_A, action: 'snapshot' }).meta.pg, call({ key: KEY_A, action: 'snapshot', page: 4000 }).meta.pg]).toEqual([0, 4000]);
    // a money snapshot's kinds (the /money app's and the desk's reads: the bare pages log nothing of their own)
    expect([call({ key: KEY_A, action: 'snapshot', kinds: 'fin', page: 500 }).meta.k, call({ key: KEY_A, action: 'snapshot', kinds: 'bank', page: 500 }).meta.k, call({ key: KEY_A, action: 'snapshot' }).meta.k]).toEqual(['fin', 'bank', undefined]);
    expect([call({ action: 'whoami', key: 'f'.repeat(64) }).meta.st, apiWithMeta(s, '{x', roleOf).meta.st, call({ key: KEY_C, action: 'ingest' }).meta]).toEqual(['unauthorized', 'bad_request', expect.objectContaining({ st: 'forbidden', role: 'G' })]);
  });

  it('a game’s reward another phone of the table sent first: refused `reward_paid` by name (2026-11-18: A’s two were logged bad_request alone, B’s kept ms before)', () => {
    const s = store();
    const call = (o: object) => apiWithMeta(s, JSON.stringify(o), roleOf);
    const reward = (key: string, id: string) => call({ key, action: 'events', events: [{ id, type: 'sg_reward', data: { g: 'sg-1y7h2jr', v: 500, to: ['A', 'B'], d: '2026-11-05' } }] });
    expect(reward(KEY_B, 'r1').meta).toMatchObject({ n: 1, rej: 0 });
    const a = reward(KEY_A, 'r2');
    expect(a.meta).toMatchObject({ n: 1, rej: 1, why: 'sg_reward.reward_paid' });
    expect(JSON.parse(a.body).results[0]).toMatchObject({ ok: false, error: 'bad_request', detail: 'reward paid' });
  });

  it('a farm batch refused whole: its first op\'s reason by name (2026-11-25: logged farm.bad_request alone)', () => {
    const s = store();
    const call = (o: object) => apiWithMeta(s, JSON.stringify(o), roleOf);
    const dig = call({ key: KEY_A, action: 'events', events: [{ id: 'f1', type: 'farm', data: { ops: [{ o: 'dig', p: 'fd:field.0.0' }] } }] });
    expect(dig.meta).toMatchObject({ n: 1, rej: 1, why: 'farm.empty' });
    expect(call({ key: KEY_A, action: 'event', id: 'f2', type: 'farm', data: { ops: [{ o: 'plant', p: 'fd:field.0.0', c: 'tomato', src: 'start' }] } }).meta).toMatchObject({ st: 'bad_request', why: 'farm.seed' });
  });

  it('the rows the record wrote and read for it (the cursors\' counts, as Durable Objects give them)', () => {
    const inner = memSql().sql;
    // node:sqlite's cursors count nothing: each statement here says it wrote 2 rows and read 3
    const fake = { exec: (q: string, ...b: (string | number | null)[]) => Object.assign(inner.exec(q, ...b), { rowsWritten: 2, rowsRead: 3 }) } as unknown as Sql;
    const counted = countingSql(fake);
    const s = new StoreCore({ sql: counted.sql, tx: (fn) => fn(), keys, now: () => now, notify: () => {} });
    counted.take();
    const r = apiWithMeta(s, JSON.stringify({ key: KEY_A, action: 'event', id: 'e1', type: 'harvest', data: { week: '2026-10-26' } }), roleOf, counted.take);
    expect(r.meta.rw).toBeGreaterThan(0);
    expect(r.meta.rr! / r.meta.rw!).toBe(1.5);
    expect(counted.take()).toEqual({ rw: 0, rr: 0 });
  });

  it('the Worker times it, echoes the request id and hands the meta on', async () => {
    const s = store();
    const got: unknown[] = [];
    const room: StoreRoom = { apiMeta: (t) => apiWithMeta(s, t, roleOf), adminSigned: () => ({ status: 404, body: '' }) };
    const res = await apiRoute(new Request('https://r/api', { method: 'POST', body: JSON.stringify({ key: KEY_A, action: 'whoami', rid: 'rq12345678' }), headers: { Origin: 'https://island-fund.pages.dev' } }), 'https://island-fund.pages.dev', () => room, (m, ms) => got.push([m.action, m.st, m.rid, ms]));
    expect([res.headers.get('X-Request-Id'), res.headers.get('Access-Control-Expose-Headers'), ((await res.json()) as { me: string }).me]).toEqual(['rq12345678', 'X-Request-Id', 'A']);
    expect(got).toEqual([['whoami', 'ok', 'rq12345678', expect.any(Number)]]);
    // the page may read the request's phases (its resource timing): the allowed origin only
    expect(res.headers.get('Timing-Allow-Origin')).toBe('https://island-fund.pages.dev');
  });
});

describe('privacy: nothing of theirs in a stored row', () => {
  it('canaries in every field of every event, and failing requests that carry them, leave no trace', () => {
    const canaries = [KEY_A, KEY_A.slice(0, 32), KEY_A.slice(0, 16), '68.4', '22.3', '8564', '鮭の塩焼き', 'Chicken salad', 'Umeko', '#key=', 'me@example.com'];
    const loud = `${KEY_A} 68.4 22.3% 8564 鮭の塩焼き "Chicken salad" 'Umeko' me@example.com /pair#key=${KEY_A}`;
    const s = new StoreCore({ sql: memSql().sql, tx: (fn) => fn(), keys, now: () => now, notify: () => {} });
    const roleOf = (k: unknown) => (typeof k === 'string' ? keyOwner(k, keys) : null);
    // every registry event (the phones' and the relay's: a new one covered by default), each of its text fields filled
    // with them (a number field any number: 7; a token-shaped name in a token field is the call site's rule), and
    // unknown ones with the rest
    const reg = ALL_LOG_EVENTS as Record<string, { src: string; f?: Record<string, unknown> }>;
    const fill = (e: string) => ({
      msg: loud, stack: `f@https://x/pair#key=${KEY_A}:1:2\n${loud}`, src: loud, kind: loud, route: `/pair#key=${KEY_A}`, err: loud, action: loud, type: loud, why: loud, name: 'Umeko', weight: 68.4, note: 'Chicken salad', [`sheet:${KEY_A}`]: 1, 'sheet:鮭の塩焼き': 1, [`ev:${e}`]: 1,
      ...Object.fromEntries(Object.entries(reg[e].f ?? {}).map(([k, kind]) => [k, kind === 'n' ? 7 : kind === 'b' ? true : loud]))
    });
    const phone = Object.keys(reg).filter((e) => reg[e].src === 'c'), relay = Object.keys(reg).filter((e) => reg[e].src === 'r');
    expect(phone.length + relay.length).toBeGreaterThan(80);
    for (let i = 0; i < phone.length; i += 10) log.ingestText(batch(phone.slice(i, i + 10).map((e) => ({ ...ev(e, fill(e), 3), r: KEY_A })), { build: loud, os: loud, s: 'sess0001' }));
    for (const e of relay) log.add([{ e: e as RelayEvent['e'], l: 3, rid: KEY_A, sid: loud, d: fill(e) as RelayEvent['d'] }]);
    // requests that fail with those in them: an ingest out of bounds (its warnings name values), broken JSON with the
    // key, a refused event; their req rows
    for (const text of [JSON.stringify({ key: KEY_A, action: 'ingest', dates: 'Oct 1, 2026', weight: '68.4', body_fat_percentage: '22.3', steps: '8564' }), `{"key":"${KEY_A}","action":"event",`, JSON.stringify({ key: KEY_A, action: 'event', id: 'e9', type: 'board', data: { t: 'Chicken salad 68.4 Umeko' } }), JSON.stringify({ key: KEY_A, action: 'events', events: [{ id: 'e8', type: 'food', data: { n: '鮭の塩焼き', k: 68.4 } }] })]) {
      const { meta } = apiWithMeta(s, text, roleOf);
      const { role, rid, sid, ...d } = meta;
      log.add([{ e: 'req', l: 2, role, rid, sid, d: { ...d, ms: 1 } }]);
    }
    log.add([{ e: 'do.error', l: 3, d: { where: loud, name: loud, msg: loud } }]);
    const stored = JSON.stringify(db.db.prepare('SELECT ev, role, sid, rid, build, os, d FROM log').all());
    expect(stored.length).toBeGreaterThan(1000);
    expect(canaries.filter((c) => stored.includes(c))).toEqual([]);
    expect(stored).not.toMatch(/[0-9a-f]{16,}/);
  });
});
