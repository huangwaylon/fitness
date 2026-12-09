// 共有 on the relay (docs/sharing.md; the contract app/src/lib/contract/share.ts): the record's `share`, `share_visit`
// and `share_seen` tables, the `/api` actions (share_list, share_make, share_set, share_visits, share_del, share_clear),
// the visitor's keyless `POST /share` (the Worker's gate: shareRoute; the record's read: ShareCore.read) and a `trails`
// share's photos (`GET /share/p/…`: sharePicRoute, ShareCore.pic), a `calendar` share's marks (`POST /share/mark`:
// shareMarkRoute, ShareCore.mark → calendar.ts CalCore.apply), the friends' day's budget (every share's requests
// together, and one share's), the day's salt for the visitors' hashes, the 03:00 sweep of ended links, and the backup's
// rows. Free of the Workers runtime (test/share.test.ts).
import { corsOf, corsRoute, jsonReply, originAllowed } from './auth.ts';
import { hikePicBook, picRoute } from './img.ts';
import { textCapped } from './body.ts';
import { digestHex } from './bytes.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { ISO_AT, isWho, type Who } from '../../app/src/lib/contract/api.ts';
import { localDateAt, tokyoMidnightAfter } from '../../app/src/lib/contract/tokyo.ts';
import { hikeOpOf, hikeTrkOf } from '../../app/src/lib/contract/hike.ts';
import { hikeCoverOf, hikePicsBySlug } from '../../app/src/lib/contract/hikePic.ts';
import { hikeStartOf } from '../../app/src/lib/contract/hikeStart.ts';
import {
  devOf, isBotUa, isShareId, isShareKind, isSharePreset, isShareToken, newShareId, newShareToken, shareExp, shareLabel, shareRefOk, shareSnapshot, SHARE_REF,
  SHARE_DAY_MAX, SHARE_ENDED_KEEP_MS, SHARE_LABEL_MAX, SHARE_LINK_DAY_MAX, SHARE_LINKS_MAX, SHARE_READ_MAX, SHARE_REPEAT_MS, SHARE_VISITS_KEPT, SHARE_VISITS_SHOWN,
  sharedTrailsBuild, sharePicOf, type ShareAction, type ShareDev, type ShareKind, type ShareSource, type SharePicIn, type SharePicSize, type SharePreset, type ShareReadReply,
  type ShareRow, type SharedTrailFiles, type ShareToday, type ShareVisit
} from '../../app/src/lib/contract/share.ts';
import { calCellsOf, isCalMemberId, CAL_MARK_BODY_MAX, CAL_MARK_DAY_MAX, type CalCell, type CalMarkReply } from '../../app/src/lib/contract/calendar.ts';
import { fail, type Rec, type RowRec, type Sql } from './sql.ts';
import { WindowCounter } from './limit.ts';
import { ipNet } from './gate.ts';

/** The tables (storeSchema.ts MIGRATIONS step 7; `share` rebuilt by step 21, purgeShares). */
export const SHARE_TABLES = [
  'CREATE TABLE IF NOT EXISTS share (id TEXT NOT NULL PRIMARY KEY, token TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, exp TEXT NOT NULL, off_at TEXT, views INTEGER NOT NULL DEFAULT 0, uniq INTEGER NOT NULL DEFAULT 0, first_at TEXT, last_at TEXT)',
  'CREATE INDEX IF NOT EXISTS share_ref ON share (kind, ref)',
  'CREATE TABLE IF NOT EXISTS share_visit (seq INTEGER PRIMARY KEY, id TEXT NOT NULL, at TEXT NOT NULL, dev TEXT NOT NULL, cc TEXT NOT NULL, fresh INTEGER NOT NULL, UNIQUE (id, at, dev, cc))',
  'CREATE INDEX IF NOT EXISTS share_visit_id ON share_visit (id, at)',
  'CREATE TABLE IF NOT EXISTS share_seen (id TEXT NOT NULL, h TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (id, h)) WITHOUT ROWID'
];

/** Every share deleted, its visits and the day's hashes with them, and `share` rebuilt without the picked kinds'
 *  columns (`secret`, `items`: storeSchema.ts step 19, 2026-12-08): the user's call of 2026-12-08, none was ever really
 *  shared (storeSchema.ts step 21). Not `events`. */
export function purgeShares(sql: Sql): void {
  sql.exec('DELETE FROM share_visit');
  sql.exec('DELETE FROM share_seen');
  sql.exec('DROP TABLE IF EXISTS share');
  for (const q of SHARE_TABLES) sql.exec(q);
}

/** `POST /share`: reads a minute in all, a visitor's a minute, a visitor's misses (an unknown token) an hour. */
const SHARE_READS_PER_MINUTE = 600;
export const SHARE_VISITOR_PER_MINUTE = 30;
export const SHARE_MISSES_PER_HOUR = 20;
/** Visits counted an hour from one network (ipNet) on one link: its devices (an iPhone and a Mac on the same Wi-Fi are
 *  two visitors, by their UA), never a new UA per read (each counted visit writes ~7 rows: a looping reader with a fresh
 *  UA each time would spend the day's writes, review 11-29). Past it a read is a `repeat`. */
export const SHARE_COUNTED_PER_NET_HOUR = 6;
/** The visits kept a link are trimmed back to SHARE_VISITS_KEPT once every this many counted visits (the trim reads
 *  the link's kept rows: once a visit, it cost ~SHARE_VISITS_KEPT reads each). */
const SHARE_TRIM_EVERY = 50;

/** A calendar's writes a minute from one visitor (`POST /share/mark`; the hashed address, an IPv6 one by its /64). */
export const SHARE_MARKS_PER_MINUTE = 20;

const SHARE_COLS = 'id, token, kind, ref, label, by, at, exp, off_at, views, uniq, first_at, last_at';
type ShareCols = { id: string; token: string; kind: string; ref: string; label: string; by: string; at: string; exp: string; off_at: string | null; views: number; uniq: number; first_at: string | null; last_at: string | null };
/** The links with their calendar's title (`name`: a `calendar` link's; null, a ref no calendar holds, after a restore). */
const SHARE_NAMED = `SELECT ${SHARE_COLS.split(', ').map((c) => `s.${c}`).join(', ')}, c.title AS name FROM share s LEFT JOIN cal c ON s.kind = 'calendar' AND c.id = s.ref`;
const rowOf = (r: ShareCols & { name?: string | null }): ShareRow => ({
  id: r.id, token: r.token, kind: r.kind as ShareKind, ref: r.ref, label: r.label, by: r.by, at: r.at, exp: r.exp, off: r.off_at,
  views: Number(r.views), uniq: Number(r.uniq), first: r.first_at, last: r.last_at, ...(r.kind === 'calendar' ? { name: r.name ?? null } : {})
});
const iso = (ms: number): string => new Date(ms).toISOString();

/** The visitor's read as the Worker hands it on: the token, `self` (a paired phone's), and what identifies the visitor
 *  for the day's hash only (never kept): the IP and the UA; the country (`cf.country`). */
export interface ShareReadIn { t: string; self: boolean; ip: string; ua: string; cc: string }
/** Why a read wasn't a visit, or `counted` (the log's `share` `why`). */
type ReadWhy = 'counted' | 'off' | 'expired' | 'bot' | 'self' | 'repeat' | 'busy' | 'bad';
/** `spent`: the friends' day's budget is used up (the Worker refuses the rest of the day itself). */
export interface ShareReadOut { status: number; reply: ShareReadReply; why: ReadWhy; kind?: ShareKind; spent?: true }
/** A shared photo asked for (sharePicOf's). */
export interface SharePicAsk { t: string; key: string; n: number; s: SharePicSize }
/** Its answer: the picture (200), 404 (no such share, photo or picture; an ended share's), 503 (the day's budget,
 *  `spent`, or the share's). */
export type SharePicOut = { status: 200; type: string; bytes: Uint8Array } | { status: 404 | 503; spent?: true };
/** A friend's mark batch as the Worker hands it on (shareMarkRoute: its shape checked): the token, the member, the
 *  cells, and the IP for the visitor's limit only (never kept). */
export interface ShareMarkIn { t: string; m: string; c: CalCell[]; ip: string }
/** Its answer: 200 ok, stale or gone; 429 or 503 busy (`spent`: the friends' day's budget is used up). */
export interface ShareMarkOut { status: number; reply: CalMarkReply; spent?: true }

/** The answer to an unknown token, a turned-off link and a malformed body alike. */
export const GONE: ShareReadReply = { ok: false, error: 'gone', why: 'off' };
const GONE_MARK: CalMarkReply = { ok: false, error: 'gone', why: 'off' };
const BUSY = { ok: false, error: 'busy' } as const;
const BAD_MARK: CalMarkReply = { ok: false, error: 'bad' };

/** SHA-256 of the parts (joined by a newline), its first 8 bytes as hex. */
const hash8 = (...parts: string[]): Promise<string> => digestHex(parts.join('\n'), 8);

export interface ShareIO {
  sql: Sql;
  tx<R>(fn: () => R): R;
  now(): number;
  meta(k: string): string | null;
  setMeta(k: string, v: string): void;
  /** Random bytes (crypto.getRandomValues; the tests' own). */
  rand?: (b: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
  /** What a kind that reads the record reads (contract/share.ts ShareSource: the packing query, its four event types
   *  only; the trails' reads are this file's, by slot: trailReads), and that data's version (a `trips` snapshot is
   *  built again only when it changed). */
  source?: Pick<ShareSource, 'pack' | 'calendar'>;
  version?: () => string;
  /** A friend's mark batch applied to a calendar (calendar.ts CalCore.apply). */
  mark?(cal: string, m: string, c: CalCell[]): CalMarkReply;
  /** A stored row's data as an object (StoreBase rowRec: a corrupt one told). */
  rec: RowRec;
  /** A trail photo's picture (img.ts HIKE's `hike_img`), or null. */
  himg?(id: string): { type: string; bytes: Uint8Array } | null;
  /** The object's own small storage (storage.kv): the friends' day (ShareDay), one key. None: memory only. */
  kv?: { get<T>(k: string): T | undefined; put<T>(k: string, v: T): void };
  /** The friends' reads a Tokyo day (default SHARE_DAY_MAX). */
  dayMax?: number;
  /** `share.budget` (warn): the day's budget reached, once a day (`what: 'mark'`: the calendars' writes', CAL_MARK_DAY_MAX). */
  log?(e: 'share.budget', d: { n: number; max: number; what?: 'mark' }): void;
}

/** The friends' day as kept (the object's kv, one key): its Tokyo date, the requests counted (`POST /share`, the
 *  photos, the marks alike), each share's (by id), the calendars' mark writes (`w`), whether `share.budget` was said
 *  (`told`; `wt` the marks'). Put in batches (saveDay): every DAY_PUT_EVERY-th request, DAY_PUT_MS after the last put,
 *  at a budget's reach and at the day's turn, so a restart may undercount by < DAY_PUT_EVERY (the object is let go
 *  after a short idle: a count kept in memory alone came back short, 12-08). */
interface ShareDay { day: string; n: number; per: Record<string, number>; told: boolean; w: number; wt: boolean }
const DAY_KEY = 'share_day';
const DAY_PUT_EVERY = 10, DAY_PUT_MS = 30_000;
/** The `trails` snapshot and its photos' pictures (one for every `trails` share), held: a trail row kept, or this
 *  long, built again. */
const TRAILS_HOLD_MS = 10 * 60_000;

/** The event types a `trails` snapshot reads (trailReads): one kept, the held snapshots are built again. */
const TRAIL_TYPES: readonly string[] = ['hike', 'hike_trk', 'hike_pic', 'hike_cover', 'hike_start'];

/** The meta key of the day's salt: `{day, s}` (a Tokyo date, 32 random bytes as hex). */
const SALT = 'share_salt';

export class ShareCore {
  /** The day's salt, as meta keeps it. */
  private salt: { day: string; s: string } | null = null;
  /** The reads' counts in memory (a restart forgets them: the limits keep the bill quiet, nothing more). */
  private all = new WindowCounter(60_000);
  private visitors = new WindowCounter(60_000);
  private misses = new WindowCounter(3_600_000);
  /** Visits counted this hour per network and link (SHARE_COUNTED_PER_NET_HOUR). */
  private counted = new WindowCounter(3_600_000);
  /** A visitor's mark writes a minute (SHARE_MARKS_PER_MINUTE). */
  private markers = new WindowCounter(60_000);
  /** The last `trips` snapshot and the version of the record it was built from. */
  private built: { v: string; data: Record<string, unknown> | null } | null = null;
  /** The `trails` build held and the trail rows' generation it was built at. */
  private trails: { gen: number; at: number; data?: Record<string, unknown> | null; files?: SharedTrailFiles } | null = null;
  private gen = 0;
  /** The friends' day (ShareDay), as kept. */
  private day: ShareDay | null = null;
  /** When the friends' day was last put (saveDay). */
  private dayPutAt = 0;

  constructor(private io: ShareIO) {}

  /** The record as a kind's snapshot reads it: the packing query and a calendar's rows (the io's), the trails' reads
   *  (trailReads). */
  private get source(): ShareSource | null {
    const s = this.io.source;
    return s ? { ...trailReads(this.io.sql, this.io.rec), pack: (t) => s.pack(t), calendar: (id) => s.calendar(id) } : null;
  }

  /** The `trips` snapshot (contract/share.ts shareSnapshot), built again only when the record's data changed; one that
   *  can't be built is none (fail closed: never served). */
  private tripsData(): Record<string, unknown> | null {
    const v = this.io.version?.() ?? '';
    if (this.built && v && this.built.v === v) return this.built.data;
    let data: Record<string, unknown> | null;
    try {
      const src = this.source;
      data = src ? shareSnapshot('trips', src, SHARE_REF) : null;
    } catch {
      data = null;
    }
    this.built = { v, data };
    return data;
  }

  /** The `trails` build (held: TRAILS_HOLD_MS, until a trail row is kept): its snapshot (shareSnapshot: the whitelist,
   *  the max; null fail closed) or its photos' pictures (sharedTrailsBuild), each built when first asked. */
  private trailsOf(what: 'data'): Record<string, unknown> | null;
  private trailsOf(what: 'files'): SharedTrailFiles;
  private trailsOf(what: 'data' | 'files'): Record<string, unknown> | null | SharedTrailFiles {
    const now = this.io.now();
    if (!this.trails || this.trails.gen !== this.gen || now - this.trails.at > TRAILS_HOLD_MS) this.trails = { gen: this.gen, at: now };
    const h = this.trails, src = this.source;
    if (what === 'files') {
      if (!h.files) {
        try {
          h.files = src ? sharedTrailsBuild(src).files : new Map();
        } catch {
          h.files = new Map();
        }
      }
      return h.files;
    }
    if (h.data === undefined) {
      try {
        h.data = src ? shareSnapshot('trails', src, SHARE_REF) : null;
      } catch {
        h.data = null;
      }
    }
    return h.data;
  }

  /** The friends' day now (a new one at the day's turn, put). */
  private today(now: number): ShareDay {
    const day = localDateAt(now);
    if (!this.day) {
      const k = this.io.kv?.get<ShareDay>(DAY_KEY);
      this.day = isRec(k) && k.day === day && typeof k.n === 'number' && isRec(k.per)
        ? { day, n: k.n, per: { ...k.per }, told: k.told === true, w: typeof k.w === 'number' ? k.w : 0, wt: k.wt === true }
        : null;
    }
    if (this.day?.day !== day) {
      this.day = { day, n: 0, per: {}, told: false, w: 0, wt: false };
      this.saveDay(now, true);
    }
    return this.day;
  }
  /** The friends' day put (ShareDay's batches): `force`, every DAY_PUT_EVERY-th request, or DAY_PUT_MS after the last. */
  private saveDay(now: number, force = false): void {
    const d = this.day;
    if (!d || !(force || d.n % DAY_PUT_EVERY === 0 || now - this.dayPutAt >= DAY_PUT_MS)) return;
    this.dayPutAt = now;
    this.io.kv?.put(DAY_KEY, d);
  }
  private get dayMax(): number {
    return this.io.dayMax && this.io.dayMax > 0 ? this.io.dayMax : SHARE_DAY_MAX;
  }
  /** A friends' request against the day's budget: false (refused, uncounted) when it is used up; else counted, and the
   *  budget's reach said once (`share.budget`). */
  private charge(now: number): boolean {
    const d = this.today(now), max = this.dayMax;
    if (d.n >= max) return false;
    d.n++;
    const reached = d.n >= max && !d.told;
    if (reached) {
      d.told = true;
      this.io.log?.('share.budget', { n: d.n, max });
    }
    this.saveDay(now, reached);
    return true;
  }
  /** One share's read against its day's (SHARE_LINK_DAY_MAX): false past it (uncounted). */
  private chargeLink(id: string, now: number): boolean {
    const d = this.today(now), n = d.per[id] ?? 0;
    if (n >= SHARE_LINK_DAY_MAX) return false;
    d.per[id] = n + 1;
    return true;
  }
  /** The friends' reads today and the day's budget (share_list's `today`). */
  todayCount(now = this.io.now()): ShareToday {
    return { n: this.today(now).n, max: this.dayMax };
  }

  private rand(n: number): Uint8Array<ArrayBuffer> {
    const b = new Uint8Array(n);
    return this.io.rand ? this.io.rand(b) : crypto.getRandomValues(b);
  }

  /** Today's salt (Tokyo's day): a new one at the day's turn, the day's hashes let go with the old. */
  daySalt(now = this.io.now()): string {
    const day = localDateAt(now);
    if (!this.salt) {
      try {
        const m = JSON.parse(this.io.meta(SALT) ?? 'null') as unknown;
        if (isRec(m) && typeof m.day === 'string' && typeof m.s === 'string') this.salt = { day: m.day, s: m.s };
      } catch {
        this.salt = null;
      }
    }
    if (this.salt?.day !== day) {
      const s = Array.from(this.rand(32), (b) => b.toString(16).padStart(2, '0')).join('');
      this.salt = { day, s };
      this.io.tx(() => {
        this.io.sql.exec('DELETE FROM share_seen');
        this.io.setMeta(SALT, JSON.stringify(this.salt));
      });
    }
    return this.salt.s;
  }

  // ---------------------------------------------------------------- the phones' actions

  /** A phone's `/api` share action (any of the three keys). */
  api(me: Who, action: ShareAction, b: Rec): Rec & { ok: boolean } {
    switch (action) {
      case 'share_list': return this.list();
      case 'share_make': return this.make(me, b);
      case 'share_set': return this.set(b);
      case 'share_visits': return this.visits(b);
      case 'share_del': return this.del(b);
      case 'share_clear': return { ok: true, n: this.dropEnded(iso(this.io.now() + 1)) };
    }
  }

  /** A row of `type` kept (store.ts keep): a trail's, the held `trails` builds are built again when next asked. */
  wrote(type: string): void {
    if (TRAIL_TYPES.includes(type)) this.gen++;
  }

  private byId(id: string): (ShareCols & { name: string | null }) | undefined {
    return this.io.sql.exec<ShareCols & { name: string | null }>(`${SHARE_NAMED} WHERE s.id = ?`, id).toArray()[0];
  }

  /** Whether a (kind, ref)'s live links are under their cap (SHARE_LINKS_MAX: a revival or a new link must leave them so). */
  private underCaps(kind: ShareKind, ref: string, now: number): boolean {
    const n = this.io.sql.exec<{ n: number }>('SELECT count(*) AS n FROM share WHERE kind = ? AND ref = ? AND off_at IS NULL AND exp > ?', kind, ref, iso(now)).toArray()[0]?.n;
    return Number(n ?? 0) < SHARE_LINKS_MAX[kind];
  }

  /** `share_list {}`: every share of every kind (the 共有 page), the newest first (a calendar's with its title), with
   *  the friends' requests today. */
  private list(): Rec & { ok: boolean } {
    return { ok: true, rows: this.io.sql.exec<ShareCols & { name: string | null }>(`${SHARE_NAMED} ORDER BY s.at DESC, s.id`).toArray().map(rowOf), today: this.todayCount() };
  }

  /** `share_make {kind, ref?, days, label?}`: trips and trails their one ref (SHARE_REF: a stray `ref` ignored), a
   *  calendar its id (one that exists); `cap` past the (kind, ref)'s live links. */
  private make(me: Who, b: Rec): Rec & { ok: boolean } {
    const ref = b.kind === 'calendar' ? b.ref : SHARE_REF;
    if (!isShareKind(b.kind) || !shareRefOk(b.kind, ref) || !isSharePreset(b.days)) return fail('bad_request');
    if (b.label !== undefined && (typeof b.label !== 'string' || b.label.length > SHARE_LABEL_MAX * 4)) return fail('bad_request');
    if (b.kind === 'calendar' && !this.io.sql.exec('SELECT 1 AS x FROM cal WHERE id = ?', ref).toArray().length) return fail('bad_request', 'no such calendar');
    if (!this.underCaps(b.kind, ref, this.io.now())) return fail('bad_request', 'cap');
    return { ok: true, row: this.add(me, b.kind, ref, b.days, b.label) };
  }
  /** A new link (the caller checked it), its row. */
  private add(me: Who, kind: ShareKind, ref: string, days: SharePreset, label?: unknown): ShareRow {
    const now = this.io.now();
    const id = newShareId((x) => this.fill(x)), token = newShareToken((x) => this.fill(x));
    this.io.sql.exec('INSERT INTO share (id, token, kind, ref, label, by, at, exp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, token, kind, ref, shareLabel(label), me, iso(now), shareExp(now, days));
    return rowOf(this.byId(id)!);
  }
  private fill(b: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    b.set(this.rand(b.length));
    return b;
  }

  /** What a calendar (calendar.ts CalShares) asks of its links: the newest live one (each calendar's), a new one,
   *  the live ones' expiry moved on to `exp` when they end before it, all of them deleted with their visits and the
   *  day's hashes (cal_del: its token then answers gone `off`). */
  readonly cal = {
    // (each by share_ref (kind, ref): one calendar's links, or every calendar's)
    live: (ref: string): ShareRow | null => {
      const r = this.io.sql.exec<ShareCols & { name: string | null }>(`${SHARE_NAMED} WHERE s.kind = 'calendar' AND s.ref = ? AND s.off_at IS NULL AND s.exp > ? ORDER BY s.at DESC, s.id LIMIT 1`, ref, iso(this.io.now())).toArray()[0];
      return r ? rowOf(r) : null;
    },
    liveAll: (): Map<string, ShareRow> => {
      const out = new Map<string, ShareRow>();
      const rs = this.io.sql.exec<ShareCols & { name: string | null }>(`${SHARE_NAMED} WHERE s.kind = 'calendar' AND s.off_at IS NULL AND s.exp > ? ORDER BY s.at DESC, s.id`, iso(this.io.now())).toArray();
      for (const r of rs) if (!out.has(r.ref)) out.set(r.ref, rowOf(r));
      return out;
    },
    add: (me: Who, ref: string, days: SharePreset): ShareRow => this.add(me, 'calendar', ref, days),
    extend: (ref: string, exp: string): void => {
      this.io.sql.exec("UPDATE share SET exp = ? WHERE kind = 'calendar' AND ref = ? AND off_at IS NULL AND exp > ? AND exp < ?", exp, ref, iso(this.io.now()), exp);
    },
    drop: (ref: string): void => {
      const ids = this.io.sql.exec<{ id: string }>("SELECT id FROM share WHERE kind = 'calendar' AND ref = ?", ref).toArray().map((r) => r.id);
      for (const id of ids) this.dropLink(id);
    }
  };
  /** A link deleted with its visits and the day's hashes. */
  private dropLink(id: string): void {
    this.io.sql.exec('DELETE FROM share_visit WHERE id = ?', id);
    this.io.sql.exec('DELETE FROM share_seen WHERE id = ?', id);
    this.io.sql.exec('DELETE FROM share WHERE id = ?', id);
  }

  /** `share_set {id, days?, label?, off?}`: a new expiry from now, a name, off or back on (a link coming back live must
   *  fit the caps); its token unchanged. */
  private set(b: Rec): Rec & { ok: boolean } {
    if (!isShareId(b.id)) return fail('bad_request');
    if (b.days !== undefined && !isSharePreset(b.days)) return fail('bad_request');
    if (b.label !== undefined && (typeof b.label !== 'string' || b.label.length > SHARE_LABEL_MAX * 4)) return fail('bad_request');
    if (b.off !== undefined && typeof b.off !== 'boolean') return fail('bad_request');
    const r = this.byId(b.id);
    if (!r) return fail('bad_request', 'no such link');
    const now = this.io.now();
    const exp = b.days !== undefined ? shareExp(now, b.days) : r.exp;
    const off = b.off === true ? (r.off_at ?? iso(now)) : b.off === false ? null : r.off_at;
    const wasLive = r.off_at === null && Date.parse(r.exp) > now, isLive = off === null && Date.parse(exp) > now;
    if (isLive && !wasLive && (!isShareKind(r.kind) || !this.underCaps(r.kind, r.ref, now))) return fail('bad_request', 'cap');
    this.io.sql.exec('UPDATE share SET exp = ?, off_at = ?, label = ? WHERE id = ?', exp, off, b.label !== undefined ? shareLabel(b.label) : r.label, r.id);
    return { ok: true, row: rowOf(this.byId(r.id)!) };
  }

  /** `share_del {id}`: an ended link (off or expired) deleted with its visits and the day's hashes; a live one refused
   *  (`live`: 無効にする first). One no longer there is ok (another phone's 削除, the sweep's). Never its calendar
   *  (a `calendar` link's: cal_del deletes the calendar). */
  private del(b: Rec): Rec & { ok: boolean } {
    if (!isShareId(b.id)) return fail('bad_request');
    const r = this.byId(b.id);
    if (r && r.off_at === null && Date.parse(r.exp) > this.io.now()) return fail('bad_request', 'live');
    if (r) this.io.tx(() => this.dropLink(r.id));
    return { ok: true };
  }

  private visits(b: Rec): Rec & { ok: boolean } {
    if (!isShareId(b.id)) return fail('bad_request');
    const r = this.byId(b.id);
    if (!r) return fail('bad_request', 'no such link');
    const visits: ShareVisit[] = this.io.sql.exec<{ at: string; dev: string; cc: string; fresh: number }>('SELECT at, dev, cc, fresh FROM share_visit WHERE id = ? ORDER BY at DESC, seq DESC LIMIT ?', r.id, SHARE_VISITS_SHOWN)
      .toArray().map((v) => ({ at: v.at, dev: v.dev as ShareDev, cc: v.cc, fresh: Number(v.fresh) === 1 }));
    return { ok: true, row: rowOf(r), visits };
  }

  // ---------------------------------------------------------------- the visitor's read

  /** Whether this read is over a limit (and count it). A visitor's own limits first: a read they refuse never counts
   *  toward the reads in all, so one visitor can't use up everyone's minute. */
  private overLimits(vk: string, now: number): boolean {
    if (this.visitors.hit(vk, now) > SHARE_VISITOR_PER_MINUTE || this.misses.get(vk, now) >= SHARE_MISSES_PER_HOUR) return true;
    return this.all.hit('', now) > SHARE_READS_PER_MINUTE;
  }

  /** `POST /share` past the Worker's gate: the link's kind, ref, expiry and snapshot, or gone; a visit counted when it
   *  is one (docs/travel.md "The relay's part"). The friends' day's budget first (busy 503 `spent` past it), the
   *  visitor's limits, then the link's day (busy 503). An unknown token and a turned-off link answer alike. Reads
   *  nothing but the share tables, but for a kind that reads the record (`trips`: its packing rows and notes; `trails`:
   *  its trails' rows, through `source`). */
  async read(i: ShareReadIn): Promise<ShareReadOut> {
    const now = this.io.now();
    if (!this.charge(now)) return { status: 503, reply: BUSY, why: 'busy', spent: true };
    const salt = this.daySalt(now);
    // (the limits' visitor: the address alone, an IPv6 one by its /64: a new User-Agent or address in the same
    // network is the same visitor)
    const vk = await hash8(salt, ipNet(i.ip));
    if (this.overLimits(vk, now)) return { status: 429, reply: BUSY, why: 'busy' };
    const r = this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share WHERE token = ?`, i.t).toArray()[0];
    if (!r || !isShareKind(r.kind)) {
      this.misses.hit(vk, now);
      return { status: 200, reply: GONE, why: 'off' };
    }
    if (r.off_at !== null) return { status: 200, reply: GONE, why: 'off', kind: r.kind };
    if (Date.parse(r.exp) <= now) return { status: 200, reply: { ok: false, error: 'gone', why: 'expired', exp: r.exp }, why: 'expired', kind: r.kind };
    if (!this.chargeLink(r.id, now)) return { status: 503, reply: BUSY, why: 'busy', kind: r.kind };
    const data = r.kind === 'trails' ? this.trailsOf('data') : r.kind === 'calendar' ? this.calendarData(r.ref) : this.tripsData();
    if (!data) return { status: 200, reply: GONE, why: 'off', kind: r.kind };
    const reply: ShareReadReply = { ok: true, kind: r.kind, ref: r.ref, exp: r.exp, data };
    const why = isBotUa(i.ua) ? 'bot' : i.self ? 'self' : await this.visit(r, salt, i, now, vk);
    return { status: 200, reply, why, kind: r.kind };
  }

  /** A visit, unless the same visitor opened this link within SHARE_REPEAT_MS: kept (≤ SHARE_VISITS_KEPT a link, trimmed
   *  back to it every SHARE_TRIM_EVERY counted; ≤ SHARE_COUNTED_PER_NET_HOUR a network's an hour) and
   *  counted (`uniq`: the visitor's first today). */
  private async visit(r: ShareCols, salt: string, i: ShareReadIn, now: number, vk: string): Promise<'counted' | 'repeat'> {
    const h = await hash8(salt, i.ip, i.ua, r.id);
    const nk = `${vk}|${r.id}`;
    if (this.counted.get(nk, now) >= SHARE_COUNTED_PER_NET_HOUR) return 'repeat';
    return this.io.tx(() => {
      const seen = this.io.sql.exec<{ at: number }>('SELECT at FROM share_seen WHERE id = ? AND h = ?', r.id, h).toArray()[0];
      if (seen && now - Number(seen.at) < SHARE_REPEAT_MS) return 'repeat';
      this.counted.hit(nk, now);
      // (a visit's `at` its own a link: two in the same millisecond a millisecond apart, so a load keeps both)
      const last = this.io.sql.exec<{ at: string | null }>('SELECT max(at) AS at FROM share_visit WHERE id = ?', r.id).toArray()[0]?.at;
      // (its time to the minute, the security review's (4): a small audience isn't timed to the millisecond; a later visit
      // in the same minute a millisecond on, so each is its own row)
      const fresh = seen ? 0 : 1, at = iso(Math.max(Math.floor(now / 60_000) * 60_000, last ? Date.parse(last) + 1 : 0));
      this.io.sql.exec('INSERT INTO share_seen (id, h, at) VALUES (?, ?, ?) ON CONFLICT (id, h) DO UPDATE SET at = excluded.at', r.id, h, now);
      this.io.sql.exec('INSERT OR IGNORE INTO share_visit (id, at, dev, cc, fresh) VALUES (?, ?, ?, ?, ?)', r.id, at, devOf(i.ua), /^[A-Z]{2}$/.test(i.cc) ? i.cc : '', fresh);
      this.io.sql.exec('UPDATE share SET views = views + 1, uniq = uniq + ?, first_at = coalesce(first_at, ?), last_at = ? WHERE id = ?', fresh, at, at, r.id);
      if ((Number(r.views) + 1) % SHARE_TRIM_EVERY === 0) this.io.sql.exec('DELETE FROM share_visit WHERE id = ? AND seq NOT IN (SELECT seq FROM share_visit WHERE id = ? ORDER BY at DESC, seq DESC LIMIT ?)', r.id, r.id, SHARE_VISITS_KEPT);
      return 'counted';
    });
  }

  /** A `calendar` snapshot (its 1 + M rows, never held): null (GONE `off`) when no calendar has the ref. */
  private calendarData(ref: string): Record<string, unknown> | null {
    try {
      const src = this.source, snap = src ? shareSnapshot('calendar', src, ref) : null;
      return snap?.cal ? snap : null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- a calendar's marks

  /** `POST /share/mark` past the Worker's gate and shape checks (shareMarkRoute): a friend's mark batch on a live
   *  `calendar` link. The refusals that cost nothing first, so a refused retry spends no one's budget: the visitor's
   *  minute (429), the calendars' writes a day (CAL_MARK_DAY_MAX, 503; `share.budget` `what: 'mark'` once at its
   *  reach), the write guard (`shed`, 503); then the friends' day (503 `spent`), the token (gone `off`: unknown, off or
   *  another kind; gone `expired`), the link's day (503), then the calendar's own answer (CalCore.apply: ok with the
   *  whole calendar, `stale`, or gone `off` for a link left dangling). Never a visit; unlogged. */
  async mark(i: ShareMarkIn, shed: boolean): Promise<ShareMarkOut> {
    const now = this.io.now();
    const vk = await hash8(this.daySalt(now), ipNet(i.ip));
    if (this.markers.hit(vk, now) > SHARE_MARKS_PER_MINUTE) return { status: 429, reply: BUSY };
    const d = this.today(now);
    if (d.w >= CAL_MARK_DAY_MAX || shed || !this.io.mark) return { status: 503, reply: BUSY };
    if (!this.charge(now)) return { status: 503, reply: BUSY, spent: true };
    const r = this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share WHERE token = ?`, i.t).toArray()[0];
    if (!r || r.off_at !== null || r.kind !== 'calendar') return { status: 200, reply: GONE_MARK };
    if (Date.parse(r.exp) <= now) return { status: 200, reply: { ok: false, error: 'gone', why: 'expired' } };
    if (!this.chargeLink(r.id, now)) return { status: 503, reply: BUSY };
    const reply = this.io.mark(r.ref, i.m, i.c);
    if (reply.ok && ++d.w >= CAL_MARK_DAY_MAX && !d.wt) {
      d.wt = true;
      this.io.log?.('share.budget', { n: d.w, max: CAL_MARK_DAY_MAX, what: 'mark' });
      this.saveDay(now, true);
    }
    return { status: 200, reply };
  }

  // ---------------------------------------------------------------- a trails share's photos

  /** `GET /share/p/<token>/<key>/<n>?s=` past the Worker's gate: the picture (the thumb or the full one) of photo `n`
   *  of trail `key` in a live `trails` share's snapshot, else 404 (an unknown token, an ended share, another kind, a
   *  photo not in it). The friends' day's budget first (503 `spent`), then the share's (503). Never a visit. */
  pic(a: SharePicAsk): SharePicOut {
    const now = this.io.now();
    if (!this.charge(now)) return { status: 503, spent: true };
    const r = this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share WHERE token = ?`, a.t).toArray()[0];
    if (!r || r.kind !== 'trails' || r.off_at !== null || Date.parse(r.exp) <= now) return { status: 404 };
    if (!this.chargeLink(r.id, now)) return { status: 503 };
    const f = this.trailsOf('files').get(a.key)?.[a.n];
    const img = f ? this.io.himg?.(a.s === 'th' ? f.th : f.img) : null;
    return img ? { status: 200, type: img.type, bytes: img.bytes } : { status: 404 };
  }

  // ---------------------------------------------------------------- the sweep and the backup

  /** The 03:00 sweep: links ended (off or expired) over SHARE_ENDED_KEEP_MS ago deleted with their visits; the day's
   *  salt turned if it hasn't been. */
  sweep(): { n: number } {
    const now = this.io.now();
    this.daySalt(now);
    return { n: this.dropEnded(iso(now - SHARE_ENDED_KEEP_MS)) };
  }
  /** The links ended (off or expired) before `cut` deleted with their visits and the day's hashes, how many: the
   *  sweep's, and `share_clear {}`'s (every ended link: `cut` a millisecond past now). Never a calendar. */
  private dropEnded(cut: string): number {
    return this.io.tx(() => {
      const ids = this.io.sql.exec<{ id: string }>('SELECT id FROM share WHERE min(coalesce(off_at, exp), exp) < ?', cut).toArray().map((r) => r.id);
      for (const id of ids) this.dropLink(id);
      return ids.length;
    });
  }

  /** The backup's rows (not `share_seen`, not the salt, not the day's counts): `share` in its columns' order,
   *  `share_visit` `[id, at, dev, cc, fresh]`. */
  dumpRows(): { share: unknown[][]; share_visit: unknown[][] } {
    const share = this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share ORDER BY at, id`).toArray()
      .map((r) => [r.id, r.token, r.kind, r.ref, r.label, r.by, r.at, r.exp, r.off_at, Number(r.views), Number(r.uniq), r.first_at, r.last_at]);
    const share_visit = this.io.sql.exec<{ id: string; at: string; dev: string; cc: string; fresh: number }>('SELECT id, at, dev, cc, fresh FROM share_visit ORDER BY seq').toArray()
      .map((v) => [v.id, v.at, v.dev, v.cc, Number(v.fresh)]);
    return { share, share_visit };
  }

  /** A dump's rows into the record (inside the load's transaction): a link by its id once (one held is kept as it
   *  is; a later column ignored: an older dump's `items`, the picked trails of 2026-12-08; a kind gone, the v1 `trip`,
   *  skipped), a visit once (its link, time, device and country). */
  load(rows: { share?: unknown[]; share_visit?: unknown[] }): { share: number; share_visit: number; skipped: number } {
    const out = { share: 0, share_visit: 0, skipped: 0 };
    const isAt = (v: unknown): v is string => typeof v === 'string' && ISO_AT.test(v);
    const atOrNull = (v: unknown) => v === null || isAt(v);
    const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
    for (const r of rows.share ?? []) {
      const [id, token, kind, ref, label, by, at, exp, off, views, uniq, first, last] = Array.isArray(r) ? (r as unknown[]) : [];
      if (!Array.isArray(r) || !isShareId(id) || !isShareToken(token) || !isShareKind(kind) || !shareRefOk(kind, ref) || typeof label !== 'string' || !isWho(by) || !isAt(at) || !isAt(exp) || !atOrNull(off) || !count(views) || !count(uniq) || !atOrNull(first) || !atOrNull(last)) {
        out.skipped++;
        continue;
      }
      const w = this.io.sql.exec('INSERT OR IGNORE INTO share (id, token, kind, ref, label, by, at, exp, off_at, views, uniq, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, token, kind, ref as string, shareLabel(label), by, at, exp, off as string | null, views as number, uniq as number, first as string | null, last as string | null) as { rowsWritten?: number };
      if (w.rowsWritten !== 0) out.share++;
    }
    const known = new Set(this.io.sql.exec<{ id: string }>('SELECT id FROM share').toArray().map((x) => x.id));
    for (const r of rows.share_visit ?? []) {
      const [id, at, dev, cc, fresh] = Array.isArray(r) ? r : [];
      if (!isShareId(id) || !known.has(id) || !isAt(at) || typeof dev !== 'string' || typeof cc !== 'string' || !/^([A-Z]{2})?$/.test(cc) || (fresh !== 0 && fresh !== 1)) {
        out.skipped++;
        continue;
      }
      const w = this.io.sql.exec('INSERT OR IGNORE INTO share_visit (id, at, dev, cc, fresh) VALUES (?, ?, ?, ?, ?)', id, at, DEVS.has(dev) ? dev : 'other', cc, fresh) as { rowsWritten?: number };
      if (w.rowsWritten !== 0) out.share_visit++;
    }
    return out;
  }
}

const DEVS = new Set<string>(['iphone', 'ipad', 'android', 'mac', 'windows', 'other']);

/** Every trail photo standing (img.ts hikePicBook), by trail, oldest first: one read of the `hike_pic` rows
 *  (events_type_person), made once a source (a share's build). */
function standingPics(sql: Sql, rec: RowRec): Map<string, SharePicIn[]> {
  const by = hikePicsBySlug(hikePicBook(sql, rec));
  return new Map([...by].map(([slug, l]) => [slug, l.map((p) => ({ id: p.id, at: p.at, slug: p.slug, img: p.img, th: p.th, w: p.w, h: p.h }))]));
}

/** The trails' reads (contract/share.ts ShareSource): the hikes standing (one read of the `hike` rows,
 *  events_type_person), a trail's photos (standingPics); each other one row by its slot (the events' unique index): a
 *  hike's track, a trail's chosen cover, its start time. A row that isn't one is none. */
function trailReads(sql: Sql, rec: RowRec): Omit<ShareSource, 'pack' | 'calendar'> {
  let bySlug: Map<string, SharePicIn[]> | undefined;
  const data = (type: string, slot: string): Rec | null => {
    const r = sql.exec<{ data: string }>('SELECT data FROM events WHERE slot = ? AND type = ?', slot, type).toArray()[0];
    return r ? rec(r.data, type) : null;
  };
  return {
    hikes: () => {
      const out: (Rec & { id: string; name: string; area: string })[] = [];
      for (const r of sql.exec<{ data: string }>("SELECT data FROM events WHERE type = 'hike' AND slot IS NOT NULL").toArray()) {
        const x = rec(r.data, 'hike'), op = x && hikeOpOf(x);
        if (op && !op.rm) out.push(op);
      }
      return out;
    },
    track: (id) => {
      const d = data('hike_trk', `hike_trk|${id}`), t = d && hikeTrkOf(d);
      return t ? { v: t.v, len: t.len, pts: t.pts, wpts: t.wpts } : null;
    },
    trailPics: (slug) => (bySlug ??= standingPics(sql, rec)).get(slug) ?? [],
    cover: (slug) => {
      const d = data('hike_cover', `hike_cover|${slug}`);
      return (d && hikeCoverOf(d)?.pic) ?? null;
    },
    start: (slug) => {
      const d = data('hike_start', `hike_start|${slug}`);
      return (d && hikeStartOf(d)?.hm) ?? null;
    }
  };
}

// ---------------------------------------------------------------- the Worker's gate

/** The Worker's own stop for the friends' routes (per isolate): once the record says the day's budget is spent, every
 *  later `POST /share` and `GET /share/p/…` is refused here (busy 503) until the next Tokyo day, no object asked. */
export class ShareStop {
  private until = 0;
  constructor(private readonly now: () => number = Date.now) {}
  get shut(): boolean {
    return this.now() < this.until;
  }
  /** The record said `spent`: shut until Tokyo's next midnight. */
  spent(): void {
    this.until = tokyoMidnightAfter(this.now());
  }
}

/** The gate's verdict for a request (gate.ts gateOf, bound to its route): null through, 503 the day, 429 the network. */
type Gate = (ip: string) => 503 | 429 | null;

/** `POST /share` (no key): refused off the friends' origins (`allowed`: SHARE_ORIGINS; 403; an Origin is required: a
 *  page's fetch always sends one), the preflight and other methods as corsRoute's; busy (503) while `stop` is shut,
 *  busy (503, 429) when `gate` says so (gate.ts); a body over SHARE_READ_MAX characters, not JSON, or without a token
 *  of the token's shape is GONE here, with no request to the record. Else the record's answer (`read`; `spent`: `stop`
 *  shut for the day), `no-store`. */
export async function shareRoute(req: Request, allowed: string, read: (i: ShareReadIn) => Promise<{ status: number; reply: ShareReadReply; spent?: true }>, gate?: Gate, stop?: ShareStop): Promise<Response> {
  if (!req.headers.get('Origin')) return new Response('forbidden', { status: 403 });
  const headers = corsRoute(req, allowed, 'Content-Type');
  if (headers instanceof Response) return headers;
  const json: (reply: ShareReadReply, status?: number) => Response = jsonReply(headers);
  if (stop?.shut) return json(BUSY, 503);
  // (the account's day or this network past the gate's (gate.ts): busy, before the body and the record)
  const shut = gate?.(req.headers.get('CF-Connecting-IP') ?? '');
  if (shut) return json(BUSY, shut);
  // (read no further than the cap, a body without a Content-Length too)
  const text = await textCapped(req, SHARE_READ_MAX);
  if (text === null) return json(GONE);
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return json(GONE);
  }
  if (!isRec(b) || !isShareToken(b.t)) return json(GONE);
  const cf = (req as Request & { cf?: { country?: unknown } }).cf;
  try {
    const r = await read({ t: b.t, self: b.self === true, ip: req.headers.get('CF-Connecting-IP') ?? '', ua: req.headers.get('User-Agent') ?? '', cc: typeof cf?.country === 'string' ? cf.country : '' });
    if (r.spent) stop?.spent();
    return json(r.reply, r.status);
  } catch {
    return json(BUSY, 503);
  }
}

/** `POST /share/mark` (no key; text/plain JSON `{t, m, c}`): refused off the friends' origins as shareRoute (403; an
 *  Origin required; POST only), busy (503) while `stop` is shut, busy (503, 429) when `gate` says so; then the body
 *  (CAL_MARK_BODY_MAX characters): over it `bad` (400); not JSON or without a token of the token's shape GONE `off`
 *  (200); a bad member or cells (isCalMemberId, calCellsOf) `bad` (400): none of these asks the record. Else the
 *  record's answer (`mark`: 200 ok, stale or gone; 429/503 busy, `spent` shutting `stop`), `no-store`. */
export async function shareMarkRoute(req: Request, allowed: string, mark: (i: ShareMarkIn) => Promise<ShareMarkOut>, gate?: Gate, stop?: ShareStop): Promise<Response> {
  if (!req.headers.get('Origin')) return new Response('forbidden', { status: 403 });
  const headers = corsRoute(req, allowed, 'Content-Type');
  if (headers instanceof Response) return headers;
  const json: (reply: CalMarkReply, status?: number) => Response = jsonReply(headers);
  if (stop?.shut) return json(BUSY, 503);
  const ip = req.headers.get('CF-Connecting-IP') ?? '';
  const shut = gate?.(ip);
  if (shut) return json(BUSY, shut);
  const text = await textCapped(req, CAL_MARK_BODY_MAX);
  if (text === null) return json(BAD_MARK, 400);
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return json(GONE_MARK);
  }
  if (!isRec(b) || !isShareToken(b.t)) return json(GONE_MARK);
  const c = calCellsOf(b.c);
  if (!isCalMemberId(b.m) || !c) return json(BAD_MARK, 400);
  try {
    const r = await mark({ t: b.t, m: b.m, c, ip });
    if (r.spent) stop?.spent();
    return json(r.reply, r.status);
  } catch {
    return json(BUSY, 503);
  }
}

/** `GET /share/p/<token>/<key>/<n>?s=th|full` (no key; contract/share.ts sharePicPath): an `<img>`'s request (no
 *  Origin) or a page's on the friends' origins (CORS), any other origin 403; GET or HEAD; a path or `s` that isn't one
 *  404 here; busy (503, `Retry-After`) while `stop` is shut or the gate says so (gate.ts: its picture minute); else the
 *  record's answer (ShareCore.pic: 200 the picture `private, max-age=86400`; 404; 503, `spent` shutting `stop`).
 *  Unlogged. */
export async function sharePicRoute(req: Request, allowed: string, get: (a: SharePicAsk) => Promise<SharePicOut>, gate?: Gate, stop?: ShareStop): Promise<Response> {
  const origin = req.headers.get('Origin');
  if (origin && !originAllowed(origin, allowed)) return new Response('forbidden', { status: 403 });
  const url = new URL(req.url);
  return picRoute(req, corsOf(origin, allowed) ?? {}, sharePicOf(url.pathname, url.searchParams.get('s')), {
    shut: () => (stop?.shut ? 503 : (gate?.(req.headers.get('CF-Connecting-IP') ?? '') ?? null)),
    get: async (a) => {
      const r = await get(a);
      if (r.status === 200) return r;
      if ('spent' in r && r.spent) stop?.spent();
      return r.status === 404 ? null : 'busy';
    },
    cache: 'private, max-age=86400'
  });
}
