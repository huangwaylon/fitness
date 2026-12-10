// The meal log's IO edge: the food data from static/food/ (scripts/food-data.ts), fetched when the food sheet first
// opens, never at install (service worker: cached on first use under its `?v=`, so it works offline after that).
// index.json first (past the HTTP cache: it names each file's version, fileV), then the core datasets and verify.json
// together; the lazy ones (the products, 30k by column, 4 MB; the chain menus, Kalori) only once asked for
// (`db.wantMore`: all at the search's first keystroke, a day's products; a chain menu's id shard: `db.wantIds`). A dataset that fails to load is left
// out (its items unsearchable) till a retry at its next chance brings it (`chance`: the caller's, ui-state/retry.ts
// nextChance; none: no retry; `db.onAdd` says when one comes in, the search searching again); only a missing
// index.json fails the load. Each is indexed a slice per task (db.ts SLICE), never a long frame.
import { addDataset, addVariant, emptyDb, FOOD_SCHEMA, fromFile, type FoodDb, type Timed } from './db.ts';
import { janShard } from './jan.ts';
import { kalShard, type KalShard } from './kal.ts';
import type { Dataset, FoodIndex, Item, Shipped, Verify } from './types.ts';
import type { Parsed } from './dataset.worker.ts';
import { memo, once } from '#lib/once.ts';
import { quiet, swallowed } from '#lib/quiet.ts';
import { staticUrl } from '#lib/staticUrl.ts';

/** index.json's and verify.json's fetch given up after this (the load waits on both: a dead connection that looks up
 *  kept the sheet loading, never at its retry state). */
const SMALL_TIMEOUT_MS = 15_000;
/** A failed dataset's retries (at its next chances) before it's left out for the session. */
const RETRIES = 4;

const url = (file: string, v?: string): string => `${staticUrl(`food/${file}`)}${v ? `?v=${encodeURIComponent(v)}` : ''}`;
/** A data file's `?v=`: its own (index.json's `files`). The service worker's foodFiles reads it the same way. */
const fileV = (index: FoodIndex, file: string): string => index.files[file];

async function json<T>(href: string, init?: RequestInit): Promise<T> {
  const res = await fetch(href, init);
  if (!res.ok) throw new Error(`${href}: ${res.status}`);
  return (await res.json()) as T;
}

/** Back to the event loop: a frame, a keystroke go first. */
const pause = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));

/** The parsing worker (null: none to be had, parse here) and the datasets it's parsing, by request id (each with its
 *  strings pool: interned). */
let parser: Worker | null | undefined;
const parsing = new Map<number, { items: Dataset['items']; pool: Map<string, string>; ok: (d: Dataset) => void; no: (e: Error) => void }>();

/** A slice's items, in: their repeated strings (a shop's id and name, a category, a trust mark) one copy each, not
 *  one per item as the structured clone makes them (the catalog with the chain menus' 18k items: 32.0 → 29.7 MB of
 *  heap, V8, 2026-11-13). */
function intern(items: Dataset['items'], into: Dataset['items'], pool: Map<string, string>): void {
  const one = (s: string): string => pool.get(s) ?? (pool.set(s, s), s);
  for (const it of items) {
    if (it.shop) it.shop = one(it.shop);
    if (it.brand) it.brand = one(it.brand);
    if (it.cat) it.cat = one(it.cat);
    if (it.est) it.est = one(it.est) as typeof it.est;
    into.push(it);
  }
}
let nextId = 0;
/** A crashed worker is started again once, this long after (the parses meanwhile here); a second crash: here for the
 *  session. */
export const PARSER_RESTART_MS = 2000;
let crashes = 0;

function startParser(): Worker | null {
  if (parser !== undefined || typeof Worker === 'undefined') return parser ?? null;
  try {
    parser = new Worker(new URL('./dataset.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return (parser = null);
  }
  parser.onmessage = (e: MessageEvent<Parsed>) => {
    const m = e.data;
    const p = parsing.get(m.id);
    if (!p) return;
    if ('items' in m) return intern(m.items, p.items, p.pool);
    parsing.delete(m.id);
    if ('head' in m) p.ok({ ...m.head, items: p.items });
    else p.no(new Error(m.error));
    // (nothing left to parse: let it go; a later dataset (the products, a retry) starts another)
    if (!parsing.size) {
      parser?.terminate();
      parser = undefined;
    }
  };
  // (a worker that can't start or run: what it was parsing fails, to be fetched again at its next chance, here till
  // the worker is started again: once, after PARSER_RESTART_MS; logged `swallow:food.parser`, `food.parserOff` the
  // second, for good)
  parser.onerror = parser.onmessageerror = () => {
    parser?.terminate();
    parser = null;
    for (const p of parsing.values()) p.no(new Error('food parser failed'));
    parsing.clear();
    swallowed(++crashes > 1 ? 'food.parserOff' : 'food.parser');
    if (crashes === 1) setTimeout(() => void (parser === null && (parser = undefined)), PARSER_RESTART_MS);
  };
  return parser;
}

/** A dataset file, fetched and parsed in the worker (its items' barcodes and search keys in), or here without one;
 *  `mine`: its catalog's parses in flight (by id), for its close; `keep`: its keys kept for the next open
 *  (dataset.worker.ts), a core dataset's: the core's ready to search waits on the worker (WebKit on a Mac, a reopen:
 *  ~55 → ~32 ms). Not a lazy one's: it waits on the page's indexing, so kept it came no sooner, and its first open
 *  wrote 1-1.5 MB (+190 ms). */
function fetchDataset(href: string, mine: Set<number>, keep: boolean): Promise<Dataset> {
  const w = startParser();
  if (!w) return json<Shipped>(href).then((f) => fromFile(byColumn(f, href)));
  const id = nextId++;
  mine.add(id);
  return new Promise<Dataset>((ok, no) => {
    parsing.set(id, { items: [], pool: new Map(), ok, no });
    w.postMessage({ id, href: new URL(href, location.href).href, keep });
  }).finally(() => mine.delete(id));
}

/** A dataset file by column, else an error (a file of another layout: left out like a failed fetch, logged
 *  `swallow:food.load`, never an empty dataset in silence). The worker's own check is the same. */
function byColumn(f: Shipped, href: string): Shipped {
  if (!Array.isArray(f?.cols?.id)) throw new Error(`${href}: not by column`);
  return f;
}

/** Parses let go (their catalog closed): out of `parsing` (a slice still coming finds nothing: dropped), failed, and the
 *  worker let go once nothing is left to parse. */
function cancelParses(ids: Iterable<number>): void {
  for (const id of [...ids]) {
    const p = parsing.get(id);
    if (!p) continue;
    parsing.delete(id);
    p.no(new Error('food load let go'));
  }
  if (!parsing.size && parser) {
    parser.terminate();
    parser = undefined;
  }
}

/** The barcode shards fetched this session, by name (each ~5 KB gzipped; the service worker keeps them across sessions). */
const shards = new Map<string, Promise<Map<string, Item>>>();

/** A shard's fetch waited for at most (a slow network: on to Open Food Facts, which says offline, never a hang). */
export const JAN_TIMEOUT_MS = 6000;

/** A code's food in the barcode shards (static/food/jan/: the codes beyond products.json), `db`'s version of them (kept
 *  in its `shard`); null when its shard hasn't it (or there are none). A fetch that fails (offline, or past JAN_TIMEOUT_MS) throws, and
 *  is asked again next time. */
export async function janItem(db: FoodDb, code: string): Promise<Item | null> {
  if (!db.jan || !/^\d{8,13}$/.test(code)) return null;
  const href = url(`jan/${janShard(code)}.json`, db.jan);
  const p = memo(shards, href, () => {
    const t0 = performance.now();
    return fetch(href, { signal: AbortSignal.timeout(JAN_TIMEOUT_MS) }).then(async (res) => {
      if (res.status === 404) return new Map<string, Item>();
      if (!res.ok) throw new Error(`${href}: ${res.status}`);
      const m = new Map(fromFile((await res.json()) as Shipped).items.map((it) => [it.jan ?? it.id.slice(4), it]));
      db.timed?.('jan', performance.now() - t0);
      return m;
    });
  });
  const it = (await p).get(code) ?? null;
  if (it) db.shard.set(it.id, it);
  return it;
}

/** The lazy datasets of `sources` (kalori's, the products') fetched ahead at a quiet moment, never parsed: the service
 *  worker keeps each (caches.ts foodFetch), so a phone that searches ごはん most days reads them from its cache at the
 *  first search (ui-state/featureUse.ts, island/sheetChunks.ts). */
export async function fetchFoodAhead(sources: readonly string[]): Promise<void> {
  const index = await json<FoodIndex>(url('index.json'), { cache: 'no-cache', signal: AbortSignal.timeout(SMALL_TIMEOUT_MS) });
  for (const d of index.datasets ?? []) {
    if (!d.lazy || !sources.includes(d.source)) continue;
    const res = await fetch(url(d.file, fileV(index, d.file)));
    await res.body?.cancel();
  }
}

/** Forget the shards fetched (tests). */
export const forgetShards = (): void => shards.clear();

/** The food data is a later layout than this app reads (index.json `schema` past FOOD_SCHEMA): nothing fetched; the
 *  deployed build reads it (dbHold asks Kit for it). */
export class NewerFoodData extends Error {}

/** `chance(n)`: when to fetch a failed dataset again (its `n`-th retry); none: it stays out. `timed`: each load's ms to
 *  searchable (the core datasets from index.json's fetch, a lazy one from being asked for, a barcode shard's fetch;
 *  a failed one never), kept on the catalog for the shards. */
export async function loadFoodDb(chance?: (n: number) => Promise<void>, timed?: Timed): Promise<FoodDb> {
  const t0 = performance.now();
  // (the worker started under index.json's fetch: its module and its kept keys' database opened by the time the
  // datasets are asked for; let go again if the load stops here)
  startParser();
  let index: FoodIndex;
  try {
    index = await json<FoodIndex>(url('index.json'), { cache: 'no-cache', signal: AbortSignal.timeout(SMALL_TIMEOUT_MS) });
    if (typeof index.schema === 'number' && index.schema > FOOD_SCHEMA) {
      swallowed('food.schema');
      throw new NewerFoodData(`food data schema ${index.schema}, this app reads ${FOOD_SCHEMA}`);
    }
    if (!index.files || typeof index.files !== 'object') throw new Error('food index.json without files');
  } catch (e) {
    cancelParses([]);
    throw e;
  }
  const db = emptyDb(index);
  db.timed = timed;
  // (its close: what's still loading dropped, never retried or added)
  const mine = new Set<number>();
  let closed = false;
  db.close = () => {
    closed = true;
    cancelParses(mine);
    // (the barcode shards' items, fetched for it: let go with it)
    shards.clear();
  };
  // One dataset indexed at a time, in slices, in the order they arrive: its keys built in the worker (or here, in its
  // slices: search.ts entryOf), its barcodes first.
  let indexing = Promise.resolve();
  // (a dataset that fails is fetched again at its next chance, a few times, and added when it comes; the load itself
  // never waits for it)
  const listeners = new Set<() => void>();
  db.onAdd = (f) => (listeners.add(f), () => void listeners.delete(f));
  // (a close stops an indexing at its next slice: the chain of slices would otherwise keep the catalog alive till done)
  const step = (): Promise<void> => (closed ? Promise.reject(new Error('food load let go')) : pause());
  const add = (meta: FoodIndex['datasets'][number], d: Dataset) =>
    closed ? undefined : (indexing = indexing.then(() => (closed ? undefined : addDataset(db, meta, d, step))).then(() => listeners.forEach((f) => f()), () => void (closed || swallowed('food.index'))));
  // (the log: once an incident, its first failure and, the retries spent, its giving up: `swallow:food.load` /
  // `food.gaveup`)
  const get = (meta: FoodIndex['datasets'][number]) =>
    closed ? Promise.reject(new Error('food load let go')) : fetchDataset(url(meta.file, fileV(index, meta.file)), mine, !meta.lazy);
  const again = (meta: FoodIndex['datasets'][number], n: number): void =>
    void chance?.(n).then(() => closed ? undefined : get(meta).then((d) => void add(meta, d), () => {
      if (closed) return;
      if (n < RETRIES) again(meta, n + 1);
      else swallowed('food.gaveup');
    }));
  // (true: in, false: failed, to come again at its next chance)
  const load = (meta: FoodIndex['datasets'][number]) =>
    get(meta).then((d) => add(meta, d)).then(() => true, () => {
      if (closed) return false;
      swallowed('food.load');
      again(meta, 0);
      return false;
    });
  const core = index.datasets.filter((d) => !d.lazy);
  const lazy = index.datasets.filter((d) => d.lazy);
  // all at once, added in the order they arrive (search ranks by match, not by file)
  const [verify] = await Promise.all([quiet(json<Verify>(url('verify.json', fileV(index, 'verify.json')), { signal: AbortSignal.timeout(SMALL_TIMEOUT_MS) }), 'food.verify', null), ...core.map((d) => load(d))]);
  db.verify = verify;
  timed?.('core', performance.now() - t0);
  // (each lazy dataset fetched once, when first wanted: all of them for a search, an entry's alone for a day with it)
  const asked = new Map<string, Promise<void>>();
  let waiting = 0;
  db.wantMore = (sources) => {
    const sets = lazy.filter((d) => !sources || sources.includes(d.source));
    for (const d of sets) {
      if (asked.has(d.file)) continue;
      waiting++;
      db.pending = true;
      const t1 = performance.now();
      const done = () => void (db.pending = --waiting > 0);
      asked.set(d.file, load(d).then((ok) => void (ok && !closed && timed?.(d.source, performance.now() - t1))).then(done, done));
    }
    return Promise.all(sets.map((d) => asked.get(d.file))).then(() => {});
  };
  // (a chain menu by its id: its id shard (kal/, ~11 KB; kal.ts), all under kalori.json's version: the runs' first ids
  // (at.json), then each shard, once for this catalog (one that fails: asked again next time), its items into `shard`
  // and their states into `variants`; `with`, the ones kept in another)
  const kalori = lazy.find((d) => d.source === 'kalori');
  const kalV = kalori && fileV(index, kalori.file);
  const kalAt = once(() => json<{ at: number[] }>(url('kal/at.json', kalV)).then((x): readonly number[] => x.at));
  const kalShards = new Map<number, Promise<void>>();
  const kept = new Map<string, string>();
  const kalFetch = (n: number): Promise<void> => {
    const href = url(`kal/${n}.json`, kalV);
    return memo(kalShards, n, () => json<KalShard>(href).then((f) => {
      if (closed) return;
      for (const it of fromFile(byColumn(f, href)).items) {
        if (db.byId.has(it.id)) continue;
        db.shard.set(it.id, it);
        addVariant(db, it);
      }
      for (const [id, vg] of Object.entries(f.with ?? {})) kept.set(id, vg);
    }));
  };
  const missing = (ids: readonly string[]) => ids.filter((id) => !db.byId.has(id) && !db.shard.has(id));
  const chain = async (ids: readonly string[]): Promise<void> => {
    const t1 = performance.now();
    const at = await kalAt();
    const shards = (of: readonly string[]) => Promise.all([...new Set(of.map((id) => kalShard(at, id)))].map(kalFetch));
    await shards(ids);
    // (one kept with its group in another shard: that one)
    await shards(missing(ids).flatMap((id) => kept.get(id) ?? []));
    if (closed) return;
    timed?.('kal', performance.now() - t1);
    listeners.forEach((f) => f());
  };
  db.wantIds = async (ids) => {
    const list = [...new Set(ids)];
    const kal = missing(list.filter((id) => id.startsWith('kal:')));
    // (the chain menus' file asked for already, or no shards (the dev server's build has none): the file)
    const byFile = kal.length > 0 && (!kalV || asked.has(kalori!.file));
    const sets = [...(list.some((id) => id.startsWith('off:')) ? ['off'] : []), ...(byFile ? ['kalori'] : [])];
    await Promise.allSettled([sets.length ? db.wantMore(sets) : null, kal.length && !byFile ? chain(kal).catch(() => db.wantMore(['kalori'])) : null]);
  };
  return db;
}
