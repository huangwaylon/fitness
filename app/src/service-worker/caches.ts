// The service worker's cache generations, pure so it can be tested without a worker.
import { hex } from '../lib/contract/hex.ts';
import { SHELL, isMoneyCache, isVillagerArt, isCritterArt, isDecorArt, isRoomAsset, isMapLibre, carriedNameOf, PRECACHED_VILLAGERS, OPENFREEMAP } from './paths.ts';
export * from './paths.ts';
export * from './evict.ts';
import { putFailed } from './fetches.ts';
export * from './fetches.ts';
export * from './food.ts';
/** The older shells kept besides the current one: the newest (a page one build behind, the next install's copies:
 *  copyChunks) and the shell of each open page's build (`live`: a page left running a few deploys behind, no reload
 *  while the app is in front: ui-state/update.svelte.ts, ~15-30 deploys a day, loads its lazy chunks from its own). ~3 MB and
 *  ~550 entries each: a cold worker's first cache read grows with the origin's entries (review c1 r3 W1: 4 shells
 *  were ~half of them). A page whose build isn't known (not said yet): SHELLS_UNSURE, the newest older one alone (3 till
 *  the launch review 11-21: ~1,100 entries more); a page further behind whose chunks went loads them from the network,
 *  else its chunk.fail reloads it once into the deployed build (ui-state/reload.ts reloadUnlessLeaving). Kept only till
 *  every open page has said its build and none runs an older one (index.ts dropOlder): one shell the build long. */
export const SHELLS_KEPT = 1;
export const SHELLS_UNSURE = 1;

/** What `activate` deletes: every cache but the current shell, the newest older one and the open pages' (`live`: their
 *  shells, null when one's build isn't known: the SHELLS_UNSURE newest older ones), the long-lived runtime caches
 *  and お金's own worker's (isMoneyCache). `keys` is in creation order (CacheStorage.keys()). */
export function staleCaches(keys: readonly string[], current: string, keep: readonly string[], live: readonly string[] | null = null): string[] {
  const previous = new Set([...keys.filter((k) => k.startsWith(SHELL) && k !== current).slice(-(live ? SHELLS_KEPT : SHELLS_UNSURE)), ...(live ?? [])]);
  return keys.filter((k) => k !== current && !previous.has(k) && !keep.includes(k) && !isMoneyCache(k));
}

/** The key, in a shell, of the open pages' builds as each said them to its worker (the app's `live` message:
 *  ui-state/swLate.ts): `{[client id]: version}`. */
export const LIVE_KEY = '__live';
/** The open pages' shells (`open`: their client ids; `said`: LIVE_KEY's), or null when one of them hasn't said its
 *  build (a page from before the message, or one still starting). */
export function liveShells(open: readonly string[], said: Readonly<Record<string, unknown>>): string[] | null {
  const out = new Set<string>();
  for (const id of open) {
    const v = said[id];
    if (typeof v !== 'string') return null;
    out.add(SHELL + v);
  }
  return [...out];
}

/** The older shells a new install may copy its unchanged hashed chunks from, the newest first (`keys` in creation
 *  order): the ones made before `current` (all of them before it is made). Never a newer one: the next deploy's shell,
 *  installing beside this worker, was taken for older by this worker's dropOlder and dedupe (a page's `live` at its
 *  launch's end, when the install starts too): its copied chunks deleted, or the half-made shell itself. */
export function olderShells(keys: readonly string[], current: string): string[] {
  const at = keys.indexOf(current);
  return (at < 0 ? keys : keys.slice(0, at)).filter((k) => k.startsWith(SHELL)).reverse();
}

/**
 * What an install does with this build's carried files (`files`, as the manifest lists them) given what the older
 * shells hold (`held`: their URLs or paths): `copy` the ones they hold as they are; `fetch` the changed ones a phone
 * uses: all of MapLibre's once a map has drawn (any of its files held), and a feature's chunk whose
 * name is held (another build's copy). The rest wait for first use.
 */
export function carryPlan(files: readonly string[], held: readonly string[]): { copy: string[]; fetch: string[] } {
  // (a build file's path from `/_app/immutable/` on, the scope's base path gone: one Set lookup a file)
  const path = (u: string) => {
    const p = /^https?:/.test(u) ? new URL(u).pathname : u;
    const i = p.indexOf('_app/immutable/');
    return i < 0 ? p : `/${p.slice(i)}`;
  };
  const have = new Set(held.map(path));
  const names = new Set([...have].map(carriedNameOf).filter((n) => n !== null));
  const map = [...have].some(isMapLibre);
  const copy: string[] = [], fetch: string[] = [];
  for (const f of files) {
    const p = path(f);
    if (have.has(p)) copy.push(f);
    else if (isMapLibre(p) ? map : names.has(carriedNameOf(p) ?? '')) fetch.push(f);
  }
  return { copy, fetch };
}
/** Whether an older shell (`theirs`: its URLs) may go: this shell (`own`: its URLs) holds every carried file an install
 *  would take from it (carryPlan of this build's carried `files`, resolved against `scope`), so it is no feature's
 *  fallback. By feature, not by URL: a changed feature chunk has a new URL, so the older shell's own URL is never in
 *  this one, and comparing URLs kept a second shell the whole build long (storage.use `shells` 2 on 37 of 39 samples,
 *  11-22..12-10). */
export function olderDroppable(theirs: readonly string[], own: ReadonlySet<string>, files: readonly string[], scope: string): boolean {
  const plan = carryPlan(files, theirs);
  return [...plan.copy, ...plan.fetch].every((p) => own.has(new URL(p, scope).href));
}
/** An install's hashed chunks (`paths`, resolved against `base`): one this shell holds already kept (a worker
 *  reinstalled under the same version), one an older shell holds copied (a hashed name: the very same file), the rest
 *  returned, to fetch. Each cache's keys read once, the copies at once: it was a match against this shell, then each
 *  older one, one after another for each of ~650 chunks (~2,800 lookups in a row at a launch after a deploy). */
export async function copyChunks(paths: readonly string[], cache: Pick<Cache, 'keys' | 'put'>, olds: readonly Pick<Cache, 'keys' | 'match'>[], base: string): Promise<string[]> {
  const [own, ...held] = await Promise.all([cache, ...olds].map(async (c) => new Set((await c.keys()).map((r) => r.url))));
  const missing = new Set<string>();
  await Promise.all(paths.map(async (p) => {
    const u = new URL(p, base).href;
    if (own.has(u)) return;
    const i = held.findIndex((h) => h.has(u));
    const hit = i < 0 ? undefined : await olds[i].match(u);
    if (hit) await cache.put(p, hit);
    else missing.add(p);
  }));
  return paths.filter((p) => missing.has(p));
}
/** The key, in a shell, of its static files' hashes (installStatics: what the next install compares). */
export const STATIC_HASHES = '__static-hashes';
/** A static file the worker precaches and its content hash (the build's: vite.config.ts swPrecacheOnly). */
export type StaticFile = { path: string; hash: string };
/** A file's content hash as the build writes it and an install checks it: SHA-256's first 8 bytes, hex. */
export async function contentHash(buf: BufferSource): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return hex(d.subarray(0, 8));
}

/** The static files the install's record (`key`) lacks (one fetch that failed then), fetched now and recorded: true once
 *  the record names them all. Else the shell stayed short for the whole build, its older shell never dropped
 *  (index.ts dropOlder: hundreds of Cache API entries more for a cold worker's first read; review T3-05). Tried at most
 *  once a TOPUP_EVERY_MS (its time in the record): near the storage limit each launch's end fetched them all again and
 *  failed to keep them (review X-01); one at a time, a failed keep counted (swallow:sw.put). */
export async function topUpStatics(files: readonly StaticFile[], cache: Pick<Cache, 'put' | 'match'>, net: (path: string) => Promise<Response>, key: string, now = Date.now()): Promise<boolean> {
  const rec = ((await (await cache.match(key))?.json().catch(() => null)) ?? null) as Record<string, string> | null;
  if (!rec) return false;
  const missing = files.filter((f) => !(f.path in rec));
  if (!missing.length) return true;
  if (now - Number(rec[TOPUP_AT] ?? 0) < TOPUP_EVERY_MS) return false;
  for (const { path } of missing) {
    const res = await net(path).catch(() => null);
    if (!res?.ok) continue;
    const got = await contentHash(await res.clone().arrayBuffer());
    if (await cache.put(path, res).then(() => true, () => (putFailed(), false))) rec[path] = got;
  }
  const whole = files.every((f) => f.path in rec);
  if (whole) delete rec[TOPUP_AT];
  else rec[TOPUP_AT] = String(now);
  await cache.put(key, new Response(JSON.stringify(rec), { headers: { 'content-type': 'application/json' } })).catch(putFailed);
  return whole;
}
const TOPUP_AT = '__topUpAt', TOPUP_EVERY_MS = 24 * 3600_000;

/**
 * An install's static files (the art, the manifest, the trails' tracks: ~300, unhashed names): one an older shell holds
 * at the build's hash (that shell's STATIC_HASHES) is copied, the rest fetched (`net`: past the HTTP cache), each on its
 * own (one that fails costs that file, not the install). It revalidated all ~300 with each deploy, ~220 requests at an
 * app open, competing with the island's load. The hashes recorded are of the bytes stored (a fetch the server answered
 * with another build's file is fetched again next time), under `key` (STATIC_HASHES in the scope). The newest shell
 * first in `olds`; one from before the hashes has none, so its files are fetched once.
 */
export async function installStatics(files: readonly StaticFile[], cache: Pick<Cache, 'put'>, olds: readonly Pick<Cache, 'match'>[], net: (path: string) => Promise<Response>, key: string): Promise<{ copied: number; fetched: number }> {
  const recorded = await Promise.all(olds.map(async (c) => {
    try {
      return ((await (await c.match(key))?.json()) ?? null) as Record<string, string> | null;
    } catch {
      return null;
    }
  }));
  const stored: Record<string, string> = {};
  let copied = 0, fetched = 0;
  await Promise.allSettled(files.map(async ({ path, hash }) => {
    for (let i = 0; i < olds.length; i++) {
      if (recorded[i]?.[path] !== hash) continue;
      const hit = await olds[i].match(path);
      if (!hit) continue;
      await cache.put(path, hit);
      stored[path] = hash;
      copied++;
      return;
    }
    const res = await net(path);
    if (!res.ok) return;
    const got = await contentHash(await res.clone().arrayBuffer());
    await cache.put(path, res);
    stored[path] = got;
    fetched++;
  }));
  await cache.put(key, new Response(JSON.stringify(stored), { headers: { 'content-type': 'application/json' } }));
  return { copied, fetched };
}

/** The font cache's entries (`keys`, URLs) this build's style sheets (`css`: the shell's, all of them) don't name: a
 *  re-subset's old files (hashed names: never asked for again; the @fontsource slices the UI loaded till 2026-11-22, up
 *  to ~120 a phone), the map's slices. None when the sheets name no
 *  font at all (something else is wrong: keep everything). */
export function staleFonts(keys: readonly string[], css: string): string[] {
  if (!/\.woff2?\b/.test(css)) return [];
  return keys.filter((u) => !css.includes(new URL(u, 'https://x/').pathname.split('/').pop()!));
}

/** Whether a shell's HTML is `version`'s build (Kit writes the version into its inline bootstrap): a shell served from a
 *  version's cache must be the one its cached chunks were built with. */
export const isShellOf = (html: string, version: string): boolean => html.includes(`version: ${JSON.stringify(version)}`);

/**
 * A navigation's response becomes this version's shell only if the version has none yet (offline at install) and it
 * is this version's own HTML (isShellOf). Never over one, nor another build's: right after a deploy the old worker
 * still answers a navigation from the network, and the new build's HTML in the old cache would point at chunks no
 * cache holds (navigations are served from the cache first: a blank screen offline, the old build's chunks never
 * matching). Each version's install caches its own shell.
 */
export async function keepShell(cache: Pick<Cache, 'match' | 'put'>, scope: string, res: Response, version: string): Promise<void> {
  if (res.ok && !(await cache.match(scope)) && isShellOf(await res.clone().text(), version)) return cache.put(scope, res);
  await res.body?.cancel().catch(() => {}); // the unused copy: don't buffer it
}

/** A launch online reads the network's page in the background, this long at most (ms from the fetch event), only to
 *  learn whether this build is still the deployed one (FRESH_KEY; perf.boot `shell`); the page is this version's cached
 *  shell at once, whatever it says. Till the launch round 11-23 the answer waited on it up to 400 ms (RACE_MS), which
 *  every launch on a slow network or lie-fi paid for a label: a deploy is learnt by the browser's worker update check
 *  and Kit's version check, and taken at a safe moment (ui-state/update.svelte.ts). */
export const CHECK_MS = 10_000;
/** No check at all when the network said this build was the deployed one this recently (ms; FRESH_KEY): the network's
 *  round trip saved on a quick relaunch (a third of cold opens come within minutes of a hide), a deploy in between taken
 *  at the next safe moment. */
export const FRESH_MS = 5 * 60_000;
/** The shell cache's entry saying when the network last named this build the deployed one (ms since the epoch). */
export const FRESH_KEY = '__fresh';
/** What a launch learnt of the deployed build, its page always this version's cached shell: `new` the network's page
 *  another build's (taken at the next safe moment: ui-state/update.svelte.ts); `same` the network's page this build's (confirmed);
 *  `skip` confirmed within FRESH_MS (no check); `cache` the network late (CHECK_MS), failed or offline.
 *  Till the launch review 11-21 a newer build's page in time booted (`net`) under this worker, which missed its own
 *  cache for each of the new build's chunks while the new worker installed: 48 % of launches, shown 2,343 vs 1,695 ms
 *  (no phone has said `net` since 11-25). */
type ShellFrom = 'new' | 'same' | 'skip' | 'cache';

/** Whether a navigation's network answer is a page of ours: HTML, our origin, and either the page or the SPA
 *  fallback (404.html is index.html: build script). */
const bootable = (res: Response): boolean => (res.ok || res.status === 404) && res.type === 'basic' && (res.headers.get('content-type') ?? '').includes('text/html');

export interface Checked {
  from: ShellFrom;
  /** ms from the navigation's fetch event (`t0`) to the network's whole page, or to the check given up (0: none; no
   *  answer waits on it). The network's page is the navigation preload's, asked as the navigation starts. */
  ms: number;
}
export interface Raced extends Checked {
  res: Response;
}

/** What the network's page (`net`: null offline) says if all of it is in within `checkMs` of `t0`: this build
 *  (`same`) or another (`new`); a late or unusable answer is let go (`cache`). */
export async function checkShell(net: Promise<Response | null | undefined> | null, version: string, checkMs = CHECK_MS, now: () => number = Date.now, t0 = now()): Promise<Checked> {
  if (!net) return { from: 'cache', ms: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(r, Math.max(0, checkMs - (now() - t0)), null)));
  // (the whole body: a page whose headers came but whose body never does is `cache` at CHECK_MS, review 11-14 #1)
  const read = net.then(async (r) => {
    if (!r) return null;
    if (!bootable(r)) return void r.body?.cancel().catch(() => {}), null;
    return await r.text();
  }).catch(() => null);
  const html = await Promise.race([read, late]);
  clearTimeout(timer);
  const ms = Math.round(now() - t0);
  if (html === null) return { from: 'cache', ms };
  return { from: isShellOf(html, version) ? 'same' : 'new', ms };
}

/** The launches' checks by their fetch event's clock (`t0`, the page's Server-Timing t0), the last `keep`: the page
 *  asks its own at its report (index.ts `net`; world3d/boot.ts swFetches), waiting `waitMs` at most (then `cache`, the
 *  network not in yet). */
export function checkLog(keep = 8) {
  const rows = new Map<number, Promise<Checked>>();
  return {
    add(t0: number, c: Promise<Checked>): void {
      rows.set(t0, c);
      for (const k of rows.keys()) if (rows.size > keep) rows.delete(k);
    },
    async of(t0: unknown, waitMs = 300, now: () => number = Date.now): Promise<{ shell: ShellFrom; raceMs: number } | Record<string, never>> {
      const c = typeof t0 === 'number' ? rows.get(t0) : undefined;
      if (!c) return {};
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((r) => (timer = setTimeout(r, waitMs, null)));
      const got = await Promise.race([c, late]);
      clearTimeout(timer);
      return got ? { shell: got.from, raceMs: got.ms } : { shell: 'cache', raceMs: Math.round(now() - (t0 as number)) };
    },
  };
}

/** Whether the network named this build the deployed one within FRESH_MS (FRESH_KEY's time, `at`). */
export const freshNow = (at: number | null, now = Date.now()): boolean => at !== null && now - at >= 0 && now - at < FRESH_MS;

/** A navigation's steps in the worker (ms): from its start to the fetch event (`up`), from the event to the shell's
 *  lookup (`own`) and FRESH_KEY's (`fresh`), each once it's over. */
export type Steps = { up?: number; own?: number; fresh?: number };
/** A shell's answer saying where it came from and the check's ms (Server-Timing `shell`: perf.boot's, world3d/boot.ts
 *  shellFrom; `cache` for a check still on its way, the page asks its outcome later: checkLog); with `at`, its fetch event's clock (ms since the epoch: `t0`, `desc` 1 when the worker had just started
 *  for it), the page's `pre`: on WebKit the page's clock starts only once this answer is in; and its steps (`sw`:
 *  `up`, `own`, `fresh` and `ans`, the answer made, ms from the event: perf.boot swUp, swOwn, swFresh, swAns). */
export function marked({ res, from, ms }: Raced, at?: { t0: number; cold: boolean; steps?: Steps }, now = Date.now()): Response {
  const headers = new Headers(res.headers);
  headers.append('Server-Timing', `shell;desc=${from};dur=${ms}`);
  if (at) headers.append('Server-Timing', `t0;desc=${at.cold ? 1 : 0};dur=${at.t0}`);
  if (at?.steps) for (const [k, v] of [...Object.entries(at.steps), ['ans', now - at.t0]] as const) if (v !== undefined) headers.append('Server-Timing', `sw;desc=${k};dur=${Math.max(0, Math.round(v))}`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The worker's own network fetches lately (perf.boot's `swNet`, `swRoom`, `swKB`: the page's resource timings read a
 *  transfer size of 0 for every answer the worker gives, one it fetched too): when each started, a room file or not,
 *  its bytes: its Content-Length, else the size its cache's index takes (`sized`: the room's, the art's;
 *  Pages sends the models brotli'd, with none), else 0 (never a copy of the body read for it); the last `keep`. The
 *  navigation preload isn't one (the browser's). */
/** A worker's fetch during a launch this big or more is named in perf.boot (`swBig`): what competed with the launch
 *  (the phones' first launches after a deploy fetched 465-820 KB in one request, 11-23..24, unexplained). */
export const BIG_FETCH = 64 * 1024;
/** A fetched URL as a log token (contract/log.ts isToken): its path's last two parts, a hash-like run (12+ letters and
 *  digits) as `h`, other characters as `_`, the last 40. */
export const bigFetchName = (url: string): string =>
  new URL(url, 'https://x/').pathname.split('/').filter(Boolean).slice(-2).join('/').replace(/[^A-Za-z0-9_.:/-]/g, '_').replace(/[0-9A-Za-z]{12,}/g, 'h').slice(-40) || '/';

export function netLog(keep = 600) {
  const rows: [t: number, room: boolean, bytes: number, url: string][] = [];
  return {
    track(res: Promise<Response>, url: string, t = Date.now()): Promise<Response> {
      const row: [number, boolean, number, string] = [t, isRoomAsset(url), 0, url];
      if (rows.push(row) > keep) rows.shift();
      return res.then((r) => ((row[2] = Number(r.headers.get('content-length')) || 0), r));
    },
    /** `url`'s newest fetch without a Content-Length is `bytes` long (the size its index was given). */
    sized(url: string, bytes: number): void {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i][3] === url) return void (rows[i][2] ||= bytes);
    },
    /** …and the biggest of them when BIG_FETCH or more (`swBig`: its path's last two parts, bigFetchName; `swBigKB`). */
    since(t0: number): { swNet: number; swRoom: number; swKB: number; swBig?: string; swBigKB?: number } {
      let n = 0, room = 0, b = 0, big: (typeof rows)[number] | null = null;
      for (const row of rows) {
        const [t, r, x] = row;
        if (t < t0) continue;
        n++;
        room += +r;
        b += x;
        if (x >= BIG_FETCH && x > (big?.[2] ?? 0)) big = row;
      }
      return { swNet: n, swRoom: room, swKB: Math.round(b / 1024), ...(big ? { swBig: bigFetchName(big[3]), swBigKB: Math.round(big[2] / 1024) } : {}) };
    }
  };
}

/** Older shells' copy of a request, newest first (`keys` in creation order: caches.match would answer the oldest). */
export async function fromOlder(store: Pick<CacheStorage, 'keys' | 'open'>, current: string, req: Request | string): Promise<Response | undefined> {
  for (const k of olderShells(await store.keys(), current)) {
    const hit = await (await store.open(k)).match(req);
    if (hit) return hit;
  }
  return undefined;
}

/** Of the older shells, the hashed files (`_app/immutable/`: a URL is its content) `current` holds too, deleted: never
 *  read there (index.ts `cached` asks the current shell first; the next install copies from it), and a cold worker's
 *  first Cache Storage call costs by the origin's entries. An install copies the ~460 unchanged ones, so after a deploy
 *  (15-30 a day) two full shells sat side by side till the launch after the next one was over (index.ts dropOlder;
 *  storage.use: `shells` 2, ~1,100 of ~1,960 entries, on every phone sample 11-21..24); now an older one keeps only
 *  what changed (an open page's lazy chunks, its page, its keys). `chunk` deletes a turn with `gapMs` between, out of
 *  the way of any read. A page still running a build two deploys back whose files a dropped middle shell held loads
 *  them from the network, else its chunk.fail reloads it (as any page further behind: SHELLS_KEPT). */
export async function dedupeShells(store: Pick<CacheStorage, 'keys' | 'open'>, current: string, { chunk = 40, gapMs = 50 }: { chunk?: number; gapMs?: number } = {}): Promise<number> {
  const keys = await store.keys();
  if (!keys.includes(current)) return 0;
  const own = new Set((await (await store.open(current)).keys()).map((r) => r.url));
  let n = 0;
  for (const k of olderShells(keys, current)) {
    const old = await store.open(k);
    for (const r of await old.keys()) {
      if (!own.has(r.url) || !new URL(r.url).pathname.includes('/_app/immutable/')) continue;
      await old.delete(r);
      if (++n % chunk === 0) await new Promise((ok) => setTimeout(ok, gapMs));
    }
  }
  return n;
}

// ---- offline guides and maps (docs/backend.md "Service worker" › Offline): kept as they are seen, never prefetched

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

/** The most files a first launch's warm-up keeps (a cold launch to the island asks for ~370, ~250 of them these). */
export const WARM_MAX = 800;
/** The room's files of a page's `used` message (world3d/ktx2.ts usedFile: KTX2s read back from its own cache): ours,
 *  under /room/, each once, at most WARM_MAX. */
export function roomFiles(urls: readonly unknown[], origin: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (typeof u !== 'string' || out.size >= WARM_MAX) continue;
    try {
      const url = new URL(u);
      if (url.origin === origin && isRoomAsset(url.pathname)) out.add(url.href);
    } catch {
      /* not a URL */
    }
  }
  return [...out];
}
/** A first launch's files the worker keeps once it's in (the page's, fetched before it was: ui-state/swLate.ts, the
 *  `warm` message): the room's (models, KTX2 packs, the players' packs, the transcoder) and the art cached on first
 *  use, ours only, each once, at most WARM_MAX. Not the precached villager art (the install has it). */
export function warmable(urls: readonly unknown[], origin: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (typeof u !== 'string' || out.size >= WARM_MAX) continue;
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      continue;
    }
    const p = url.pathname;
    if (url.origin !== origin || PRECACHED_VILLAGERS.test(p)) continue;
    if (isRoomAsset(p) || isVillagerArt(p) || isCritterArt(p) || isDecorArt(p)) out.add(url.href);
  }
  return [...out];
}
