// 共有 on the relay (docs/sharing.md; the contract app/src/lib/contract/share.ts): the record's `share`, `share_visit`
// and `share_seen` tables, the `/api` actions (share_list, share_make, share_set, share_visits), the visitor's keyless
// `POST /share` (the Worker's gate: shareRoute; the record's read: ShareCore.read) and a `trails` share's photos
// (`GET /share/p/…`: sharePicRoute, ShareCore.pic), the friends' day's budget (every share's reads together, and one
// share's), the day's salt for the visitors' hashes, the 03:00 sweep of ended links, and the backup's rows. Free of the
// Workers runtime (test/share.test.ts).
import { corsOf, corsRoute, originAllowed } from './auth.ts';
import { readCapped } from './body.ts';
import type { Sql } from './store.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { ISO_AT, isWho, type Fail, type Who } from '../../app/src/lib/contract/api.ts';
import { localDateAt, ZONE_OFFSET_MS } from '../../app/src/lib/contract/tokyo.ts';
import { hikeOpOf, hikeTrkOf } from '../../app/src/lib/contract/hike.ts';
import { hikeCoverOf, hikePicOf } from '../../app/src/lib/contract/hikePic.ts';
import {
  devOf, isBotUa, isShareId, isShareKind, isSharePreset, isShareRef, isShareToken, newShareId, newShareToken, shareExp, shareLabel, shareSnapshot, SHARE_KINDS, SHARE_MAKE_KINDS,
  SHARE_DAY_MAX, SHARE_ENDED_KEEP_MS, SHARE_LABEL_MAX, SHARE_LINK_DAY_MAX, SHARE_LIVE_MAX, SHARE_LIVE_PER_REF, SHARE_READ_MAX, SHARE_REPEAT_MS, SHARE_VISITS_KEPT, SHARE_VISITS_SHOWN,
  shareItemsOf, sharedTrailsBuild, sharePicOf, type ShareItems, type ShareAction, type ShareDev, type ShareKind, type ShareSource, type SharePicIn, type SharePicSize, type ShareReadReply,
  type ShareRow, type SharedTrailFiles, type ShareToday, type ShareVisit
} from '../../app/src/lib/contract/share.ts';

type Rec = Record<string, unknown>;

/** The tables (storeSchema.ts MIGRATIONS step 7; the `secret` and `items` columns: step 19, addShareStatic). */
export const SHARE_TABLES = [
  'CREATE TABLE IF NOT EXISTS share (id TEXT NOT NULL PRIMARY KEY, token TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, exp TEXT NOT NULL, off_at TEXT, views INTEGER NOT NULL DEFAULT 0, uniq INTEGER NOT NULL DEFAULT 0, first_at TEXT, last_at TEXT)',
  'CREATE INDEX IF NOT EXISTS share_ref ON share (kind, ref)',
  'CREATE TABLE IF NOT EXISTS share_visit (seq INTEGER PRIMARY KEY, id TEXT NOT NULL, at TEXT NOT NULL, dev TEXT NOT NULL, cc TEXT NOT NULL, fresh INTEGER NOT NULL, UNIQUE (id, at, dev, cc))',
  'CREATE INDEX IF NOT EXISTS share_visit_id ON share_visit (id, at)',
  'CREATE TABLE IF NOT EXISTS share_seen (id TEXT NOT NULL, h TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (id, h)) WITHOUT ROWID'
];

/** Two columns on `share` (2026-12-08, storeSchema.ts step 19): `items` (JSON: a `trails` share's, null on any other)
 *  and `secret`, unused (the encrypted publish it was for was dropped the same day: never read or written since, null
 *  on every new row; kept rather than dropped by a migration that would rewrite the table). Columns added: no row
 *  rewritten, nothing written but the schema. Each only once (a record that has it keeps it). */
export function addShareStatic(sql: Sql): void {
  const cols = new Set(sql.exec<{ name: string }>('PRAGMA table_info(share)').toArray().map((r) => r.name));
  if (!cols.has('secret')) sql.exec('ALTER TABLE share ADD COLUMN secret TEXT');
  if (!cols.has('items')) sql.exec('ALTER TABLE share ADD COLUMN items TEXT');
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

const SHARE_COLS = 'id, token, kind, ref, label, by, at, exp, off_at, views, uniq, first_at, last_at, items';
type ShareCols = { id: string; token: string; kind: string; ref: string; label: string; by: string; at: string; exp: string; off_at: string | null; views: number; uniq: number; first_at: string | null; last_at: string | null; items: string | null };
/** A share's items as stored, read back (its kind's check: one that fails, none). */
const itemsOf = (r: ShareCols): ShareItems => {
  if (!isShareKind(r.kind) || r.items === null) return [];
  try {
    return shareItemsOf(r.kind, JSON.parse(r.items)) ?? [];
  } catch {
    return [];
  }
};
const rowOf = (r: ShareCols): ShareRow => ({
  id: r.id, token: r.token, kind: r.kind as ShareKind, ref: r.ref, label: r.label, by: r.by, at: r.at, exp: r.exp, off: r.off_at,
  views: Number(r.views), uniq: Number(r.uniq), first: r.first_at, last: r.last_at,
  ...(r.items !== null ? { items: itemsOf(r) } : {})
});
/** Whether a kind's shares have items (`trails`). */
const hasItems = (kind: ShareKind): boolean => 'items' in SHARE_KINDS[kind];
const fail = (error: Fail['error'], detail?: string): Fail => (detail ? { ok: false, error, detail } : { ok: false, error });
const iso = (ms: number): string => new Date(ms).toISOString();

/** The visitor's read as the Worker hands it on: the token, `self` (a paired phone's), and what identifies the visitor
 *  for the day's hash only (never kept): the IP and the UA; the country (`cf.country`). */
/** `k`: the kinds the asking page shows (the app's /s: trip, trips); a link of another kind answers `off`, uncounted. */
export interface ShareReadIn { t: string; self: boolean; k?: ShareKind[]; ip: string; ua: string; cc: string }
/** Why a read wasn't a visit, or `counted` (the log's `share` `why`). */
type ReadWhy = 'counted' | 'off' | 'expired' | 'bot' | 'self' | 'repeat' | 'busy' | 'bad';
/** `spent`: the friends' day's budget is used up (the Worker refuses the rest of the day itself). */
export interface ShareReadOut { status: number; reply: ShareReadReply; why: ReadWhy; kind?: ShareKind; spent?: true }
/** A shared photo asked for (sharePicOf's). */
export interface SharePicAsk { t: string; key: string; n: number; s: SharePicSize }
/** Its answer: the picture (200), 404 (no such share, photo or picture; an ended share's), 503 (the day's budget,
 *  `spent`, or the share's). */
export type SharePicOut = { status: 200; type: string; bytes: Uint8Array } | { status: 404 | 503; spent?: true };

/** The answer to an unknown token, a turned-off link and a malformed body alike. */
export const GONE: ShareReadReply = { ok: false, error: 'gone', why: 'off' };
const BUSY: ShareReadReply = { ok: false, error: 'busy' };

/** An address as the limits key it: an IPv4 one whole, an IPv6 one by its first 64 bits (one subscriber's network). */
export function ipNet(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::') as [string, string | undefined];
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/** SHA-256 of the parts (joined by a newline), its first 8 bytes as hex. */
async function hash8(...parts: string[]): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('\n'))));
  return Array.from(d.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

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
  source?: Pick<ShareSource, 'pack'>;
  version?: () => string;
  /** A trail photo's picture (img.ts HIKE's `hike_img`), or null. */
  himg?(id: string): { type: string; bytes: Uint8Array } | null;
  /** The object's own small storage (storage.kv): the friends' day (ShareDay), one key. None: memory only. */
  kv?: { get<T>(k: string): T | undefined; put<T>(k: string, v: T): void };
  /** The friends' reads a Tokyo day (default SHARE_DAY_MAX). */
  dayMax?: number;
  /** `share.budget` (warn): the day's budget reached, once a day. */
  log?(e: 'share.budget', d: { n: number; max: number }): void;
}

/** The friends' day as kept (the object's kv, one key): its Tokyo date, the reads counted (`POST /share` and the
 *  photos alike), each share's (by id), whether `share.budget` was said. Written on every friends' read: the object is
 *  let go after a short idle, so a count kept in memory alone came back short (12-08: 2 of ~8). One row written a
 *  read, at most the day's budget; a share's own count rides along with the next (a restart may lose its last one). */
interface ShareDay { day: string; n: number; per: Record<string, number>; told: boolean }
const DAY_KEY = 'share_day';
/** A `trails` share's snapshot and its photos' pictures, held (a trail row kept, or this long: built again). At most
 *  TRAILS_HELD shares held (the oldest let go). */
const TRAILS_HOLD_MS = 10 * 60_000;
const TRAILS_HELD = 8;

/** The event types a `trails` snapshot reads (trailReads): one kept, the held snapshots are built again. */
const TRAIL_TYPES: readonly string[] = ['hike', 'hike_trk', 'hike_pic', 'hike_cover'];

/** The meta key of the day's salt: `{day, s}` (a Tokyo date, 32 random bytes as hex). */
const SALT = 'share_salt';

export class ShareCore {
  /** The day's salt, as meta keeps it. */
  private salt: { day: string; s: string } | null = null;
  /** The reads' counts in memory (a restart forgets them: the limits keep the bill quiet, nothing more). */
  private all = { minute: 0, n: 0 };
  private visitors = { minute: 0, n: new Map<string, number>() };
  private misses = { hour: 0, n: new Map<string, number>() };
  /** Visits counted this hour per network and link (SHARE_COUNTED_PER_NET_HOUR). */
  private counted = { hour: 0, n: new Map<string, number>() };
  /** Each kind's last snapshot and the version of the record it was built from (`trips`'). */
  private built = new Map<ShareKind, { v: string; data: Record<string, unknown> | null }>();
  /** The `trails` shares' held builds (by share id) and the trail rows' generation they were built at. */
  private trails = new Map<string, { gen: number; at: number; items: string; data?: Record<string, unknown> | null; files?: SharedTrailFiles }>();
  private gen = 0;
  /** The friends' day (ShareDay), as kept. */
  private day: ShareDay | null = null;

  constructor(private io: ShareIO) {}

  /** The record as a kind's snapshot reads it: the packing query (the io's) and the trails' reads (trailReads). */
  private get source(): ShareSource | null {
    return this.io.source ? { ...trailReads(this.io.sql), pack: (t) => this.io.source!.pack(t) } : null;
  }

  /** A kind's snapshot (contract/share.ts shareSnapshot), built again only when the record's data changed; one that
   *  can't be built is none (fail closed: never served). */
  snapshot(kind: ShareKind): Record<string, unknown> | null {
    if (!SHARE_KINDS[kind].reads.length) return shareSnapshot(kind);
    const v = this.io.version?.() ?? '';
    const held = this.built.get(kind);
    if (held && v && held.v === v) return held.data;
    let data: Record<string, unknown> | null;
    try {
      const src = this.source;
      data = src ? shareSnapshot(kind, src) : null;
    } catch {
      data = null;
    }
    this.built.set(kind, { v, data });
    return data;
  }

  /** A `trails` share's build (held: TRAILS_HOLD_MS, until a trail row is kept or its items change): its snapshot
   *  (shareSnapshot: the whitelist, the max; null fail closed) or its photos' pictures (sharedTrailsBuild), each built
   *  when first asked. */
  private trailsOf(r: ShareCols, what: 'data'): Record<string, unknown> | null;
  private trailsOf(r: ShareCols, what: 'files'): SharedTrailFiles;
  private trailsOf(r: ShareCols, what: 'data' | 'files'): Record<string, unknown> | null | SharedTrailFiles {
    const now = this.io.now(), items = r.items ?? '[]';
    let h = this.trails.get(r.id);
    if (!h || h.gen !== this.gen || h.items !== items || now - h.at > TRAILS_HOLD_MS) {
      this.trails.delete(r.id);
      if (this.trails.size >= TRAILS_HELD) this.trails.delete(this.trails.keys().next().value!);
      this.trails.set(r.id, (h = { gen: this.gen, at: now, items }));
    }
    const src = this.source;
    if (what === 'files') {
      if (!h.files) {
        try {
          h.files = src ? sharedTrailsBuild(src, itemsOf(r)).files : new Map();
        } catch {
          h.files = new Map();
        }
      }
      return h.files;
    }
    if (h.data === undefined) {
      try {
        h.data = src ? shareSnapshot('trails', src, itemsOf(r)) : null;
      } catch {
        h.data = null;
      }
    }
    return h.data;
  }

  /** The friends' day now (a new one at the day's turn, kept). */
  private today(now: number): ShareDay {
    const day = localDateAt(now);
    if (!this.day) {
      const k = this.io.kv?.get<ShareDay>(DAY_KEY);
      this.day = isRec(k) && k.day === day && typeof k.n === 'number' && isRec(k.per) ? { day, n: k.n, per: { ...k.per }, told: k.told === true } : null;
    }
    if (this.day?.day !== day) {
      this.day = { day, n: 0, per: {}, told: false };
      this.io.kv?.put(DAY_KEY, this.day);
    }
    return this.day;
  }
  private get dayMax(): number {
    return this.io.dayMax && this.io.dayMax > 0 ? this.io.dayMax : SHARE_DAY_MAX;
  }
  /** A friends' read against the day's budget: false (refused, uncounted) when it is used up; else counted, and the
   *  budget's reach said once (`share.budget`). */
  private charge(now: number): boolean {
    const d = this.today(now), max = this.dayMax;
    if (d.n >= max) return false;
    d.n++;
    if (d.n >= max && !d.told) {
      d.told = true;
      this.io.log?.('share.budget', { n: d.n, max });
    }
    this.io.kv?.put(DAY_KEY, d);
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
      case 'share_list': return this.list(b);
      case 'share_make': return this.make(me, b);
      case 'share_set': return this.set(b);
      case 'share_visits': return this.visits(b);
    }
  }

  /** A row of `type` kept (store.ts keep): a trail's, the held `trails` builds are built again when next asked. */
  wrote(type: string): void {
    if (TRAIL_TYPES.includes(type)) this.gen++;
  }

  private byId(id: string): ShareCols | undefined {
    return this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share WHERE id = ?`, id).toArray()[0];
  }

  /** The live links of a ref and in all (a revival or a new link must leave both under their caps). */
  private live(kind: string, ref: string, now: number): { ref: number; all: number } {
    const at = iso(now);
    const n = (q: string, ...b: string[]) => Number(this.io.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM share WHERE off_at IS NULL AND exp > ?${q}`, at, ...b).toArray()[0]?.n ?? 0);
    return { ref: n(' AND kind = ? AND ref = ?', kind, ref), all: n('') };
  }
  private underCaps(kind: string, ref: string, now: number): boolean {
    const l = this.live(kind, ref, now);
    return l.ref < SHARE_LIVE_PER_REF && l.all < SHARE_LIVE_MAX;
  }

  /** `share_list {kind, ref}`, or `{}`: every share of every kind (the 共有 page), with the friends' reads today. */
  private list(b: Rec): Rec & { ok: boolean } {
    if (b.kind === undefined && b.ref === undefined) return { ok: true, rows: this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share ORDER BY at DESC, id`).toArray().map(rowOf), today: this.todayCount() };
    if (!isShareKind(b.kind) || !isShareRef(b.kind, b.ref)) return fail('bad_request');
    const rows = this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share WHERE kind = ? AND ref = ? ORDER BY at DESC, id`, b.kind, b.ref).toArray().map(rowOf);
    return { ok: true, rows, today: this.todayCount() };
  }

  private make(me: Who, b: Rec): Rec & { ok: boolean } {
    if (!isShareKind(b.kind) || !SHARE_MAKE_KINDS.includes(b.kind) || !isShareRef(b.kind, b.ref) || !isSharePreset(b.days)) return fail('bad_request');
    if (b.label !== undefined && (typeof b.label !== 'string' || b.label.length > SHARE_LABEL_MAX * 4)) return fail('bad_request');
    // (a kind with items: required; any other: never)
    const items = hasItems(b.kind) ? shareItemsOf(b.kind, b.items) : b.items === undefined ? null : undefined;
    if (items === undefined || (hasItems(b.kind) && !items)) return fail('bad_request');
    const now = this.io.now();
    if (!this.underCaps(b.kind, b.ref, now)) return fail('bad_request', 'cap');
    const id = newShareId((x) => this.fill(x)), token = newShareToken((x) => this.fill(x));
    this.io.sql.exec('INSERT INTO share (id, token, kind, ref, label, by, at, exp, items) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, token, b.kind, b.ref, shareLabel(b.label), me, iso(now), shareExp(now, b.days), items ? JSON.stringify(items) : null);
    return { ok: true, row: rowOf(this.byId(id)!) };
  }
  private fill(b: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    b.set(this.rand(b.length));
    return b;
  }

  /** `share_set {id, days?, label?, off?, items?}`: a new expiry from now, a name, off or back on (a link coming back
   *  live must fit the caps), a `trails` share's items (its token unchanged: the link stays). */
  private set(b: Rec): Rec & { ok: boolean } {
    if (!isShareId(b.id)) return fail('bad_request');
    if (b.days !== undefined && !isSharePreset(b.days)) return fail('bad_request');
    if (b.label !== undefined && (typeof b.label !== 'string' || b.label.length > SHARE_LABEL_MAX * 4)) return fail('bad_request');
    if (b.off !== undefined && typeof b.off !== 'boolean') return fail('bad_request');
    const r = this.byId(b.id);
    if (!r) return fail('bad_request', 'no such link');
    const items = b.items === undefined ? undefined : isShareKind(r.kind) && hasItems(r.kind) ? shareItemsOf(r.kind, b.items) : null;
    if (items === null) return fail('bad_request');
    const now = this.io.now();
    const exp = b.days !== undefined ? shareExp(now, b.days) : r.exp;
    const off = b.off === true ? (r.off_at ?? iso(now)) : b.off === false ? null : r.off_at;
    const wasLive = r.off_at === null && Date.parse(r.exp) > now, isLive = off === null && Date.parse(exp) > now;
    if (isLive && !wasLive && !this.underCaps(r.kind, r.ref, now)) return fail('bad_request', 'cap');
    this.io.sql.exec('UPDATE share SET exp = ?, off_at = ?, label = ?, items = ? WHERE id = ?', exp, off, b.label !== undefined ? shareLabel(b.label) : r.label, items ? JSON.stringify(items) : r.items, r.id);
    return { ok: true, row: rowOf(this.byId(r.id)!) };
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
    const minute = Math.floor(now / 60_000), hour = Math.floor(now / 3_600_000);
    if (this.all.minute !== minute) this.all = { minute, n: 0 };
    if (this.visitors.minute !== minute) this.visitors = { minute, n: new Map() };
    if (this.misses.hour !== hour) this.misses = { hour, n: new Map() };
    const v = (this.visitors.n.get(vk) ?? 0) + 1;
    this.visitors.n.set(vk, v);
    if (v > SHARE_VISITOR_PER_MINUTE || (this.misses.n.get(vk) ?? 0) >= SHARE_MISSES_PER_HOUR) return true;
    return ++this.all.n > SHARE_READS_PER_MINUTE;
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
      this.misses.n.set(vk, (this.misses.n.get(vk) ?? 0) + 1);
      return { status: 200, reply: GONE, why: 'off' };
    }
    if (r.off_at !== null || (i.k && !i.k.includes(r.kind))) return { status: 200, reply: GONE, why: 'off', kind: r.kind };
    if (Date.parse(r.exp) <= now) return { status: 200, reply: { ok: false, error: 'gone', why: 'expired', exp: r.exp }, why: 'expired', kind: r.kind };
    if (!this.chargeLink(r.id, now)) return { status: 503, reply: BUSY, why: 'busy', kind: r.kind };
    const data = r.kind === 'trails' ? this.trailsOf(r, 'data') : this.snapshot(r.kind);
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
    const hour = Math.floor(now / 3_600_000), nk = `${vk}|${r.id}`;
    if (this.counted.hour !== hour) this.counted = { hour, n: new Map() };
    if ((this.counted.n.get(nk) ?? 0) >= SHARE_COUNTED_PER_NET_HOUR) return 'repeat';
    return this.io.tx(() => {
      const seen = this.io.sql.exec<{ at: number }>('SELECT at FROM share_seen WHERE id = ? AND h = ?', r.id, h).toArray()[0];
      if (seen && now - Number(seen.at) < SHARE_REPEAT_MS) return 'repeat';
      this.counted.n.set(nk, (this.counted.n.get(nk) ?? 0) + 1);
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
    const f = this.trailsOf(r, 'files').get(a.key)?.[a.n];
    const img = f ? this.io.himg?.(a.s === 'th' ? f.th : f.img) : null;
    return img ? { status: 200, type: img.type, bytes: img.bytes } : { status: 404 };
  }

  // ---------------------------------------------------------------- the sweep and the backup

  /** The 03:00 sweep: links ended (off or expired) over SHARE_ENDED_KEEP_MS ago deleted with their visits; the day's
   *  salt turned if it hasn't been. */
  sweep(): { n: number } {
    const now = this.io.now(), cut = iso(now - SHARE_ENDED_KEEP_MS);
    this.daySalt(now);
    return this.io.tx(() => {
      const ids = this.io.sql.exec<{ id: string }>('SELECT id FROM share WHERE min(coalesce(off_at, exp), exp) < ?', cut).toArray().map((r) => r.id);
      for (const id of ids) {
        this.io.sql.exec('DELETE FROM share_visit WHERE id = ?', id);
        this.io.sql.exec('DELETE FROM share_seen WHERE id = ?', id);
        this.io.sql.exec('DELETE FROM share WHERE id = ?', id);
      }
      return { n: ids.length };
    });
  }

  /** The backup's rows (not `share_seen`, not the salt, not the day's counts): `share` in its columns' order (`items`,
   *  JSON, last: null but on a `trails` share; `secret`, unused, not dumped), `share_visit` `[id, at, dev, cc, fresh]`. */
  dumpRows(): { share: unknown[][]; share_visit: unknown[][] } {
    const share = this.io.sql.exec<ShareCols>(`SELECT ${SHARE_COLS} FROM share ORDER BY at, id`).toArray()
      .map((r) => [r.id, r.token, r.kind, r.ref, r.label, r.by, r.at, r.exp, r.off_at, Number(r.views), Number(r.uniq), r.first_at, r.last_at, r.items]);
    const share_visit = this.io.sql.exec<{ id: string; at: string; dev: string; cc: string; fresh: number }>('SELECT id, at, dev, cc, fresh FROM share_visit ORDER BY seq').toArray()
      .map((v) => [v.id, v.at, v.dev, v.cc, Number(v.fresh)]);
    return { share, share_visit };
  }

  /** A dump's rows into the record (inside the load's transaction): a link by its id once (one held is kept as it
   *  is; a dump from before 2026-12-08 has no items), a `trails` one with its items well-formed, a visit once (its
   *  link, time, device and country). */
  load(rows: { share?: unknown[]; share_visit?: unknown[] }): { share: number; share_visit: number; skipped: number } {
    const out = { share: 0, share_visit: 0, skipped: 0 };
    const isAt = (v: unknown): v is string => typeof v === 'string' && ISO_AT.test(v);
    const atOrNull = (v: unknown) => v === null || isAt(v);
    const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
    for (const r of rows.share ?? []) {
      const [id, token, kind, ref, label, by, at, exp, off, views, uniq, first, last, itemsJson = null] = Array.isArray(r) ? (r as unknown[]) : [];
      if (!Array.isArray(r) || !isShareId(id) || !isShareToken(token) || !isShareKind(kind) || !isShareRef(kind, ref) || typeof label !== 'string' || !isWho(by) || !isAt(at) || !isAt(exp) || !atOrNull(off) || !count(views) || !count(uniq) || !atOrNull(first) || !atOrNull(last)) {
        out.skipped++;
        continue;
      }
      // (a kind with items: them, well-formed; any other: none)
      let items: ShareItems | null = null;
      try {
        items = typeof itemsJson === 'string' ? shareItemsOf(kind, JSON.parse(itemsJson)) : null;
      } catch {
        items = null;
      }
      if (hasItems(kind) ? !items : itemsJson !== null) {
        out.skipped++;
        continue;
      }
      const w = this.io.sql.exec('INSERT OR IGNORE INTO share (id, token, kind, ref, label, by, at, exp, off_at, views, uniq, first_at, last_at, items) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, token, kind, ref, shareLabel(label), by, at, exp, off as string | null, views as number, uniq as number, first as string | null, last as string | null, items ? JSON.stringify(items) : null) as { rowsWritten?: number };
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

/** Every trail photo standing (each slot's row: a removed one's is its removal), by trail, oldest first: one read of
 *  the `hike_pic` rows (events_type_person), made once a source (a share's build). */
function standingPics(sql: Sql): Map<string, SharePicIn[]> {
  const out = new Map<string, (SharePicIn & { at: number })[]>();
  for (const r of sql.exec<{ data: string }>("SELECT data FROM events WHERE type = 'hike_pic' AND slot IS NOT NULL").toArray()) {
    let op: ReturnType<typeof hikePicOf> = null;
    try {
      const x = JSON.parse(r.data) as unknown;
      op = isRec(x) ? hikePicOf(x) : null;
    } catch {
      op = null;
    }
    if (!op || op.rm) continue;
    const l = out.get(op.slug) ?? [];
    l.push({ id: op.id, at: op.at, slug: op.slug, img: op.img, th: op.th, w: op.w, h: op.h });
    out.set(op.slug, l);
  }
  for (const l of out.values()) l.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return out;
}

/** The trails' reads (contract/share.ts ShareSource), each one row by its slot (the events' unique index): a hike
 *  standing, its track, a trail's chosen cover; a trail's photos (standingPics). A row that isn't one is none. */
function trailReads(sql: Sql): Omit<ShareSource, 'pack'> {
  let bySlug: Map<string, SharePicIn[]> | undefined;
  const data = (type: string, slot: string): Rec | null => {
    const r = sql.exec<{ data: string }>('SELECT data FROM events WHERE slot = ? AND type = ?', slot, type).toArray()[0];
    if (!r) return null;
    try {
      const x = JSON.parse(r.data) as unknown;
      return isRec(x) ? x : null;
    } catch {
      return null;
    }
  };
  return {
    hike: (id) => {
      const d = data('hike', `hike|${id}`), op = d && hikeOpOf(d);
      return op && !op.rm ? op : null;
    },
    track: (id) => {
      const d = data('hike_trk', `hike_trk|${id}`), t = d && hikeTrkOf(d);
      return t ? { v: t.v, len: t.len, pts: t.pts, wpts: t.wpts } : null;
    },
    trailPics: (slug) => (bySlug ??= standingPics(sql)).get(slug) ?? [],
    cover: (slug) => {
      const d = data('hike_cover', `hike_cover|${slug}`);
      return (d && hikeCoverOf(d)?.pic) ?? null;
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
    const t = this.now();
    this.until = (Math.floor((t + ZONE_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - ZONE_OFFSET_MS;
  }
}
const DAY_MS = 86_400_000;

/** The gate's verdict for a request (gate.ts gateOf, bound to its route): null through, 503 the day, 429 the network. */
type Gate = (ip: string) => 503 | 429 | null;

/** `POST /share` (no key): refused off the friends' origins (`allowed`: SHARE_ORIGINS; 403; an Origin is required: a
 *  page's fetch always sends one), the preflight and other methods as corsRoute's; busy (503) while `stop` is shut,
 *  busy (503, 429) when `gate` says so (gate.ts); a body over SHARE_READ_MAX characters, not JSON, or without a token
 *  of the token's shape is GONE here, with no request to the record. Else the record's answer (`read`; `spent`: `stop`
 *  shut for the day), `no-store`. */
export async function shareRoute(req: Request, allowed: string, read: (i: ShareReadIn) => Promise<{ status: number; reply: ShareReadReply; spent?: true }>, gate?: Gate, stop?: ShareStop): Promise<Response> {
  if (!req.headers.get('Origin') || !corsOf(req.headers.get('Origin'), allowed)) return new Response('forbidden', { status: 403 });
  const headers = corsRoute(req, allowed, 'Content-Type');
  if (headers instanceof Response) return headers;
  const json = (reply: ShareReadReply, status = 200) => new Response(JSON.stringify(reply), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
  if (stop?.shut) return json(BUSY, 503);
  // (the account's day or this network past the gate's (gate.ts): busy, before the body and the record)
  const shut = gate?.(req.headers.get('CF-Connecting-IP') ?? '');
  if (shut) return json(BUSY, shut);
  // (read no further than the cap, a body without a Content-Length too)
  const bytes = await readCapped(req, SHARE_READ_MAX * 4);
  const text = bytes ? new TextDecoder().decode(bytes) : '';
  if (!bytes || text.length > SHARE_READ_MAX) return json(GONE);
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return json(GONE);
  }
  if (!isRec(b) || !isShareToken(b.t)) return json(GONE);
  const cf = (req as Request & { cf?: { country?: unknown } }).cf;
  try {
    const k = Array.isArray(b.k) && b.k.length && b.k.every(isShareKind) ? (b.k as ShareKind[]) : undefined;
    const r = await read({ t: b.t, self: b.self === true, ...(k ? { k } : {}), ip: req.headers.get('CF-Connecting-IP') ?? '', ua: req.headers.get('User-Agent') ?? '', cc: typeof cf?.country === 'string' ? cf.country : '' });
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
  const base = { ...corsOf(origin, allowed), Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' };
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method not allowed', { status: 405, headers: { ...base, Allow: 'GET' } });
  const busy = (status: number) => new Response('busy', { status, headers: { ...base, 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  const url = new URL(req.url), a = sharePicOf(url.pathname, url.searchParams.get('s'));
  if (!a) return new Response('not found', { status: 404, headers: { ...base, 'Cache-Control': 'no-store' } });
  if (stop?.shut) return busy(503);
  const shut = gate?.(req.headers.get('CF-Connecting-IP') ?? '');
  if (shut) return busy(shut);
  const r = await get(a).catch(() => ({ status: 503 as const }));
  if (r.status === 200) {
    return new Response(req.method === 'HEAD' ? null : (r.bytes as Uint8Array<ArrayBuffer>), {
      headers: { ...base, 'Content-Type': r.type, 'Content-Length': String(r.bytes.length), 'Cache-Control': 'private, max-age=86400' }
    });
  }
  if ('spent' in r && r.spent) stop?.spent();
  return r.status === 404 ? new Response('not found', { status: 404, headers: { ...base, 'Cache-Control': 'no-store' } }) : busy(503);
}
