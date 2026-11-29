// The shared money on the relay (docs/finance.md; the contract app/src/lib/contract/finance.ts): members only, never the
// guest's (contract/guest.ts membersOnly; the Worker's gate, storeRoute.ts finGate). The `fin_*` rows are ordinary
// `events` rows (a slot per id, the latest kept: store.ts keep); this file keeps what the record adds for them:
// - `fin_log`, append-only, a row per op kept (who, the slot's data before and after, `g` its batch), written in the
//   op's transaction, never pruned or changed (storeSchema.ts FIN_LOG_TOUCH), in the dump and the nightly backup
//   (storeDump.ts); none for an op that changes nothing;
// - the snapshot of the money's rows alone (`snapshot {kinds: 'fin'}`, the /money app), paged as the whole one is;
// - one-time pairing codes (`paircode` a member mints, `pairredeem` a new device redeems for that member's key), kept
//   only as a keyed hash, 5 minutes, once;
// - the nightly check (`fincheck`): every money slot exactly as its last fin_log `after`, and a digest of the log (SHA-256
//   over its rows in seq order) up to the last check's head as that check stored it; a drift is logged as an error
//   (counts only) and raised by /health/log's `finDrift` (health.yml's alert);
// - the history (`finlog`, a member's read of fin_log: the desktop page), paged by seq, its feed shed over the read budget;
// - the admin's import (`fin_import`, record.ts fin-import): rows marked `imp: 1`, idempotent by id.
// Counts only in the log (never an amount, a description or a category). Free of the Workers runtime (test/finance.test.ts).
import { finClean, finConfigOf, finEntryOf, finNet, finTemplateOf, type FinEntry } from '../../app/src/lib/contract/finance.ts';
import { FIN_TYPES, finSlot, isFinType, type FinType } from '../../app/src/lib/contract/finSlot.ts';
import type { EventRow, PersonId, Who } from '../../app/src/lib/contract/api.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { eventRow, LATE_MARGIN_MS, EVENT_COLS, type Cursor, type EventCols } from './storeRows.ts';
import { fail, type Rec, type Reply, type StoreBase } from './storeBase.ts';
import { canon, FIN_IMPORT_ID, FIN_IMPORT_MAX } from './finImport.ts';
import { FIN_LOG_WHO, FINLOG_PAGE_MAX, type FinLogRow, type FinLogWho } from '../../app/src/lib/contract/finance.ts';
import type { Bind, Sql } from './storeSchema.ts';

export const FIN_TABLES = [
  // (`who`: the sender, or `imp` for the admin's import; `before` null for a slot's first op)
  'CREATE TABLE IF NOT EXISTS fin_log (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, who TEXT NOT NULL, type TEXT NOT NULL, id TEXT NOT NULL, before TEXT, after TEXT NOT NULL)',
  // (one row's history, `finlog {id}`: a row of its own an op, on fin_log, never on `events`)
  'CREATE INDEX IF NOT EXISTS fin_log_id ON fin_log (id, seq)',
  // the pairing codes: a keyed hash of each (pairHash), whose it is, when it expires (ms); a few rows, never dumped
  'CREATE TABLE IF NOT EXISTS fin_pair (h TEXT PRIMARY KEY, who TEXT NOT NULL, exp INTEGER NOT NULL) WITHOUT ROWID'
];

/** fin_log's batch (storeSchema.ts migration 15): `g` the group's (a desk batch: its first event's id; an import's or a
 *  sync's run id; null for a single op), a column added once (no row rewritten), and its index, partial: only a
 *  batched row costs an index row (~one a desk change, one an imported row), and the rows there before (all null) none. */
export function addFinLogG(sql: Sql): void {
  if (!sql.exec<{ name: string }>('PRAGMA table_info(fin_log)').toArray().some((r) => r.name === 'g')) sql.exec('ALTER TABLE fin_log ADD COLUMN g TEXT');
  sql.exec('CREATE INDEX IF NOT EXISTS fin_log_g ON fin_log (g, seq) WHERE g IS NOT NULL');
}

/** A pairing code lives this long (ms), and a member holds this many live at most. */
export const PAIR_TTL_MS = 5 * 60_000;
const PAIR_LIVE_MAX = 3;
/** Code-shaped redeems a minute, everyone's together (a redeem has no key to count by; each address's are capped first
 *  in the Worker, storeRoute.ts PAIR_IP_PER_MINUTE): 40 bits of code past this rate is never guessed (≤ 150 tries in a
 *  code's 5 minutes). */
export const PAIR_TRIES_PER_MINUTE = 30;
/** A redeem's body at most (bytes; `{action, code}` is ~45): every one this small is counted by its address in the
 *  Worker, key or none (storeRoute.ts), so a larger one is refused here before the shared count above. */
export const PAIR_BODY_MAX = 512;
/** The code's letters (no 0 O 1 I: read aloud or typed from another screen), 32 so a byte's low five bits pick one evenly. */
const PAIR_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIR_LEN = 8;
/** `finlog` requests a minute per key (in memory: an eviction forgives a minute): the desk's drawer reads a page or two. */
export const FINLOG_PER_MINUTE = 30;
/** A filtered feed's look (`who` or `type`, no `id` or `g`: no index of their own) reads this many rows of fin_log at
 *  most, by seq; a reply short of its page with `next` read that far (the next request reads on). */
export const FINLOG_SCAN_MAX = 2_000;
/** The meta row of the last nightly check: `{at, n, drift, slots, digest}`. */
const CHECK_META = 'fin_check';
/** The meta row of fin_log's digest at the last check: `{seq, h}` (SHA-256 over its rows up to `seq`, rowText). */
const DIGEST_META = 'fin_digest';
/** The drifted slots an admin's check returns at most (never logged). */
const DRIFT_IDS_MAX = 50;
/** A run id (`fin_import {run}`): the tools' `imp-…` / `sync-…`. */
const isRunId = (v: unknown): v is string => typeof v === 'string' && /^[\w.:-]{1,64}$/.test(v);
/** A JSON text's canonical form (keys sorted), or the text marked when it isn't JSON. */
const canonText = (t: string): string => {
  try {
    return canon(JSON.parse(t));
  } catch {
    return `!${t}`;
  }
};
type LogCols = { seq: number; at: string; who: string; type: string; id: string; before: string | null; after: string; g: string | null };
const LOG_COLS = 'seq, at, who, type, id, before, after, g';
/** A fin_log row as the dump and `finlog` carry it: `[seq, at, who, type, id, before, after, g]`. */
const logRow = (r: LogCols): FinLogRow => [Number(r.seq), r.at, r.who as FinLogWho, r.type as FinType, r.id, r.before ?? null, r.after, r.g ?? null];
/** A fin_log row as the digest reads it. */
const rowText = (r: FinLogRow): string => `${JSON.stringify(r)}\n`;
/** The rows of the money's types (a fixed list, bound as parameters). */
const TYPES_IN = `type IN (${FIN_TYPES.map(() => '?').join(', ')})`;
const SEQ_MAX = 9e15;

/** A code as typed: upper case, its separators gone. */
const codeNorm = (v: string): string => v.toUpperCase().replace(/[^0-9A-Z]/g, '');


/** A full money fetch's page at least (rows): each reads every money row (FinCore rows), so a small page size (a bug, a
 *  loop) would read them all again a page (review 11-29: a page of 1 over ~3,000 rows, the day's reads in minutes). */
const FIN_FULL_PAGE_MIN = 1000;

export class FinCore {
  /** The redeems of the current minute (in memory: an eviction only forgives a minute). */
  private tries = { minute: 0, n: 0 };
  /** The `finlog` requests of the current minute, per key. */
  private logRate = { minute: 0, A: 0, B: 0 };
  /** Set by the object before a `finlog` (storeObject.ts apiMeta: log.ts reads().rshed): the feed is refused `budget`. */
  readsShed = false;
  /** A full fetch's page at least this many rows (FIN_FULL_PAGE_MIN; rows). */
  fullPageMin = FIN_FULL_PAGE_MIN;

  constructor(private readonly b: StoreBase) {}

  // ---------------------------------------------------------------- the log

  /** An op kept (store.ts keep, the import): its row of fin_log, in the op's transaction; none when it changes nothing
   *  (`after` the data `before` was, whatever its keys' order). `g`: its batch (FIN_LOG_G). */
  note(at: string, who: Who | 'imp', type: FinType, id: string, before: string | null, after: string, g: string | null = null): void {
    if (before !== null && (before === after || canonText(before) === canonText(after))) return;
    this.b.io.sql.exec('INSERT INTO fin_log (at, who, type, id, before, after, g) VALUES (?, ?, ?, ?, ?, ?, ?)', at, who, type, id, before, after, g);
  }

  /** Every row of fin_log, oldest first (the dump). */
  dumpRows(): FinLogRow[] {
    return this.b.io.sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log ORDER BY seq`).toArray().map(logRow);
  }

  /** The digest's head at the last check: its `seq` and its hash's first 8 hex (the dump's metadata: an outside
   *  anchor), or null before the first. */
  head(): { seq: number; h: string } | null {
    const d = this.digest();
    return d ? { seq: d.seq, h: d.h.slice(0, 8) } : null;
  }

  private digest(): { seq: number; h: string } | null {
    try {
      const d = JSON.parse(this.b.meta(DIGEST_META) ?? 'null') as { seq?: unknown; h?: unknown } | null;
      return d && typeof d.seq === 'number' && typeof d.h === 'string' ? { seq: d.seq, h: d.h } : null;
    } catch {
      return null;
    }
  }

  /**
   * `finlog {id?, type?, who?, g?, after?, desc?, limit?}` (a member's: the desktop's history): fin_log's rows `[seq,
   * at, who, type, id, before, after, g]` by `seq` (`desc`: newest first) past the cursor `after` (a reply's `next`),
   * `limit` (≤ FINLOG_PAGE_MAX, the default) a page. `id`: one row's history (by fin_log_id), always served; else the
   * feed, refused `budget` over the day's read budget (readsShed). `g` one batch's rows (by fin_log_g); `who` and
   * `type` alone look through FINLOG_SCAN_MAX rows by seq at most, so a page may come short (even empty) with `next`.
   * FINLOG_PER_MINUTE a key. Reads a page and one row; a filtered look, its window's rows at most.
   */
  history(me: PersonId, body: Rec): Reply {
    const { id, type, who, g, after, desc, limit = FINLOG_PAGE_MAX } = body;
    const str = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length > 0 && v.length <= max);
    if (!str(id, 64) || !str(g, 128) || (type !== undefined && !isFinType(type)) || (who !== undefined && !(FIN_LOG_WHO as readonly unknown[]).includes(who))
      || (after !== undefined && !(Number.isInteger(after) && (after as number) >= 0)) || (desc !== undefined && typeof desc !== 'boolean')
      || !(Number.isInteger(limit) && (limit as number) >= 1 && (limit as number) <= FINLOG_PAGE_MAX)) return fail('bad_request');
    const minute = Math.floor(this.b.io.now() / 60_000);
    if (this.logRate.minute !== minute) this.logRate = { minute, A: 0, B: 0 };
    if (++this.logRate[me] > FINLOG_PER_MINUTE) return fail('busy');
    if (id === undefined && this.readsShed) return fail('budget');
    const sql = this.b.io.sql, n = limit as number, dir = desc ? 'DESC' : 'ASC';
    const cur = (after as number | undefined) ?? (desc ? SEQ_MAX : 0);
    const where: string[] = [`seq ${desc ? '<' : '>'} ?`], binds: Bind[] = [cur];
    for (const [col, v] of [['id', id], ['g', g], ['type', type], ['who', who]] as const) if (v !== undefined) where.push(`${col} = ?`), binds.push(v as string);
    const page = (got: LogCols[], read?: number): Reply => {
      const rows = got.slice(0, n).map(logRow);
      const next = got.length > n ? rows[rows.length - 1][0] : read;
      return { ok: true, rows, ...(next !== undefined ? { next } : {}) };
    };
    if (id !== undefined || g !== undefined || (type === undefined && who === undefined)) {
      const by = id !== undefined ? ' INDEXED BY fin_log_id' : g !== undefined ? ' INDEXED BY fin_log_g' : '';
      return page(sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log${by} WHERE ${where.join(' AND ')} ORDER BY seq ${dir} LIMIT ?`, ...binds, n + 1).toArray());
    }
    // `who` / `type` alone (no index of theirs: an index row each fin_log row written, docs/finance.md "Budgets"): a
    // window of FINLOG_SCAN_MAX seqs past the cursor on the key (append-only, so as many rows), read till the page fills
    const top = Number(sql.exec<{ m: number | null }>('SELECT max(seq) AS m FROM fin_log').toArray()[0]?.m ?? 0);
    const from = desc ? Math.min(cur, top + 1) : cur, to = desc ? from - FINLOG_SCAN_MAX : from + FINLOG_SCAN_MAX;
    const got = sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log WHERE ${where.join(' AND ')} AND seq ${desc ? '>=' : '<='} ? ORDER BY seq ${dir} LIMIT ?`, ...binds, to, n + 1).toArray();
    return page(got, (desc ? to > 1 : to < top) ? to : undefined);
  }

  /** A dump's fin_log rows (the admin's `load`; `g` the 8th, absent from a dump before it), by their `seq`: what the
   *  log has is kept, so a load again adds nothing; a row whose `seq` the log holds with other content is a clash,
   *  skipped (never written over: append-only) and counted. */
  load(rows: readonly unknown[]): { fin_log: number; skipped: number; clash: number } {
    let n = 0, skipped = 0, clash = 0;
    for (const r of rows) {
      const [seq, at, who, type, id, before, after, g] = Array.isArray(r) ? r : [];
      if (!Number.isInteger(seq) || typeof at !== 'string' || typeof who !== 'string' || !isFinType(type) || typeof id !== 'string' || (before !== null && typeof before !== 'string') || typeof after !== 'string'
        || (g !== undefined && g !== null && typeof g !== 'string')) {
        skipped++;
        continue;
      }
      const got = this.b.io.sql.exec<{ seq: number }>('INSERT OR IGNORE INTO fin_log (seq, at, who, type, id, before, after, g) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING seq', seq as number, at, who, type, id, before as string | null, after, (g as string | null | undefined) ?? null).toArray();
      if (got.length) {
        n++;
        continue;
      }
      // (held already: the same row, or a clash; a dump from before `g` compared without it)
      const had = this.b.io.sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log WHERE seq = ?`, seq as number).toArray()[0];
      const theirs: unknown[] = [seq, at, who, type, id, before, after, g ?? null];
      if (!had || logRow(had).some((v, i) => (i < 7 || g !== undefined) && v !== theirs[i])) clash++, skipped++;
    }
    return { fin_log: n, skipped, clash };
  }

  // ---------------------------------------------------------------- the snapshot of the money alone

  /**
   * The money's rows after `since` ('' = all), a page at a time as storeRows.ts rowsPage pages the whole (`after` the
   * last page's `next`, `limit` null: all at once), the late rows on the first page of a poll. A full fetch reads them
   * by `events_type_person` (the money's rows only, sorted: each page reads them all, so its pages are fullPageMin rows
   * at least, and counted as requests, not as pages: store.ts underRateLimit), a poll by `events_at` (the rows since): no
   * index of its own.
   */
  rows(since: string, after: Cursor | null, limit0: number | null): { events: EventRow[]; next: string | null } {
    const sql = this.b.io.sql;
    // (a full fetch's page reads every money row, whatever its size: fullPageMin at least, so the pages stay few)
    const limit = limit0 !== null && !since ? Math.max(limit0, this.fullPageMin) : limit0;
    const c = after ?? { at: since, t: 'e' as const, seq: SEQ_MAX };
    const by = since ? 'events_at' : 'events_type_person';
    const got = sql.exec<EventCols & { seq: number }>(
      `SELECT seq, ${EVENT_COLS} FROM events INDEXED BY ${by} WHERE ${TYPES_IN} AND at >= ? AND (at > ? OR seq > ?) ORDER BY at, seq LIMIT ?`,
      ...FIN_TYPES, c.at, c.at, c.seq, limit === null ? -1 : limit + 1
    ).toArray();
    const more = limit !== null && got.length > limit;
    const page = more ? got.slice(0, limit) : got;
    const last = page[page.length - 1];
    if (!after && since) {
      const late = sql.exec<EventCols & { seq: number }>(`SELECT seq, ${EVENT_COLS} FROM events WHERE late > ? AND at <= ? AND ${TYPES_IN}`, Date.parse(since) - LATE_MARGIN_MS, since, ...FIN_TYPES).toArray();
      if (late.length) page.push(...late), page.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.seq - y.seq));
    }
    return { events: page.map(eventRow), next: more && last ? `${last.at}|e|${last.seq}` : null };
  }

  // ---------------------------------------------------------------- pairing

  /** A code's hash as kept: keyed with the members' keys, so a copy of the table (never dumped) can't be searched. */
  private pairHash(code: string): string {
    const k = this.b.io.keys;
    return sha256Hex(`pair|${k.KEY_A}|${k.KEY_B}|${codeNorm(code)}`);
  }

  /** `paircode` (a member: never the guest, store.ts route): a new code for `who`, PAIR_TTL_MS, once; the expired let go. */
  mint(who: PersonId): Reply {
    const now = this.b.io.now();
    const r = this.b.io.tx((): Reply => {
      this.b.io.sql.exec('DELETE FROM fin_pair WHERE exp <= ?', now);
      const live = Number(this.b.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM fin_pair WHERE who = ?', who).toArray()[0]?.n ?? 0);
      if (live >= PAIR_LIVE_MAX) return fail('busy', 'too many codes');
      const bytes = crypto.getRandomValues(new Uint8Array(PAIR_LEN));
      const raw = Array.from(bytes, (x) => PAIR_ABC[x & 31]).join('');
      const exp = now + PAIR_TTL_MS;
      this.b.io.sql.exec('INSERT OR REPLACE INTO fin_pair (h, who, exp) VALUES (?, ?, ?)', this.pairHash(raw), who, exp);
      return { ok: true, code: `${raw.slice(0, 4)}-${raw.slice(4)}`, exp };
    });
    this.b.io.log?.('fin.pair', { op: 'mint', ok: r.ok, ...(r.ok ? {} : { why: 'many' }) });
    return r;
  }

  /** `pairredeem {code}` (no key: a new device's): the code's member and key, the code gone. A code-shaped try counts
   *  towards PAIR_TRIES_PER_MINUTE in all (each address's few are shed before, in the Worker: storeRoute.ts
   *  pairLimiter); the minute's first refusal past it is logged, the rest not. A body with a key (redeeming needs none)
   *  or past PAIR_BODY_MAX `bytes` is refused uncounted: no key-holder spends the members' shared count. */
  redeem(body: Rec, bytes: number): Reply {
    if (body.key !== undefined || bytes > PAIR_BODY_MAX) return fail('bad_request');
    if (typeof body.code !== 'string' || body.code.length > 32 || codeNorm(body.code).length !== PAIR_LEN) return fail('bad_request');
    const minute = Math.floor(this.b.io.now() / 60_000);
    if (this.tries.minute !== minute) this.tries = { minute, n: 0 };
    if (++this.tries.n > PAIR_TRIES_PER_MINUTE) {
      if (this.tries.n === PAIR_TRIES_PER_MINUTE + 1) this.b.io.log?.('fin.pair', { op: 'redeem', ok: false, why: 'busy' });
      return fail('busy');
    }
    const h = this.pairHash(body.code), now = this.b.io.now();
    const who = this.b.io.tx(() => this.b.io.sql.exec<{ who: string; exp: number }>('DELETE FROM fin_pair WHERE h = ? RETURNING who, exp', h).toArray()
      .find((r) => Number(r.exp) > now)?.who);
    const key = who === 'A' ? this.b.io.keys.KEY_A : who === 'B' ? this.b.io.keys.KEY_B : undefined;
    this.b.io.log?.('fin.pair', { op: 'redeem', ok: !!key, ...(key ? {} : { why: 'code' }) });
    return key ? { ok: true, me: who as PersonId, key } : fail('forbidden', 'code');
  }

  // ---------------------------------------------------------------- the nightly check

  /**
   * Every money slot (fin_e, fin_t, fin_c) exactly as its last fin_log `after` (the same data, whatever its keys'
   * order), no slot without a log row nor a log row without its slot; and fin_log's digest (SHA-256 over its rows,
   * rowText, in seq order) up to the head the last check stored, so a past row deleted, changed or rolled back drifts;
   * then the new head stored. With them, the live entries' count and the all-time balance (contract/finance.ts finNet,
   * from A's side) both ways, for the operator. Two reads of the money's rows (the slots by events_type_person, the log
   * whole), once a night. Its outcome in meta (finDrift: /health/log) and the log (`fin.check`, counts and the head's
   * first 8 hex; an error on a drift); the drifted slots' names (≤ DRIFT_IDS_MAX) only in the reply (the admin's).
   */
  check(): { n: number; logN: number; net: number; logNet: number; drift: boolean; bad: number; slots: number; ids: string[]; digest: boolean; head: { seq: number; h: string } } {
    const t0 = this.b.io.now();
    let bad = 0;
    const entry = (json: string | null): FinEntry | null => {
      if (json === null) return null;
      const x = this.b.rowRec(json, 'fin');
      const e = x ? finEntryOf(x, { imp: true }) : null;
      if (!e) bad++;
      return e;
    };
    const held = new Map<string, string>();
    for (const r of this.b.io.sql.exec<{ slot: string | null; data: string }>(`SELECT slot, data FROM events WHERE ${TYPES_IN}`, ...FIN_TYPES).toArray()) held.set(r.slot ?? '', r.data);
    // the log once: its digest as it goes (the last head's hash where its rows end) and each slot's last `after`
    const prev = this.digest(), hash = new Sha256(), last = new Map<string, string>();
    let atPrev: string | null = null, seq = 0;
    for (const r of this.b.io.sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log ORDER BY seq`).toArray()) {
      const row = logRow(r);
      if (prev && atPrev === null && row[0] > prev.seq) atPrev = hash.hex();
      hash.update(rowText(row));
      last.set(`${row[3]}|${row[4]}`, row[6]);
      seq = row[0];
    }
    if (prev && atPrev === null) atPrev = hash.hex();
    const digest = !prev || atPrev === prev.h;
    const drifted: string[] = [];
    for (const [slot, data] of held) {
      const after = last.get(slot);
      if (after === undefined || (after !== data && canonText(after) !== canonText(data))) drifted.push(slot);
    }
    for (const slot of last.keys()) if (!held.has(slot)) drifted.push(slot);
    const slots: FinEntry[] = [], logged: FinEntry[] = [];
    for (const [slot, data] of held) if (slot.startsWith('fin_e|')) { const e = entry(data); if (e) slots.push(e); }
    for (const [slot, after] of last) if (slot.startsWith('fin_e|')) { const e = entry(after); if (e) logged.push(e); }
    const live = (l: FinEntry[]) => l.filter((e) => e.del === undefined).length;
    const out = { n: live(slots), logN: live(logged), net: finNet(slots), logNet: finNet(logged), bad };
    const drift = drifted.length > 0 || !digest || out.n !== out.logN || out.net !== out.logNet;
    const head = { seq, h: hash.hex() };
    this.b.setMeta(DIGEST_META, JSON.stringify(head));
    this.b.setMeta(CHECK_META, JSON.stringify({ at: this.b.io.now(), n: out.n, drift, slots: drifted.length, digest }));
    this.b.io.log?.('fin.check', { n: out.n, drift, logN: out.logN, slots: drifted.length, digest, head: head.h.slice(0, 8), ms: this.b.io.now() - t0 });
    return { ...out, drift, slots: drifted.length, ids: drifted.slice(0, DRIFT_IDS_MAX), digest, head: { seq, h: head.h.slice(0, 8) } };
  }

  /** The last nightly check's drift (/health/log's `finDrift`): 0 none, else the drifted slots (at least 1: a digest's
   *  or a count's alone). */
  lastDrift(): number {
    try {
      const c = JSON.parse(this.b.meta(CHECK_META) ?? '{}') as { drift?: boolean; slots?: number };
      return c.drift ? Math.max(1, Number(c.slots) || 0) : 0;
    } catch {
      return 0;
    }
  }

  // ---------------------------------------------------------------- the import

  /**
   * The admin's `fin_import {rows: [{type, data}], dry?}` (record.ts fin-import; docs/finance.md "Import"): each row a
   * contract payload of a `fin_*` type, cleaned and checked as a phone's op is (an entry marked `imp: 1`, which no phone
   * may send), kept under event id `fin-imp-<type>-<id>` with its fin_log row (`who` imp). Idempotent: a row whose slot
   * holds a row already (the import's, or a phone's since), or whose id holds a row of its type, is a duplicate, never
   * written over (no phone may send a `fin-imp-` id: store.ts keep). One
   * transaction; `dry`: counted, nothing written. Counts only (the per-person balance is the tool's, from the file).
   * `run`: the run's id, every chunk's (the tools'), each fin_log row's `g`; absent, `imp-<the first row's at>` (`sync-…`).
   */
  importRows(o: Rec): Reply {
    const rows = o.rows, dry = o.dry === true;
    if (!Array.isArray(rows) || rows.length > FIN_IMPORT_MAX || (o.run !== undefined && !isRunId(o.run))) return fail('bad_request');
    let run = o.run as string | undefined;
    if (o.sync !== undefined) return o.sync === true ? this.syncRows(rows, dry, run) : fail('bad_request');
    const t0 = this.b.io.now();
    let last = '';
    const out = this.b.io.tx(() => {
      const c = { added: 0, dup: 0, bad: 0 };
      const seen = new Set<string>();
      for (const r of rows as unknown[]) {
        const type = isRec(r) ? r.type : undefined;
        if (!isRec(r) || !isFinType(type) || !isRec(r.data)) {
          c.bad++;
          continue;
        }
        const d: Rec = { ...finClean(type, r.data), ...(type === 'fin_e' ? { imp: 1 } : {}) };
        const ok = type === 'fin_e' ? finEntryOf(d, { imp: true }) : type === 'fin_t' ? finTemplateOf(d) : finConfigOf(d);
        const slot = ok ? finSlot(type, d) : null;
        if (!ok || !slot) {
          c.bad++;
          continue;
        }
        const id = `${FIN_IMPORT_ID}${slot}`;
        if (seen.has(slot) || this.b.slotRow(slot)) {
          c.dup++;
          continue;
        }
        // the import's id kept already: a duplicate only when it holds this type's money row; else another row took it
        // (an id from before phones were refused `fin-imp-` ids, store.ts keep), so this row is kept under an id of its own
        const held = this.b.known(id) ? this.b.io.sql.exec<{ type: string }>('SELECT type FROM events WHERE id = ?', id).toArray()[0]?.type ?? null : undefined;
        if (held === type) {
          c.dup++;
          continue;
        }
        seen.add(slot);
        c.added++;
        if (dry) continue;
        const json = JSON.stringify(d), at = (last = this.b.nextAt());
        this.b.put(held === undefined ? id : `${id}|${at}`, at, type === 'fin_c' ? 'A' : (d.payer as PersonId), type, json, slot, null);
        this.note(at, 'imp', type, String(d.id), null, json, (run ??= `imp-${at}`));
      }
      return c;
    });
    this.b.io.log?.('fin.import', { dry, ...out, ms: this.b.io.now() - t0 });
    // (the members' phones fetch them; never the guest, who sees none: room.ts guestNotice)
    if (last) this.b.io.notify({ what: 'event', who: 'A', at: last, rev: this.b.rev() }, false);
    return { ok: true, dry, ...out };
  }

  /**
   * The Sheet's sync (`fin_import {sync: true, rows: [{type, data, base}], dry?}`, scripts/fin-sync.ts; docs/finance.md
   * "Sync from the Sheet"): each row the slot's new data, written over what the slot holds (the Sheet wins while it's
   * the system of record) only when the slot still holds what the tool planned from: `base` the event id it saw there
   * (null: the slot empty), else `stale` (someone wrote since: the tool's next run sees it). A row the slot already
   * holds is a duplicate (a re-run writes nothing). Kept under `fin-imp-<slot>` (or `…|<at>` when the import's id is
   * taken), so the slot's last writer reads as the import; its fin_log row `who` imp, `before` the slot's data. Entries
   * marked `imp: 1`; a soft delete is a `del` in the data, never a removal. One transaction; `dry`: counted only.
   */
  private syncRows(rows: unknown[], dry: boolean, run?: string): Reply {
    const t0 = this.b.io.now();
    let last = '';
    const out = this.b.io.tx(() => {
      const c = { added: 0, changed: 0, dup: 0, stale: 0, bad: 0 };
      const seen = new Set<string>();
      for (const r of rows) {
        const type = isRec(r) ? r.type : undefined;
        const base = isRec(r) ? r.base : undefined;
        if (!isRec(r) || !isFinType(type) || !isRec(r.data) || !(base === null || (typeof base === 'string' && base.length > 0))) {
          c.bad++;
          continue;
        }
        const d: Rec = { ...finClean(type, r.data), ...(type === 'fin_e' ? { imp: 1 } : {}) };
        const ok = type === 'fin_e' ? finEntryOf(d, { imp: true }) : type === 'fin_t' ? finTemplateOf(d) : finConfigOf(d);
        const slot = ok ? finSlot(type, d) : null;
        if (!ok || !slot || seen.has(slot)) {
          c.bad++;
          continue;
        }
        seen.add(slot);
        const cur = this.b.io.sql.exec<{ id: string; data: string }>('SELECT id, data FROM events WHERE slot = ?', slot).toArray()[0] ?? null;
        const json = JSON.stringify(d);
        if (cur && canon(this.b.rowRec(cur.data, 'fin')) === canon(d)) {
          c.dup++;
          continue;
        }
        if ((cur?.id ?? null) !== base) {
          c.stale++;
          continue;
        }
        c[cur ? 'changed' : 'added']++;
        if (dry) continue;
        const at = (last = this.b.nextAt()), id = `${FIN_IMPORT_ID}${slot}`;
        this.b.put(this.b.known(id) ? `${id}|${at}` : id, at, type === 'fin_c' ? 'A' : (d.payer as PersonId), type, json, slot, null);
        this.note(at, 'imp', type, String(d.id), cur?.data ?? null, json, (run ??= `sync-${at}`));
      }
      return c;
    });
    this.b.io.log?.('fin.import', { dry, sync: true, ...out, ms: this.b.io.now() - t0 });
    if (last) this.b.io.notify({ what: 'event', who: 'A', at: last, rev: this.b.rev() }, false);
    return { ok: true, dry, sync: true, ...out };
  }
}

// ---------------------------------------------------------------- SHA-256 (the record's calls are synchronous)

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
const ror = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const utf8 = new TextEncoder();

/** SHA-256 fed a piece at a time (the nightly digest of fin_log: never the whole log as one string); `hex()` the digest
 *  of what it has had so far, and it goes on taking more. */
export class Sha256 {
  private readonly h = new Uint32Array(H0);
  private readonly w = new Uint32Array(64);
  private readonly buf = new Uint8Array(64);
  private n = 0;
  private len = 0;

  /** A string's UTF-8. */
  update(s: string): this {
    return this.bytes(utf8.encode(s));
  }

  private bytes(m: Uint8Array): this {
    let i = 0;
    this.len += m.length;
    if (this.n) {
      i = Math.min(64 - this.n, m.length);
      this.buf.set(m.subarray(0, i), this.n);
      this.n += i;
      if (this.n < 64) return this;
      this.block(this.buf, 0);
      this.n = 0;
    }
    for (; i + 64 <= m.length; i += 64) this.block(m, i);
    if (i < m.length) {
      this.buf.set(m.subarray(i), 0);
      this.n = m.length - i;
    }
    return this;
  }

  private block(m: Uint8Array, o: number): void {
    const { w, h } = this;
    for (let i = 0; i < 16; i++, o += 4) w[i] = (m[o] << 24) | (m[o + 1] << 16) | (m[o + 2] << 8) | m[o + 3];
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) + w[i - 7] + (ror(y, 17) ^ ror(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }

  /** The digest so far, as hex (this one unchanged: a copy is padded). */
  hex(): string {
    const c = new Sha256();
    c.h.set(this.h);
    c.buf.set(this.buf);
    c.n = this.n;
    const bits = this.len * 8;
    const tail = new Uint8Array((this.n < 56 ? 56 : 120) - this.n + 8);
    tail[0] = 0x80;
    const dv = new DataView(tail.buffer);
    dv.setUint32(tail.length - 8, Math.floor(bits / 0x100000000));
    dv.setUint32(tail.length - 4, bits >>> 0);
    c.bytes(tail);
    return Array.from(c.h, (x) => x.toString(16).padStart(8, '0')).join('');
  }
}

/** SHA-256 of a string's UTF-8, as hex (WebCrypto's digest is async; the record answers synchronously). */
export const sha256Hex = (s: string): string => new Sha256().update(s).hex();
