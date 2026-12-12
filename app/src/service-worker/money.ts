// お金's own app's worker (docs/finance.md "The /money app"): the same service-worker.js registered by /money/ alone
// (`?entry=money`, scope /money/), so the home-screen app caches お金's few files, never the island's precache.
// The decisions are pure (moneyRoute, moneyNav, moneyFiles, staleMoneyCaches, heldDone: money.test.ts); startMoney wires them.
import { MONEY_DESK, MONEY_PREFIX, isMoneyCache } from './paths.ts';
import { copyChunks, isShellOf } from './caches.ts';
import { netOrSaved } from './netFallback.ts';

/** The registration's query naming this worker (`?entry=money`). */
const MONEY_ENTRY = 'money';
/** The build's list of the money app's files (scripts/headers.ts), beside its shell. */
const MONEY_LIST = 'money/precache.json';
/** The money app's shell, its scope's own page (scripts/headers.ts writes build-pages/money/index.html). */
const MONEY_SHELL = 'money/';

/** Whether the worker at `href` is お金's (its registration's `?entry=money`). */
export const isMoneyWorker = (href: string): boolean => new URL(href).searchParams.get('entry') === MONEY_ENTRY;

/** A version's cache. */
export const moneyCacheName = (version: string): string => MONEY_PREFIX + version;

/** The older money caches, the newest first (`keys` in creation order): never the island's, a saved area, the desk's
 *  mark (MONEY_DESK) or anything else. */
export const staleMoneyCaches = (keys: readonly string[], current: string): string[] =>
  // (made before the current only: a newer one is the next deploy's, installing beside it; review X-08, as caches.ts olderShells)
  (keys.includes(current) ? keys.slice(0, keys.indexOf(current)) : keys).filter((k) => isMoneyCache(k) && k !== current && k !== MONEY_DESK).reverse();

/** The key, in the current cache, of the older cache kept for the pages open at activate (`Held`). */
const HELD_KEY = 'money/__held';
export type Held = { cache: string; clients: string[] };
/** Whether the kept older cache may go: none of the pages open at its activate (`held.clients`) is open now. */
export const heldDone = (held: Held, open: readonly string[]): boolean => !held.clients.some((id) => open.includes(id));

/** A hashed build file (its URL its content: copied between versions, never revalidated). */
const hashed = (url: string): boolean => new URL(url).pathname.includes('/_app/immutable/');

/**
 * The list's files as absolute URLs against the site's root (`root`: the registration's scope less `money/`), or
 * null for a list that isn't one (the install fails: the old worker stays). Each a relative path of our own (no
 * scheme, no `..`, no query), so a list can't name another origin.
 */
export function moneyFiles(list: unknown, root: string): string[] | null {
  if (!Array.isArray(list) || !list.length) return null;
  const out: string[] = [];
  for (const p of list) {
    if (typeof p !== 'string' || !/^[\w./-]+$/.test(p) || p.startsWith('/') || p.split('/').includes('..')) return null;
    out.push(new URL(p, root).href);
  }
  return out;
}

/**
 * An install: `list`'s files (absolute URLs) into `cache`, a hashed one an older money cache holds (`olds`, the
 * newest first) copied, the rest fetched (the shell and the unhashed past the HTTP cache: a deploy's must be this
 * build's). Fails whole (the old worker stays) when a fetch does. The URLs fetched.
 */
export async function installMoney(list: readonly string[], cache: Pick<Cache, 'keys' | 'put' | 'addAll' | 'match'>, olds: readonly Pick<Cache, 'keys' | 'match'>[], root: string, own?: { shell: string; version: string }): Promise<string[]> {
  const missing = new Set(await copyChunks(list.filter(hashed), cache, olds, root));
  const fetch = list.filter((u) => !hashed(u) || missing.has(u));
  await cache.addAll(fetch.map((u) => new Request(u, { cache: hashed(u) ? 'default' : 'no-cache' })));
  // (a deploy between the browser's fetch of this worker and these: another build's shell, never this one's for the
  // build's life, every launch network-first (3 s on lie-fi): fails, as the island's install does, and is asked again)
  if (own && !(await moneyShell(cache, own.shell, own.version))) throw new Error('money: the shell is another build\'s');
  return fetch;
}

/** A navigation's cached shell when it is this version's (else undefined: the network's turn). */
export async function moneyShell(cache: Pick<Cache, 'match'>, shell: string, version: string): Promise<Response | undefined> {
  const hit = await cache.match(shell);
  return hit && isShellOf(await hit.clone().text(), version) ? hit : undefined;
}

/**
 * A navigation's answer: this version's cached shell at once (`own`), the phone's launch, on lie-fi or offline too;
 * the network first (the cached shell if it fails) when there is no such shell, or online on the desk (`desk`: the
 * page's MONEY_DESK mark), whose reload must be the deployed build (a desktop tab, online only): the cached shell
 * first, a deploy was learnt only by the reload's own update check, taken by the reload after it.
 */
export const moneyNav = (o: { own: boolean; desk: boolean; online: boolean }): 'shell' | 'net' => (o.own && !(o.desk && o.online) ? 'shell' : 'net');

/** How a request is answered: `nav` the cached shell (else the network); `file` the cache, else the network; `pass`
 *  the worker stays out of it (no respondWith: the browser's own fetch, nothing stored). */
export type MoneyRoute = 'nav' | 'file' | 'pass';

/** `scope`: the registration's (…/money/); `files`: the listed URLs. Only a same-origin GET can be anything but `pass`. */
export function moneyRoute(req: { method: string; url: string; mode: string }, scope: string, files: ReadonlySet<string>): MoneyRoute {
  if (req.method !== 'GET') return 'pass';
  const u = new URL(req.url), s = new URL(scope);
  if (u.origin !== s.origin) return 'pass';
  if (req.mode === 'navigate') return u.pathname.startsWith(s.pathname) || `${u.pathname}/` === s.pathname ? 'nav' : 'pass';
  return files.has(u.origin + u.pathname) ? 'file' : 'pass';
}

type Worker = ServiceWorkerGlobalScope;

/** The worker's listeners, お金's mode (index.ts: `self`, the build's version). */
export function startMoney(self: Worker, version: string): void {
  const scope = self.registration.scope;
  const root = new URL('../', scope).href;
  const shell = new URL(MONEY_SHELL, root).href;
  const held = new URL(HELD_KEY, root).href;
  const name = moneyCacheName(version);
  /** This build's cache, opened once a worker's life (each fetch's own open cost a launch's every file a lookup more). */
  let opened: Promise<Cache> | null = null;
  const own = (): Promise<Cache> => (opened ??= caches.open(name));
  /** The listed files (read back from the cache's keys on a worker started later; HELD_KEY isn't one). */
  let files: Promise<Set<string>> | null = null;
  const listed = (): Promise<Set<string>> =>
    (files ??= own().then(async (c) => new Set((await c.keys()).map((r) => r.url).filter((u) => u !== held).map((u) => new URL(u)).map((u) => u.origin + u.pathname))));
  const olderCaches = async (): Promise<Cache[]> => Promise.all(staleMoneyCaches(await caches.keys(), name).map((k) => caches.open(k)));
  const openPages = async (): Promise<string[]> => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).map((c) => c.id);

  /** The older cache kept for the pages open at activate, gone once none of them is. */
  async function dropHeld(): Promise<void> {
    const c = await own();
    const h = (await (await c.match(held))?.json().catch(() => null)) as Held | null | undefined;
    if (!h || !heldDone(h, await openPages())) return;
    await caches.delete(h.cache);
    await c.delete(held);
  }

  self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
      const res = await fetch(new URL(MONEY_LIST, root), { cache: 'no-cache' });
      const list = moneyFiles(res.ok ? await res.json() : null, root);
      if (!list) throw new Error(`${MONEY_LIST}: not a list`);
      await installMoney(list, await own(), await olderCaches(), root, { shell, version });
      files = Promise.resolve(new Set(list.map((u) => new URL(u)).map((x) => x.origin + x.pathname)));
      await self.skipWaiting();
    })());
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      const older = staleMoneyCaches(await caches.keys(), name);
      // (the pages open now run the build before: their lazy views come from its cache till they're gone)
      const open = older.length ? await openPages() : [];
      for (const k of open.length ? older.slice(1) : older) await caches.delete(k);
      if (open.length) await (await own()).put(held, new Response(JSON.stringify({ cache: older[0], clients: open } satisfies Held)));
      await self.clients.claim();
    })());
  });

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    // (a `file` decided against the list once read: a request before then goes to the network)
    const route = moneyRoute(req, scope, new Set());
    if (route === 'nav') {
      event.respondWith((async () => {
        const cache = await own();
        const ownShell = await moneyShell(cache, shell, version);
        const online = self.navigator.onLine !== false;
        event.waitUntil(dropHeld().catch(() => {}));
        if (ownShell && moneyNav({ own: true, desk: await caches.has(MONEY_DESK), online }) === 'shell') return ownShell;
        // the desk online, or no shell of this version (a worker installed before it was cached): the network, else
        // whatever is cached
        const net = fetch(req).then((r) => (r.ok ? r : null), () => null);
        return netOrSaved(net, () => cache.match(shell), { online });
      })());
      return;
    }
    if (route === 'pass' && (req.method !== 'GET' || new URL(req.url).origin !== new URL(scope).origin)) return;
    event.respondWith((async () => {
      if (moneyRoute(req, scope, await listed()) === 'file') {
        // (a hashed file is its own URL, no query to ignore: an exact lookup, the cheaper one)
        const hit = await (await own()).match(req, { ignoreSearch: !hashed(req.url) });
        if (hit) return hit;
      } else if (hashed(req.url)) {
        // an open page of the build before: its own files from its cache (kept while it's open: HELD_KEY)
        for (const c of await olderCaches()) {
          const hit = await c.match(req);
          if (hit) return hit;
        }
      }
      return fetch(req);
    })());
  });
}
