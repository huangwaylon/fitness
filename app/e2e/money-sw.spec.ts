// お金's own app's worker (service-worker/money.ts, docs/finance.md "The /money app" › Worker): once opened online, a
// launch is this version's cached shell at once with the app's copy, never the network's page first (it waited
// NET_FALLBACK_MS, 3 s, on a weak network before the cached shell). The page asked of the server answered late
// (serve-build `?e2eSlow=`), the relay hung; offline, a launch is the shell and the copy, and every sheet's chunk
// comes from its precache. A deploy's install and the older cache it keeps are service-worker/money.test.ts's (a
// deploy here changes the server's worker for every spec at once: sw-update.spec's, run alone). Chromium only: the
// worker runs (e2e-hermetic), as sw-liefi.spec. On the desk (a wide window) a reload after a deploy is the deployed
// build: the network's page online (money.ts moneyNav), the cached shell before it only once the reload's own update
// check had installed the deploy (the user's 12-04 Brave report).
import { expect, test } from './fixtures.ts';
import { newRecord } from './record.ts';

// one test at a time: the desk's deploy (scripts/serve-build.ts /__e2e/deploy-money) changes お金's worker and shell for
// the whole server
test.describe.configure({ mode: 'default' });

test("a launch on lie-fi is お金's cached shell at once, with its copy (never the network's 3 s first)", { tag: '@chromium' }, async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'allow' });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route(/relay|\/api/, async (route) => (await gate, await route.abort('timedout').catch(() => {})));
  // (the worker's own requests for the page: the network-first navigation asked the server and waited NET_FALLBACK_MS
  // before the cached shell; the shell first asks nothing, so no clock is needed to tell them apart)
  const asked: string[] = [];
  ctx.on('request', (r) => void (r.serviceWorker() && r.url().includes('e2eSlow') && asked.push(r.url())));
  const again = await page.goto('money/?e2eSlow=5000', { waitUntil: 'commit' });
  expect(again?.fromServiceWorker()).toBe(true);
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  expect(asked).toEqual([]);
  release();
  await ctx.close();
});

test('offline, a launch is the cached shell with its copy, and every sheet opens (their chunks precached)', { tag: '@chromium' }, async ({ browser }) => {
  const record = newRecord();
  expect(record.event('B', 'fin_e', { id: 'e-b', k: 'x', d: '2026-11-18', amt: 2_000, payer: 'B', ps: 5000, desc: 'スーパー', cat: '' })).toMatchObject({ ok: true });
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'allow' });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-fin-entry="e-b"]')).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  // the phone offline (the site and the relay): a fresh launch
  record.offline(true);
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-money-app="ready"] [data-fin-entry="e-b"]')).toBeVisible();
  await expect(page.locator('[data-fin-offline]')).toBeVisible();
  // the form, 設定, 定期の支出, a cost's form, a delete's confirmation (the edit form's): each its own chunk, from the
  // worker's cache
  await page.locator('[data-fin-add]').click();
  await expect(page.locator('[data-fin-form="expense"]')).toBeVisible();
  await page.locator('[data-fin-sheet="money.form"] [data-fin-sheet-close]').click();
  await page.locator('[data-fin-settings]').click();
  await page.locator('[data-fin-open-recurring]').click();
  await page.locator('[data-fin-tpl-add]').click();
  await expect(page.locator('[data-fin-tpl-form]')).toBeVisible();
  await page.locator('[data-fin-sheet="money.template"] [data-fin-sheet-close]').click();
  await page.locator('[data-fin-sheet="money.recurring"] [data-fin-sheet-close]').click();
  await page.locator('[data-fin-entry="e-b"] [data-fin-edit]').click();
  await page.locator('[data-fin-remove]').click();
  await expect(page.locator('[data-fin-confirm]')).toBeVisible();
  await ctx.close();
});

/** The build this page runs (Kit's bootstrap's version). */
const buildOf = (page: import('@playwright/test').Page) => page.evaluate(() => /version: "([^"]+)"/.exec([...document.scripts].map((s) => s.textContent).join())?.[1] ?? null);

test("the desk's reload after a deploy is the deployed build, not the cached one before it", { tag: '@chromium' }, async ({ browser }) => {
  const record = newRecord();
  // a desktop browser that once showed the phone's view (a narrow window, or a build before the desk): its worker in
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, serviceWorkers: 'allow' });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  // (the desk's mark for the worker: routes/money)
  await page.waitForFunction(() => caches.has('island-money-desk'));
  const before = await buildOf(page);
  expect(before).toBeTruthy();
  // a deploy (scripts/serve-build.ts: お金's worker and shell a new version's), then the user's one reload
  const next = `${before}.d${Date.now() % 1e6}`;
  await page.request.get(`/__e2e/deploy-money?v=${next}`);
  try {
    await page.reload();
    await expect(page.locator('[data-desk="ready"]')).toBeVisible();
    expect(await buildOf(page)).toBe(next);
  } finally {
    await page.request.get('/__e2e/deploy-money');
  }
  await ctx.close();
});
