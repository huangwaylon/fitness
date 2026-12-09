// Saving a map area ahead (offline phase B, docs/backend.md "Service worker" › Offline): the page fetches a plan's tiles
// (plan.ts) itself, as the maps do (WebKit's service worker never sees MapLibre's worker's fetches: one code path), into
// the area's own cache, `island-offline-<id>`, with its manifest. The worker serves those first (index.ts serveTile).
// Polite: OpenFreeMap 4 at a time, USGS and GSI 2 with a pause after each tile. Resumable: a tile already in the cache is
// skipped. Whole or said so: the tiles that failed are asked again up to 3 times, then the manifest says `done: false`
// (「一部のみ」, a retry). The plan's own files (a trail's net file) go into the same cache under their URL, asked again
// as the tiles are; the worker answers them from there when it has no other copy (index.ts). Pure but for the injected
// fetch and caches (save.test.ts runs it on fakes).
import { OPENFREEMAP, SAVED_MANIFEST, SAVED_PREFIX, SAVE_HEADER, isSavedArea, tileKey } from '../../service-worker/caches.ts';
import type { Plan, Source } from './plan.ts';
import { quiet } from '#lib/quiet.ts';

/** An area's record, in its cache (SAVED_MANIFEST) and mirrored in localStorage (registry.ts: an area Safari evicted
 *  is still listed, 「消えました」). */
export interface Manifest {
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
}

export const cacheOf = (id: string): string => `${SAVED_PREFIX}${id}`;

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

const fill = (tpl: string, k: string) => {
  const [z, x, y] = k.split('/');
  return tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
};
/** The week's build in OpenFreeMap's tile URL template. */
const buildOf = (tpl: string): string | null => /\/planet\/([\w.-]+)\/\{z\}/.exec(tpl)?.[1] ?? null;

type Store = Pick<CacheStorage, 'open' | 'delete' | 'has'>;
export interface SaveDeps {
  fetch: typeof fetch;
  caches: Store;
  /** The worker controls the page: the save header is answered there (else the page's fetch goes as it is). */
  controlled: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** A plan's file (a path under static/) as the URL the page fetches it at (the app's: staticUrl, absolute). */
  fileUrl?: (path: string) => string;
}
export interface Progress {
  done: number;
  total: number;
  bytes: number;
}

export async function readManifest(store: Store, id: string): Promise<Manifest | null> {
  if (!(await store.has(cacheOf(id)))) return null;
  const res = await (await store.open(cacheOf(id))).match(SAVED_MANIFEST);
  return res ? ((await res.json()) as Manifest) : null;
}
const writeManifest = (cache: Cache, m: Manifest) => cache.put(SAVED_MANIFEST, new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } }));

/** The TileJSON's tile template and its build (through the worker, which keeps a copy: tileJsonFetch). */
async function tileJson(d: SaveDeps): Promise<{ tpl: string; build: string; res: Response }> {
  const res = await d.fetch(TILEJSON_URL, { credentials: 'omit' });
  if (!res.ok) throw new Error(`tilejson ${res.status}`);
  const copy = res.clone();
  const tpl = ((await res.json()) as { tiles?: string[] }).tiles?.[0] ?? '';
  const build = buildOf(tpl);
  if (!build) throw new Error('tilejson: no build');
  return { tpl, build, res: copy };
}

/**
 * Save `plan` (or go on with it: the tiles stored are skipped). An OpenFreeMap area saved at another week's build is
 * fetched again whole (更新): each tile replaced in place as it comes, so an update cut short (the signal lost on a
 * ridge) leaves the old tiles serving where the new aren't yet, never a hole; a tile's build is on it
 * (`x-island-build`; one saved before that: the manifest's), so a resume asks again only those of another build, and
 * the area is `done` only once all are this build's. Another source starts it again empty. A tile no longer in the
 * plan (a trip's places changed) is dropped. Resolves with the manifest (done or not); rejects only if the TileJSON
 * can't be had or the signal aborts.
 */
export async function saveArea(plan: Plan, d: SaveDeps, onProgress: (p: Progress) => void = () => {}, signal?: AbortSignal): Promise<Manifest> {
  const nap = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** A wait cut short by the signal (止める during a retry's 8 s wait stops at once). */
  const sleep = (ms: number): Promise<void> => {
    if (!signal) return nap(ms);
    if (signal.aborted) return Promise.reject(signal.reason ?? new Error('aborted'));
    return new Promise<void>((ok, no) => {
      const stop = () => no(signal.reason ?? new Error('aborted'));
      signal.addEventListener('abort', stop, { once: true });
      void nap(ms).then(() => (signal.removeEventListener('abort', stop), ok()));
    });
  };
  const now = d.now ?? Date.now;
  let tpl = TILE_URL[plan.source], build: string | null = null;
  let meta: Response | null = null;
  if (plan.source === 'ofm') ({ tpl, build, res: meta } = await tileJson(d));
  const old = await readManifest(d.caches, plan.id);
  if (old && old.source !== plan.source) await d.caches.delete(cacheOf(plan.id));
  const cache = await d.caches.open(cacheOf(plan.id));
  const prev = old && old.source === plan.source && old.tileVersion === build ? old : null;
  const m: Manifest = { id: plan.id, source: plan.source, tileVersion: build, tiles: plan.tiles.length, stored: 0, empty: prev?.empty ?? [], bytes: 0, done: false, at: now() };

  // what's in already (a resume): this build's tiles of the plan counted and skipped; another build's kept serving till
  // replaced; one the plan no longer has dropped
  const keyOf = (k: string) => tileKey(new URL(fill(tpl, k)))!;
  const planKeys = new Set(plan.tiles.map(keyOf));
  const fileUrls = plan.files.map(d.fileUrl ?? ((p) => p));
  const have = new Set<string>();
  for (const r of await cache.keys()) {
    if (r.url === SAVED_MANIFEST || r.url === TILEJSON_URL) continue;
    if (fileUrls.includes(r.url)) {
      have.add(r.url);
      continue;
    }
    if (!planKeys.has(r.url)) {
      await cache.delete(r);
      continue;
    }
    const h = (await cache.match(r))?.headers;
    if ((h?.get('x-island-build') ?? old?.tileVersion ?? null) !== build) continue;
    have.add(r.url);
    m.stored++;
    m.bytes += Number(h?.get('x-island-bytes') ?? 0);
  }
  if (meta) await cache.put(TILEJSON_URL, meta);
  const empty = new Set(m.empty);
  let todo = plan.tiles.filter((k) => !have.has(keyOf(k)) && !empty.has(k));
  let files = fileUrls.filter((u) => !have.has(u));
  const report = () => onProgress({ done: m.stored + empty.size, total: m.tiles, bytes: m.bytes });
  report();
  await writeManifest(cache, m);

  /** A response's body, or null when the connection broke while it came (asked again, as a failed fetch). */
  async function bodyOf(res: Response): Promise<Blob | null> {
    try {
      return await res.blob();
    } catch (e) {
      if (signal?.aborted) throw e;
      return null;
    }
  }
  let sinceWrite = 0;
  /** One tile: true once it's stored (or the host has none), false to ask again. */
  async function one(k: string): Promise<boolean> {
    const url = fill(tpl, k);
    let res: Response;
    try {
      res = await d.fetch(url, { credentials: 'omit', signal, headers: d.controlled ? { [SAVE_HEADER]: '1' } : undefined });
    } catch (e) {
      if (signal?.aborted) throw e;
      return false;
    }
    if (res.status === 404 || res.status === 204) {
      empty.add(k);
      return true;
    }
    if (!res.ok || res.type === 'opaque') return false;
    const body = await bodyOf(res);
    if (!body) return false;
    const headers = new Headers({ 'content-type': res.headers.get('content-type') ?? 'application/octet-stream', 'x-island-bytes': String(body.size), ...(build && { 'x-island-build': build }) });
    await cache.put(keyOf(k), new Response(body, { status: 200, headers }));
    m.stored++;
    m.bytes += body.size;
    if (++sinceWrite >= 25) ((sinceWrite = 0), (m.empty = [...empty]), await writeManifest(cache, m));
    return true;
  }
  /** The plan's files not stored yet (none there, a 404: nothing to keep). */
  async function filePass(urls: string[]): Promise<string[]> {
    const failed: string[] = [];
    for (const url of urls) {
      let res: Response;
      try {
        res = await d.fetch(url, { credentials: 'omit', signal });
      } catch (e) {
        if (signal?.aborted) throw e;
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
      await cache.put(url, new Response(body, { status: 200, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } }));
    }
    return failed;
  }
  async function pass(keys: string[]): Promise<string[]> {
    const failed: string[] = [];
    let i = 0;
    await Promise.all(Array.from({ length: PARALLEL[plan.source] }, async () => {
      while (i < keys.length) {
        if (signal?.aborted) throw signal.reason ?? new Error('aborted');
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
    m.empty = [...empty];
    m.done = todo.length === 0 && files.length === 0 && m.stored + empty.size >= m.tiles;
    if (!signal?.aborted) m.at = now();
    await quiet(writeManifest(cache, m), 'offline.manifest');
  }
  return m;
}

/** The area's cache gone (its tiles and manifest). */
export const deleteArea = (store: Store, id: string): Promise<boolean> => store.delete(cacheOf(id));
/** Every area with a cache on the phone, listed or not (areas.svelte.ts refresh: an unlisted one let go). */
export const savedIds = async (store: Pick<CacheStorage, 'keys'>): Promise<string[]> => (await store.keys()).filter(isSavedArea).map((n) => n.slice(SAVED_PREFIX.length));
