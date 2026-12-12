// The log (docs/ops/observability.md): the phones' events (`POST /log`) and the relay's own (each `/api` request, the
// room, the cron, the admin ops) in the `IslandLog` Durable Object's SQLite, apart from the record (a restore of the
// record never rolls the log back; the dump never carries it). Free of the Workers runtime, so it is unit-testable
// (test/log.test.ts on node:sqlite).
//
// - Only what contract/log.ts's registry names (its relay events: contract/logRelay.ts) is kept, each field of its kind (cleanAnyData): whatever a phone sends.
// - The key gives the role (A, B, G) and is never kept. No IP, no user agent (a phone sends `os`, a word).
// - One table, `log`, keyed by its receipt time (`id` = ms × 1000 + a counter, strictly increasing): a time range is a
//   range of the primary key, so there is no index to write (each index row counts as a row written on the Free plan).
// - Caps per UTC day and bucket (`caps`, one row each): the phones 1,000 events a role and 200 errors, the relay 4,000
//   and 500, and 8,000 in all (the hard guard on the account's 100k rows written a day). Counted in memory and written
//   at most every CAPS_SAVE_MS (a timer in the object: logObject.ts), at once when a bucket fills or the day turns
//   (2026-11-10, review 5: written on every write, they were ~2/3 of the account's rows). A restart in between loses
//   those seconds' counts (a guard and a tally, not a record).
// - A batch id is taken once (`batches`, two days): a phone re-sends a batch it never saw acked.
// - The account's rows written a UTC day, by object (the day's `all` cap row's `rw`, written with it: no row of its
//   own): the log's own (its SQLite cursors' counts, reqMeta.ts countingSql, as the record's), the record's (each
//   `req`'s `rw`, the backup's, the rest by `meter`); and read, the log's and the record's the same way; `stats` says
//   them against the Free plan's ROWS_DAY and READS_DAY. The room's only in Cloudflare's count (cfUsage.ts).
// - The write guard (2026-11-25, #41): past WRITE_SHED_PCT of ROWS_DAY written (the account's, Cloudflare's count when
//   the object has it, logObject.ts; else this copy's own) the log keeps only errors (`closed` till midnight UTC, as a
//   capped day) and the optional work is refused as over the read budget (reads().shed): the phones' writes go on.
// - Retention: 30 days (`prune`, the object's daily alarm, 5,000 rows a chunk).
import { roleOfKey, type Keys } from './auth.ts';
import { countingSql } from './reqMeta.ts';
import { API_SLOW_MS, errName, isLogId, levelOf, LOG_BATCH_MAX, LOG_V, type LogData, type LogLevel } from '../../app/src/lib/contract/log.ts';
import { cleanAnyData, isLogEvent, ALL_LOG_EVENTS, type AnyLogEvent } from '../../app/src/lib/contract/logRelay.ts';
import type { Who } from '../../app/src/lib/contract/api.ts';
import type { Bind, Sql } from './sql.ts';

export interface LogIO {
  sql: Sql;
  tx<R>(fn: () => R): R;
  keys: Keys;
  now(): number;
  /** The share of READS_DAY past which the optional reads are refused (reads(): the account's quota is shared by the
   *  test copy, which sets a lower one so it yields first; default SHED_PCT). */
  shedPct?: number;
  /** The share for this copy's own count, while Cloudflare's account figure isn't known (no CF_ANALYTICS_TOKEN, or not
   *  read yet); default shedPct. The test copy has no token yet: its own reads alone, kept low so the account's
   *  stays under the wall beside production's (75 % of the account + 20 % own = 95 % at worst). */
  ownShedPct?: number;
  /** The share of ROWS_DAY past which the log keeps only errors and the optional work is refused (writes(); the test
   *  copy, which sees only its own rows, sets a lower one; default WRITE_SHED_PCT). */
  writeShedPct?: number;
  /** Each of LOG_CAPS scaled to this share (the test copy's, its smokes' rows nobody reads: wrangler.toml
   *  LOG_CAPS_PCT); default 100. */
  capsPct?: number;
}

/** A relay event (src `r`): its name, level, payload, and whom it concerns. */
export interface RelayEvent {
  e: AnyLogEvent;
  l: LogLevel;
  d?: Record<string, unknown>;
  role?: Who | null;
  rid?: string | null;
  sid?: string | null;
}

export const LOG_KEEP_DAYS = 30;
export const DAY = 86_400_000;
/** The caps per UTC day: a bucket's events, then dropped (and `log.cap` once). */
export const LOG_CAPS = { client: 1_000, clientErrors: 200, relay: 4_000, relayErrors: 500, all: 8_000 } as const;
const PRUNE_CHUNK = 5_000, PRUNE_CHUNKS = 4;
/** The caps' counts are written at most this often (or when a bucket fills, or the day turns): the requests of these
 *  minutes share one write of them (10 s till 2026-12-12: a row or three a burst, ~1k rows a day). */
export const CAPS_SAVE_MS = 120_000;
/** A fast ok `req` (st ok, info, under API_SLOW_MS, no money read `k`, no refusal) is kept 1 in REQ_SAMPLE an action,
 *  its row weighed `sw` (the report scales by it); every other `req` kept. Its rows written and read are counted before,
 *  so the guards' figures are whole. (Each row ~4 rows written with its index and its prune: `req` was ~37 % of the log.) */
export const REQ_SAMPLE = 10;
/** The actions sampled: the phones' volume (~95 % of `req`); the rare ones (whoami: the smoke reads its own back by
 *  `rid`; the calendar's, the shares', the money's) kept whole. */
const REQ_SAMPLED = new Set(['ingest', 'event', 'events', 'snapshot']);
/** The Free plan's rows written and read a day, the account's (every Durable Object's). */
export const ROWS_DAY = 100_000;
const READS_DAY = 5_000_000;
/** Past this share of READS_DAY (the account's, every Durable Object's, as Cloudflare last said with this copy's own
 *  since; not known, this copy's own: reads()) the optional reads are refused (`budget`): the logs and their report,
 *  dumps, the places' upkeep, the health stats' scan. The phones' /api, ingest and the room never are. 2026-11-25: the
 *  account hit the Free plan's 5M at 04:00 JST and every Durable Object threw till 09:00 (agents' log scans 1.9M, the
 *  test copy's smokes 1.4M, the record 1.7M). Till 2026-12-10 each copy counted only its own (60 % here + the test's
 *  55 % = 5.75M, the bots in neither); now one account figure, the test copy yielding first (READS_SHED_PCT 60). */
export const SHED_PCT = 75;
/** Past this share of ROWS_DAY written (the account's when known: writes()) the log keeps only errors and the optional
 *  work is refused (`shed`). The account's 100k a day is shared by the test copy and the bots; DO writes fail past it. */
export const WRITE_SHED_PCT = 80;
/** The log's own reads a day past which its queries alone are refused (a 30-day report reads every row of the window;
 *  1M till 2026-12-10, when the account guard above became the backstop and a page stopped re-reading its window). */
export const LOG_READS_MAX = 2_000_000;
/** A query's rows at most. */
const QUERY_MAX = 1_000;
const WORD = /^[\w.-]{1,40}$/;

const SCHEMA = [
  // id: the receipt time's key (ms × 1000 + a counter); ct the phone's clock (ms, within a day of ours, else null)
  'CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY, ct INTEGER, lvl INTEGER NOT NULL, ev TEXT NOT NULL, src TEXT NOT NULL, role TEXT, sid TEXT, rid TEXT, q INTEGER, build TEXT, os TEXT, d TEXT NOT NULL)',
  // (an event's rows alone: `--event` lists and the backup's lookup read only theirs, not every row of the window)
  'CREATE INDEX IF NOT EXISTS log_ev ON log (ev, id)',
  'CREATE TABLE IF NOT EXISTS batches (b TEXT PRIMARY KEY, ts INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS caps (day TEXT NOT NULL, bucket TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, bucket)) WITHOUT ROWID',
  // (2026-11-24) `backup`: the newest cron.backup's id and status and the newest good one's id, kept as each is added
  // (stats read them by a scan back through the log before: thousands of rows a call, the whole month with no backup)
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID'
];
type BackupMeta = { good: number; st: string };
/** The day's rows written by object (RowsWritten), and since 2026-11-24 read (`rLog`, `rStore`), on its `all` cap
 *  row (2026-11-09: a column added to a log that had none). */
const RW_COLUMN = 'ALTER TABLE caps ADD COLUMN rw TEXT';
type RowsWritten = { log: number; store: number; rLog: number; rStore: number };
const NO_ROWS: RowsWritten = { log: 0, store: 0, rLog: 0, rStore: 0 };

/** A stored event as a query returns it. */
export interface LogRow {
  id: number;
  ts: number;
  ct: number | null;
  lvl: LogLevel;
  ev: string;
  src: 'c' | 'r';
  role: string | null;
  sid: string | null;
  rid: string | null;
  q: number | null;
  build: string | null;
  os: string | null;
  d: LogData;
}

export interface LogQuery {
  /** ms: from (default a day ago), to (default now). */
  since?: number;
  until?: number;
  /** Paging: rows after this id (ascending) or before it (`desc`). */
  after?: number;
  before?: number;
  desc?: boolean;
  /** The lowest level. */
  lvl?: number;
  /** An event name, or a prefix ending in `.` / `*` (`api.`, `js.*`). */
  ev?: string;
  role?: string;
  sid?: string;
  rid?: string;
  src?: string;
  build?: string;
  limit?: number;
}

type Bucket = string;

export class LogCore {
  private last = 0;
  private day = '';
  private caps = new Map<Bucket, number>();
  private rw: RowsWritten = { ...NO_ROWS };
  /** The account's rows written and read today as Cloudflare last said (logObject.ts), and this copy's own then. */
  private acct = { day: '', n: 0, own: 0 };
  private acctR = { day: '', n: 0, own: 0 };
  /** The buckets counted since their rows were last written, and when that was. */
  private dirty = new Set<Bucket>();
  /** Fast ok `req`s seen by action (REQ_SAMPLE), in memory: a new instance starts each at its first kept. */
  private reqSeen = new Map<string, number>();
  private savedAt = 0;
  private sql: Sql;
  /** The rows this log's statements wrote since the last look (reqMeta.ts countingSql). */
  private written: () => { rw: number; rr: number };

  constructor(private io: LogIO) {
    const counted = countingSql(io.sql);
    this.sql = counted.sql;
    this.written = counted.take;
    for (const s of SCHEMA) this.sql.exec(s);
    if (!this.sql.exec<{ name: string }>('SELECT name FROM pragma_table_info(?)', 'caps').toArray().some((c) => c.name === 'rw')) this.sql.exec(RW_COLUMN);
    this.last = Number(this.sql.exec<{ m: number | null }>('SELECT max(id) AS m FROM log').toArray()[0]?.m ?? 0);
    this.savedAt = io.now();
  }

  private nextId(): number {
    this.last = Math.max(this.io.now() * 1000, this.last + 1);
    return this.last;
  }

  /** Today's (UTC) counts, read once a day (or after the object started). */
  private today(): string {
    const day = new Date(this.io.now()).toISOString().slice(0, 10);
    if (day !== this.day) {
      // (the day before's counts first, under its day)
      this.saveCaps();
      this.day = day;
      const rows = this.sql.exec<{ bucket: string; n: number; rw: string | null }>('SELECT bucket, n, rw FROM caps WHERE day = ?', day).toArray();
      this.caps = new Map(rows.map((r) => [r.bucket, Number(r.n)]));
      let rw: Partial<RowsWritten> = {};
      try {
        rw = JSON.parse(rows.find((r) => r.bucket === 'all')?.rw ?? '{}') as Partial<RowsWritten>;
      } catch {
        /* as none */
      }
      this.rw = { log: Number(rw.log) || 0, store: Number(rw.store) || 0, rLog: Number(rw.rLog) || 0, rStore: Number(rw.rStore) || 0 };
    }
    return day;
  }

  /** When the day's caps reset (the next UTC midnight). */
  private nextDay(): number {
    return (Math.floor(this.io.now() / DAY) + 1) * DAY;
  }

  /** A cap of LOG_CAPS as this copy has it (capsPct). */
  private cap(k: keyof typeof LOG_CAPS): number {
    const pct = this.io.capsPct;
    return pct && pct > 0 && pct < 100 ? Math.max(1, Math.round((LOG_CAPS[k] * pct) / 100)) : LOG_CAPS[k];
  }

  private limitOf(b: Bucket): number {
    if (b === 'all') return this.cap('all');
    if (b.startsWith('c:')) return b.endsWith(':e') ? this.cap('clientErrors') : this.cap('client');
    return b.endsWith(':e') ? this.cap('relayErrors') : this.cap('relay');
  }

  /** Whether one more event fits in its bucket (and in all), counting it if so. */
  private take(b: Bucket): boolean {
    const n = this.caps.get(b) ?? 0, all = this.caps.get('all') ?? 0;
    if (n >= this.limitOf(b) || all >= this.cap('all')) return false;
    this.caps.set(b, n + 1);
    this.caps.set('all', all + 1);
    this.dirty.add(b).add('all');
    return true;
  }

  private full(b: Bucket): boolean {
    return (this.caps.get(b) ?? 0) >= this.limitOf(b) || (this.caps.get('all') ?? 0) >= this.cap('all');
  }

  /** The rows written today by `obj`: `n` more (kept on the `all` row). */
  private wrote(obj: 'log' | 'store', n: number): void {
    if (!(n > 0)) return;
    this.rw[obj] += Math.round(n);
    this.dirty.add('all');
  }

  /** The rows read today by `obj`: `n` more (on the `all` row with the next write: a read alone writes nothing). */
  private read(obj: 'rLog' | 'rStore', n: number): void {
    if (n > 0) this.rw[obj] += Math.round(n);
  }

  /** The log's own rows since the last look, counted. */
  private tally(): void {
    const t = this.written();
    this.wrote('log', t.rw);
    this.read('rLog', t.rr);
  }

  /** Today's rows read against READS_DAY: the account's (as Cloudflare last said, with this copy's own since) or, not
   *  known, this copy's own (the log's and the record's); `rshed` past the shed share (the optional reads refused),
   *  `shed` that or past the write guard's (writes(): the optional work refused), `logsShed` past the read share or
   *  LOG_READS_MAX of the log's own (its queries refused). No SQL: in memory. */
  reads(): { n: number; pct: number; shed: boolean; rshed: boolean; logsShed: boolean } {
    const day = this.today();
    this.tally();
    const own = this.rw.rLog + this.rw.rStore;
    const known = this.acctR.day === day;
    const n = Math.max(own, known ? this.acctR.n + own - this.acctR.own : 0), pct = Math.round((n / READS_DAY) * 1000) / 10;
    const share = this.io.shedPct ?? SHED_PCT;
    const rshed = (n / READS_DAY) * 100 >= (known ? share : (this.io.ownShedPct ?? share));
    return { n, pct, shed: rshed || this.writes().shed, rshed, logsShed: rshed || this.rw.rLog >= LOG_READS_MAX };
  }

  /** The account's rows written (and read) today (UTC `day`) as Cloudflare says (logObject.ts, a few minutes behind). */
  account(day: string, n: number, read?: number): void {
    if (day !== this.today()) return;
    this.tally();
    if (n >= 0) this.acct = { day, n, own: this.rw.log + this.rw.store };
    if (typeof read === 'number' && read >= 0) this.acctR = { day, n: read, own: this.rw.rLog + this.rw.rStore };
  }

  /** Today's rows written against ROWS_DAY: the account's (as Cloudflare last said, with this copy's own since) or, not
   *  known, this copy's own; `shed` past the write guard's share. No SQL. */
  writes(): { n: number; pct: number; shed: boolean } {
    const day = this.today();
    const own = this.rw.log + this.rw.store;
    const n = Math.max(own, this.acct.day === day ? this.acct.n + own - this.acct.own : 0);
    const pct = Math.round((n / ROWS_DAY) * 1000) / 10;
    return { n, pct, shed: pct >= (this.io.writeShedPct ?? WRITE_SHED_PCT) };
  }

  /** The record's rows outside a `req` (its cron work, alarm, admin ops, places and share reads: storeObject.ts
   *  meter), counted. */
  meter(m: { rw?: unknown; rr?: unknown }): void {
    this.today();
    this.wrote('store', Number(m.rw));
    this.read('rStore', Number(m.rr));
  }

  /** After a write: a bucket that just filled logs `log.cap` once and has the counts written now; else they're written
   *  once CAPS_SAVE_MS has passed since the last time (`pending` asks the object for a timer meanwhile). */
  private counted(day: string): void {
    this.tally();
    let now = false;
    for (const b of this.dirty) {
      if (!this.full(b) || this.caps.has(`capped:${b}`)) continue;
      this.caps.set(`capped:${b}`, 1);
      this.sql.exec('INSERT OR IGNORE INTO caps (day, bucket, n) VALUES (?, ?, 1)', day, `capped:${b}`);
      this.insert([this.nextId(), null, 2, 'log.cap', 'r', null, null, null, null, null, null, JSON.stringify({ bucket: b.replace(/[^\w.:-]/g, '') })]);
      now = true;
    }
    if (now || this.io.now() - this.savedAt >= CAPS_SAVE_MS) this.saveCaps();
  }

  /** The counts not written yet: when to write them (the object's timer: logObject.ts), or null when there are none. */
  pending(): number | null {
    return this.dirty.size ? this.savedAt + CAPS_SAVE_MS : null;
  }

  /** The counted buckets' rows written (one each; the `all` row with the day's rows written, the log's own up to now). */
  saveCaps(): void {
    this.savedAt = this.io.now();
    if (!this.dirty.size || !this.day) return this.dirty.clear();
    this.tally();
    // (these rows counted ahead, so the `all` row's count has them)
    this.dirty.add('all');
    this.rw.log += this.dirty.size;
    for (const b of this.dirty) {
      const rw = b === 'all' ? JSON.stringify(this.rw) : null;
      this.sql.exec('INSERT INTO caps (day, bucket, n, rw) VALUES (?, ?, ?, ?) ON CONFLICT (day, bucket) DO UPDATE SET n = excluded.n, rw = excluded.rw', this.day, b, this.caps.get(b) ?? 0, rw);
    }
    this.written();
    this.dirty.clear();
  }

  /** A `req`'s weight: REQ_SAMPLE for the kept one of a fast ok run, 0 for the others, 1 for any other (REQ_SAMPLE). */
  private reqSample(d: Record<string, unknown> | undefined, rid?: unknown): number {
    if (!d || !REQ_SAMPLED.has(String(d.action)) || d.st !== 'ok' || d.k !== undefined || d.rej !== undefined || d.why !== undefined || d.exc !== undefined || !(Number(d.ms) < API_SLOW_MS)) return 1;
    // (by its request id where it has one: the same 1 in REQ_SAMPLE whatever instance hears it, so a new one's first
    // isn't weighed ×10 again after every eviction or deploy; else, a Shortcut's, its action's counter)
    if (isLogId(rid)) {
      let h = 0;
      for (let i = 0; i < rid.length; i++) h = (Math.imul(h, 31) + rid.charCodeAt(i)) >>> 0;
      return h % REQ_SAMPLE === 0 ? REQ_SAMPLE : 0;
    }
    const a = String(d.action), n = this.reqSeen.get(a) ?? 0;
    this.reqSeen.set(a, n + 1);
    return n % REQ_SAMPLE === 0 ? REQ_SAMPLE : 0;
  }

  private insert(r: Bind[]): void {
    this.sql.exec('INSERT INTO log (id, ct, lvl, ev, src, role, sid, rid, q, build, os, d) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ...r);
  }

  /** The key's owner, or null (a malformed or unknown key). */
  roleOf(key: unknown): Who | null {
    return roleOfKey(key, this.io.keys);
  }

  /**
   * A phone's batch (`POST /log`, contract/log.ts LogBatch) → its reply: `{ok, kept, dropped}` (or `dup` for a batch
   * taken before; `closed`: when its role's bucket is full, the ms it opens again). Never throws.
   */
  ingestText(text: string): Record<string, unknown> {
    let body: Record<string, unknown>;
    try {
      const x: unknown = JSON.parse(text);
      if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, error: 'bad_request' };
      body = x as Record<string, unknown>;
    } catch {
      return { ok: false, error: 'bad_request' };
    }
    const role = this.roleOf(body.key);
    if (!role) return { ok: false, error: 'unauthorized' };
    if (body.v !== LOG_V || !isLogId(body.b) || !isLogId(body.s) || !Array.isArray(body.es) || body.es.length > LOG_BATCH_MAX) return { ok: false, error: 'bad_request' };
    const b = body.b, sid = body.s;
    const build = typeof body.build === 'string' && WORD.test(body.build) ? body.build : null;
    const os = typeof body.os === 'string' && WORD.test(body.os) ? body.os : null;
    const now = this.io.now();
    return this.io.tx(() => {
      if (this.sql.exec('SELECT 1 AS x FROM batches WHERE b = ?', b).toArray().length) return { ok: true, dup: true, kept: 0, dropped: 0 };
      const day = this.today();
      this.tally();
      const wshed = this.writes().shed;
      let kept = 0, dropped = 0;
      for (const x of body.es as unknown[]) {
        const ev = x && typeof x === 'object' ? (x as Record<string, unknown>) : null;
        if (!ev || !isLogEvent(ev.e) || ALL_LOG_EVENTS[ev.e].src !== 'c') { dropped++; continue; }
        const l = levelOf(ev.l);
        // (over the write guard: errors only, the rest as a capped day's)
        if (wshed && l !== 3) { dropped++; continue; }
        if (!this.take(`c:${role}:${l === 3 ? 'e' : 'i'}`)) { dropped++; continue; }
        const ct = typeof ev.t === 'number' && Math.abs(ev.t - now) <= DAY ? Math.round(ev.t) : null;
        const q = typeof ev.q === 'number' && Number.isInteger(ev.q) && ev.q >= 0 && ev.q < 1e9 ? ev.q : null;
        this.insert([this.nextId(), ct, l, ev.e, 'c', role, sid, isLogId(ev.r) ? ev.r : null, q, build, os, JSON.stringify(cleanAnyData(ev.e, ev.d))]);
        kept++;
      }
      this.sql.exec('INSERT INTO batches (b, ts) VALUES (?, ?)', b, now);
      this.counted(day);
      const closed = wshed || this.full(`c:${role}:i`) ? this.nextDay() : undefined;
      return { ok: true, kept, dropped, ...(closed ? { closed } : {}) };
    });
  }

  /** The relay's own events. `closed`: the relay's bucket is full until then (the Worker stops sending `req` till then). */
  add(evs: RelayEvent[]): { ok: true; kept: number; closed?: number } {
    return this.io.tx(() => {
      const day = this.today();
      this.tally();
      const wshed = this.writes().shed;
      let kept = 0;
      for (const ev of evs) {
        if (!isLogEvent(ev.e) || ALL_LOG_EVENTS[ev.e].src !== 'r') continue;
        const l = levelOf(ev.l);
        // (the record's rows for a request: before the cap, so a capped day still counts those it hears)
        if (ev.e === 'req' || ev.e === 'cron.backup') {
          this.wrote('store', Number(ev.d?.rw));
          this.read('rStore', Number(ev.d?.rr));
        }
        // (a clean close, 1000, is the phone's ws.close's twin: only the others kept, ~60 rows a day less)
        if (ev.e === 'room.close' && Number(ev.d?.code) === 1000) continue;
        const sw = ev.e === 'req' && l === 1 ? this.reqSample(ev.d, ev.rid) : 1;
        if (sw === 0 || (wshed && l !== 3) || !this.take(`r:${l === 3 ? 'e' : 'i'}`)) continue;
        const role = ev.role === 'A' || ev.role === 'B' || ev.role === 'G' ? ev.role : null;
        const id = this.nextId(), d = cleanAnyData(ev.e, ev.d);
        if (sw > 1) d.sw = sw;
        this.insert([id, null, l, ev.e, 'r', role, isLogId(ev.sid) ? ev.sid : null, isLogId(ev.rid) ? ev.rid : null, null, null, null, JSON.stringify(d)]);
        if (ev.e === 'cron.backup') this.setBackup({ good: d.ok === true ? id : (this.backup()?.good ?? 0), st: String(d.st ?? '') });
        kept++;
      }
      this.counted(day);
      const closed = wshed || this.full('r:i') ? this.nextDay() : undefined;
      return { ok: true as const, kept, ...(closed ? { closed } : {}) };
    });
  }

  /** One of today's `limit` uses of `bucket` (`stt:A`: a role's `/stt` calls, sttRoute.ts): counted and true, or false
   *  once spent. The `caps` table's day pattern; no event, so not in `all`. */
  spend(bucket: string, limit: number): boolean {
    return this.io.tx(() => {
      const day = this.today();
      const n = this.caps.get(bucket) ?? 0;
      if (n >= limit) return false;
      this.caps.set(bucket, n + 1);
      this.sql.exec('INSERT INTO caps (day, bucket, n) VALUES (?, ?, ?) ON CONFLICT (day, bucket) DO UPDATE SET n = excluded.n', day, bucket, n + 1);
      this.tally();
      return true;
    });
  }

  /** Events by the filters, oldest first (or newest first: `desc`), at most `limit` (≤ QUERY_MAX); `next`: the cursor. */
  query(q: LogQuery): { rows: LogRow[]; next: number | null } {
    const now = this.io.now();
    // (until: a burst of over 1,000 events in one ms runs its ids into the next ms)
    const since = typeof q.since === 'number' ? q.since : now - DAY, until = typeof q.until === 'number' ? q.until : now + DAY;
    // (one bound each way, the page's cursor folded in: SQLite seeks on one lower and one upper bound of the key and
    // only filters by the others, so `id >= since AND id > after` read every row from `since` on each page, a window's
    // pages ~n²/2 rows: a 30-day dump of 31k rows read ~528k, 2026-12-10)
    const lo = Math.max(since * 1000, typeof q.after === 'number' ? Math.floor(q.after) + 1 : 0);
    const hi = typeof q.before === 'number' ? Math.min(until * 1000, Math.ceil(q.before)) : until * 1000;
    const where: string[] = ['id >= ?', 'id < ?'];
    const b: Bind[] = [lo, hi];
    if (typeof q.lvl === 'number') where.push('lvl >= ?'), b.push(q.lvl);
    const byEv = typeof q.ev === 'string' && !!q.ev;
    if (byEv) {
      const ev = q.ev as string;
      // (a prefix as a range of log_ev: `api.` is [api., api/))
      if (/[.*]$/.test(ev)) {
        const p = ev.replace(/\*$/, '');
        where.push('ev >= ? AND ev < ?'), b.push(p, p.slice(0, -1) + String.fromCharCode(p.charCodeAt(p.length - 1) + 1));
      } else where.push('ev = ?'), b.push(ev);
    }
    for (const k of ['role', 'sid', 'rid', 'src', 'build'] as const) if (typeof q[k] === 'string' && q[k]) where.push(`${k} = ?`), b.push(q[k]!);
    const limit = Math.max(1, Math.min(QUERY_MAX, Math.floor(Number(q.limit) || 200)));
    const rows = this.sql.exec<Record<string, Bind>>(`SELECT * FROM log${byEv ? ' INDEXED BY log_ev' : ''} WHERE ${where.join(' AND ')} ORDER BY id ${q.desc ? 'DESC' : 'ASC'} LIMIT ?`, ...b, limit + 1).toArray();
    this.tally();
    const more = rows.length > limit;
    const out = rows.slice(0, limit).map((r): LogRow => ({
      id: Number(r.id), ts: Math.floor(Number(r.id) / 1000), ct: r.ct === null ? null : Number(r.ct), lvl: levelOf(Number(r.lvl)), ev: String(r.ev),
      src: r.src === 'r' ? 'r' : 'c', role: (r.role as string | null) ?? null, sid: (r.sid as string | null) ?? null, rid: (r.rid as string | null) ?? null,
      q: r.q === null ? null : Number(r.q), build: (r.build as string | null) ?? null, os: (r.os as string | null) ?? null, d: JSON.parse(String(r.d)) as LogData
    }));
    return { rows: out, next: more ? out[out.length - 1].id : null };
  }

  /** The newest backup's status and the newest good one's id (meta `backup`), read once from the log itself when the
   *  row isn't there yet (a log from before it: the scan stats did each call, done once). */
  private backupMeta: BackupMeta | null = null;
  private backup(): BackupMeta | null {
    if (this.backupMeta) return this.backupMeta;
    const raw = this.sql.exec<{ v: string }>("SELECT v FROM meta WHERE k = 'backup'").toArray()[0]?.v;
    if (raw) {
      try {
        return (this.backupMeta = JSON.parse(raw) as BackupMeta);
      } catch {
        /* as none: read again below */
      }
    }
    const good = Number(this.sql.exec<{ id: number }>("SELECT id FROM log INDEXED BY log_ev WHERE ev = 'cron.backup' AND d LIKE '%\"ok\":true%' ORDER BY id DESC LIMIT 1").toArray()[0]?.id ?? 0);
    const last = this.sql.exec<{ d: string }>("SELECT d FROM log INDEXED BY log_ev WHERE ev = 'cron.backup' ORDER BY id DESC LIMIT 1").toArray()[0];
    if (!last) return null;
    let st: unknown;
    try {
      st = (JSON.parse(last.d) as { st?: unknown } | null)?.st;
    } catch {
      /* a row that isn't JSON: no status */
    }
    this.setBackup({ good, st: String(st ?? '') });
    return this.backupMeta;
  }

  private setBackup(m: BackupMeta): void {
    this.backupMeta = m;
    this.sql.exec("INSERT INTO meta (k, v) VALUES ('backup', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", JSON.stringify(m));
  }

  /**
   * The log's health (the signed `/health/log`, the alert): the last hour's and 6 hours' errors and warnings, the
   * relay's `unavailable` answers, today's caps (and which filled), the phones' events in 24 h, the oldest event's age.
   */
  stats(): Record<string, number | boolean | string | string[]> {
    const now = this.io.now();
    this.today();
    this.tally();
    // (one pass over the day's rows: a count each window read them again, ~2.6k rows a call; 2026-11-24)
    const h1 = (now - 3_600_000) * 1000, h6 = (now - 6 * 3_600_000) * 1000;
    // (over the read budget: the day's scan skipped, its counts -1; `shed` the optional work refused, reads or writes)
    const r = this.reads(), shedNow = r.shed, w = this.writes();
    // (crit6h: the data-integrity events, each alone worth the alert (health.yml): a phone's write thrown away or parked
    // (queue.drop, queue.poison: their errors; a paid reward's drop is info), a stored row unreadable, a ledger drift,
    // a job's failure)
    const c = r.logsShed ? { e1h: -1, e6h: -1, w6h: -1, u6h: -1, p24: -1, crit6h: -1 } : this.sql.exec<Record<string, number | null>>(
      `SELECT sum(id >= ? AND lvl = 3) AS e1h, sum(id >= ? AND lvl = 3 AND d NOT LIKE '%"leaving":true%') AS e6h, sum(id >= ? AND lvl = 2) AS w6h,
        sum(id >= ? AND ev = 'req' AND d LIKE '%"st":"unavailable"%') AS u6h, sum(src = 'c') AS p24,
        sum(id >= ? AND ((ev IN ('queue.drop', 'queue.poison') AND lvl = 3) OR (ev IN ('store.corrupt', 'ledger.drift', 'do.error') AND lvl >= 2))) AS crit6h
        FROM log WHERE id >= ?`,
      h1, h6, h6, h6, h6, (now - DAY) * 1000
    ).toArray()[0] ?? {};
    const n = (k: string) => Number(c[k] ?? 0);
    const oldest = Number(this.sql.exec<{ m: number | null }>('SELECT min(id) AS m FROM log').toArray()[0]?.m ?? 0);
    // the record's last backup (archive.ts, `cron.backup`): hours since the last good one (-1: none in the log's 30
    // days) and how the last run ended (meta `backup`)
    const bk = this.backup(), good = bk && bk.good > (now - LOG_KEEP_DAYS * DAY) * 1000 ? bk.good : 0;
    const capped = [...this.caps.keys()].filter((k) => k.startsWith('capped:')).map((k) => k.slice(7));
    return {
      ok: true,
      e1h: n('e1h'),
      e6h: n('e6h'),
      w6h: n('w6h'),
      unavailable6h: n('u6h'),
      crit6h: n('crit6h'),
      phones24h: n('p24'),
      today: this.caps.get('all') ?? 0,
      budgetPct: Math.round(((this.caps.get('all') ?? 0) / this.cap('all')) * 100),
      // today's rows written (UTC), by object, and their share of the Free plan's ROWS_DAY (the alert warns past 50)
      rowsLog: this.rw.log,
      rowsStore: this.rw.store,
      // (the account's, every object's, once Cloudflare has said: the write guard's share, writes(); `wshed` past it)
      rowsPct: Math.round(w.pct),
      wshed: w.shed,
      // and read: this copy's own (the log's and the record's), and the share of READS_DAY the account's (every object's,
      // the test copy's and the agents' scans too: the 11-25 outage's kind; reads(), else this copy's own) as the alert's
      readLog: this.rw.rLog,
      readStore: this.rw.rStore,
      rowsRead: this.rw.rLog + this.rw.rStore,
      rowsReadPct: Math.round(r.pct),
      // (the optional reads refused now: reads(); the scan above skipped)
      shed: shedNow,
      capped,
      backupH: good ? Math.round((now - good / 1000) / 360_000) / 10 : -1,
      backupSt: bk ? bk.st : 'none',
      oldestDays: oldest ? Math.round(((now - oldest / 1000) / DAY) * 10) / 10 : 0
    };
  }

  /** Retention: events older than LOG_KEEP_DAYS (a chunk at a time), batch ids and caps older than two days. */
  prune(): { deleted: number; more: boolean } {
    const now = this.io.now();
    const cut = (now - LOG_KEEP_DAYS * DAY) * 1000;
    let deleted = 0, more = false;
    for (let i = 0; i < PRUNE_CHUNKS; i++) {
      const edge = this.sql.exec<{ id: number }>('SELECT id FROM log WHERE id < ? ORDER BY id LIMIT 1 OFFSET ?', cut, PRUNE_CHUNK - 1).toArray()[0]?.id;
      const n = Number(this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM log WHERE id <= ?', edge ?? cut - 1).toArray()[0]?.n ?? 0);
      this.sql.exec('DELETE FROM log WHERE id <= ?', edge ?? cut - 1);
      deleted += n;
      more = edge !== undefined && i === PRUNE_CHUNKS - 1;
      if (edge === undefined) break;
    }
    this.sql.exec('DELETE FROM batches WHERE ts < ?', now - 2 * DAY);
    this.sql.exec('DELETE FROM caps WHERE day < ?', new Date(now - 2 * DAY).toISOString().slice(0, 10));
    // (a delete is a row written: the cursors count them, into today's)
    this.today();
    this.dirty.add('all');
    this.saveCaps();
    return { deleted, more };
  }

  /** The signed `logpurge {before?, role?}`: events before a time (ms; default now) and of a role (default all). */
  purge(o: { before?: unknown; role?: unknown }): { ok: true; deleted: number } {
    const before = (typeof o.before === 'number' ? o.before : this.io.now() + 1) * 1000;
    const role = o.role === 'A' || o.role === 'B' || o.role === 'G' ? o.role : null;
    const cond = role ? 'id < ? AND role = ?' : 'id < ?';
    const args: Bind[] = role ? [before, role] : [before];
    const n = Number(this.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM log WHERE ${cond}`, ...args).toArray()[0]?.n ?? 0);
    this.sql.exec(`DELETE FROM log WHERE ${cond}`, ...args);
    // (the backup's meta read from the log again: its rows may be gone)
    this.sql.exec("DELETE FROM meta WHERE k = 'backup'");
    this.backupMeta = null;
    this.tally();
    return { ok: true, deleted: n };
  }
}

export { errName };

/** A `do.error`'s payload: where it was caught, the thrown thing's class and its message (the log scrubs it:
 *  contract/log.ts scrubMsg). */
export const errData = (where: string, e: unknown): { where: string; name: string; msg: string } => ({ where, name: errName(e), msg: e instanceof Error ? e.message : '' });
