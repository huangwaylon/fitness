// The service worker's launch and update (docs/backend.md "Service worker"): a first visit's page comes from the
// network; once installed, a navigation is this version's cached shell at once (the network not waited on, however
// slow); a deploy (a new worker, _app/version.json naming a new version) reloads the page only once the new worker
// controls it, so the reload is served the new build's own shell.
import { expect, test, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu, hudMenu } from './hud.ts';
import { newRecord } from './record.ts';
import { ORIGIN as ITS, cors, payload } from './its.ts';
import { shellOf, shellSettles } from './swShell.ts';

test.use({ serviceWorkers: 'allow' });
// one test at a time, in order: a deploy (scripts/serve-build.ts /__e2e/deploy) changes the worker's script for the
// whole server, so another of these running at once took it as its own new worker in the middle of its reload
test.describe.configure({ mode: 'default' });

const controlled = (page: Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
/** The room's files as the worker keeps them (service-worker/blobCache.ts: IndexedDB `island-files`, store `room`, a
 *  row {b: Blob, t: type, s: status} by URL): `keys` its URLs; `move` a real model's row under an older `?v=` beside
 *  it and the index deleted (a cache from before it), its URL and the old one's; `index` the index's JSON. */
const roomFiles = <T,>(page: Page, op: 'keys' | 'move' | 'index') => page.evaluate(async (op) => {
  const d = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('island-files', 4);
    r.onupgradeneeded = () => ['room', 'art', 'tiles', 'photos', 'foodImg', 'placePic'].forEach((n) => r.result.objectStoreNames.contains(n) || r.result.createObjectStore(n));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const ask = <R,>(q: IDBRequest<R>) => new Promise<R>((ok, no) => ((q.onsuccess = () => ok(q.result)), (q.onerror = () => no(q.error))));
  const scope = (await navigator.serviceWorker.getRegistration())!.scope, idxUrl = new URL('__room-index', scope).href;
  try {
    const keys = (await ask(d.transaction('room').objectStore('room').getAllKeys())) as string[];
    if (op === 'keys') return keys;
    if (op === 'index') {
      const row = (await ask(d.transaction('room').objectStore('room').get(idxUrl))) as { b: Blob } | undefined;
      return row ? JSON.parse(await row.b.text()) : {};
    }
    const k = keys.find((u) => u.includes('/room/world3d/') && u.includes('?v='))!, old = k.replace(/\?v=[^&]+/, '?v=0');
    const os = d.transaction('room', 'readwrite').objectStore('room');
    const row = await ask(os.get(k));
    os.delete(k);
    os.put({ b: new Blob(['old'], { type: 'model/gltf-binary' }), t: 'model/gltf-binary', s: 200 }, old);
    os.put(row, k);
    os.delete(idxUrl);
    await new Promise((ok) => (os.transaction.oncomplete = ok));
    return { url: new URL(k).pathname + new URL(k).search, old: new URL(old).pathname + new URL(old).search };
  } finally {
    d.close();
  }
}, op) as Promise<T>;
/** A first launch's warm-up done (service-worker/index.ts `warm`: the worker's fetches of the models and art the page
 *  had before it was in), so the worker's fetches after it are the test's own. Before the goto. */
const warmed = async (page: Page) => {
  await page.addInitScript(() => navigator.serviceWorker?.addEventListener('message', (e) => (e.data as { k?: string } | null)?.k === 'warmed' && ((window as unknown as { __warmed?: boolean }).__warmed = true)));
  return () => page.waitForFunction(() => (window as unknown as { __warmed?: boolean }).__warmed === true, null, { timeout: 60_000 });
};

/** The app hidden (as iOS hides it) and, `away`, shown again as if after 6 minutes (its hide back-dated), again until
 *  the page is a new one: the deploy taken in a fresh return once its worker controls the page and nothing is in hand;
 *  not `away`, hidden only (a build it can't work with is taken as it hides: ui-state/update.svelte.ts). One hide a second
 *  while no navigation of the page's is on its way, never an evaluate during the reload: the old poll hid every few
 *  hundred ms through the reload itself, and on CI's loaded runners (the likeliest cause; not seen in 45 runs here, under
 *  load too) an evaluate that met the page's commit never settled,
 *  nor any after it (8 timeouts at 120 s in 48 h, 11-19..11-20: 「waiting on the predicate」, then the
 *  diagnostics' own evaluate hung too; the retry passed in 6 s). */
async function hideIntoDeploy(page: Page, away = true) {
  await page.evaluate(() => ((window as unknown as { __old?: boolean }).__old = true));
  let navigating = false;
  const onRequest = (r: import('@playwright/test').Request) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navigating = true;
  };
  page.on('request', onRequest);
  try {
    const end = Date.now() + 60_000;
    while (Date.now() < end) {
      const came = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: 1000 }).then(() => true, () => false);
      if (!navigating) {
        await page.evaluate((away) => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
          document.dispatchEvent(new Event('visibilitychange'));
          if (!away) return;
          sessionStorage.setItem('island.tabHiddenAt', String(Date.now() - 6 * 60_000));
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
          document.dispatchEvent(new Event('visibilitychange'));
        }, away).catch(() => {});
      }
      if (await came) break;
      // (a navigation that started: its commit waited for, no more hides into it)
      if (navigating && (await page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: 30_000 }).then(() => true, () => false))) break;
    }
  } finally {
    page.off('request', onRequest);
  }
  await page.waitForLoadState('domcontentloaded');
  const fresh = await page.evaluate(() => !(window as unknown as { __old?: boolean }).__old).catch(() => false);
  if (!fresh) throw new Error(`not reloaded into the deploy ${away ? 'as the app came back' : 'as the app hid'}\n${JSON.stringify(await swState(page))}`);
}
/** A fresh return's once-a-second ask passed (AppShell's tick), as a wall-clock poll: then nothing reloaded proves
 *  the moment was refused, not yet unasked. */
const aTick = (t0 = Date.now()) => expect.poll(() => Date.now() - t0 >= 1200, { intervals: [100] }).toBe(true);
/** The page's workers and the app's reload marks: what a deploy not taken was waiting on (a CI flake's message). */
const swState = (page: Page) => Promise.race([page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  const w = (x?: ServiceWorker | null) => x && `${x.state}${x.scriptURL === navigator.serviceWorker.controller?.scriptURL ? ' (in control)' : ''}`;
  const kept = Object.fromEntries(['island.reloadAt', 'island.updateFor', 'island.staleFor', 'e2e.swChanged'].map((k) => [k, sessionStorage.getItem(k)]));
  return { installing: w(reg?.installing), waiting: w(reg?.waiting), active: w(reg?.active), ...kept, open: document.querySelectorAll('dialog[open]').length };
}).catch((x: Error) => x.message), new Promise<string>((ok) => setTimeout(ok, 5000, `the page answered no evaluate in 5 s (at ${page.url()})`))]);

/**
 * Chromium's ask to swap the old worker out again, once it can act on it. A deploy's worker installed (it called
 * skipWaiting()), Chromium tells the old one to stop as soon as it's idle, but only if it's running then: one still
 * starting up (a page's fetch had just woken it) isn't told, and is stopped only by its idle timeout, which Chromium
 * skips for a worker DevTools is attached to, as Playwright is to every service worker. The new worker then waited
 * out Chromium's 5-minute lame-duck timer (CI: ~1 run in 80, the old worker running with nothing in flight, the new
 * one installed; stopping the old one swapped them at once). So when an old worker comes up running while a new one
 * waits, the swap is asked for once more (CDP ServiceWorker.skipWaiting: what the install's own call did), and the
 * old one goes once its events are done. (Not on a phone: WebKit, and no DevTools.)
 */
async function askSwapAgain(page: Page, context: import('@playwright/test').BrowserContext) {
  const cdp = await context.newCDPSession(page);
  const versions = new Map<string, { status: string; running: string; reg: string }>();
  const scopes = new Map<string, string>();
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    for (const r of registrations) scopes.set(r.registrationId, r.scopeURL);
  });
  cdp.on('ServiceWorker.workerVersionUpdated', ({ versions: vs }) => {
    for (const v of vs) {
      const was = versions.get(v.versionId);
      versions.set(v.versionId, { status: v.status, running: v.runningStatus, reg: v.registrationId });
      const waiting = [...versions.values()].some((w) => w.status === 'installed' && w.reg === v.registrationId);
      const cameUp = v.status === 'activated' && v.runningStatus === 'running' && was?.running === 'starting';
      const scopeURL = scopes.get(v.registrationId);
      if (waiting && cameUp && scopeURL) void cdp.send('ServiceWorker.skipWaiting', { scopeURL }).catch(() => {});
    }
  });
  await cdp.send('ServiceWorker.enable');
}

// (in Chromium: WebKit's Playwright build doesn't route a service worker's own fetches)
test('a navigation is the cached shell at once; a deploy is taken as the app comes back after a while away, never in front nor at a quick switch (設定 stays open)', { tag: '@chromium' }, async ({ page, context }) => {
  test.setTimeout(120_000);
  const first = await page.goto('?demo');
  expect(first?.fromServiceWorker()).toBe(false);
  await islandUp(page);
  await controlled(page);

  // the network for pages held until the shell is up (a gate this test opens): the reload doesn't wait for it
  let open = () => {};
  const gate = new Promise<void>((r) => (open = r));
  const held = async (route: import('@playwright/test').Route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    await gate;
    await route.fallback().catch(() => {});
  };
  await context.route('**/*', held);
  const again = await page.reload();
  expect(again?.fromServiceWorker()).toBe(true);
  // (the shell up, the network still held: its HUD; the island under it loads after)
  await expect(hudMenu(page)).toBeVisible();
  open();
  await context.unroute('**/*', held);
  await controlled(page);

  // a deploy: a changed worker, and version.json naming a new version
  // (the server's stand-in for a deploy: the worker's script changes; scripts/serve-build.ts)
  await askSwapAgain(page, context);
  await page.request.get('/__e2e/deploy');
  let asked = 0;
  await context.route('**/_app/version.json', (route) => (asked++, route.fulfill({ contentType: 'application/json', body: '{"version":"next"}' })));
  await page.evaluate(() => {
    // (the first: Chromium may install the same worker again as the reload starts, a second claim after it)
    navigator.serviceWorker.addEventListener('controllerchange', () => sessionStorage.getItem('e2e.swChanged') ?? sessionStorage.setItem('e2e.swChanged', String(Date.now())));
    (window as unknown as { __before?: boolean }).__before = true;
  });
  // (Kit checks version.json as the app comes back to the front)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await fromMenu(page, 'settings');
  // the new worker in control, the app still in front: no reload, 設定 open (the phones before: the whole island
  // reloaded under it)
  await page.waitForFunction(() => !!sessionStorage.getItem('e2e.swChanged'), null, { timeout: 60_000 });
  await page.evaluate(() => new Promise((ok) => setTimeout(ok)));
  expect(await page.evaluate(() => [!!(window as unknown as { __before?: boolean }).__before, sessionStorage.getItem('island.reloadAt')])).toEqual([true, null]);
  await expect(page.locator('dialog[open] [data-settings]')).toBeVisible();
  // back after a while away with 設定 open: kept for later; closed, a quick switch away and back keeps it too; the next
  // return after a while takes it
  const switchAway = (awayMs: number) => page.evaluate((awayMs) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    sessionStorage.setItem('island.tabHiddenAt', String(Date.now() - awayMs));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, awayMs);
  await switchAway(6 * 60_000);
  await aTick();
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await switchAway(10_000);
  await aTick();
  expect(await page.evaluate(() => [!!(window as unknown as { __before?: boolean }).__before, sessionStorage.getItem('island.reloadAt')])).toEqual([true, null]);
  await hideIntoDeploy(page);
  // reloaded: a new page (not the one marked), by the app (its reloadAt), the HUD up
  await expect.poll(() => page.evaluate(() => !(window as unknown as { __before?: boolean }).__before && !!sessionStorage.getItem('island.reloadAt')).catch(() => false), { timeout: 60_000, message: 'the app reloaded into the new worker' }).toBe(true).catch(async (e: Error) => {
    throw new Error(`${e.message}\n(version.json asked ${asked}×; ${JSON.stringify(await swState(page))})`);
  });
  await context.unroute('**/_app/version.json');
  await expect(hudMenu(page)).toBeVisible();
  const [changed, reloadAt] = await page.evaluate(() => [sessionStorage.getItem('e2e.swChanged'), sessionStorage.getItem('island.reloadAt')]);
  expect(changed, 'the new worker claimed the page').not.toBeNull();
  expect(Number(reloadAt)).toBeGreaterThanOrEqual(Number(changed));
});

// (Chromium: offline as offline.spec takes it)
test('a first visit registers the worker only once the island has its models in; then it opens offline', { tag: '@chromium' }, async ({ page, context }) => {
  test.setTimeout(120_000);
  // when the app registers it, and whether the island had loaded() then (ui-state/swLate.ts)
  await page.addInitScript(() => {
    const reg = ServiceWorkerContainer.prototype.register;
    ServiceWorkerContainer.prototype.register = function (...a: Parameters<typeof reg>) {
      const w = window as unknown as { __world3d?: { loaded(): boolean }; __reg?: boolean[] };
      (w.__reg ??= []).push(!!w.__world3d?.loaded());
      return reg.apply(this, a);
    };
  });
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  expect(await page.evaluate(() => (window as unknown as { __reg?: boolean[] }).__reg)).toEqual([true]);
  // the room files it fetched before the worker was in, kept by the worker now (swLate.ts's `warm`): no reload needed;
  // every one, and the transcoder its worker fetched (not in the page's timings) with the first KTX2 pack (WebKit's
  // warm-up stalled at its first file, review 11-13 N1: checked by hand there, a worker's fetches aren't routed in it)
  const fetched = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => new URL(u).pathname.includes('/room/')));
  expect(fetched.length).toBeGreaterThan(20);
  await expect.poll(async () => {
    const kept = await roomFiles<string[]>(page, 'keys');
    const missing = fetched.filter((u) => !kept.includes(u));
    if (fetched.some((u) => u.includes('/room/tex/')) && !kept.some((u) => u.includes('/room/basis/'))) missing.push('room/basis/');
    return missing;
  }, { timeout: 30_000 }).toEqual([]);
  await context.setOffline(true);
  const again = await page.reload();
  expect(again?.fromServiceWorker()).toBe(true);
  await islandUp(page);
  await context.setOffline(false);
});

/** A hashed chunk the new build's install has to fetch (as a deploy's changed chunk: not in the cached shell to copy). */
const notCached = (page: Page) => page.evaluate(async () => {
  const key = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
  const cache = await caches.open(key);
  const req = (await cache.keys()).find((r) => r.url.includes('/_app/immutable/chunks/'))!;
  await cache.delete(req);
  return new URL(req.url).pathname;
});
/** A deploy seen as the app comes back to the front (the first test's stand-ins). */
async function deploy(page: Page, context: import('@playwright/test').BrowserContext) {
  await askSwapAgain(page, context);
  await page.request.get('/__e2e/deploy');
  let asked = 0;
  await context.route('**/_app/version.json', (route) => (asked++, route.fulfill({ contentType: 'application/json', body: '{"version":"next"}' })));
  await page.evaluate(() => {
    // (the first: Chromium may install the same worker again as the reload starts, a second claim after it)
    navigator.serviceWorker.addEventListener('controllerchange', () => sessionStorage.getItem('e2e.swChanged') ?? sessionStorage.setItem('e2e.swChanged', String(Date.now())));
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

/** The build this page runs (Kit's bootstrap's version). */
const buildOf = (page: Page) => page.evaluate(() => /version: "([^"]+)"/.exec([...document.scripts].map((s) => s.textContent).join())?.[1] ?? null);
/** A deploy while the app is away: the worker's script changed, and version.json names `next` (its check tells the
 *  worker, which then races the next launch). The deploy's page itself: `?e2eVersion=next` (scripts/serve-build.ts:
 *  build next's page, its entry chunks at new URLs, in no cache). */
async function deployAway(page: Page, context: import('@playwright/test').BrowserContext) {
  await askSwapAgain(page, context);
  await page.request.get('/__e2e/deploy');
  await context.route('**/_app/version.json', (route) => route.fulfill({ contentType: 'application/json', body: '{"version":"next","compat":1}' }));
  await page.evaluate(() => fetch('_app/version.json', { cache: 'no-store' }).then((r) => r.json()));
}
/** The page's own version checks kept from the worker until a test's deploy (deployAway's route then answers them),
 *  from before its first load. Each names this build the deployed one (caches.ts FRESH_KEY), and the worker drops that
 *  record for deployAway's `next` only in its waitUntil, after the page has its answer: under CI load the deploy's
 *  launch read the record first (or the claim's own check wrote it again late) and was a `skip`, the old build's
 *  cached shell (gate runs 44294831000, 44336128728: 「skip」 for 「net」/「cache」). Before the first goto. */
const noOwnChecks = (context: import('@playwright/test').BrowserContext) => context.route('**/_app/version.json', (route) => route.abort());
/** The worker's record that the network named this build the deployed one (caches.ts FRESH_KEY) dropped: the next
 *  launch races. */
const unfresh = (page: Page) => page.evaluate(async () => {
  const key = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
  await (await caches.open(key)).delete('__fresh');
});
/** Whether the worker has that record (a `same` race's, written after the page is answered). */
const fresh = (page: Page) => page.evaluate(async () => {
  const key = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
  return !!(await (await caches.open(key)).match('__fresh'));
});

// (the phones, 11-11..11-14: a cold open into a waiting deploy showed the old build's HUD ~3 s, then reloaded under the
// player; 11-14..11-21 the deploy's page booted under the older worker, which missed its cache for each new chunk: 48 %
// of launches, ~650 ms slower; now the cached shell, every chunk its own, the deploy taken at the next hide)
test('a launch after a deploy is the cached shell (`new`), its lazy sheets from its own cache, no reload in front; no deploy: the cached shell (same, then skip); slow or offline: the cached shell (service-worker/caches.ts checkShell)', { tag: '@chromium' }, async ({ page, context }) => {
  // (a first install, its ~500 files, then six launches: the budget its siblings with an install have)
  test.setTimeout(90_000);
  // (the page's own version checks kept from the worker from the start: noOwnChecks; here unfresh() too would lose
  // to the claim's: CI's `skip` for `same`)
  await noOwnChecks(context);
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  const own = await buildOf(page);
  // no deploy: the network's page is this build's, so the cached shell (its chunks all cached); then no race at all
  await unfresh(page);
  await page.goto('?demo');
  await islandUp(page);
  await shellSettles(page, 'same');
  await expect.poll(() => fresh(page)).toBe(true);
  await page.goto('?demo');
  await islandUp(page);
  expect(await shellOf(page)).toBe('skip');
  // the network's page's headers in time but its body 3 s late (one bar): the cached shell, the body read after it
  await unfresh(page);
  await page.goto('?demo&e2eSlowBody=3000');
  await islandUp(page);
  expect(await buildOf(page)).toBe(own);
  await shellSettles(page, 'same');
  // offline: the cached shell at once
  await context.setOffline(true);
  await page.goto('?demo');
  await islandUp(page);
  expect(await shellOf(page)).toBe('cache');
  await context.setOffline(false);
  await context.unroute('**/_app/version.json');
  // a deploy: the network's page names it, the cached shell all the same (no chunk from the network), a lazy sheet too
  await deployAway(page, context);
  await page.evaluate(() => sessionStorage.removeItem('island.reloadAt'));
  const open = await page.goto('?demo&e2eVersion=next');
  expect(open?.fromServiceWorker()).toBe(true);
  await islandUp(page);
  expect(await buildOf(page)).toBe(own);
  await shellSettles(page, 'new');
  expect(await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('?e2e=')).length), 'none of the deploy\'s chunks').toBe(0);
  // (設定, then ずかん from it: two lazy sheets)
  await fromMenu(page, 'zukan');
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt')), 'no reload in front').toBeNull();
  await context.unroute('**/_app/version.json');
});

// (a notification's tap on the closed app into a waiting deploy, the user's report 2026-11-13: ボット opened on 保養所,
// then the launch's reload went back to the island; now the cached shell opens it, no reload in front)
test('a cold open at ?open=its into a waiting deploy opens ボット on 保養所 on the cached shell, and it stays', { tag: '@chromium' }, async ({ page, context }) => {
  await page.addInitScript(() => {
    localStorage.setItem('e2e.render', 'none');
    sessionStorage.setItem('e2e.docs', String(Number(sessionStorage.getItem('e2e.docs') ?? 0) + 1));
  });
  const rec = newRecord();
  await rec.pair(context, 'A');
  await context.route(`${ITS}/**`, (route) => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors() })
    : route.fulfill({ status: 200, contentType: 'application/json', headers: cors(), body: JSON.stringify(payload(rec.now())) }));
  await noOwnChecks(context);
  await page.goto('');
  await islandUp(page);
  await controlled(page);
  const own = await buildOf(page);
  await deployAway(page, context);
  await page.evaluate(() => sessionStorage.setItem('e2e.docs', '0'));
  await page.goto('?open=its&e2eVersion=next');
  await islandUp(page);
  expect(await buildOf(page)).toBe(own);
  await shellSettles(page, 'new');
  const sheet = page.locator('dialog[open] [data-bots]');
  await expect(sheet).toHaveAttribute('data-tab', 'its');
  await expect(sheet.locator('[data-its-verdict]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).has('open'))).toBe(false);
  await expect(sheet).toHaveAttribute('data-tab', 'its');
  expect(await page.evaluate(() => Number(sessionStorage.getItem('e2e.docs')))).toBe(1);
  await context.unroute('**/_app/version.json');
});

test('a deploy this build can\'t work with (version.json compat past its own: contract/compat.ts) is taken as the app hides, never in front', { tag: '@chromium' }, async ({ page, context }) => {
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await fromMenu(page, 'settings');
  await askSwapAgain(page, context);
  await page.request.get('/__e2e/deploy');
  await context.route('**/_app/version.json', (route) => route.fulfill({ contentType: 'application/json', body: '{"version":"next","compat":99}' }));
  await page.evaluate(() => {
    navigator.serviceWorker.addEventListener('controllerchange', () => sessionStorage.getItem('e2e.swChanged') ?? sessionStorage.setItem('e2e.swChanged', String(Date.now())));
    (window as unknown as { __before?: boolean }).__before = true;
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => !!sessionStorage.getItem('e2e.swChanged'), null, { timeout: 60_000 });
  await page.evaluate(() => new Promise((ok) => setTimeout(ok)));
  // 設定 open: kept
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
  await expect(page.locator('dialog[open] [data-settings]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // nothing open, still in front: kept (the player may be walking the island)
  await aTick();
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
  await hideIntoDeploy(page, false);
  await context.unroute('**/_app/version.json');
  await expect(hudMenu(page)).toBeVisible();
});

test('a deploy whose install fails reloads nothing; the next time the app comes back it installs, and the next return after a while reloads', { tag: '@chromium' }, async ({ page, context }) => {
  test.setTimeout(120_000);
  const warm = await warmed(page);
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await warm();
  const chunk = await notCached(page);
  let failed = 0;
  const fail = (route: import('@playwright/test').Route) => (failed++, route.fulfill({ status: 503, body: '' }));
  await context.route(`**${chunk}`, fail);
  const navs: string[] = [];
  page.on('framenavigated', (f) => f === page.mainFrame() && navs.push(f.url()));
  await deploy(page, context);
  // (the new worker tried and failed: its install asked for the chunk, it went redundant, the page still the old one's)
  await expect.poll(() => failed, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return !!reg && !reg.installing && !reg.waiting;
  }, null, { timeout: 30_000, polling: 200 });
  // a task after it: the app's own statechange listener (newWorker false) and its effects have run, reloading nothing
  await page.evaluate(() => new Promise((ok) => setTimeout(ok)));
  expect(navs, 'no reload into the old cached shell').toEqual([]);
  expect(await page.evaluate(() => [sessionStorage.getItem('e2e.swChanged'), sessionStorage.getItem('island.reloadAt')])).toEqual([null, null]);
  // the network back: the next time the app comes to the front it asks again and installs; the next return reloads
  await context.unroute(`**${chunk}`, fail);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => !!sessionStorage.getItem('e2e.swChanged'), null, { timeout: 60_000 });
  await hideIntoDeploy(page);
  await context.unroute('**/_app/version.json');
  await expect(hudMenu(page)).toBeVisible();
  const [changed, reloadAt] = await page.evaluate(() => [sessionStorage.getItem('e2e.swChanged'), sessionStorage.getItem('island.reloadAt')]);
  expect(changed, 'the new worker claimed the page').not.toBeNull();
  expect(Number(reloadAt)).toBeGreaterThanOrEqual(Number(changed));
});

// (the phones, 2026-11-14: a launch's reload came ~3 s in, under the player. The new worker installed in 0.3 s, then
// waited ~2 s to activate: the old one's fetches of art held their events open on the bounded caches' index write)
test('a deploy\'s worker takes over at once though the old one just served art: no event waits on the index\'s write (service-worker/bounded.ts)', { tag: '@chromium' }, async ({ page, context }) => {
  const warm = await warmed(page);
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await warm();
  await askSwapAgain(page, context);
  await page.request.get('/__e2e/deploy');
  const ms = await page.evaluate(async () => {
    const reg = (await navigator.serviceWorker.getRegistration())!;
    // art through the old worker (kept on first use, marked in its index): new URLs, so each is fetched and kept
    await Promise.all(['ace', 'admiral'].map((n) => fetch(new URL(`art/villagers/${n}.webp?e2e=bounded`, reg.scope)).then((r) => r.blob())));
    const at: Record<string, number> = {};
    const took = new Promise<void>((done) => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing!;
        // (each change's event time: no wall clock read)
        w.addEventListener('statechange', (e) => {
          at[w.state] ??= e.timeStamp;
          if (w.state === 'activating' || w.state === 'redundant') done();
        });
      }, { once: true });
    });
    await reg.update();
    await took;
    return at.activating !== undefined && at.installed !== undefined ? at.activating - at.installed : -1;
  });
  expect(ms, 'installed → activating (ms)').toBeGreaterThanOrEqual(0);
  expect(ms, 'installed → activating (ms): the old worker idle').toBeLessThan(800);
});

/** This page's build said (ui-state/swLate.ts `live`) and kept in the shell (LIVE_KEY). */
const saidBuild = async (page: Page) => expect.poll(async () => page.evaluate(async (v) => {
  const reg = (await navigator.serviceWorker.getRegistration())!, key = `island-shell-${v}`;
  const r = await (await caches.open(key)).match(new URL('__live', reg.scope).href);
  return r ? Object.values((await r.json()) as Record<string, string>) : [];
}, await buildOf(page)), { timeout: 30_000, message: 'the page said its build' }).toHaveLength(1);
/** The shells there are (their versions, in creation order). */
/** Older builds' shells `names` (each holding one file), then this build's own made again after them (its entries put
 *  back): a phone's creation order, older shells before the current (caches.ts olderShells: one made after the current
 *  is the next deploy's, installing). */
const asOlder = (page: Page, names: string[]) => page.evaluate(async (ns) => {
  const own = (await caches.keys()).find((k) => k.startsWith('island-shell-'))!;
  for (const n of ns) await (await caches.open(`island-shell-${n}`)).put('/x.js', new Response('x'));
  const from = await caches.open(own), all = await Promise.all((await from.keys()).map(async (r) => [r, (await from.match(r))!] as const));
  await caches.delete(own);
  const to = await caches.open(own);
  for (const [r, res] of all) await to.put(r, res);
}, names);
const shellsOf = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('island-shell-')).map((k) => k.replace('island-shell-', '')));
/** A deploy's worker installed and activated (the e2e's deploy: the same version, a changed script). */
async function activatedDeploy(page: Page, context: import('@playwright/test').BrowserContext) {
  if (context.browser()?.browserType().name() === 'chromium') await askSwapAgain(page, context);
  await page.request.get('/__e2e/deploy');
  await page.evaluate(async () => {
    const reg = (await navigator.serviceWorker.getRegistration())!;
    const took = new Promise<void>((done) => reg.addEventListener('updatefound', () => {
      const w = reg.installing!;
      w.addEventListener('statechange', () => (w.state === 'activated' || w.state === 'redundant') && done());
    }, { once: true }));
    await reg.update();
    await took;
  });
}

test('a deploy keeps the newest older shell and the open pages\' own, then only theirs once each said its build; a page that didn\'t: the newest older alone (service-worker/caches.ts staleCaches, index.ts dropOlder)', { tag: '@chromium' }, async ({ page, context }) => {
  // older builds' shells, made before this one's as a phone's are (caches.ts olderShells: one made after the current is
  // the next deploy's, installing): seeded before the first install, from a page of the origin no worker controls yet
  await page.goto('_app/version.json');
  await page.evaluate(async () => {
    for (const n of ['old-a', 'old-b', 'old-c', 'old-d', 'old-e']) await (await caches.open(`island-shell-${n}`)).put('/x.js', new Response('x'));
  });
  // a second window that never says its build (no app in it): unsure, the newest older kept (three till 2026-11-21)
  const other = await context.newPage();
  await other.goto('_app/version.json');
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await saidBuild(page);
  const shells = () => shellsOf(page);
  const own = (await buildOf(page))!;
  await activatedDeploy(page, context);
  expect(await shells()).toEqual(['old-e', own]);
  // it gone, every open page said its build (this one's, the current): the newest older kept at the activation, then
  // dropped once this page says its build to the new worker (its claim: index.ts dropOlder, this shell whole)
  await other.close();
  await activatedDeploy(page, context);
  // (its launch's hold over: a new worker's is 30 s, or the page's `net` at its next launch)
  await page.evaluate(() => navigator.serviceWorker.controller?.postMessage({ k: 'flush' }));
  await expect.poll(shells, { timeout: 15_000 }).toEqual([own]);
  // the app still runs, its lazy sheets from its shell
  await fromMenu(page, 'settings');
  await expect(page.locator('dialog[open] [data-settings]')).toBeVisible();
});

// Two builds in sequence (storage.use `shells` 2 on 37 of 39 phone samples, 11-22..12-10): the build before's shell
// (this one's files, 英語すごろく's word lists at an older hash: a feature chunk that changed has a new URL; never
// prefetched, unlike the wedding board, so this shell has none of it till the install carries it) goes once the
// deploy's install has carried them in, so the next cold worker reads one shell's entries, not two (caches.ts
// olderDroppable: by feature, not URL); a Cache API cache from before IndexedDB (11-24) swept at the activation.
test('two builds in sequence leave one shell: the older one goes once this one carries its features, a changed chunk\'s new URL notwithstanding; a pre-IndexedDB cache swept', { tag: '@chromium' }, async ({ page, context }) => {
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await saidBuild(page);
  const own = (await shellsOf(page))[0];
  const words = await page.evaluate(async () => {
    const scope = (await navigator.serviceWorker.getRegistration())!.scope;
    const from = await caches.open((await caches.keys()).find((k) => k.startsWith('island-shell-'))!), to = await caches.open('island-shell-before');
    // (the old word lists first: a launch's end mid-copy runs dropOlder, which would drop a part copy holding nothing
    // this shell lacks, its later puts into a deleted cache: the gate's slow runners)
    const old = new URL('_app/immutable/chunks/sg.0ld0ld00.js', scope).href;
    await to.put(old, new Response('export {};', { headers: { 'content-type': 'text/javascript' } }));
    for (const r of await from.keys()) await to.put(r, (await from.match(r))!);
    await (await caches.open('island-room-v1')).put(new URL('room/x.glb', scope).href, new Response('x'));
    return old;
  });
  // (made before this one's, as the build before's is: caches.ts olderShells)
  await asOlder(page, []);
  expect(await shellsOf(page)).toEqual(['before', own]);
  await activatedDeploy(page, context);
  expect(await page.evaluate(() => caches.has('island-room-v1')), 'the pre-IndexedDB cache swept').toBe(false);
  // (its launch's hold over: the drop runs after it)
  await page.evaluate(() => navigator.serviceWorker.controller?.postMessage({ k: 'flush' }));
  await expect.poll(() => shellsOf(page), { timeout: 15_000 }).toEqual([own]);
  // the word lists carried in at their new hashes, the old one gone with its shell
  const held = await page.evaluate(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url).filter((u) => /\/chunks\/sg\./.test(u)), `island-shell-${own}`);
  expect(held.length).toBeGreaterThan(0);
  expect(held).not.toContain(words);
  await fromMenu(page, 'settings');
  await expect(page.locator('dialog[open] [data-settings]')).toBeVisible();
});

// The next deploy's shell, installing as this worker's launch ends (its install waits for that launch: index.ts
// launchDone; the page's `live` runs this worker's dropOlder and dedupe at the same moment): never taken for an older
// one, its copied chunks and itself kept (caches.ts olderShells; the build before's shell is dropped as ever).
test('the next deploy\'s shell, installing beside this worker, is kept whole by its dropOlder and dedupe; the build before\'s still goes', { tag: '@chromium' }, async ({ page }) => {
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await saidBuild(page);
  const own = (await shellsOf(page))[0];
  // the build before's (a copy of this one's, made before it) and the next's (a copy, made after it: its install's copy)
  const copy = (to: string) => page.evaluate(async ([o, t]) => {
    const from = await caches.open(`island-shell-${o}`), dst = await caches.open(`island-shell-${t}`);
    for (const r of await from.keys()) await dst.put(r, (await from.match(r))!);
    return (await dst.keys()).length;
  }, [own, to] as const);
  await copy('before');
  await asOlder(page, []);
  const n = await copy('next');
  expect(await shellsOf(page)).toEqual(['before', own, 'next']);
  // this page says its build again (as at a claim), its launch over: dropOlder, then dedupe
  await page.evaluate((v) => {
    navigator.serviceWorker.controller?.postMessage({ k: 'live', v });
    navigator.serviceWorker.controller?.postMessage({ k: 'flush' });
  }, own);
  await expect.poll(() => shellsOf(page), { timeout: 15_000 }).toEqual([own, 'next']);
  expect(await page.evaluate(async () => (await (await caches.open('island-shell-next')).keys()).length), 'every entry of the next shell kept').toBe(n);
});

test('a slow install is waited for (no reload before its worker is in); a static file that fails costs only itself; the unchanged ones are copied', { tag: '@chromium' }, async ({ page, context }) => {
  test.setTimeout(120_000);
  const warm = await warmed(page);
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await warm();
  const chunk = await notCached(page);
  // the manifest gone from the old shell, so the install fetches it (the unchanged static files are copied: below)
  await page.evaluate(async () => {
    const key = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
    await (await caches.open(key)).delete('manifest.webmanifest');
  });
  // (the worker's own fetches of static files till the reload: after it, the page's art comes through it too)
  const statics = new Set<string>();
  let installing = true;
  context.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (installing && r.serviceWorker() && /\/(art|hiking|travel)\/|\.webmanifest$/.test(p)) statics.add(p.split('/').at(-1)!);
  });
  // the chunk takes 12 s (past every give-up the page and the worker have, 10 s: reload.ts ACTIVATE_WAIT_MS,
  // netFallback.ts NO_COPY_WAIT_MS; the old 15 s install wait reloaded into the old shell, gone since); the manifest 404s
  const slow = async (route: import('@playwright/test').Route) => {
    await new Promise((r) => setTimeout(r, 12_000));
    await route.fallback().catch(() => {});
  };
  const gone = (route: import('@playwright/test').Route) => route.fulfill({ status: 404, body: '' });
  await context.route(`**${chunk}`, slow);
  await context.route('**/manifest.webmanifest', gone);
  await deploy(page, context);
  await hideIntoDeploy(page);
  installing = false;
  await context.unroute('**/_app/version.json');
  await context.unroute(`**${chunk}`, slow);
  await context.unroute('**/manifest.webmanifest', gone);
  await expect(hudMenu(page)).toBeVisible();
  // the static files copied by their hashes (caches.ts installStatics): only the one not held was fetched
  expect([...statics]).toEqual(['manifest.webmanifest']);
  const [changed, reloadAt] = await page.evaluate(() => [sessionStorage.getItem('e2e.swChanged'), sessionStorage.getItem('island.reloadAt')]);
  expect(changed, 'the new worker claimed the page').not.toBeNull();
  expect(Number(reloadAt)).toBeGreaterThanOrEqual(Number(changed));
});

// The features a phone may never open (caches.ts carried: the English catalogs, the wedding board) aren't
// precached: kept in the shell when first used, carried by a deploy's install, there offline after it. The font cache
// (FONTS) let go of the slices the new build's style sheets no longer name (a re-subset's), at its activation.
test('the wedding board kept once opened and carried by a deploy (offline after); the font cache trimmed at activation', { tag: '@chromium' }, async ({ page, context }) => {
  test.setTimeout(120_000);
  const warm = await warmed(page);
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await warm();
  /** The newest shell's chunks named for a feature (vite.config.ts feature-names). */
  const shellHas = (name: string) => page.evaluate(async (n) => {
    const key = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
    return (await (await caches.open(key)).keys()).filter((r) => new RegExp(`/chunks/${n}\\.[\\w-]+\\.js$`).test(r.url)).length;
  }, name);
  expect([await shellHas('wedding'), await shellHas('en')], 'not precached').toEqual([0, 0]);
  await fromMenu(page, 'wedding');
  await expect.poll(() => shellHas('wedding'), { timeout: 10_000, message: 'kept on first use' }).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // the font cache: a slice no style sheet names (an older subset's) and one they do
  const fonts = () => page.evaluate(async () => (await (await caches.open('island-fonts-v1')).keys()).map((r) => r.url.split('/').pop()!));
  const named = await page.evaluate(async () => {
    const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; } }).join('\n');
    const file = /zen-maru-gothic-[\w-]+\.[\w-]+\.woff2/.exec(css)![0];
    const c = await caches.open('island-fonts-v1'), dir = new URL('_app/immutable/assets/', (await navigator.serviceWorker.getRegistration())!.scope).href;
    for (const f of [file, 'zen-maru-gothic-0-500-normal.0ld0ld00.woff2']) await c.put(dir + f, new Response('font', { headers: { 'content-type': 'font/woff2' } }));
    return file;
  });
  expect(await fonts()).toEqual(expect.arrayContaining([named, 'zen-maru-gothic-0-500-normal.0ld0ld00.woff2']));
  await deploy(page, context);
  await hideIntoDeploy(page);
  await context.unroute('**/_app/version.json');
  await expect(hudMenu(page)).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('e2e.swChanged')), 'the new worker claimed the page').not.toBeNull();
  expect(await shellHas('wedding'), "carried into the new worker's shell").toBeGreaterThan(0);
  await expect.poll(fonts, { timeout: 10_000 }).not.toContain('zen-maru-gothic-0-500-normal.0ld0ld00.woff2');
  expect(await fonts()).toContain(named);
  await context.setOffline(true);
  await fromMenu(page, 'wedding');
  await expect(page.locator('dialog[open] [data-wed-tab="plan"]')).toBeVisible();
  await context.setOffline(false);
});

test('the room cache: a file\'s older version goes, and a cache from before the index is counted whole; a warm launch\'s KTX2s count as used', { tag: '@chromium' }, async ({ page, context }) => {
  test.setTimeout(90_000);
  const warm = await warmed(page);
  await page.goto('?demo');
  await islandUp(page);
  await controlled(page);
  await warm();
  const room = async () => (await roomFiles<string[]>(page, 'keys')).map((u) => new URL(u).pathname + new URL(u).search);
  // (read once the worker's index writes in flight are done: a write follows a use outside every event, bounded.ts;
  // the worker says when, `flush`)
  const index = () => page.evaluate(async () => {
    const sw = navigator.serviceWorker;
    await new Promise<void>((ok) => {
      const on = (e: MessageEvent) => (e.data as { k?: string } | null)?.k === 'flushed' && (sw.removeEventListener('message', on), ok());
      sw.addEventListener('message', on);
      sw.controller ? sw.controller.postMessage({ k: 'flush' }) : ok();
      setTimeout(ok, 5000);
    });
  }).then(() => roomFiles<Record<string, [number, number]>>(page, 'index'));
  const ktx2Since = async (t: number) => Object.entries(await index()).filter(([u, [, at]]) => u.includes('/room/tex/') && u.includes('.ktx2p') && at >= t).length;
  // the island's models in the room cache (the first launch's, warmed); a warm launch reads its textures back from
  // IndexedDB (world3d/ktx2.ts), never fetching their KTX2s, and tells the worker they were used (the room's index):
  // else the island's own looked least recently used, the first let go past the cap
  await expect.poll(() => ktx2Since(0), { timeout: 20_000 }).toBeGreaterThan(10);
  // (and every texture this launch transcoded written to IndexedDB, before the reload reads them back: texCache.ts
  // writes them a moment later, a chunk at a time; the index's flush above no longer waits ~2 s for it by chance)
  await expect.poll(() => page.evaluate(async () => {
    const made = (window as unknown as { __world3d: { ktx2(): { made: number } } }).__world3d.ktx2().made;
    const kept = await new Promise<number>((ok) => {
      const r = indexedDB.open('island-tex');
      r.onerror = () => ok(-1);
      r.onsuccess = () => {
        const c = r.result.transaction('meta').objectStore('meta').count();
        c.onsuccess = () => (r.result.close(), ok(c.result));
        c.onerror = () => (r.result.close(), ok(-1));
      };
    });
    return made > 0 && kept >= made;
  }), { timeout: 30_000 }).toBe(true);
  const fetched: string[] = [];
  const onReq = (r: import('@playwright/test').Request) => void (r.url().includes('.ktx2p') && fetched.push(r.url()));
  page.on('request', onReq);
  const since = await page.evaluate(() => Date.now());
  await page.reload();
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __world3d: { ktx2(): { kept: number } } }).__world3d.ktx2().kept)).toBeGreaterThan(20);
  await expect.poll(() => ktx2Since(since), { timeout: 20_000 }).toBeGreaterThan(10);
  page.off('request', onReq);
  expect(fetched, 'the textures read back from IndexedDB').toEqual([]);
  await expect.poll(async () => (await room()).filter((u) => u.includes('/room/world3d/')).length, { timeout: 30_000 }).toBeGreaterThan(5);
  await expect.poll(async () => (await room()).includes('/__room-index'), { timeout: 10_000 }).toBe(true);
  // an older version of one of them put before it (a re-converted model's last ?v=), and no index (a cache from before it)
  const real = await roomFiles<{ url: string; old: string }>(page, 'move');
  const cdp = await context.newCDPSession(page);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await page.reload();
  await islandUp(page);
  await expect.poll(async () => (await room()).includes(real.old), { timeout: 20_000 }).toBe(false);
  expect(await room()).toContain(real.url);
  // (every file in it, with its bytes, once the island's loads settle and the worker's write is done)
  await expect.poll(async () => Object.keys(await index()).length - ((await room()).length - 1), { timeout: 60_000 }).toBe(0);
  expect(Object.entries(await index()).find(([u]) => u.endsWith(real.url))?.[1][0]).toBeGreaterThan(100);
});
