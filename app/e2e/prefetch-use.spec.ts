// This phone's most opened features made ready at the launch's quiet moment (ui-state/featureUse.ts, island/sheetChunks.ts
// prefetchSheets: DECISIONS L4): a phone that logs ごはん most days has kalori's and the products' data fetched by the
// worker (kept: caches.ts foodFetch), and one that opens 保存した場所 has its chunks (not precached: vite.config.ts
// feature-names) kept in the shell, so the first opening reads them from the cache (a phone that never opens them: unit-tested,
// featureUse.test.ts). Chromium only: the worker runs (e2e-lint).
import { expect, test, type Page } from './fixtures.ts';

test.use({ serviceWorkers: 'allow' });

/** This phone's openings, as featureUse.ts keeps them: each id opened `n` times today (Tokyo). */
const opened = (page: Page, ids: Record<string, number>) => page.addInitScript((ids) => {
  const day = Math.floor((Date.now() + 9 * 3600_000) / 86_400_000);
  localStorage.setItem('island.featureUse', JSON.stringify(Object.fromEntries(Object.entries(ids).map(([k, n]) => [k, { [day]: n }]))));
}, ids);
const controlled = (page: Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
/** The shell's chunks named `name` (vite.config.ts feature-names). */
const shellHas = (page: Page, name: string) => page.evaluate(async (n) => {
  const key = (await caches.keys()).filter((k) => k.startsWith('island-shell-')).at(-1)!;
  return (await (await caches.open(key)).keys()).filter((r) => new RegExp(`/chunks/${n}\\.[\\w-]+\\.js$`).test(r.url)).length;
}, name);

test('a phone that opens ごはん and 保存した場所 most: their data and chunks made ready after the launch (保存した場所 not precached)', { tag: '@chromium' }, async ({ page, context }) => {
  const food: string[] = [];
  context.on('request', (r) => /\/food\/(kalori|products)\.json/.test(r.url()) && food.push(new URL(r.url()).pathname.split('/').pop()!));
  await page.goto('?demo');
  await controlled(page);
  // (a launch the worker serves: the quiet moment's prefetch waits for it, swLate.ts chunksServed)
  await page.reload();
  await controlled(page);
  await expect(page.locator('[data-hud-menu]')).toBeVisible();
  expect(await shellHas(page, 'places'), 'not precached').toBe(0);
  expect(food).toEqual([]);
  await opened(page, { food: 5, places: 3, todo: 1 });
  await page.reload();
  await controlled(page);
  await expect.poll(() => [...new Set(food)].sort(), { timeout: 20_000 }).toEqual(['kalori.json', 'products.json']);
  await expect.poll(() => shellHas(page, 'places'), { timeout: 20_000 }).toBeGreaterThan(0);
});
