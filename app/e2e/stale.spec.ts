// Stale-build recovery: a lazy chunk that fails to load (the deploy replaced it) reloads the page once into the newer
// deployed build, and the next open works; the failed import is not remembered. Not on a page that is leaving (its
// every load fails), nor offline, nor when the build deployed is the one running (a reload into it cures nothing).
import { PINNED_DATE, expect, test } from './fixtures.ts';
import { is3d, islandUp } from './island.ts';
import { hudBells, openKenkou, openRewards, unfoldMenu } from './hud.ts';

// (in Chromium: playwright.config.ts)
test('a failed panel chunk reloads the page once, then the panel opens', { tag: '@chromium' }, async ({ page }) => {
  // (no critter or visitor coming by: each loads its own chunk when it comes, and one 404ing under the route below
  // reloaded the page before the panel was asked for, its menu then folded: CI run 41798557650). `critter=` (empty),
  // not the e2e's ambient-off `none`: the critters' hook read `none` as a pond fish's name and fetches the pond fish
  // table's chunk once the 3D island is up, seconds in; on a busy runner that fetch fell under the route below and
  // reloaded the page before the tap (held 4 s before it: 5 runs in 24)
  await page.goto(`?demo&date=${PINNED_DATE}&critter=`);
  await islandUp(page);
  // (the 3D island's own chunks, three and its scene, come in after the HUD: all in first)
  await is3d(page);
  // The menu open and its pills in place first (their spring: on a busy runner seconds), so the only chunk asked for
  // under the route is the panel's.
  await unfoldMenu(page);
  // From now on every JS chunk 404s, as after a deploy that removed the old build's files (the page's own chunks
  // are already loaded).
  // (and the deploy's version.json names another build). Once the old page has asked it (it does on its way to the
  // reload) the chunks load again: the reloaded page's own come in before the unroute below on a busy runner.
  let gone = false;
  const stale = (route: import('@playwright/test').Route) => (gone ? route.fallback() : route.fulfill({ status: 404, body: '' }));
  const next = (route: import('@playwright/test').Route) => ((gone = true), route.fulfill({ contentType: 'application/json', body: '{"version":"next"}' }));
  await page.route('**/_app/immutable/**/*.js', stale);
  await page.route('**/_app/version.json', next);
  const reloaded = page.waitForEvent('framenavigated');
  await hudBells(page).click();
  await reloaded;
  await page.unroute('**/_app/immutable/**/*.js', stale);
  await page.unroute('**/_app/version.json', next);
  await page.waitForLoadState('load');
  await openRewards(page);
  await expect(page.locator('dialog[open]').locator('[data-wallet]')).toBeVisible(); // it opens on ごほうび
});

test('a chunk that fails as the page leaves (or offline: every load fails) reloads nothing', async ({ page }) => {
  await page.goto('?demo');
  await islandUp(page);
  await page.route('**/*', (route) => route.abort('failed'));
  const navs: string[] = [];
  page.on('framenavigated', (f) => f === page.mainFrame() && navs.push(f.url()));
  await unfoldMenu(page);
  await hudBells(page).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
  await page.waitForTimeout(1000);
  expect(navs).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
});

test('a chunk of the running build that keeps failing reloads nothing (the deployed build is this one)', { tag: '@chromium' }, async ({ page }) => {
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await islandUp(page);
  await is3d(page);
  await unfoldMenu(page);
  await page.route('**/_app/immutable/**/*.js', (route) => route.fulfill({ status: 404, body: '' }));
  const navs: string[] = [];
  page.on('framenavigated', (f) => f === page.mainFrame() && navs.push(f.url()));
  const asked = page.waitForRequest('**/_app/version.json');
  await hudBells(page).click();
  await asked;
  await page.waitForTimeout(1500);
  expect(navs).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
});

test('a chunk that loads but throws as it runs reloads nothing, even with a newer build deployed', { tag: '@chromium' }, async ({ page }) => {
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await islandUp(page);
  await is3d(page);
  await unfoldMenu(page);
  await page.route('**/_app/immutable/**/*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'throw new TypeError("e2e: a module that throws");' }));
  await page.route('**/_app/version.json', (route) => route.fulfill({ contentType: 'application/json', body: '{"version":"next"}' }));
  const navs: string[] = [];
  page.on('framenavigated', (f) => f === page.mainFrame() && navs.push(f.url()));
  await hudBells(page).click();
  await page.waitForTimeout(2000);
  expect(navs).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem('island.reloadAt'))).toBeNull();
});

test('a sheet’s lazy part that fails to load says so with もう一度, which loads it', { tag: '@chromium' }, async ({ page }) => {
  await page.goto('?demo&date=2026-11-04T12:30&critter=none&visitor=none');
  await islandUp(page);
  await openKenkou(page, 'food');
  const sheet = page.locator('dialog[open] :is(.titlebar, [data-food-sheet])');
  await sheet.locator('[data-add=b]').click();
  const press = sheet.getByRole('button', { name: 'バーコードで探す' });
  await expect(press).toBeVisible();
  // the barcode scanner's chunk (Food's <Lazy>) 404s, and the deployed build is this one (no reload cures it)
  const stale = (route: import('@playwright/test').Route) => route.fulfill({ status: 404, body: '' });
  await page.route('**/_app/immutable/**/*.js', stale);
  await press.click();
  const failed = sheet.locator('[data-lazy-failed]');
  await expect(failed).toContainText('読み込めませんでした');
  await page.unroute('**/_app/immutable/**/*.js', stale);
  await failed.getByRole('button').click();
  await expect(sheet.locator('[data-food-scan-level]')).toBeVisible();
  await expect(failed).toHaveCount(0);
});
