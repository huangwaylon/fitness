// The shared money on the relay (docs/finance.md "The record"; contract app/src/lib/contract/finance.ts): members only.
// The `fin_*` rows are ordinary `events` rows; this file adds fin_log (append-only, an op's before/after), the money
// snapshot, pairing codes, the nightly check, finlog reads and the admin's import. Counts only in the log.
// Free of the Workers runtime (test/finance.test.ts).
import { FIN_LOG_WHO, FINLOG_PAGE_MAX, finEntryOf, finImportOf, finNet, type FinEntry, type FinLogRow, type FinLogWho } from '../../app/src/lib/contract/finance.ts';
import { FIN_TYPES, isFinType, isOwnerType, ownerOfId, type FinType } from '../../app/src/lib/contract/finSlot.ts';
import { finBankOf, linkAgrees, type FinBank } from '../../app/src/lib/contract/finBank.ts';
import { parseBankKey } from '../../app/src/lib/contract/bankKey.ts';
import { ISO_AT, type EventRow, type PersonId, type Who } from '../../app/src/lib/contract/api.ts';
import { eventRow, lateRows, EVENT_COLS, type Cursor, type EventCols } from './storeRows.ts';
import { fail, type Rec, type Reply, type StoreBase } from './storeBase.ts';
import { FIN_IMPORT_ID, FIN_IMPORT_MAX, finLogRowText, Sha256, sha256Hex } from './finImport.ts';
import type { Bind, Sql } from './storeSchema.ts';

export const FIN_TABLES = [
  // (`who`: the sender, or `imp` for the admin's import; `before` null for a slot's first op)
  'CREATE TABLE IF NOT EXISTS fin_log (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, who TEXT NOT NULL, type TEXT NOT NULL, id TEXT NOT NULL, before TEXT, after TEXT NOT NULL)',
  // (one row's history, `finlog {id}`: a row of its own an op, on fin_log, never on `events`)
  'CREATE INDEX IF NOT EXISTS fin_log_id ON fin_log (id, seq)',
  // the pairing codes: a keyed hash of each (pairHash), whose it is, when it expires (ms); a few rows, never dumped
  'CREATE TABLE IF NOT EXISTS fin_pair (h TEXT PRIMARY KEY, who TEXT NOT NULL, exp INTEGER NOT NULL) WITHOUT ROWID'
];

/** The bank lines by the entry each links (`x`; storeSchema.ts migration 17): partial, a fin_b row's alone (a few
 *  thousand), so the write rules find an entry's links (FinCore.linksTo) without reading every line. A query uses it
 *  only with the same expression and `type = 'fin_b'` written out. */
export const FIN_X_INDEX = "CREATE INDEX IF NOT EXISTS events_fin_x ON events (json_extract(data, '$.x')) WHERE type = 'fin_b'";

/** fin_log's batch (storeSchema.ts migration 15): `g` the group's (a desk batch: its first event's id; an import's run
 *  id; null for a single op), a column added once (no row rewritten), and its index, partial: only a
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
/** `fin_reset`'s confirm token: the body must carry it (it deletes the money). */
export const FIN_RESET_CONFIRM = 'reset-the-money-pre-go-live';
/** Whether the money is before its go-live (the record rebuilt from its sources: docs/finance.md "The nightly check"):
 *  `fin_reset` is refused once this is false. Set false at the cutover, with the sources tool's --wipe gone. */
const FIN_PRE_LIVE = true;
/** The drifted slots an admin's check returns at most (never logged). */
const DRIFT_IDS_MAX = 50;
/** A run of groups (`finlog {run}`): `run-` and a stamp (the desk's import), or `run-rebuild-` and one (scripts/fin-rebuild.ts), its groups `<run>-<i>-0`. */
const isRunPrefix = (v: unknown): v is string => typeof v === 'string' && /^run-(rebuild-)?\w{1,40}$/.test(v);
/** A run id (`fin_import {run}`): the tools' `imp-…`. */
const isRunId = (v: unknown): v is string => typeof v === 'string' && /^[\w.:-]{1,64}$/.test(v);
/** A value as JSON with its objects' keys sorted (two payloads equal whatever their key order). */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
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
/** The rows of the money's types (a fixed list, bound as parameters). */
const typesIn = (types: readonly string[]): string => `type IN (${types.map(() => '?').join(', ')})`;
const TYPES_IN = typesIn(FIN_TYPES);
/** The owner types (contract/finSlot.ts FIN_AUDIENCE): a member's history holds only their own rows of them. */
const OWNER_TYPES = FIN_TYPES.filter(isOwnerType);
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
  /** `fin_reset` allowed (FIN_PRE_LIVE; a test closes it). */
  resetOpen = FIN_PRE_LIVE;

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
  head(full = false): { seq: number; h: string } | null {
    try {
      const d = JSON.parse(this.b.meta(DIGEST_META) ?? 'null') as { seq?: unknown; h?: unknown } | null;
      return d && typeof d.seq === 'number' && typeof d.h === 'string' ? { seq: d.seq, h: full ? d.h : d.h.slice(0, 8) } : null;
    } catch {
      return null;
    }
  }

  /**
   * `finlog {id?, type?, who?, g?, after?, desc?, limit?}` (a member's: the desktop's history): fin_log's rows `[seq,
   * at, who, type, id, before, after, g]` by `seq` (`desc`: newest first) past the cursor `after` (a reply's `next`),
   * `limit` (≤ FINLOG_PAGE_MAX, the default) a page. `id`: one row's history (by fin_log_id), always served; else the
   * feed, refused `budget` over the day's read budget (readsShed). `g` one batch's rows (by fin_log_g), `run` every
   * group of a run (`run-<ts>`: a range of fin_log_g); `who` and
   * `type` alone look through FINLOG_SCAN_MAX rows by seq at most, so a page may come short (even empty) with `next`.
   * FINLOG_PER_MINUTE a key. Reads a page and one row; a filtered look, its window's rows at most.
   */
  history(me: PersonId, body: Rec): Reply {
    const { id, type, who, g, run, after, desc, limit = FINLOG_PAGE_MAX } = body;
    const str = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length > 0 && v.length <= max);
    if (!str(id, 64) || !str(g, 128) || (run !== undefined && !isRunPrefix(run)) || (run !== undefined && g !== undefined) || (type !== undefined && !isFinType(type)) || (who !== undefined && !(FIN_LOG_WHO as readonly unknown[]).includes(who))
      || (after !== undefined && !(Number.isInteger(after) && (after as number) >= 0)) || (desc !== undefined && typeof desc !== 'boolean')
      || !(Number.isInteger(limit) && (limit as number) >= 1 && (limit as number) <= FINLOG_PAGE_MAX)) return fail('bad_request');
    const minute = Math.floor(this.b.io.now() / 60_000);
    if (this.logRate.minute !== minute) this.logRate = { minute, A: 0, B: 0 };
    if (++this.logRate[me] > FINLOG_PER_MINUTE) return fail('busy');
    if (id === undefined && this.readsShed) return fail('budget');
    const sql = this.b.io.sql, n = limit as number, dir = desc ? 'DESC' : 'ASC';
    const cur = (after as number | undefined) ?? (desc ? SEQ_MAX : 0);
    const where: string[] = [`seq ${desc ? '<' : '>'} ?`], binds: Bind[] = [cur];
    // (an owner type's rows only the caller's own, its id `<me>:…`: FIN_AUDIENCE, never another member's bank lines)
    where.push(`(${typesIn(OWNER_TYPES).replace('type IN', 'type NOT IN')} OR substr(id, 1, 2) = ?)`), binds.push(...OWNER_TYPES, `${me}:`);
    for (const [col, v] of [['id', id], ['g', g], ['type', type], ['who', who]] as const) if (v !== undefined) where.push(`${col} = ?`), binds.push(v as string);
    // a run's groups (`run-<ts>`: the desk's import, its groups `run-<ts>-<i>-0`): a range of fin_log_g
    if (run !== undefined) where.push('g >= ? AND g < ?'), binds.push(`${run as string}-`, `${run as string}.`);
    const page = (got: LogCols[], read?: number): Reply => {
      const rows = got.slice(0, n).map(logRow);
      const next = got.length > n ? rows[rows.length - 1][0] : read;
      return { ok: true, rows, ...(next !== undefined ? { next } : {}) };
    };
    if (id !== undefined || g !== undefined || run !== undefined || (type === undefined && who === undefined)) {
      const by = id !== undefined ? ' INDEXED BY fin_log_id' : g !== undefined || run !== undefined ? ' INDEXED BY fin_log_g' : '';
      return page(sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log${by} WHERE ${where.join(' AND ')} ORDER BY seq ${dir} LIMIT ?`, ...binds, n + 1).toArray());
    }
    // `who` / `type` alone (no index of theirs: an index row each fin_log row written, docs/finance.md "Budgets"): a
    // window of FINLOG_SCAN_MAX seqs past the cursor on the key (append-only, so as many rows), read till the page fills
    const top = Number(sql.exec<{ m: number | null }>('SELECT max(seq) AS m FROM fin_log').toArray()[0]?.m ?? 0);
    const from = desc ? Math.min(cur, top + 1) : cur, to = desc ? from - FINLOG_SCAN_MAX : from + FINLOG_SCAN_MAX;
    const got = sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log WHERE ${where.join(' AND ')} AND seq ${desc ? '>=' : '<='} ? ORDER BY seq ${dir} LIMIT ?`, ...binds, to, n + 1).toArray();
    return page(got, (desc ? to > 1 : to < top) ? to : undefined);
  }

  /** A dump's fin_log rows (the admin's `load`; `g` the 8th, absent from a dump before it; `at` ISO, `who` a FinLogWho), by their `seq`: what the
   *  log has is kept, so a load again adds nothing; a row whose `seq` the log holds with other content is a clash,
   *  skipped (never written over: append-only) and counted. */
  load(rows: readonly unknown[]): { fin_log: number; skipped: number; clash: number } {
    let n = 0, skipped = 0, clash = 0;
    for (const r of rows) {
      const [seq, at, who, type, id, before, after, g] = Array.isArray(r) ? r : [];
      if (!Number.isInteger(seq) || typeof at !== 'string' || !ISO_AT.test(at) || !(FIN_LOG_WHO as readonly unknown[]).includes(who) || !isFinType(type) || typeof id !== 'string' || (before !== null && typeof before !== 'string') || typeof after !== 'string'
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

  // ---------------------------------------------------------------- the links

  /** The live bank lines (not gone) linking entry `x`, every owner's, by events_fin_x (the write rules: store.ts
   *  finRefusal), each with its slot. */
  linksTo(x: string): { slot: string; line: FinBank }[] {
    const out: { slot: string; line: FinBank }[] = [];
    for (const r of this.b.io.sql.exec<{ slot: string; data: string }>("SELECT slot, data FROM events INDEXED BY events_fin_x WHERE type = 'fin_b' AND json_extract(data, '$.x') = ?", x).toArray()) {
      const d = this.b.rowRec(r.data, 'fin');
      const line = d ? finBankOf(d) : null;
      if (line && line.gone === undefined) out.push({ slot: r.slot, line });
    }
    return out;
  }

  // ---------------------------------------------------------------- the snapshot of the money alone

  /**
   * The money's rows of `types` (a snapshot kind's: contract/finSlot.ts SNAPSHOT_KINDS) after `since` ('' = all), kept
   * under `person` when given (the `bank` kind: the caller's own), a page at a time as storeRows.ts rowsPage pages the
   * whole (`after` the last page's `next`, `limit` null: all at once), the late rows on the first page of a poll. A full
   * fetch reads them by `events_type_person` (those rows only, sorted: each page reads them all, so its pages are
   * fullPageMin rows at least, and counted as requests, not as pages: store.ts underRateLimit), a poll by `events_at`
   * (the rows since): no index of its own.
   */
  rows(since: string, after: Cursor | null, limit0: number | null, types: readonly FinType[] = FIN_TYPES, person: PersonId | null = null): { events: EventRow[]; next: string | null } {
    const sql = this.b.io.sql;
    // (a full fetch's page reads every money row, whatever its size: fullPageMin at least, so the pages stay few)
    const limit = limit0 !== null && !since ? Math.max(limit0, this.fullPageMin) : limit0;
    const c = after ?? { at: since, t: 'e' as const, seq: SEQ_MAX };
    const by = since ? 'events_at' : 'events_type_person';
    const where = person ? `${typesIn(types)} AND person = ?` : typesIn(types), binds: Bind[] = person ? [...types, person] : [...types];
    const got = sql.exec<EventCols & { seq: number }>(
      `SELECT seq, ${EVENT_COLS} FROM events INDEXED BY ${by} WHERE ${where} AND at >= ? AND (at > ? OR seq > ?) ORDER BY at, seq LIMIT ?`,
      ...binds, c.at, c.at, c.seq, limit === null ? -1 : limit + 1
    ).toArray();
    const more = limit !== null && got.length > limit;
    const page = more ? got.slice(0, limit) : got;
    const last = page[page.length - 1];
    if (!after && since) {
      const late = lateRows<EventCols>(sql, 'events', EVENT_COLS, since, { where, binds });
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
   * finLogRowText, in seq order) up to the head the last check stored, so a past row deleted, changed or rolled back
   * drifts. The new head is stored only while the digest holds: a drifted digest stays drifted night after night (the
   * alert stays open) till the admin's `fincheck {ack: true}` takes the log as it is (`ack`: the new head stored, the
   * digest's drift not raised; the slots' still are). With them, the live entries' count and the all-time balance
   * (contract/finance.ts finNet, from A's side) from the slots and from the log's last `after`s, for the operator;
   * `bad` the entry slots that don't read. And the links: `links.multi` the entries one owner links by more than one
   * live bank line, `links.disagree` the links whose sign or payer disagrees with their entry (finBank.ts linkAgrees),
   * each a drift; `links.amt` the links whose |yen| isn't their live entry's |amt| (the desk's `differs`) and
   * `links.legacy` the lines kept under a key of before the readable ones (contract/bankKey.ts parseBankKey): these
   * two counted, never a drift. Two reads of the money's rows (the slots by events_type_person, the log
   * whole), once a night. Its outcome in meta (finDrift: /health/log) and the log (`fin.check`, counts and the head's
   * first 8 hex; an error on a drift); the drifted slots' names (≤ DRIFT_IDS_MAX) only in the reply (the admin's).
   */
  check(ack = false): { n: number; logN: number; net: number; logNet: number; drift: boolean; bad: number; links: { multi: number; disagree: number; amt: number; legacy: number }; slots: number; ids: string[]; digest: boolean; head: { seq: number; h: string } } {
    const t0 = this.b.io.now();
    const entry = (json: string): FinEntry | null => {
      const x = this.b.rowRec(json, 'fin');
      return x ? finEntryOf(x) : null;
    };
    const held = new Map<string, string>();
    for (const r of this.b.io.sql.exec<{ slot: string | null; data: string }>(`SELECT slot, data FROM events WHERE ${TYPES_IN}`, ...FIN_TYPES).toArray()) held.set(r.slot ?? '', r.data);
    // the log once: its digest as it goes (the last head's hash where its rows end) and each slot's last `after`
    const prev = this.head(true), hash = new Sha256(), last = new Map<string, string>();
    let atPrev: string | null = null, seq = 0;
    for (const r of this.b.io.sql.exec<LogCols>(`SELECT ${LOG_COLS} FROM fin_log ORDER BY seq`).toArray()) {
      const row = logRow(r);
      if (prev && atPrev === null && row[0] > prev.seq) atPrev = hash.hex();
      hash.update(finLogRowText(row));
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
    let bad = 0;
    for (const [slot, data] of held) if (slot.startsWith('fin_e|')) { const e = entry(data); if (e) slots.push(e); else bad++; }
    for (const [slot, after] of last) if (slot.startsWith('fin_e|')) { const e = entry(after); if (e) logged.push(e); }
    const live = (l: FinEntry[]) => l.filter((e) => e.del === undefined).length;
    // the links (the write rules keep them: store.ts finRefusal): an entry linked by one live line of an owner at most,
    // each link's sign and payer agreeing with its entry (finBank.ts linkAgrees; an entry gone, or of other yen, is the
    // desk's `differs`, not drift)
    const byId = new Map(slots.map((e) => [e.id, e]));
    const linkN = new Map<string, number>();
    let disagree = 0, amt = 0, legacy = 0;
    for (const [slot, data] of held) {
      if (!slot.startsWith('fin_b|')) continue;
      const x = this.b.rowRec(data, 'fin');
      const b = x ? finBankOf(x) : null;
      if (b && !parseBankKey(b.id)) legacy++;
      if (!b?.x || b.gone !== undefined) continue;
      const owner = ownerOfId(b.id)!, k = `${owner}|${b.x}`;
      linkN.set(k, (linkN.get(k) ?? 0) + 1);
      const e = byId.get(b.x);
      if (e && !linkAgrees(owner, b.yen, e)) disagree++;
      if (e && e.del === undefined && Math.abs(e.amt) !== Math.abs(b.yen)) amt++;
    }
    const links = { multi: [...linkN.values()].filter((n) => n > 1).length, disagree, amt, legacy };
    const out = { n: live(slots), logN: live(logged), net: finNet(slots), logNet: finNet(logged), bad, links };
    const drift = drifted.length > 0 || (!digest && !ack) || links.multi > 0 || links.disagree > 0;
    const head = { seq, h: hash.hex() };
    if (digest || ack) this.b.setMeta(DIGEST_META, JSON.stringify(head));
    this.b.setMeta(CHECK_META, JSON.stringify({ at: this.b.io.now(), n: out.n, drift, slots: drifted.length, digest }));
    this.b.io.log?.('fin.check', { n: out.n, drift, logN: out.logN, slots: drifted.length, digest, multi: links.multi, disagree: links.disagree, amt: links.amt, legacy: links.legacy, head: head.h.slice(0, 8), ms: this.b.io.now() - t0 });
    return { ...out, drift, slots: drifted.length, ids: drifted.slice(0, DRIFT_IDS_MAX), digest, head: { seq, h: head.h.slice(0, 8) } };
  }

  /**
   * The admin's `fin_reset {confirm, dry?}` (before the go-live alone: FIN_PRE_LIVE; docs/finance.md "The nightly check"): the
   * money made empty, so the sources tool can replay it: in one transaction every `fin_*` row deleted, fin_log's rows
   * (StoreBase.wipeFinLog: the one statement that deletes them), the nightly check's meta (its digest's head and its
   * outcome: the next check starts the log afresh) and a new epoch (every phone drops its copy and fetches again).
   * The rows' event ids stay known (an op sent before is a duplicate, never kept again). Refused without
   * FIN_RESET_CONFIRM; `dry`: the counts alone. Counts only (in the log too). Dump first: the tool requires it.
   */
  reset(o: Rec): Reply {
    if (!this.resetOpen) return fail('forbidden', 'the money is live: no reset');
    if (o.confirm !== FIN_RESET_CONFIRM) return fail('bad_request', `it deletes the money: pass confirm: '${FIN_RESET_CONFIRM}' (dump first)`);
    const dry = o.dry === true, sql = this.b.io.sql;
    const r = this.b.io.tx(() => {
      const types: Record<string, number> = Object.fromEntries(FIN_TYPES.map((t) => [t, 0]));
      for (const x of sql.exec<{ type: string; n: number }>(`SELECT type, count(*) AS n FROM events WHERE ${TYPES_IN} GROUP BY type`, ...FIN_TYPES).toArray()) types[x.type] = Number(x.n);
      const log = Number(sql.exec<{ n: number }>('SELECT count(*) AS n FROM fin_log').toArray()[0]?.n ?? 0);
      if (dry) return { types, fin_log: log };
      sql.exec(`DELETE FROM events WHERE ${TYPES_IN}`, ...FIN_TYPES);
      this.b.wipeFinLog();
      sql.exec('DELETE FROM meta WHERE k IN (?, ?)', DIGEST_META, CHECK_META);
      return { types, fin_log: log, rev: this.b.bumpRev(false) };
    });
    this.b.io.log?.('fin.reset', { dry, ...r.types, fin_log: r.fin_log });
    if (!dry) this.b.tellAll();
    return { ok: true, dry, ...r };
  }

  /** The last nightly check's drift (/health/log's `finDrift`): 0 none, else the drifted slots (at least 1: the
   *  digest's alone). */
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
   * contract payload of a members' `fin_*` type (never a bank line), cleaned and checked as a phone's op is
   * (contract/finance.ts finImportOf), kept under event id `fin-imp-<slot>` with its fin_log row (`who` imp).
   * Idempotent: a row whose slot holds a row already (the import's, or a phone's since) is a duplicate, never written
   * over (no phone may send a `fin-imp-` id: store.ts keep; an id taken by an older row of another type, the row gets
   * `fin-imp-<slot>|<at>`). One transaction; `dry`: counted, nothing written. Counts only (the per-person balance is the
   * tool's, from the file). `run`: the run's id, every chunk's (the tools'), each fin_log row's `g`; absent,
   * `imp-<the first row's at>`.
   */
  importRows(o: Rec): Reply {
    const rows = o.rows, dry = o.dry === true;
    if (!Array.isArray(rows) || rows.length > FIN_IMPORT_MAX || (o.run !== undefined && !isRunId(o.run))) return fail('bad_request');
    // (`sync`: the upsert retired 2026-11-30; refused, so an old tool's request is never read as a plain import)
    if (o.sync !== undefined) return fail('bad_request');
    let run = o.run as string | undefined;
    const t0 = this.b.io.now();
    let last = '';
    const out = this.b.io.tx(() => {
      const c = { added: 0, dup: 0, bad: 0 };
      const seen = new Set<string>();
      for (const r of rows as unknown[]) {
        const got = finImportOf(r);
        if (!got) {
          c.bad++;
          continue;
        }
        const { type, d, slot } = got;
        if (seen.has(slot) || this.b.slotRow(slot)) {
          c.dup++;
          continue;
        }
        seen.add(slot);
        c.added++;
        if (dry) continue;
        const id = `${FIN_IMPORT_ID}${slot}`, json = JSON.stringify(d), at = (last = this.b.nextAt());
        this.b.put(this.b.known(id) ? `${id}|${at}` : id, at, type === 'fin_c' ? 'A' : (d.payer as PersonId), type, json, slot, null);
        this.note(at, 'imp', type, String(d.id), null, json, (run ??= `imp-${at}`));
      }
      return c;
    });
    this.b.io.log?.('fin.import', { dry, ...out, ms: this.b.io.now() - t0 });
    // (the members' phones fetch them; never the guest, who sees none: room.ts guestNotice)
    if (last) this.b.io.notify({ what: 'event', who: 'A', at: last, rev: this.b.rev() }, false);
    return { ok: true, dry, ...out };
  }
}
