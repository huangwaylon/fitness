// The friends' trail viewer (docs/sharing.md "The viewer") on its build (playwright.pub.config.ts), the relay mocked
// (hermetic: `POST /share` and its photo route `/share/p/` answered here; the map's tiles by e2e/mapTiles.ts; any other
// host refused, and a request to one fails the test). No token: 「リンクを確認してください」; one the relay calls gone:
// 「この共有は終了しました」; busy: a retry; a live one: the list (the photos the relay's), the 地図 tab (MapLibre's chunk only then; a pin's card into
// the trail), a trail's page (the chart, the access badges, the Wikimedia credit, the photos full screen), English, and
// nothing kept: no Cache Storage, no service worker, the token in no storage.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { serveMapTiles } from '../e2e/mapTiles.ts';

const RELAY = 'https://island-fund-relay.island-fund-relay.workers.dev';
const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA';
const UNKNOWN = 'BBBBBBBBBBBBBBBBBBBBBB';
const BUSY = 'CCCCCCCCCCCCCCCCCCCCCC';
/** A photo the relay serves: a shipped Wikimedia band standing in. */
const PIC = readFileSync(join(import.meta.dirname, '../static/hiking/bands/akagi-kurobi.webp'));
const TRACK = {
  v: 1, len: 6200, wpts: [{ lon: 139.115, lat: 35.795, name: 'Summit' }],
  pts: [[139.1, 35.78, 520], [139.105, 35.785, 640], [139.11, 35.79, 810], [139.115, 35.795, 930], [139.12, 35.79, 760], [139.125, 35.785, 600]]
};
const pics = (k: number) => Array.from({ length: k }, (_, n) => ({ n, w: 1080, h: 360 }));
const SNAPSHOT = {
  trails: [
    { key: 'utsukushigahara', guide: 'utsukushigahara', pics: pics(4), cover: 1 },
    { key: 'snow-lake', guide: 'snow-lake', pics: [], cover: null },
    { key: 'u1', hike: { name: '奥多摩の散歩', area: '東京都', km: 6.2, gainM: 410, downM: 330, time: '3:05', track: TRACK }, pics: pics(1), cover: null }
  ]
};

/** The relay: the known token's trails share, `gone` for any other; its photos; every read counted. */
async function relay(c: BrowserContext): Promise<{ reads: string[]; photos: string[] }> {
  const seen = { reads: [] as string[], photos: [] as string[] };
  const cors = { 'access-control-allow-origin': '*' };
  await c.route(`${RELAY}/share`, async (r) => {
    const t = (JSON.parse(r.request().postData() ?? '{}') as { t?: string }).t ?? '';
    seen.reads.push(t);
    if (t === BUSY) return r.fulfill({ status: 503, headers: cors, json: { ok: false, error: 'busy' } });
    await r.fulfill({ headers: cors, json: t === TOKEN ? { ok: true, kind: 'trails', ref: 'all', exp: '2027-12-01T00:00:00Z', data: SNAPSHOT } : { ok: false, error: 'gone', why: 'off' } });
  });
  await c.route(`${RELAY}/share/p/**`, async (r) => {
    seen.photos.push(new URL(r.request().url()).pathname + new URL(r.request().url()).search);
    await r.fulfill({ headers: cors, contentType: 'image/webp', body: PIC });
  });
  return seen;
}

const test = base.extend<{ seen: { reads: string[]; photos: string[] } }>({
  seen: async ({ context }, use) => {
    const off: string[] = [];
    await serveMapTiles(context);
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|tiles\.openfreemap\.org\/|island-fund-relay\.island-fund-relay\.workers\.dev\/share)/, (r) => (off.push(r.request().url()), r.abort()));
    await use(await relay(context));
    expect(off, 'requests off the preview').toEqual([]);
  }
});

const open = (page: Page, token: string | null) => page.goto(token ? `./#${token}` : './');

test('no token: check the link; an unknown one: ended; busy: a retry', async ({ page, seen }) => {
  await open(page, null);
  await expect(page.locator('[data-pub-check]')).toHaveText('リンクを確認してください');
  await open(page, 'short');
  await expect(page.locator('[data-pub-check]')).toBeVisible();
  expect(seen.reads).toEqual([]);
  await open(page, UNKNOWN);
  await expect(page.locator('[data-pub-check="gone"]')).toHaveText('この共有は終了しました');
  await expect(page.locator('[data-trail]')).toHaveCount(0);
  expect(seen.reads).toEqual([UNKNOWN]);
  await open(page, BUSY);
  await expect(page.locator('[data-pub="busy"]')).toContainText('混み合っています');
  await expect(page.locator('[data-pub-retry]')).toBeVisible();
});

test('the list, a trail page, its photos full screen; nothing kept', async ({ page, seen }) => {
  const maps: string[] = [];
  page.on('request', (r) => /\/engine-/.test(r.url()) && maps.push(r.url()));
  await open(page, TOKEN);
  await expect(page.locator('[data-trail]')).toHaveCount(3);
  await expect(page.locator('[data-trail="utsukushigahara"] .name')).toHaveText(/美ヶ原/);
  await expect(page.locator('[data-trail="u1"] .name')).toHaveText('奥多摩の散歩');
  // the card's photo (n 1) from the relay; the AllTrails trail without one, its placeholder (never AllTrails' picture)
  await expect(page.locator('[data-trail="utsukushigahara"] img')).toHaveAttribute('src', `${RELAY}/share/p/${TOKEN}/utsukushigahara/1?s=th`);
  await expect(page.locator('[data-trail="snow-lake"] [data-missing]')).toBeVisible();
  await expect(page.locator('[data-trail="utsukushigahara"] [data-access]')).toBeVisible();
  // the title centred on the screen (the language switch on its own row, never beside it)
  const off = () => page.locator('[data-pub="ok"] .navbar .ttl').evaluate((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2); });
  expect(await off()).toBeLessThan(1.5);
  await page.setViewportSize({ width: 375, height: 667 });
  expect(await off()).toBeLessThan(1.5);

  await page.locator('[data-trail="utsukushigahara"]').click();
  const t = page.locator('[data-pub-trail="utsukushigahara"]');
  await expect(t.locator('[data-elev]')).toBeVisible();
  await expect(t.locator('[data-photo-credit]')).toContainText('Wikimedia');
  await expect(t.locator('[data-photo]')).toHaveCount(4);
  // no plan, no YAMAP record (its date) on a friend's page
  await expect(t).not.toContainText('山行日');
  await t.locator('[data-photo="2"]').click();
  const v = page.locator('[data-pub-viewer]');
  await expect(v.locator('[data-photo-count]')).toHaveText('3 / 4');
  await expect(v.locator('[data-full="2"]')).toHaveAttribute('src', `${RELAY}/share/p/${TOKEN}/utsukushigahara/2?s=full`);
  await expect.poll(() => seen.photos).toContain(`/share/p/${TOKEN}/utsukushigahara/2?s=full`);
  await page.keyboard.press('Escape');
  await expect(v).toHaveCount(0);
  expect(maps, 'MapLibre before the map tab').toEqual([]);

  expect(await page.evaluate(async () => ({ caches: await caches.keys(), sw: (await navigator.serviceWorker?.getRegistrations?.())?.length ?? 0 }))).toEqual({ caches: [], sw: 0 });
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).not.toContain(TOKEN);
});

test('the map tab: MapLibre only then, a pin opens its trail', async ({ page, context, seen }) => {
  void seen;
  // (the map's stub: its pins as buttons, components/hiking/TrailsMap.svelte under testMode.ts mapStub)
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await open(page, TOKEN);
  await expect(page.locator('[data-trail]')).toHaveCount(3);
  await page.locator('[data-pub-tab="map"]').click();
  const map = page.locator('[data-trails-map]');
  // the guide's two and the hike with its track
  await expect(map.locator('[data-trail-pin]')).toHaveCount(3);
  await map.locator('[data-trail-pin="u1"]').click();
  await page.locator('[data-trail-float="u1"] [data-trail-open]').click();
  await expect(page.locator('[data-pub-trail="u1"] [data-elev]')).toBeVisible();
  await expect(page.locator('[data-pub-trail="u1"]')).toContainText('東京都');
});

test('the map tab draws MapLibre on the local tiles', async ({ page, seen }) => {
  void seen;
  const maps: string[] = [];
  page.on('request', (r) => /\/engine-/.test(r.url()) && maps.push(r.url()));
  await open(page, TOKEN);
  await expect(page.locator('[data-trail]')).toHaveCount(3);
  expect(maps).toEqual([]);
  await page.locator('[data-pub-tab="map"]').click();
  await expect(page.locator('[data-trails-map] .pane')).toHaveAttribute('data-mode', /ready|offline/);
  expect(maps.length).toBeGreaterThan(0);
});

test('English', async ({ page, seen }) => {
  void seen;
  await open(page, TOKEN);
  await page.locator('[data-share-lang="en"]').click();
  await expect(page.locator('[data-pub-tab="map"]')).toContainText('Map');
  await expect(page.locator('[data-trail="utsukushigahara"] .name')).toHaveText(/Utsukushigahara/);
  await open(page, null);
  await expect(page.locator('[data-pub-check]')).toHaveText('Please check the link');
});
