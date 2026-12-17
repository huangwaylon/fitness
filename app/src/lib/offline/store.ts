// The map areas saved on this phone, in IndexedDB (docs/backend.md "Service worker" › Offline):
// the page writes them (save.ts), the worker answers a tile or a plan's file from them first (service-worker/index.ts
// serveTile: savedFile); IndexedDB, not the Cache API, whose cold first call costs by the origin's total entries (an
// OpenFreeMap trip is up to 3,000 tiles). One database of its own (never blobCache's 'island-files': its upgrade drops a store it doesn't list):
//   files  {a, u, b, t, v, n}: area id, the tile's key (paths.ts tileKey) or the file's URL, the body (an ArrayBuffer:
//          WebKit refuses a Blob in a private or ephemeral session's IndexedDB, a buffer it keeps), its type, the
//          OpenFreeMap build it is (null: an unversioned source), its bytes; keyed [a, u], indexed by u (any area's copy
//          answers: an area keeps the build it was saved at, either is a right tile)
//   areas  the area's record: its manifest, its name, and `have` (each stored key's build), so a resume reads one row,
//          never every tile
// No page state here: the worker imports it. A database that can't be had (private mode, an error): no area, every
// lookup a miss, a save refused (save.ts).
import type { L } from '#lib/contract/pack.ts';
import type { Source } from './plan.ts';

/** An area's record (the `areas` store): what the save buttons show, and what a resume needs. */
export interface AreaRec {
  id: string;
  source: Source;
  /** OpenFreeMap's weekly build the tiles are (`20261101_080013_pt`); null for USGS and GSI (unversioned). */
  tileVersion: string | null;
  /** The plan's tiles. */
  tiles: number;
  /** Those stored, and those the host had none of (a 404 or an empty 204: done, nothing to keep). */
  stored: number;
  empty: string[];
  /** Bytes stored. */
  bytes: number;
  done: boolean;
  /** When it was (last) saved, ms. */
  at: number;
  /** Its name as the save button had it. */
  name: L;
  /** Each stored key (a tile's or a file's): the build it is (null: unversioned, or a file) and its bytes. */
  have: Record<string, { v: string | null; n: number }>;
}
type FileRow = { a: string; u: string; b: ArrayBuffer; t: string; v: string | null; n: number };

const OFFLINE_DB = 'island-offline';
const V = 1;

let factory: IDBFactory | null = typeof indexedDB !== 'undefined' ? indexedDB : null;
let db: Promise<IDBDatabase | null> | null = null;
/** The connection `db` resolved to (null: none yet, or let go). */
let cur: IDBDatabase | null = null;
/** Tests: another IndexedDB (fake-indexeddb), or none. */
export function configureOffline(idb: IDBFactory | null): void {
  factory = idb;
  db = null;
  cur = null;
  asks = new Map();
}
function open(): Promise<IDBDatabase | null> {
  if (db) return db;
  // (an open that throws at once: no database this time, the next ask tries again; its catch runs inside the
  // executor, before `db` holds the promise, so the reset is here)
  let thrown = false;
  const p = new Promise<IDBDatabase | null>((ok) => {
    if (!factory) return ok(null);
    try {
      const r = factory.open(OFFLINE_DB, V);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: ['a', 'u'] }).createIndex('u', 'u');
        if (!d.objectStoreNames.contains('areas')) d.createObjectStore('areas', { keyPath: 'id' });
      };
      r.onsuccess = () => {
        const d = r.result;
        // (a newer page's version, or the browser closing it: the next ask opens it again; a connection already let go,
        // one txn() opened again over, its late close never drops the new one)
        cur = d;
        const drop = () => void (cur === d && ((cur = null), (db = null)));
        d.onversionchange = () => (d.close(), drop());
        d.onclose = drop;
        ok(d);
      };
      r.onerror = r.onblocked = () => ((db = null), ok(null));
    } catch {
      thrown = true;
      ok(null);
    }
  });
  db = thrown ? null : p;
  return p;
}
const done = (t: IDBTransaction) => new Promise<void>((ok, no) => ((t.oncomplete = () => ok()), (t.onerror = t.onabort = () => no(t.error ?? new DOMException('aborted', 'AbortError')))));
const result = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
/** Every key of an area, [a, u] for any u (an array sorts after every string). */
const areaRange = (a: string) => IDBKeyRange.bound([a, ''], [a, []]);

/** A request on a connection the browser has closed under us (no close event seen yet: WebKit's storage process lost). */
const deadConnection = (e: unknown): boolean => e instanceof DOMException && (e.name === 'InvalidStateError' || e.name === 'UnknownError');

/** A transaction, a dead connection opened again once (as sync/cache.ts's); null: no database. */
async function txn(stores: string | string[], mode: IDBTransactionMode, retried = false): Promise<IDBTransaction | null> {
  const d = await open();
  if (!d) return null;
  try {
    return d.transaction(stores, mode);
  } catch (e) {
    if (retried || !deadConnection(e)) throw e;
    if (cur === d) (cur = null), (db = null);
    return txn(stores, mode, true);
  }
}

async function need(stores: string | string[]): Promise<IDBTransaction> {
  const x = await txn(stores, 'readwrite');
  if (!x) throw new DOMException('no IndexedDB', 'InvalidStateError');
  return x;
}

/** One file of an area (a tile under its key, a plan's file under its URL), replaced if there. Throws on a refusal
 *  (QuotaExceededError: the save stops, saying so). */
export async function putFile(a: string, u: string, b: Blob, t: string, v: string | null): Promise<void> {
  // (the body read first: a transaction ends at the first await that isn't its own)
  const buf = await b.arrayBuffer();
  const x = await need('files');
  x.objectStore('files').put({ a, u, b: buf, t, v, n: buf.byteLength } satisfies FileRow);
  await done(x);
}

/** An area's files dropped (a tile its plan no longer has). */
export async function dropFiles(a: string, us: readonly string[]): Promise<void> {
  if (!us.length) return;
  const x = await need('files');
  const s = x.objectStore('files');
  for (const u of us) s.delete([a, u]);
  await done(x);
}

/** An area's record, or null (none, or no database). */
export async function areaRec(id: string): Promise<AreaRec | null> {
  try {
    const x = await txn('areas', 'readonly');
    return x ? (((await result(x.objectStore('areas').get(id))) as AreaRec | undefined) ?? null) : null;
  } catch {
    return null;
  }
}

export async function putArea(r: AreaRec): Promise<void> {
  const x = await need('areas');
  x.objectStore('areas').put(r);
  await done(x);
}

/** Every area's record (none: no database). Throws on a failed read: never "every area gone". */
export async function allAreas(): Promise<AreaRec[]> {
  const x = await txn('areas', 'readonly');
  return x ? ((await result(x.objectStore('areas').getAll())) as AreaRec[]) : [];
}

/** An area gone: its record and every file of it, in one transaction. */
export async function deleteArea(id: string): Promise<boolean> {
  try {
    const x = await txn(['areas', 'files'], 'readwrite');
    if (!x) return false;
    x.objectStore('areas').delete(id);
    x.objectStore('files').delete(areaRange(id));
    await done(x);
    return true;
  } catch {
    return false;
  }
}

// ---- the worker's side: a tile (or a plan's file) from any saved area ----

let asks = new Map<string, ((r: FileRow | undefined) => void)[]>();
/** The asks made in one task share a transaction (a map's burst of tiles at once), as blobCache's do. */
async function flush(): Promise<void> {
  const batch = asks;
  asks = new Map();
  const answer = (k: string, r: FileRow | undefined) => batch.get(k)!.forEach((f) => f(r));
  try {
    const x = await txn('files', 'readonly');
    if (!x) return batch.forEach((_, k) => answer(k, undefined));
    const ix = x.objectStore('files').index('u');
    for (const k of batch.keys()) {
      const g = ix.get(k);
      g.onsuccess = () => answer(k, g.result as FileRow | undefined);
      g.onerror = (e) => (e.preventDefault(), answer(k, undefined));
    }
  } catch {
    batch.forEach((_, k) => answer(k, undefined));
  }
}

/** The saved copy of a tile (its paths.ts tileKey) or a plan's file (its URL), from any area; undefined: none. */
export async function savedFile(key: string): Promise<Response | undefined> {
  const r = await new Promise<FileRow | undefined>((ok) => {
    const q = asks.get(key);
    if (q) return void q.push(ok);
    asks.set(key, [ok]);
    if (asks.size === 1) queueMicrotask(() => void flush());
  });
  return r && r.b instanceof ArrayBuffer ? new Response(r.b, { status: 200, headers: { 'content-type': r.t || 'application/octet-stream', 'x-island-bytes': String(r.n) } }) : undefined;
}
