// The friends' viewer, a `trails` share (docs/sharing.md "The viewer"): トレイル's own screens on the share's read-only
// source (components/hiking/Trails.svelte, shareSource.ts), on the viewer's build (playwright.pub.config.ts), the relay
// mocked (hermetic: `POST /share` and its photo route `/share/p/` answered here, the maps' tiles by e2e/mapTiles.ts; any
// other host refused, and a request to one fails the test). The list (a hike's photo the relay's), a trail's view (the
// chart, the Wikimedia credit, the photos full screen), nothing to add or change (no ＋, 共有, hike mode, edit, photo
// add or cover, start input), the 地図 tab (MapLibre only then; a pin's card into the trail), English, and nothing kept:
// no Cache Storage, no service worker, the token in no storage. The messages are trips.spec.ts's.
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
    { key: 'snow-lake', guide: 'snow-lake', pics: [], cover: null, start: '08:30' },
    { key: 'u1', hike: { name: '奥多摩の散歩', area: '東京都', km: 6.2, gainM: 410, downM: 330, time: '3:05', status: 'done', date: '2026-11-03', track: TRACK }, pics: pics(1), cover: null }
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
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|tiles\.openfreemap\.org\/|basemap\.nationalmap\.gov\/|cyberjapandata\.gsi\.go\.jp\/|island-fund-relay\.island-fund-relay\.workers\.dev\/share)/, (r) => (off.push(r.request().url()), r.abort()));
    await use(await relay(context));
    expect(off, 'requests off the preview').toEqual([]);
  }
});

const open = (page: Page, token: string | null) => page.goto(token ? `./#${token}` : './');

test('a trails share opens as trails (the messages: trips.spec.ts)', async ({ page, seen }) => {
  await open(page, UNKNOWN);
  await expect(page.locator('[data-pub-gone="off"]')).toBeVisible();
  await expect(page.locator('[data-trail]')).toHaveCount(0);
  await open(page, TOKEN);
  await expect(page.locator('[data-pub="trails"] [data-trail]')).toHaveCount(3);
  expect(seen.reads).toEqual([UNKNOWN, TOKEN]);
});

const list = (page: Page) => page.locator('[data-trail-list]');
const row = (page: Page, key: string) => list(page).locator(`[data-trail="${key}"]`);

test('トレイル\'s own screens, read-only: the list, a trail\'s view, its photos full screen; nothing to add or change; nothing kept', async ({ page, seen }) => {
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await open(page, TOKEN);
  await expect(page.locator('[data-hiking]')).toHaveAttribute('data-ro', 'true');
  await expect(list(page).locator('[data-trail]')).toHaveCount(3);
  await expect(row(page, 'utsukushigahara')).toContainText('美ヶ原');
  await expect(row(page, 'u-u1')).toContainText('奥多摩の散歩');
  // a registered hike's card: its first photo from the relay's share route
  await expect(row(page, 'u-u1').locator('img')).toHaveAttribute('src', `${RELAY}/share/p/${TOKEN}/u1/0?s=th`);
  await expect(row(page, 'utsukushigahara').locator('[data-access]')).toBeVisible();
  // read-only: no ＋, no 共有
  await expect(page.locator('[data-hike-add], [data-trail-share]')).toHaveCount(0);
  // the title centred on the screen (the language switch on its own row, never beside it)
  const off = () => page.locator('[data-hiking] .navbar .ttl').first().evaluate((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2); });
  expect(await off()).toBeLessThan(1.5);
  await page.setViewportSize({ width: 375, height: 667 });
  expect(await off()).toBeLessThan(1.5);

  await row(page, 'utsukushigahara').click();
  const t = page.locator('[data-trail-view="utsukushigahara"]');
  await expect(t.locator('[data-elev]')).toBeVisible();
  await expect(t.locator('[data-photo-credit]')).toContainText('Wikimedia');
  await expect(t.locator('[data-photo]')).toHaveCount(4);
  await expect(page).toHaveTitle(/美ヶ原.* · 梅ちゃんのトレイル/);
  // read-only: no hike mode, no edit or removal, no photo added or made the card's
  await expect(page.locator('[data-hike-start], [data-hike-edit], [data-hike-remove], [data-photo-add]')).toHaveCount(0);
  await t.locator('[data-photo="utsukushigahara/2"]').click();
  const v = page.locator('[data-hike-viewer]');
  await expect(v.locator('[data-photo-count]')).toHaveText('3 / 4');
  await expect(v.locator('[data-photo-page="2"] img')).toHaveAttribute('src', `${RELAY}/share/p/${TOKEN}/utsukushigahara/2?s=full`);
  await expect.poll(() => seen.photos).toContain(`/share/p/${TOKEN}/utsukushigahara/2?s=full`);
  await expect(v.locator('[data-photo-set-cover], [data-photo-remove]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(v).toHaveCount(0);
  // a planned trail's start time shown, never an input
  await page.getByRole('button', { name: '戻る' }).first().click();
  await row(page, 'snow-lake').click();
  const sl = page.locator('[data-trail-view="snow-lake"]');
  await expect(sl).toBeVisible();
  await expect(sl.locator('[data-start-input]')).toHaveCount(0);

  expect(await page.evaluate(async () => ({ caches: await caches.keys(), sw: (await navigator.serviceWorker?.getRegistrations?.())?.length ?? 0 }))).toEqual({ caches: [], sw: 0 });
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).not.toContain(TOKEN);
});

test('the map tab: a pin opens its trail', async ({ page, context, seen }) => {
  void seen;
  // (the map's stub: its pins as buttons, components/hiking/TrailsMap.svelte under testMode.ts mapStub)
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await open(page, TOKEN);
  await expect(list(page).locator('[data-trail]')).toHaveCount(3);
  await page.locator('[data-hike-tab="map"]').click();
  const map = page.locator('[data-trails-map]');
  await expect(map.locator('[data-trail-pin]')).toHaveCount(3);
  await map.locator('[data-trail-pin="u-u1"]').click();
  await page.locator('[data-trail-float="u-u1"] [data-trail-open]').click();
  await expect(page.locator('[data-trail-view="u-u1"] [data-elev]')).toBeVisible();
  await expect(page.locator('[data-trail-view="u-u1"]')).toContainText('奥多摩の散歩');
});

test('the maps draw MapLibre on the local tiles: MapLibre only once a map shows', async ({ page, seen }) => {
  void seen;
  const maps: string[] = [];
  page.on('request', (r) => /\/engine-/.test(r.url()) && maps.push(r.url()));
  await open(page, TOKEN);
  await expect(list(page).locator('[data-trail]')).toHaveCount(3);
  expect(maps).toEqual([]);
  await page.locator('[data-hike-tab="map"]').click();
  await expect(page.locator('[data-trails-map] .pane')).toHaveAttribute('data-mode', /ready|offline/);
  expect(maps.length).toBeGreaterThan(0);
});

test('English', async ({ page, seen }) => {
  void seen;
  await open(page, TOKEN);
  // 日本 | EN in the list's title bar's trailing slot (where the app's ✕ is), clear of the title; not on a trail's page
  const bar = (await page.locator('[data-trail-list] .navbar').boundingBox())!;
  const sw = (await page.locator('[data-trail-list] [data-share-lang="en"]').boundingBox())!;
  const ttl = (await page.locator('[data-trail-list] .navbar .ttl').boundingBox())!;
  expect(sw.y + sw.height).toBeLessThanOrEqual(bar.y + bar.height);
  expect(sw.x).toBeGreaterThan(ttl.x + ttl.width);
  await page.locator('[data-trail-list] [data-share-lang="en"]').click();
  await expect(page.locator('[data-hike-tab="map"]')).toContainText('Map');
  await row(page, 'utsukushigahara').click();
  await expect(page.locator('[data-trail-view]').getByRole('button', { name: 'Back' }).first()).toBeVisible();
  await expect(page.locator('[data-trail-view] [data-share-lang]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).first().click();
  await expect(row(page, 'utsukushigahara')).toContainText(/Utsukushigahara/);
  await open(page, null);
  await expect(page.locator('[data-pub-gone="off"]')).toContainText("This link can't be used");
});

test('a trail is a history entry: the system\'s back is ‹, back on the list, still on the viewer (journey 8)', async ({ page, seen }) => {
  void seen;
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await open(page, TOKEN);
  const url = page.url();
  await row(page, 'utsukushigahara').click();
  await expect(page.locator('[data-trail-view="utsukushigahara"]')).toBeVisible();
  // no language pill on a trail's page (the list's only), nor the location's discs: the trail for reference
  await expect(page.locator('[data-trail-view="utsukushigahara"] [data-share-lang]')).toHaveCount(0);
  await expect(page.locator('[data-trail-view="utsukushigahara"] [data-locate], [data-trail-view="utsukushigahara"] [data-compass]')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('[data-trail-view]')).toHaveCount(0);
  await expect(list(page).locator('[data-trail]')).toHaveCount(3);
  expect(page.url()).toBe(url);
});

test('focus across the levels: a trail opened focuses its title; ‹ the row or the pin\'s card that opened it; the system\'s back the same', async ({ page, seen }) => {
  void seen;
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await open(page, TOKEN);
  const t = page.locator('[data-trail-view="utsukushigahara"]');
  const title = t.locator('h2[tabindex="-1"]').first();
  // (the row's own button, or a card's .hit over it: Trails' opener selector)
  const opener = list(page).locator('button[data-trail="utsukushigahara"], [data-trail="utsukushigahara"] .hit');
  await row(page, 'utsukushigahara').click();
  await expect(title).toBeFocused();
  await page.getByRole('button', { name: '戻る' }).first().click();
  await expect(t).toHaveCount(0);
  await expect(opener).toBeFocused();
  // the system's back as ‹
  await row(page, 'utsukushigahara').click();
  await expect(title).toBeFocused();
  await page.goBack();
  await expect(t).toHaveCount(0);
  await expect(opener).toBeFocused();
  // from 地図: ‹ back to the pin's card that opened it
  await page.locator('[data-hike-tab="map"]').click();
  await page.locator('[data-trails-map] [data-trail-pin="utsukushigahara"]').click();
  const go = page.locator('[data-trail-float="utsukushigahara"] [data-trail-open]');
  await go.click();
  await expect(title).toBeFocused();
  await page.getByRole('button', { name: '戻る' }).first().click();
  await expect(go).toBeFocused();
});
