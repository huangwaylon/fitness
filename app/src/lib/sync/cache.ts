// The snapshot cache: the rows the model reads, kept in IndexedDB (no 5 MB localStorage ceiling, no stringify of
// megabytes per refresh) and merged incrementally with `since` replies. A changed data revision (`rev`:
// another epoch: the record rebuilt, docs/backend.md#revision) drops it and fetches everything. When IndexedDB is unavailable the cache lives in memory for the
// session (reported).
import type { Who } from '#lib/types.ts';
import { DATE_RE, isWho, SNAPSHOT_PAGE, type EventRow, type SnapshotReply, type SnapshotRows, type Wallets } from '#lib/contract/api.ts';
import { emptyRows, maxAt, mergeRows } from '#lib/model/snapshot.ts';
import { compactRows } from '#lib/model/compact.ts';
import { finalMs, lastLockAt } from '#lib/model/state.ts';
import { weekKeyOf } from '#lib/time/dates.ts';
import { getKey, getStoredMe, reportStorageProblem, storeMe } from './storage.ts';
import { post, type ApiResult } from './transport.ts';
import { ledgersAt, newestLedgers, newestWallets } from './wallets.ts';
import type { FieldWire, Ledgers } from '#lib/contract/ledger.ts';
import { caught } from '#lib/quiet.ts';
import type { EarlyRead } from './cacheEarly.ts';

export interface SnapshotCache {
  v: 1;
  /** Who the rows were fetched for (`G`: the guest's, without the からだ rows). */
  me: Who;
  rows: SnapshotRows;
  /** Max server `at` seen: the next `since`. */
  since: string | null;
  /** The server's data revision these rows were fetched under. */
  rev?: string;
  /**
   * Client time the row set last lost rows (compaction, or a full fetch). With `rev` it keys the earnings of
   * locked weeks (`model/bells.ts` lockedWeeks; `reduce(…, rev)` counts rows up to a cutoff, which only holds while rows are only added).
   */
  rowsAt?: number;
  /** The week lock (`lastLockAt`) the rows were last compacted through: a poll compacts again only past a newer one. */
  compactedAt?: number;
  /** Server clock − client clock at the last fetch (ms). */
  skewMs: number;
  /** Client time of the last successful fetch (ms). */
  fetchedAt: number;
  /** Demo only (never persisted): queued events may name their sender (`person`). */
  demo?: true;
  /** The relay's かいがら wallets (docs/backend.md#the-wallet), each person's highest `seq` heard (a snapshot's, an
   *  ack's: addWallets); none from an older relay (a rollback: model/shop.ts folds the rows then). */
  wallets?: Wallets;
  /** The relay's stored ledgers (docs/backend.md#the-ledger), each part's highest `seq` heard (a snapshot's, an ack's:
   *  addLedgers); none from an older relay (model/shop.ts and model/tally.ts fold the rows then). */
  ledgers?: Ledgers;
  /** The relay's stored field (docs/backend.md#the-ledger), its highest `seq` heard (a snapshot's, an ack's:
   *  addField); none from an older relay (the phones show only their unsent farm rows then: model/farm.ts). */
  field?: FieldWire;
}

/**
 * The small `meta` record (everything but the rows, written on every refresh) and the rows in segments: each tab's
 * rows in order, SEG_ROWS a record (`seg:<tab>:<unique>`, listed in the meta). Rows only grow at the end between
 * compactions, so a save rewrites only the segments from the first one that changed: the last, partly filled one on
 * a usual poll (≤ ~300 KB, where one record of every row was 4–13 MB at years 1–3 with the meal log). The meta and the
 * segments it lists are written in one transaction, so a reader sees one consistent set. Anything else in the store
 * (an older layout: it's a cache) reads as no cache, and the next save clears it.
 */
const DB_NAME = 'island';
const STORE = 'cache';
const META = 'meta';
const SEG = 'seg:';
/** A new segment's key is never one in use, by this page or another (another tab of the app: its meta then lists
 *  segments this one may have deleted, read as no cache: fetched again, never as other rows). */
const SESSION = `${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 4).toString(36)}.`;
let segN = 0;
/** Rows a segment holds (~60 KB of metrics, ~300 KB of meal log events). */
export const SEG_ROWS = 1000;

type Tab = keyof SnapshotRows;
const TABS: readonly Tab[] = ['metrics', 'events'];
/** One tab's segments as written: their keys and rows (the same row objects as the cache's). */
type Segments = { key: string; rows: readonly unknown[] }[];
/** The `meta` record: the cache without its rows, and the segments that hold them. */
type Meta = Omit<SnapshotCache, 'v' | 'rows'> & { v: 3; segs: Record<Tab, string[]> };

let idb: IDBFactory | null = typeof indexedDB !== 'undefined' ? indexedDB : null;
let db: Promise<IDBDatabase | null> | null = null;
/** The cache as last loaded or saved (`undefined`: not loaded yet). The source of truth in this session. */
let mem: SnapshotCache | null | undefined;
/** The segments known to be on disk, per tab (null: unknown, or an older layout there: the next save writes all). */
let disk: Record<Tab, Segments> | null = null;
/** Segments on disk the meta doesn't list (another tab's, a write cut short): deleted by the next save. */
let orphans: string[] = [];
let loading: Promise<SnapshotCache | null> | null = null;
/** Writes in order (a clear after a save must not be overtaken by it). */
let writes: Promise<unknown> = Promise.resolve();

/** Tests: swap IndexedDB (`fake-indexeddb`), forgetting what this session loaded. */
export function configureCache(o: { indexedDB: IDBFactory | null }): void {
  idb = o.indexedDB;
  db = null;
  current = null;
  mem = undefined;
  disk = null;
  orphans = [];
  loading = null;
  writes = Promise.resolve();
  void takeEarly()?.then((e) => e?.db.close());
}

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => {
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise<IDBDatabase | null>((ok) => {
    if (!idb) return ok(null);
    let r: IDBOpenDBRequest;
    try {
      r = idb.open(DB_NAME, 1);
    } catch (e) {
      reportStorageProblem(e);
      return ok(null);
    }
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(keep(r.result));
    r.onerror = () => {
      reportStorageProblem(r.error);
      ok(null);
    };
    r.onblocked = () => ok(null);
  });
  return db;
}

/** The connection open() handed out last (a close of an older one leaves a newer one alone). */
let current: IDBDatabase | null = null;
/** A connection as this module's: closed for a newer version's page, or by the browser itself (WebKit's storage
 *  process lost while the app was away: every request on it fails after; R9c M10): the next read opens it again, not
 *  this closed one. */
function keep(d: IDBDatabase): IDBDatabase {
  current = d;
  const drop = () => void (current === d && ((current = null), (db = null)));
  d.onversionchange = () => (d.close(), drop());
  d.onclose = drop;
  return d;
}
/** A request on a connection the browser has closed under us (no close event seen yet). */
const deadConnection = (e: unknown): boolean => e instanceof DOMException && (e.name === 'InvalidStateError' || e.name === 'UnknownError');

/** The read hooks.client.ts began (cacheEarly.ts readEarly), handed over once (null: none begun, or taken already). */
function takeEarly(): Promise<EarlyRead | null> | null {
  const w = globalThis as { __islandCache?: Promise<EarlyRead | null> | null };
  const e = w.__islandCache ?? null;
  w.__islandCache = null;
  return e;
}

/** The read hooks.client.ts began, taken once: its connection kept as this module's, its records
 *  returned (null: none begun, or it failed: loadCache reads them itself). */
async function earlyRecords(): Promise<[unknown, IDBValidKey[], unknown[]] | null> {
  const e = await takeEarly();
  if (!e) return null;
  if (db) e.db.close();
  else db = Promise.resolve(keep(e.db));
  return e.all;
}

/** One transaction over the store: every request `run` makes commits together, or none does. */
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => T, retried = false): Promise<T> {
  const d = await open();
  if (!d) throw new Error('no IndexedDB');
  let t: IDBTransaction;
  try {
    t = d.transaction(STORE, mode);
  } catch (e) {
    // (a dead connection: opened again, once)
    if (retried || !deadConnection(e)) throw e;
    if (current === d) (current = null), (db = null);
    return tx(mode, run, true);
  }
  const out = run(t.objectStore(STORE));
  await new Promise<void>((ok, fail) => {
    t.oncomplete = () => ok();
    t.onerror = () => fail(t.error);
    t.onabort = () => fail(t.error ?? new DOMException('aborted', 'AbortError'));
  });
  return out;
}

const validMeta = (m: unknown): m is Meta => {
  const x = m as Meta | null;
  return !!x && isWho(x.me) && x.v === 3 && TABS.every((t) => Array.isArray(x.segs?.[t]));
};

/** The rows the meta's segments hold, and the segments (null: one is missing: the set isn't whole, start over). */
function fromSegments(meta: Meta, keys: IDBValidKey[], values: unknown[]): { rows: SnapshotRows; segs: Record<Tab, Segments> } | null {
  const byKey = new Map(keys.map((k, i) => [String(k), values[i]]));
  const segs = { metrics: [], events: [] } as Record<Tab, Segments>;
  for (const t of TABS) {
    for (const key of meta.segs[t]) {
      const r = byKey.get(key);
      if (!Array.isArray(r)) return null;
      segs[t].push({ key, rows: r });
    }
  }
  const rows = { metrics: segs.metrics.flatMap((x) => x.rows), events: segs.events.flatMap((x) => x.rows) } as SnapshotRows;
  return { rows, segs };
}

/** The cached snapshot (from IndexedDB once per session): the `meta` and its segments. */
export function loadCache(): Promise<SnapshotCache | null> {
  if (mem !== undefined) return Promise.resolve(mem);
  loading ??= (async () => {
    let c: SnapshotCache | null = null;
    let onDisk: Record<Tab, Segments> | null = null;
    let stray: string[] = [];
    try {
      const [meta, keys, values] = (await earlyRecords()) ?? await tx('readonly', (s) => {
        // The store holds the cache's records only: every one at once (the meta and its segments).
        const all = Promise.all([req(s.get(META)), req(s.getAllKeys()), req(s.getAll())]);
        all.catch(() => {}); // a failed read fails the transaction, which is what's awaited
        return all;
      });
      if (validMeta(meta)) {
        const got = fromSegments(meta, keys, values);
        if (got) {
          const { v: _v, segs: _s, ...rest } = meta;
          c = { ...rest, v: 1, rows: got.rows };
          onDisk = got.segs;
          const listed = new Set([...meta.segs.metrics, ...meta.segs.events]);
          stray = keys.map(String).filter((k) => k.startsWith(SEG) && !listed.has(k));
        }
      }
    } catch {
      // No IndexedDB (or it failed): start empty, kept in memory.
    }
    if (mem === undefined) { // a save or clear while loading wins
      mem = c;
      disk = onDisk;
      orphans = stray;
    }
    return mem;
  })();
  return loading;
}

/**
 * A tab's segments for `rows`: those on disk that still hold the same rows in the same place are kept, the rest
 * written anew from there (SEG_ROWS each; a partly filled last one kept is refilled, so segments stay full).
 */
function plan(rows: readonly unknown[], old: Segments, tab: Tab): { segs: Segments; write: Segments } {
  let pos = 0;
  let k = 0;
  for (; k < old.length; k++) {
    const seg = old[k].rows;
    if (pos + seg.length > rows.length || seg.some((r, i) => rows[pos + i] !== r)) break;
    pos += seg.length;
  }
  if (k === old.length && pos === rows.length) return { segs: old, write: [] };
  if (k && old[k - 1].rows.length < SEG_ROWS) pos -= old[--k].rows.length;
  const segs = old.slice(0, k);
  const write: Segments = [];
  for (; pos < rows.length; pos += SEG_ROWS) write.push({ key: `${SEG}${tab}:${SESSION}${(segN++).toString(36)}`, rows: rows.slice(pos, pos + SEG_ROWS) });
  return { segs: [...segs, ...write], write };
}

async function put(c: SnapshotCache): Promise<boolean> {
  const { v: _v, rows, demo: _demo, ...rest } = c;
  const known = disk;
  const metaOf = (segs: Record<Tab, Segments>): Meta => ({ ...rest, v: 3, segs: { metrics: segs.metrics.map((x) => x.key), events: segs.events.map((x) => x.key) } });
  /** The segments on disk once it commits. */
  const out: { segs?: Record<Tab, Segments> } = {};
  try {
    await tx('readwrite', (s) => {
      // the meta read inside this transaction: another tab of the app may have saved since this one last did (its meta
      // listing its own segments, mine deleted), so what this tab knows of the disk holds only while the meta is as it
      // left it; else every segment is written anew (a save keeping segments gone was a cache read as none)
      const r = s.get(META);
      r.onsuccess = () => {
        const same = !!known && validMeta(r.result) && TABS.every((t) => sameKeys(r.result.segs[t], known[t]));
        const plans = TABS.map((t) => plan(rows[t], same ? known![t] : [], t));
        const segs = (out.segs = { metrics: plans[0].segs, events: plans[1].segs });
        const meta = metaOf(segs);
        if (!same) s.clear(); // what is on disk is unknown, another tab's, or an older layout: replace it all
        else {
          const live = new Set([...meta.segs.metrics, ...meta.segs.events]);
          for (const t of TABS) for (const x of known![t]) if (!live.has(x.key)) s.delete(x.key);
          for (const k of orphans) s.delete(k);
        }
        for (const p of plans) for (const x of p.write) s.put(x.rows, x.key);
        s.put(meta, META);
      };
    });
    if (!out.segs) return false;
    disk = out.segs;
    orphans = [];
    return true;
  } catch (e) {
    if (idb) reportStorageProblem(e);
    return false;
  }
}

/** Whether a meta's segment list is the one known (the same keys in order). */
const sameKeys = (keys: readonly string[], segs: Segments): boolean => keys.length === segs.length && segs.every((x, i) => x.key === keys[i]);

/**
 * Keep `c` (in memory at once; on disk in order). Only the meta is written unless the rows changed, and then only
 * the segments from the first changed row on (an empty poll keeps the same rows object). Resolves false if it could
 * not be stored (already reported).
 */
export function saveCache(c: SnapshotCache): Promise<boolean> {
  mem = c;
  const p = writes.then(() => (mem === c ? put(c) : true));
  writes = p;
  return p;
}

/** Resolves once every save and clear so far reached the disk (or failed). */
export const cacheWritten = (): Promise<void> => writes.then(() => undefined);

/** Forget the cache (pairing as someone else, or a resync). */
export function clearCache(): Promise<void> {
  mem = null;
  const p = writes.then(async () => {
    disk = null;
    orphans = [];
    try {
      await tx('readwrite', (s) => s.clear());
    } catch {
      /* nothing stored */
    }
  });
  writes = p;
  return p;
}

type Reply = { me: Who; now: string; rev: string; rows: Partial<SnapshotRows>; wallets?: Wallets; ledgers?: Ledgers; field?: FieldWire };

/** The wallets after a snapshot reply: its own on a whole fetch (an epoch's), else the newest of both; none when it
 *  brought rows (or everything) without any, as only an older relay answers so (a rollback: the phone folds again). */
function walletsAfter(same: SnapshotCache | null, reply: Reply): Wallets | undefined {
  if (reply.wallets) return same ? newestWallets(same.wallets, reply.wallets) : reply.wallets;
  const brought = (reply.rows.metrics?.length ?? 0) + (reply.rows.events?.length ?? 0) > 0;
  return !same || brought ? undefined : same.wallets;
}

/** The stored ledgers after a snapshot reply: its own on a whole fetch, else each part's newest; none when the reply
 *  has none (an older relay's, a rollback: every relay since has them on each snapshot, if empty). */
function ledgersAfter(same: SnapshotCache | null, reply: Reply): Ledgers | undefined {
  if (!reply.ledgers) return undefined;
  return same ? newestLedgers(same.ledgers ?? {}, reply.ledgers) : reply.ledgers;
}

/** The stored field after a snapshot reply: the newer of the cache's and the reply's (none in it: unchanged); none when
 *  the reply has no `ledgers` (an older relay's). */
const fieldAfter = (same: SnapshotCache | null, reply: Reply): FieldWire | undefined => (reply.ledgers ? newerField(same?.field, reply.field) : undefined);

/** The newer of two stored fields: the higher `seq`, `b`'s on a tie; one of an older relay's shape (not a plot list,
 *  contract/farm.ts fieldJson) never kept over the other. */
function newerField(a: FieldWire | undefined, b: FieldWire | undefined): FieldWire | undefined {
  if (!b || !Array.isArray(b.v)) return a;
  return !a || !Array.isArray(a.v) || b.seq >= a.seq ? b : a;
}

/** The stored field an op's ack carried (store/live.ts) into the cache at once, beside the ledgers the cache has. */
export function addField(f: FieldWire): SnapshotCache | null {
  const c = mem;
  if (!c) return null;
  if (!c.ledgers) return c;
  const field = newerField(c.field, f);
  if (field === c.field) return c;
  const next = { ...c, field };
  void saveCache(next);
  return next;
}

/** The ledger parts an op's ack carried (store/live.ts) into the cache at once, each part's newest; only beside a
 *  ledger the cache has (a snapshot's first). Returns the cache, or null when there is none. */
export function addLedgers(l: Ledgers): SnapshotCache | null {
  const c = mem;
  if (!c) return null;
  if (!c.ledgers) return c;
  const ledgers = newestLedgers(c.ledgers, l);
  if (ledgers === c.ledgers) return c;
  const next = { ...c, ledgers };
  void saveCache(next);
  return next;
}

/** The wallets an op's ack carried (store/live.ts) into the cache at once: each person's newest. Returns the cache,
 *  or null when there is none. */
export function addWallets(w: Wallets): SnapshotCache | null {
  const c = mem;
  if (!c) return null;
  const wallets = newestWallets(c.wallets, w);
  if (wallets === c.wallets) return c;
  const next = { ...c, wallets };
  void saveCache(next);
  return next;
}

/** The wallets let go: an ack of an event that may move one came without any, as only an older relay (a rollback)
 *  answers so; the phone folds the rows again (model/shop.ts). Returns the cache, or null when there is none. */
export function dropWallets(): SnapshotCache | null {
  const c = mem;
  if (!c?.wallets) return c ?? null;
  const { wallets: _w, ...next } = c;
  void saveCache(next);
  return next;
}

/**
 * My events the record just stored, as the rows it holds (its `at`), into the cache at once: no re-read after an ack.
 * `since` stays where it was, so the next poll still brings everything written after it (these rows again too: the
 * merge keeps one). Returns the cache, or null when there is none.
 */
export function addOwnRows(rows: EventRow[]): SnapshotCache | null {
  const c = mem;
  if (!c) return null;
  const merged = mergeRows(c.rows, { events: rows });
  if (merged === c.rows) return c;
  const next = { ...c, rows: merged };
  void saveCache(next);
  return next;
}

/** The later of two `since` values (ISO instants; null = none). */
const laterAt = (a: string | null, b: string | null): string | null => (a === null ? b : b === null || Date.parse(a) >= Date.parse(b) ? a : b);

/**
 * Merge a snapshot reply into the cache (pure; exported for tests). `prev` null: the reply is everything. Metrics of
 * locked weeks are compacted to the rows the model still reads (model/compact.ts: ~90% fewer at year 3, views
 * identical). Compaction is a fixed point, so a poll runs it again only when it could drop something: a week locked
 * since the last one, or the reply brought metric rows of a locked week (a late sync). Skipping it is always safe.
 */
export function applySnapshot(prev: SnapshotCache | null, reply: Reply, clientNow: number): SnapshotCache {
  const same = prev && prev.me === reply.me ? prev : null;
  const merged = mergeRows(same?.rows ?? emptyRows(), reply.rows);
  const serverNow = Date.parse(reply.now);
  const lock = Number.isNaN(serverNow) ? null : lastLockAt(serverNow);
  const late = (reply.rows.metrics ?? []).some((r) => DATE_RE.test(String(r[2])) && finalMs(weekKeyOf(String(r[2]))) <= serverNow);
  const compact = lock !== null && (!same || late || (same.compactedAt ?? -Infinity) < lock);
  // (with the stored ledger, the shop's old rows too, and with the stored field the farm's: model/compact.ts ledgerHistory)
  const ledgers = ledgersAfter(same, reply), field = fieldAfter(same, reply);
  const rows = compact ? compactRows(merged, serverNow, !!ledgers, !!field) : merged;
  const compactedAt = compact ? lock! : same?.compactedAt;
  const rowsAt = !same || rows !== merged ? clientNow : same.rowsAt;
  // `since` from the rows before compaction: the newest of what was seen and what this reply adds.
  // (and the ledgers' parts and the field the reply brought: a change of one alone, no row with it, is seen once)
  const since = laterAt(same ? laterAt(same.since, maxAt({ metrics: reply.rows.metrics ?? [], events: reply.rows.events ?? [] })) : maxAt(merged), laterAt(ledgersAt(reply.ledgers), reply.field?.at ?? null));
  const wallets = walletsAfter(same, reply);
  return {
    v: 1, me: reply.me, rows, since, rev: reply.rev, ...(compactedAt === undefined ? {} : { compactedAt }), rowsAt, ...(wallets ? { wallets } : {}), ...(ledgers ? { ledgers } : {}), ...(field ? { field } : {}),
    skewMs: Number.isNaN(serverNow) ? (prev?.skewMs ?? 0) : serverNow - clientNow,
    fetchedAt: clientNow
  };
}

let fetching: Promise<ApiResult<{ cache: SnapshotCache }>> | null = null;
/** The one follow-up fetch `fresh` callers wait for while a request is in flight. */
let again: Promise<ApiResult<{ cache: SnapshotCache }>> | null = null;

/**
 * Fetch rows since the last seen `at` (everything on first run, or when `rev` changed: a new epoch), merge and persist. Overlapping
 * callers share the request in flight, so two replies never merge from the same stale cache. `fresh`: the caller
 * needs rows written before now (the re-read after an ack), so a request already in flight (it may have been answered
 * before the write) is followed by one more, shared by every such caller.
 */
export function refreshSnapshot(clientNow: () => number = Date.now, fresh = false): Promise<ApiResult<{ cache: SnapshotCache }>> {
  if (fetching && fresh) {
    return (again ??= fetching.then(() => {
      again = null;
      return refreshSnapshot(clientNow);
    }));
  }
  if (fetching) return fetching;
  const p = fetchSnapshot(clientNow);
  fetching = p;
  // cleared however it settles: a rejected request must not be handed to every later caller
  void p.finally(() => {
    if (fetching === p) fetching = null;
  }).catch(() => {});
  return p;
}

async function fetchSnapshot(clientNow: () => number): Promise<ApiResult<{ cache: SnapshotCache }>> {
  try {
    return await fetchAndMerge(clientNow);
  } catch (e) {
    // a malformed reply (mergeRows throws) or a storage failure: report it as a failed sync, never a stuck one
    console.warn('snapshot refresh failed', e);
    caught(e, 'snapshot');
    return { ok: false, error: 'unavailable', detail: String(e) };
  }
}

/** No cap on a fetch's pages but a runaway's (every metric row of Apple Health is kept, never compacted on the record: a fixed
 *  200 pages, 800k rows, would have failed a new phone's first fetch some years on): a page whose `next` came before
 *  fails the fetch, and past this many (400M rows: the phone's memory goes first) it stops. */
const RUNAWAY_PAGES = 100_000;
type SnapshotOk = Extract<SnapshotReply, { ok: true }>;

/**
 * The snapshot after `since` (null: everything), every page of it (docs/backend.md#api: `page`, the reply's `next` as
 * the next `after`), as one reply: the pages' rows together, the last page's `now`. Nothing is applied until all of
 * them are in, so a fetch that fails midway leaves the cache as it was; a new epoch between two pages starts over,
 * whole. A record from before paging answers every row at once (no `next`). `fseq`: the stored field's `seq` the cache
 * holds (0: none), so the relay sends the field whenever it's another, whatever `since` says (a cache from before the
 * field was served, 2026-11-25: its `since` past the field's last change, it never heard of it). `rev`: the cache's
 * epoch, said with `since` (2026-12-10): a relay in another answers the head alone, no rows read, and this fetches
 * everything (fetchAndMerge's `stale`).
 */
async function fetchPages(since: string | null, fseq = 0, rev?: string): Promise<ApiResult<SnapshotOk & { whole: boolean }>> {
  let from = since;
  for (let attempt = 0; attempt < 2; attempt++, from = null) {
    const metrics: SnapshotRows['metrics'] = [], events: SnapshotRows['events'] = [];
    let after: string | undefined, first: SnapshotOk | null = null, wallets: Wallets | undefined, ledgers: Ledgers | undefined, field: FieldWire | undefined;
    const seen = new Set<string>();
    let n = 0;
    for (; n < RUNAWAY_PAGES; n++) {
      const r = await post<SnapshotOk>('snapshot', { ...(from ? { since: from, fseq, ...(rev ? { rev } : {}) } : {}), page: SNAPSHOT_PAGE, ...(after ? { after } : {}) });
      if (!r.ok) return r;
      // a new epoch (or another person) under the fetch: over again, whole
      if (first && (r.rev !== first.rev || r.me !== first.me)) break;
      after = typeof r.next === 'string' ? r.next : undefined;
      if (after !== undefined && seen.has(after)) return { ok: false, error: 'unavailable', detail: 'a snapshot cursor came twice' };
      if (after !== undefined) seen.add(after);
      // one page: as it came (the merge checks it)
      if (!first && !after) return { ...r, whole: !from };
      first ??= r;
      if (!Array.isArray(r.rows?.metrics) || !Array.isArray(r.rows.events)) throw new Error('a malformed snapshot page');
      metrics.push(...r.rows.metrics);
      events.push(...r.rows.events);
      // (each page with rows says the wallets: the newest of them)
      wallets = newestWallets(wallets, r.wallets);
      // (the ledgers on the last page, read with its rows)
      ledgers = newestLedgers(ledgers, r.ledgers);
      field = newerField(field, r.field);
      if (!after) return { ...r, rows: { metrics, events }, ...(wallets ? { wallets } : {}), ...(ledgers ? { ledgers } : {}), ...(field ? { field } : {}), whole: !from };
    }
    if (n === RUNAWAY_PAGES) return { ok: false, error: 'unavailable', detail: 'too many snapshot pages' };
  }
  return { ok: false, error: 'unavailable', detail: 'the epoch changed during the fetch' };
}

async function fetchAndMerge(clientNow: () => number): Promise<ApiResult<{ cache: SnapshotCache }>> {
  const key = getKey();
  const prev = await loadCache();
  const me = getStoredMe();
  const since = prev && (!me || prev.me === me) ? prev.since : null;
  let r = await fetchPages(since, prev?.field?.seq, prev?.rev);
  // Start over when the record is in another epoch than these rows were cached in (a restore), or when the key answers for someone
  // else: a `since` page merged into nothing would pass for the whole history.
  const stale = r.ok && since && prev && (r.whole || r.rev !== prev.rev || r.me !== prev.me);
  if (stale && !(r.ok && r.whole)) r = await fetchPages(null);
  // Paired again while this was in flight: the reply belongs to the old key, so neither its rows nor its `me` may
  // overwrite what pairing just reset (the refresh pairing starts fetches for the new key).
  if (getKey() !== key) return { ok: false, error: 'unavailable', detail: 'paired again during the fetch' };
  if (!r.ok) return r;
  // onto the cache as it is now: my own rows the record stored meanwhile (addOwnRows) are in it, `since` unmoved
  const base = mem && prev && mem.me === prev.me && mem.since === prev.since ? mem : prev;
  const cache = applySnapshot(since && !stale ? base : null, r, clientNow());
  void saveCache(cache);
  if (getStoredMe() !== r.me) storeMe(r.me);
  return { ok: true, cache };
}
