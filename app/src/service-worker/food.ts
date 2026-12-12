// ごはん's data and pictures in the worker: each file under its own version, a newer index promoted only once what this
// phone uses of it is whole (offline: the last whole version), the older ones dropped then; English Study's banks.
import { englishEvict } from './evict.ts';
import { putFailed, offlineMiss } from './fetches.ts';

/** A bank's answer (pure for tests): the cached copy, else the network's, stored after (`after`: waitUntil). */
export async function englishFetch(req: Request, cache: FoodCacheLike, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void): Promise<Response> {
  const hit = await cache.match(req).catch(() => undefined);
  if (hit) return hit;
  const res = await net(req);
  if (res.ok) {
    const copy = res.clone();
    after((async () => {
      await cache.put(req, copy);
      for (const old of englishEvict((await cache.keys()).map((k) => k.url))) await cache.delete(old);
    })().catch(putFailed));
  }
  return res;
}
/** The cached sheets (`keys`: their URLs) that `index` (the index.json's text) no longer names, and the products' ids
 *  (off.json, the build's cut) of another version than its `off`. */
export function foodImgStale(keys: readonly string[], index: string): string[] {
  let x: { sheets?: unknown; off?: unknown };
  try {
    x = JSON.parse(index) as typeof x;
  } catch {
    return [];
  }
  if (!Array.isArray(x.sheets)) return [];
  const named = new Set(x.sheets);
  return keys.filter((k) => {
    const u = new URL(k, 'https://x/'), p = u.pathname;
    return p.endsWith('.webp') ? !named.has(p.slice(p.lastIndexOf('/') + 1)) : p.endsWith('/off.json') && u.searchParams.get('v') !== x.off;
  });
}
/** A shard's folder (jan/, kal/) in a food file's path, its index.json the folder's above; none for the rest. */
const SHARD_DIR = /\/food\/(jan|kal)\/[^/]+$/;
/** The cached food files (`keys`: their URLs) that are not one of `keep` (the URLs a whole index names: foodFiles): a
 *  file's other versions, a dataset dropped; a shard (jan/, kal/: cached on use) unless under its folder's version
 *  (`shards`: the index's `jan`, kalori.json's for kal/). index.json (no `?v=`) never. */
export function staleFood(keys: readonly string[], keep: readonly string[], shards: { jan?: unknown; kal?: unknown } = {}): string[] {
  const named = new Set(keep);
  return keys.filter((k) => {
    const u = new URL(k, 'https://x/');
    const v = u.searchParams.get('v');
    const dir = SHARD_DIR.exec(u.pathname)?.[1] as 'jan' | 'kal' | undefined;
    return v !== null && !named.has(k) && !(dir && v === shards[dir]);
  });
}
/** index.json waits this long for the network (a basement, one bar), then its cached copy answers (NAV_TIMEOUT_MS's
 *  rule for the shell): every dataset waits behind it. */
const FOOD_INDEX_TIMEOUT_MS = 2500;
/** Where a newer index.json waits (beside the cached one) until every file it names is cached. */
const NEXT = '?next';

/** The files an index.json names (its datasets and verify.json), as the app fetches them (load.ts fileV): each under
 *  its own version (`files`), beside it; null for an index short of one. */
function foodFiles(index: unknown, indexUrl: string): { files: string[]; lazy: Set<string> } | null {
  const x = index as { files?: unknown; datasets?: { file?: unknown; lazy?: unknown }[] } | null;
  if (!x || !x.files || typeof x.files !== 'object' || !Array.isArray(x.datasets)) return null;
  const own = x.files as Record<string, unknown>;
  const names = [...x.datasets.map((d) => d.file), 'verify.json'];
  if (names.some((f) => typeof f !== 'string' || typeof own[f] !== 'string')) return null;
  const href = (f: string) => new URL(`${f}?v=${encodeURIComponent(own[f] as string)}`, indexUrl).href;
  return { files: (names as string[]).map(href), lazy: new Set(x.datasets.filter((d) => d.lazy === true).map((d) => href(d.file as string))) };
}

type FoodCacheLike = Pick<Cache, 'match' | 'put' | 'delete'> & { keys(): Promise<readonly { url: string }[]> };

/**
 * A newer index.json (waiting at NEXT) replaces the cached one once every file it names is cached, and only then are
 * the files it doesn't name (their older versions) dropped: going offline mid-update leaves the last whole version (the cached index.json
 * still names it), never a mix. The first index.json is kept at once (nothing to keep whole yet).
 */
async function promoteFood(cache: FoodCacheLike, indexUrl: string): Promise<void> {
  const next = await cache.match(indexUrl + NEXT);
  if (!next) return;
  const text = await next.text();
  const named = foodFiles(JSON.parse(text), indexUrl);
  const keep = () => new Response(text, { headers: { 'content-type': 'application/json' } });
  if (!named) return void (await cache.delete(indexUrl + NEXT));
  const { files, lazy } = named;
  // (a lazy dataset this phone never opened, no version of it cached: not waited for; a phone that never searches
  // products held every update back, each week's ~7 MB of chain menus kept and its offline index the first, review T3-04)
  const cached = new Set((await cache.keys()).map((k) => k.url.split('?')[0]));
  const due = files.filter((u) => !lazy.has(u) || cached.has(u.split('?')[0]));
  const have = await Promise.all(due.map((u) => cache.match(u)));
  if (!have.every(Boolean)) {
    if (!(await cache.match(indexUrl))) await cache.put(indexUrl, keep());
    return;
  }
  await cache.put(indexUrl, keep());
  await cache.delete(indexUrl + NEXT);
  const x = JSON.parse(text) as { jan?: unknown; files: Record<string, unknown> };
  for (const old of staleFood((await cache.keys()).map((k) => k.url), files, { jan: x.jan, kal: x.files['kalori.json'] })) await cache.delete(old);
}

/**
 * The food data's answer (the worker's fetch handler, pure for tests): a versioned file from the cache, else the
 * network (stored after it answers: `after` is the event's waitUntil, called before the answer settles). index.json from the network unless it takes
 * longer than `timeoutMs`, then (or offline) its cached copy; a fresh one is stored whenever it comes.
 */
export async function foodFetch(req: Request, cache: FoodCacheLike, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, timeoutMs = FOOD_INDEX_TIMEOUT_MS): Promise<Response> {
  const url = new URL(req.url);
  // (a shard's index is the folder's above)
  const indexUrl = new URL(SHARD_DIR.test(url.pathname) ? '../index.json' : 'index.json', url).href;
  if (url.searchParams.get('v') === null && url.href.split('?')[0] !== indexUrl) return net(req);
  if (url.searchParams.get('v') === null) {
    // `after` (waitUntil) while the answer is still pending: the store may outlast it (a cached copy answered first)
    let copy: Response | null = null;
    const live = net(req).then((res) => {
      if (res.ok) copy = res.clone(); // before the page reads the body
      return res;
    });
    after(live.then(async () => {
      if (!copy) return;
      await cache.put(indexUrl + NEXT, copy);
      await promoteFood(cache, indexUrl);
    }).catch(putFailed));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((ok) => (timer = setTimeout(ok, timeoutMs, null)));
    const first = await Promise.race([live.catch(() => null), late]);
    clearTimeout(timer);
    if (first?.ok) return first;
    return (await cache.match(indexUrl)) ?? first ?? live.catch(() => Response.error());
  }
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await net(req).catch(() => null);
  if (!res) return Response.error();
  if (res.ok) {
    const copy = res.clone();
    after((async () => {
      await cache.put(req, copy);
      await promoteFood(cache, indexUrl);
    })().catch(putFailed));
  }
  return res;
}
/**
 * ごはん's pictures' answer (pure for tests): a sheet from the cache, else the network, answered at once and stored
 * after (`after`: waitUntil; a failed store never costs the picture). index.json from the network unless it takes longer
 * than `timeoutMs`, then (or offline) its cached copy; a fresh one is stored whenever it comes, and the sheets it no
 * longer names are dropped.
 */
export async function foodImgFetch(req: Request, cache: FoodCacheLike, net: (r: Request) => Promise<Response>, after: (p: Promise<unknown>) => void, timeoutMs = FOOD_INDEX_TIMEOUT_MS, used?: (url: string, bytes?: number) => void): Promise<Response> {
  if (new URL(req.url).pathname.endsWith('.webp')) {
    const hit = await cache.match(req).catch(() => undefined);
    if (hit) {
      used?.(req.url);
      return hit;
    }
    const res = await net(req).catch(offlineMiss);
    if (res.ok) {
      const copy = res.clone(), sized = res.clone();
      after((async () => {
        await cache.put(req, copy);
        used?.(req.url, (await sized.blob()).size);
      })().catch(putFailed));
    }
    return res;
  }
  let copy: Response | null = null;
  const live = net(req).then((res) => {
    if (res.ok) copy = res.clone();
    return res;
  });
  after(live.then(async () => {
    if (!copy) return;
    const text = await copy.clone().text();
    await cache.put(req, copy);
    const keys = await cache.keys();
    await Promise.all(foodImgStale(keys.map((k) => k.url), text).map((u) => cache.delete(u)));
  }).catch(putFailed));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((ok) => (timer = setTimeout(ok, timeoutMs, null)));
  const first = await Promise.race([live.catch(() => null), late]);
  clearTimeout(timer);
  if (first?.ok) return first;
  return (await cache.match(req).catch(() => undefined)) ?? first ?? live.catch(() => Response.error());
}
