// The service worker's cache generations, pure so it can be tested without a worker.
import { hex } from '../lib/contract/hex.ts';
import { SHELL, isMoneyCache, isMapLibre, carriedNameOf } from './paths.ts';
import { putFailed } from './fetches.ts';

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
  for (const { path, hash } of missing) {
    const res = await net(path).catch(() => null);
    if (!res?.ok) continue;
    // (this build's file only: after the next deploy the same name may be its, review X-02)
    const got = await contentHash(await res.clone().arrayBuffer());
    if (got === hash && (await cache.put(path, res).then(() => true, () => (putFailed(), false)))) rec[path] = got;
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
