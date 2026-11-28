// お金's own app's worker (docs/finance.md): the same service-worker.js, registered by the /money/ page alone
// (ui-state/moneySw.ts) as `service-worker.js?entry=money` with the scope /money/, so its own home-screen app (its
// own storage container on iOS) fetches お金's few files, never the island's ~3.6 MB precache. index.ts runs this
// instead of the island's worker when its URL says so.
// - install: the list the build wrote (scripts/headers.ts → money/precache.json: the page's shell, its first load's
//   JS and CSS, the fonts it draws with, its manifest and icons) into its own cache, `island-money-<version>`
//   (caches.ts MONEY_PREFIX: the island's worker never deletes it, nor this one the island's);
// - navigations under /money/: the network first, the cached shell after NET_FALLBACK_MS or offline;
// - a same-origin GET of a listed file: the cache first; anything else passes through untouched: the relay's /api
//   (another origin, a POST) and every other response never goes into Cache API;
// - activate: the older `island-money-*` caches go, nothing else.
// The decisions are pure (moneyRoute, moneyFiles, staleMoneyCaches: money.test.ts); startMoney wires them.
import { MONEY_PREFIX, isMoneyCache } from './caches.ts';
import { netOrSaved } from './netFallback.ts';

/** The registration's query naming this worker (`?entry=money`). */
export const MONEY_ENTRY = 'money';
/** The build's list of the money app's files (scripts/headers.ts), beside its shell. */
export const MONEY_LIST = 'money/precache.json';
/** The money app's shell, its scope's own page (scripts/headers.ts writes build-pages/money/index.html). */
export const MONEY_SHELL = 'money/';

/** Whether the worker at `href` is お金's (its registration's `?entry=money`). */
export const isMoneyWorker = (href: string): boolean => new URL(href).searchParams.get('entry') === MONEY_ENTRY;

/** A version's cache. */
export const moneyCacheName = (version: string): string => MONEY_PREFIX + version;

/** What activate deletes: the older money caches only (never the island's, a saved area or anything else). */
export const staleMoneyCaches = (keys: readonly string[], current: string): string[] => keys.filter((k) => isMoneyCache(k) && k !== current);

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

/** How a request is answered: `nav` the network, else the cached shell; `file` the cache, else the network; `pass` the
 *  worker stays out of it (no respondWith: the browser's own fetch, nothing stored). */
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
  const name = moneyCacheName(version);
  /** The listed files (read back from the cache's keys on a worker started later). */
  let files: Promise<Set<string>> | null = null;
  const listed = (): Promise<Set<string>> =>
    (files ??= caches.open(name).then(async (c) => new Set((await c.keys()).map((r) => new URL(r.url)).map((u) => u.origin + u.pathname))));

  self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
      const res = await fetch(new URL(MONEY_LIST, root), { cache: 'no-cache' });
      const list = moneyFiles(res.ok ? await res.json() : null, root);
      if (!list) throw new Error(`${MONEY_LIST}: not a list`);
      const cache = await caches.open(name);
      // (the shell and the list's own files past the HTTP cache: a deploy's must be this build's)
      await cache.addAll(list.map((u) => new Request(u, { cache: u === shell || !u.includes('/_app/immutable/') ? 'no-cache' : 'default' })));
      files = Promise.resolve(new Set(list.map((u) => new URL(u)).map((x) => x.origin + x.pathname)));
      await self.skipWaiting();
    })());
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      for (const k of staleMoneyCaches(await caches.keys(), name)) await caches.delete(k);
      await self.clients.claim();
    })());
  });

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    // (a `file` decided against the list once read: a request before then goes to the network)
    const route = moneyRoute(req, scope, new Set());
    if (route === 'nav') {
      const net = fetch(req).then((r) => (r.ok ? r : null), () => null);
      event.respondWith(netOrSaved(net, () => caches.open(name).then((c) => c.match(shell)), { online: self.navigator.onLine !== false }));
      return;
    }
    if (route === 'pass' && (req.method !== 'GET' || new URL(req.url).origin !== new URL(scope).origin)) return;
    event.respondWith((async () => {
      if (moneyRoute(req, scope, await listed()) === 'file') {
        const hit = await (await caches.open(name)).match(req, { ignoreSearch: true });
        if (hit) return hit;
      }
      return fetch(req);
    })());
  });
}
