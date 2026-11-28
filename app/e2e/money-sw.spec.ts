// お金's own app's worker (service-worker/money.ts, docs/finance.md "The /money app" › Worker): once opened online, a
// launch is this version's cached shell at once with the app's copy, never the network's page first (it waited
// NET_FALLBACK_MS, 3 s, on a weak network before the cached shell). The page asked of the server answered late
// (serve-build `?e2eSlow=`), the relay hung. Chromium only: the worker runs (e2e-hermetic), as sw-liefi.spec.
import { expect, test } from './fixtures.ts';
import { newRecord } from './record.ts';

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
  const t0 = Date.now();
  const again = await page.goto('money/?e2eSlow=5000', { waitUntil: 'commit' });
  expect(again?.fromServiceWorker()).toBe(true);
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  // well under the 3 s the network-first navigation waited (NET_FALLBACK_MS) before the cached shell (3,078 ms then)
  expect(Date.now() - t0).toBeLessThan(2_500);
  release();
  await ctx.close();
});
