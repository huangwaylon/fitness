// The worker's fetch strategies: stale-while-revalidate, the saved tiles', the photos', a miss kept in the background;
// a background write that fails counted, never costing the answer.
import { OPENFREEMAP } from './paths.ts';

/** A background cache write that failed (storage full, a store refused): counted (index.ts: `swallow:sw.put`), never
 *  costing the answer. A phone at quota otherwise fetched its food data, banks and art again at every use, unseen. */
let putFail = (): void => {};
export const onPutFail = (f: () => void): void => void (putFail = f);
export const putFailed = (): void => putFail();

/** An image no copy of and no network for: a quiet 504, not the network's error (a rejected respondWith is a console
 *  error in WebKit for every picture); the <img> fires its onerror all the same (the placeholder), a fetch() of it
 *  sees !ok (food/cells.ts). */
export const offlineMiss = (): Response => new Response(null, { status: 504, statusText: 'Gateway Timeout' });

/** A place photo's answer (保存した場所's), cache first: the kept one (its use marked), else the network's, kept when ok as
 *  it came (its size marked), never an opaque one (its size unknowable, padded by the browser). A refusal (a link
 *  Google retired) passes through: the card's placeholder; offline with none kept, a quiet 504 (offlineMiss). */
export function placePicFetch(req: Request, cache: Pick<Cache, 'match' | 'put'>, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, used?: (url: string, bytes?: number) => void): Promise<Response> {
  return picFetch(req, cache, net, after, used, (res, b) => (void b, res));
}
/** As placePicFetch, the kept copy its bytes under their type (image/jpeg when none: the relay's own pictures). */
async function picFetch(req: Request, cache: Pick<Cache, 'match' | 'put'>, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, used: ((url: string, bytes?: number) => void) | undefined, kept: (res: Response, b: Blob) => Response): Promise<Response> {
  const hit = await cache.match(req.url).catch(() => undefined);
  if (hit) return used?.(req.url), hit;
  const res = await net(req).catch(offlineMiss);
  if (res.ok && res.type !== 'opaque') {
    const copy = res.clone(), sized = res.clone();
    after((async () => {
      const b = await sized.blob();
      await cache.put(req.url, kept(copy, b));
      used?.(req.url, b.size);
    })().catch(putFailed));
  }
  return res;
}
/** An own picture (マイ食品's): the one waiting to upload, else the kept one, else the network's (kept as its bytes
 *  under their type, as before review X9-02 found the place photos re-wrapped too). */
export async function ownPhotoFetch(req: Request, pending: Pick<Cache, 'match'>, cache: Pick<Cache, 'match' | 'put'>, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, used?: (url: string, bytes?: number) => void): Promise<Response> {
  return (await pending.match(req.url).catch(() => undefined)) ?? picFetch(req, cache, net, after, used, (res, b) => new Response(b, { headers: { 'content-type': res.headers.get('content-type') ?? 'image/jpeg' } }));
}

/** Within this the cached TileJSON answers without asking; past it, the network first (MAP_META_TIMEOUT_MS), else the
 *  cached copy. */
const TILEJSON_TTL_MS = 3600_000;
const MAP_META_TIMEOUT_MS = 2500;
/** When a copy was stored (ms), on the stored copy itself (a header of ours). */
const STORED_AT = 'x-island-stored';

/** The answer to the page's fetch of a tile to save (SAVE_HEADER): a raster tile's seen copy (USGS's and GSI's have no
 *  versions), else the network without the header; never stored here (the page puts it into the area's cache).
 *  OpenFreeMap's always from the network: a seen copy may be another week's build, and an area never mixes builds. */
export async function saveFetch(req: Request, seen: Pick<Cache, 'match'>, key: string, net: (r: Request) => Promise<Response>): Promise<Response> {
  if (new URL(req.url).hostname !== OPENFREEMAP) {
    const hit = await seen.match(key).catch(() => undefined);
    if (hit) return hit;
  }
  return net(new Request(req.url, { mode: 'cors', credentials: 'omit', signal: req.signal }));
}

/** A response worth keeping: a whole 200, readable (an opaque one, a no-cors answer, would count ~7 MB of quota
 *  whatever its size in WebKit, and can't be checked). */
export const keepable = (res: Response): boolean => res.ok && res.status === 200 && res.type !== 'opaque';

type SwrCache = Pick<Cache, 'match' | 'put'>;
interface SwrOptions {
  /** The cache's key for the request (tileKey), its URL by default. */
  key?: string;
  freshMs: number;
  now?: () => number;
  /** A copy stored (its key and bytes) or used (no bytes): the bounded cache's index (index.ts boundedCache). */
  used?: (key: string, bytes?: number) => void;
}

/** A readable copy of `res` with when it was stored (the answer's own headers that a page can read: a CORS answer's
 *  are the safelisted ones). */
async function stamped(res: Response, at: number): Promise<{ copy: Response; bytes: number }> {
  const body = await res.blob();
  const headers = new Headers(res.headers);
  headers.set(STORED_AT, String(at));
  return { copy: new Response(body, { status: 200, statusText: res.statusText, headers }), bytes: body.size };
}

/**
 * Stale-while-revalidate (the guides' photos, the tiles; pure for tests): a stored copy at once, fetched again in the
 * background (`after`: waitUntil) once older than `freshMs`; nothing stored: the network, its answer stored after it
 * is answered (a failed or opaque one never). Offline with nothing stored: the network's error (the page's
 * placeholder, the map's offline note).
 */
export async function swrFetch(req: Request, cache: SwrCache, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, o: SwrOptions): Promise<Response> {
  const key = o.key ?? req.url, now = o.now ?? Date.now;
  const store = (res: Response) =>
    (async () => {
      if (!keepable(res)) return void (await res.body?.cancel().catch(() => {}));
      const { copy, bytes } = await stamped(res, now());
      await cache.put(key, copy);
      o.used?.(key, bytes);
    })().catch(putFailed);
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const at = Number(hit.headers.get(STORED_AT));
    o.used?.(key);
    if (!(now() - at < o.freshMs)) after(net(req).then(store, () => {}));
    return hit;
  }
  const res = await net(req);
  if (keepable(res)) after(store(res.clone()));
  return res;
}

/**
 * OpenFreeMap's TileJSON (pure for tests): the stored copy within `ttlMs`; else the network within `timeoutMs`, stored
 * when it comes; slower, or offline, the stored copy (the tiles it names are the ones cached: tileKey).
 */
export async function tileJsonFetch(req: Request, cache: SwrCache, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, o: { ttlMs?: number; timeoutMs?: number; now?: () => number } = {}): Promise<Response> {
  const now = o.now ?? Date.now;
  const hit = await cache.match(req.url).catch(() => undefined);
  if (hit && now() - Number(hit.headers.get(STORED_AT)) < (o.ttlMs ?? TILEJSON_TTL_MS)) return hit;
  let copy: Response | null = null;
  const live = net(req).then((res) => {
    if (keepable(res)) copy = res.clone();
    return res;
  });
  after(live.then(async () => {
    if (copy) await cache.put(req.url, (await stamped(copy, now())).copy);
  }).catch(putFailed));
  if (!hit) return live;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((ok) => (timer = setTimeout(ok, o.timeoutMs ?? MAP_META_TIMEOUT_MS, null)));
  const first = await Promise.race([live.catch(() => null), late]);
  clearTimeout(timer);
  return first?.ok ? first : hit;
}

/** One fetch at a time per URL (`flying`: those on their way): a second ask while the first is on its way (two tabs,
 *  a page's prefetch and its play) shares its answer, each its own copy. */
export function fetchShared(flying: Map<string, Promise<Response>>, url: string, get: () => Promise<Response>): Promise<Response> {
  let p = flying.get(url);
  if (!p) {
    const mine = (p = get());
    flying.set(url, mine);
    const done = () => void (flying.get(url) === mine && flying.delete(url));
    mine.then(done, done);
  }
  return p.then((r) => r.clone());
}

/**
 * A cache-first miss: fetched, and a good answer kept in the background (`keep`, through `waitUntil`): storage full
 * (cache.put's quota error) costs only the copy, never the answer (2026-11-08: awaited, it failed the asset). Pure but
 * for its three functions, so it's tested without a worker.
 */
export async function fetchKeep(req: Request, get: (r: Request) => Promise<Response>, keep: (res: Response) => Promise<unknown>, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const res = await get(req);
  if (res.ok) waitUntil(keep(res.clone()).catch(putFailed));
  return res;
}
