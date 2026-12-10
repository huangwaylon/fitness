// Saving a map area ahead (offline phase B, docs/backend.md "Service worker" › Offline): the page fetches a plan's tiles
// (plan.ts) itself, as the maps do (WebKit's service worker never sees MapLibre's worker's fetches: one code path), into
// the saved areas' IndexedDB store (store.ts), its record beside them. The worker serves those first (index.ts
// serveTile: savedFile). Polite: OpenFreeMap 4 at a time, USGS and GSI 2 with a pause after each tile. Resumable: a
// tile the record has is skipped. Whole or said so: the tiles that failed are asked again up to 3 times, then the
// record says `done: false` (「一部のみ」, a retry). The plan's own files (a trail's net file) go into the same area
// under their URL, asked again as the tiles are; the worker answers them from there when it has no other copy
// (index.ts). An area from before 12-10 (a Cache API cache, `island-offline-<id>`) is moved over by moveOldArea. Pure
// but for the injected fetch and the store (save.test.ts runs it on fake-indexeddb).
import { OPENFREEMAP, SAVED_MANIFEST, SAVED_PREFIX, SAVE_HEADER, isSavedArea, tileKey } from '../../service-worker/caches.ts';
import type { Plan, Source } from './plan.ts';
import { areaRec, deleteAreaFiles, dropFiles, putArea, putFile, type AreaRec } from './store.ts';
import type { L } from '#lib/contract/pack.ts';
import { quiet } from '#lib/quiet.ts';

/** An area's record (store.ts), mirrored in localStorage (areas.svelte.ts: an area the browser evicted is still
 *  listed, 「消えました」). */
export type Manifest = AreaRec;

const TILE_URL: Record<Source, string> = {
  ofm: '', // the TileJSON's (its week's build)
  usgs: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
  gsi: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png'
};
export const TILEJSON_URL = `https://${OPENFREEMAP}/planet`;
/** At once, per host (OpenFreeMap's ask: ≤ 4; the agencies' servers 2, a pause after each). */
const PARALLEL: Record<Source, number> = { ofm: 4, usgs: 2, gsi: 2 };
const PAUSE_MS: Record<Source, number> = { ofm: 0, usgs: 150, gsi: 150 };
/** Passes over the tiles that failed, after the first, with a wait before each. */
const RETRY_WAITS = [1000, 3000, 8000];
/** The record written every this many tiles (a save cut off resumes from there). */
const WRITE_EVERY = 25;

const fill = (tpl: string, k: string) => {
  const [z, x, y] = k.split('/');
  return tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
};
/** The week's build in OpenFreeMap's tile URL template. */
const buildOf = (tpl: string): string | null => /\/planet\/([\w.-]+)\/\{z\}/.exec(tpl)?.[1] ?? null;

export interface SaveDeps {
  fetch: typeof fetch;
  /** The worker controls the page: the save header is answered there (else the page's fetch goes as it is). */
  controlled: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** A plan's file (a path under static/) as the URL the page fetches it at (the app's: staticUrl, absolute). */
  fileUrl?: (path: string) => string;
  /** The area's name, kept on its record. */
  name?: L;
}
export interface Progress {
  done: number;
  total: number;
  bytes: number;
}

export const readManifest = (id: string): Promise<Manifest | null> => areaRec(id);

/** The TileJSON's tile template and its build (through the worker, which keeps a copy: tileJsonFetch). */
async function tileJson(d: SaveDeps, signal: AbortSignal): Promise<{ tpl: string; build: string; body: Blob }> {
  const res = await d.fetch(TILEJSON_URL, { credentials: 'omit', signal });
  if (!res.ok) throw new Error(`tilejson ${res.status}`);
  const body = await res.blob();
  const tpl = (JSON.parse(await body.text()) as { tiles?: string[] }).tiles?.[0] ?? '';
  const build = buildOf(tpl);
  if (!build) throw new Error('tilejson: no build');
  return { tpl, build, body };
}

/**
 * Save `plan` (or go on with it: the tiles stored are skipped). An OpenFreeMap area saved at another week's build is
 * fetched again whole (更新): each tile replaced in place as it comes, so an update cut short (the signal lost on a
 * ridge) leaves the old tiles serving where the new aren't yet, never a hole; the record knows each tile's build, so a
 * resume asks again only those of another build, and the area is `done` only once all are this build's. Another
 * source starts it again empty. A tile no longer in the plan (a trip's places changed) is dropped. Resolves with the
 * record (done or not); rejects if the TileJSON can't be had, the store refuses a write (full), or the signal aborts:
 * then every loop of it stops at once (R9c TR-L3: one that threw left the others downloading into the next save).
 */
export async function saveArea(plan: Plan, d: SaveDeps, onProgress: (p: Progress) => void = () => {}, signal?: AbortSignal): Promise<Manifest> {
  const stop = new AbortController();
  const sig = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const nap = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** A wait cut short by the signal (止める during a retry's 8 s wait stops at once). */
  const sleep = (ms: number): Promise<void> => {
    if (sig.aborted) return Promise.reject(sig.reason ?? new Error('aborted'));
    return new Promise<void>((ok, no) => {
      const off = () => no(sig.reason ?? new Error('aborted'));
      sig.addEventListener('abort', off, { once: true });
      void nap(ms).then(() => (sig.removeEventListener('abort', off), ok()));
    });
  };
  const now = d.now ?? Date.now;
  let tpl = TILE_URL[plan.source], build: string | null = null;
  let meta: Blob | null = null;
  if (plan.source === 'ofm') ({ tpl, build, body: meta } = await tileJson(d, sig));
  let old = await areaRec(plan.id);
  if (old && old.source !== plan.source) {
    await deleteAreaFiles(plan.id);
    old = null;
  }
  const prev = old && old.tileVersion === build ? old : null;
  const m: Manifest = { id: plan.id, source: plan.source, tileVersion: build, tiles: plan.tiles.length, stored: 0, empty: prev?.empty ?? [], bytes: 0, done: false, at: now(), name: d.name ?? old?.name ?? null, have: {} };

  // what's in already (a resume): this build's tiles of the plan counted and skipped; another build's kept serving till
  // replaced (listed as they are, so a stop now still knows them); one the plan no longer has dropped
  const keyOf = (k: string) => tileKey(new URL(fill(tpl, k)))!;
  const planKeys = new Set(plan.tiles.map(keyOf));
  const fileUrls = plan.files.map(d.fileUrl ?? ((p) => p));
  const have = new Set<string>(), drop: string[] = [];
  for (const [k, h] of Object.entries(old?.have ?? {})) {
    if (k === TILEJSON_URL) continue;
    if (fileUrls.includes(k)) {
      have.add(k);
      m.have[k] = h;
      continue;
    }
    if (!planKeys.has(k)) {
      drop.push(k);
      continue;
    }
    m.have[k] = h;
    if (h.v !== build) continue;
    have.add(k);
    m.stored++;
    m.bytes += h.n;
  }
  await dropFiles(plan.id, drop);
  if (meta) await putFile(plan.id, TILEJSON_URL, meta, 'application/json', null);
  const empty = new Set(m.empty);
  let todo = plan.tiles.filter((k) => !have.has(keyOf(k)) && !empty.has(k));
  let files = fileUrls.filter((u) => !have.has(u));
  const report = () => onProgress({ done: m.stored + empty.size, total: m.tiles, bytes: m.bytes });
  report();
  const write = () => putArea({ ...m, empty: [...empty], have: { ...m.have } });
  await write();

  /** A response's body, or null when the connection broke while it came (asked again, as a failed fetch). */
  async function bodyOf(res: Response): Promise<Blob | null> {
    try {
      return await res.blob();
    } catch (e) {
      if (sig.aborted) throw e;
      return null;
    }
  }
  let sinceWrite = 0;
  /** One tile: true once it's stored (or the host has none), false to ask again. */
  async function one(k: string): Promise<boolean> {
    const url = fill(tpl, k);
    let res: Response;
    try {
      res = await d.fetch(url, { credentials: 'omit', signal: sig, headers: d.controlled ? { [SAVE_HEADER]: '1' } : undefined });
    } catch (e) {
      if (sig.aborted) throw e;
      return false;
    }
    if (res.status === 404 || res.status === 204) {
      empty.add(k);
      return true;
    }
    if (!res.ok || res.type === 'opaque') return false;
    const body = await bodyOf(res);
    if (!body) return false;
    const key = keyOf(k);
    await putFile(plan.id, key, body, res.headers.get('content-type') ?? 'application/octet-stream', build);
    // (another build's copy replaced in place: it wasn't counted)
    m.have[key] = { v: build, n: body.size };
    m.stored++;
    m.bytes += body.size;
    if (++sinceWrite >= WRITE_EVERY) ((sinceWrite = 0), await write());
    return true;
  }
  /** The plan's files not stored yet (none there, a 404: nothing to keep). */
  async function filePass(urls: string[]): Promise<string[]> {
    const failed: string[] = [];
    for (const url of urls) {
      let res: Response;
      try {
        res = await d.fetch(url, { credentials: 'omit', signal: sig });
      } catch (e) {
        if (sig.aborted) throw e;
        failed.push(url);
        continue;
      }
      if (res.status === 404) continue;
      if (!res.ok) {
        failed.push(url);
        continue;
      }
      const body = await bodyOf(res);
      if (!body) {
        failed.push(url);
        continue;
      }
      await putFile(plan.id, url, body, res.headers.get('content-type') ?? 'application/json', null);
      m.have[url] = { v: null, n: body.size };
    }
    return failed;
  }
  async function pass(keys: string[]): Promise<string[]> {
    const failed: string[] = [];
    let i = 0;
    await Promise.all(Array.from({ length: PARALLEL[plan.source] }, async () => {
      while (i < keys.length) {
        if (sig.aborted) throw sig.reason ?? new Error('aborted');
        const k = keys[i++];
        if (!(await one(k))) failed.push(k);
        report();
        if (PAUSE_MS[plan.source]) await sleep(PAUSE_MS[plan.source]);
      }
    }));
    return failed;
  }
  try {
    files = await filePass(files);
    todo = await pass(todo);
    for (const wait of RETRY_WAITS) {
      if (!todo.length && !files.length) break;
      await sleep(wait);
      files = await filePass(files);
      todo = await pass(todo);
    }
  } finally {
    // (every loop stopped before the last write: none goes on writing into the next save of this area)
    stop.abort();
    m.empty = [...empty];
    m.done = todo.length === 0 && files.length === 0 && m.stored + empty.size >= m.tiles;
    if (!signal?.aborted) m.at = now();
    await quiet(write(), 'offline.manifest');
  }
  return { ...m, empty: [...empty] };
}

/** The area gone (its record and files). */
export const deleteArea = (id: string): Promise<boolean> => deleteAreaFiles(id);

// ---- areas saved before 12-10: a Cache API cache each, moved over ----

/** The ids of the areas still in their old caches. */
export const oldAreaIds = async (store: Pick<CacheStorage, 'keys'>): Promise<string[]> => (await store.keys()).filter(isSavedArea).map((n) => n.slice(SAVED_PREFIX.length));

/**
 * An old area's cache moved into the store: each tile and file copied (its build and bytes from its own headers, else
 * the manifest's), the record written from its manifest (named `name`), then the cache deleted. A move cut off (the
 * page hidden) leaves the cache as it was, the worker still answering from it, and is done again whole next time (a
 * copy is the same row put again). A cache with no manifest: false, left alone (areas.svelte.ts decides). Throws if
 * the store refuses (full: the cache kept).
 */
export async function moveOldArea(store: Pick<CacheStorage, 'open' | 'delete'>, id: string, name: L | null): Promise<boolean> {
  const cache = await store.open(`${SAVED_PREFIX}${id}`);
  const mres = await cache.match(SAVED_MANIFEST);
  if (!mres) return false;
  const old = (await mres.json()) as Omit<Manifest, 'have' | 'name'>;
  const have: Manifest['have'] = {};
  for (const r of await cache.keys()) {
    if (r.url === SAVED_MANIFEST) continue;
    const res = await cache.match(r);
    if (!res) continue;
    const b = await res.blob();
    const v = r.url === TILEJSON_URL ? null : (res.headers.get('x-island-build') ?? (r.url.endsWith('.pbf') ? old.tileVersion : null));
    await putFile(id, r.url, b, res.headers.get('content-type') ?? 'application/octet-stream', v);
    if (r.url !== TILEJSON_URL) have[r.url] = { v, n: Number(res.headers.get('x-island-bytes')) || b.size };
  }
  await putArea({ ...old, name, have });
  await store.delete(`${SAVED_PREFIX}${id}`);
  return true;
}
