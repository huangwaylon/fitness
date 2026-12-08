// ごはん's chain menus (Kalori, docs/food-data.md "Kalori"): a lazy secondary dataset like the products, its file
// (static/food/kalori.json, here a route to a fixture of invented items)
// fetched at the search's open, with no key; its rows show their shop, and one logs by the serving (`sv`, kept by the
// record, e2e/record.ts). The guest's phone and the demo have them too.
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Locator } from './fixtures.ts';
import { islandUp } from './island.ts';
import { openKenkou } from './hud.ts';
import { popped } from './nav.ts';
import { newRecord } from './record.ts';

const DATA = readFileSync(new URL('./fixtures/kalori.json', import.meta.url), 'utf8');
/** Kalori's hotlinked pictures, never fetched from the real host: a row's (_200) a 1 px PNG, the amount's (_400) failing. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
type Rec = ReturnType<typeof newRecord>;

/** The chain menus' file routed to the fixture (answered once `held` settles; each request's Authorization kept: none),
 *  and Kalori's pictures answered here. */
async function serveChains(context: BrowserContext, held?: Promise<void>) {
  const auth: (string | undefined)[] = [];
  const imgs: { url: string; referer?: string }[] = [];
  await context.route('https://assets.kalori.jp/**', (route) => {
    const url = route.request().url();
    imgs.push({ url, referer: route.request().headers()['referer'] });
    return url.endsWith('_200.webp') ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG }) : route.abort();
  });
  await context.route(/\/food\/kalori\.json(\?|$)/, async (route) => {
    auth.push(route.request().headers()['authorization']);
    await held;
    return route.fulfill({ status: 200, contentType: 'application/json', body: DATA });
  });
  return { auth, imgs };
}

/** A fresh phone paired as `who` on `rec`, the chain menus served (serveChains), its ごはん open on 昼ごはん's search
 *  (`touch`: a touch screen, so a spec can tap). */
async function search(browser: Browser, rec: Rec, who: 'A' | 'G', held?: Promise<void>, touch = false) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', hasTouch: touch });
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await rec.pair(context, who);
  const { auth, imgs } = await serveChains(context, held);
  const page = await context.newPage();
  await page.goto('');
  await islandUp(page);
  await openKenkou(page, 'food');
  const sheet = page.locator('dialog[open] :is(.titlebar, [data-food-sheet])');
  await sheet.locator('[data-add=l]').click();
  await sheet.locator('[data-food-q]').fill('ためし丼');
  return { page, sheet, auth, imgs };
}

/** A row opened in place, its opening (FoodOpen's 150 ms) done: a tap inside it before then (WebKit under load, ~70 ms
 *  after) lifted where the growing box had moved on, and was lost (this spec's 販売終了かも / 推定 tests, 1 in ~15). */
async function openRow(row: Locator) {
  await row.click();
  await row.locator('xpath=ancestor::li[1]').locator('[data-food-open]').evaluate((e) => Promise.all(e.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
}

test('a member’s search has the chain menus (fetched with no key): the shop on the row, logged by the serving', async ({ browser }) => {
  const rec = newRecord();
  const a = await search(browser, rec, 'A');
  const row = a.sheet.locator('[data-food-results] [data-item="kal:900001"]');
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.locator('[data-brand]')).toHaveText('ためし食堂');
  await expect(row.locator('.kc')).toContainText('1,180');
  await expect(row.locator('.kc small')).toHaveText('1食');
  expect(a.auth).toEqual([undefined]);
  // a shop named narrows to its menu (the header's aliases: ためし), the other words within it
  const q = a.sheet.locator('[data-food-q]');
  await q.fill('ためし');
  await expect(a.sheet.locator('[data-food-results] [data-item]')).toHaveCount(2);
  await q.fill('みほん珈琲 ブレンド');
  await expect(a.sheet.locator('[data-food-results] [data-item]')).toHaveCount(1);
  await expect(a.sheet.locator('[data-food-results] [data-item="kal:900003"]')).toBeVisible();
  await q.fill('ためし丼');
  await openRow(row);
  await a.sheet.locator('[data-food-open-add]').click();
  await expect.poll(() => rec.sent.filter((e) => e.type === 'food').map((e) => [e.ok, e.data.g, e.data.f])).toEqual([
    [true, 100, { id: 'kal:900001', n: 'ためし丼 並盛', k: 1180, p: 31.5, fa: 28, c: 190.2, s: 3.4, u: '1食', sv: true, est: 'p' }]
  ]);
  // its values' trust kept on the entry (PFC estimated): the day's row says 推定, quietly
  await a.sheet.locator('[data-food-finish]').click();
  await expect(a.sheet.locator('[data-entry] [data-entry-est=p]')).toHaveText(' · 推定');
  // the day's row has Kalori's picture too (never in our pictures' index), and again from its id shard after a reload
  const pic = a.sheet.locator('[data-entry] [data-thumb="img"] img');
  await expect(pic).toHaveAttribute('src', 'https://assets.kalori.jp/products/tameshi/generated/g/900001_200.webp');
  await a.page.context().route(/\/food\/kal\/\d+\.json(\?|$)/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: DATA }));
  await a.page.reload();
  await islandUp(a.page);
  await openKenkou(a.page, 'food');
  await expect(pic).toHaveAttribute('src', 'https://assets.kalori.jp/products/tameshi/generated/g/900001_200.webp', { timeout: 15_000 });
});

test('the chain menus still coming: 読み込み中, never 見つかりませんでした; arriving, they go under the rows shown', async ({ browser }) => {
  let answer = () => {};
  const a = await search(browser, newRecord(), 'A', new Promise<void>((ok) => (answer = ok)));
  const pending = a.sheet.locator('[data-food-pending]');
  await expect(pending).toHaveText('商品・お店のメニューを読み込み中…', { timeout: 15_000 });
  await expect(a.sheet.locator('[data-food-none]')).toHaveCount(0);
  // a query the catalog has: its rows, the line under them; the menus' rows come in below, the first row unmoved
  await a.sheet.locator('[data-food-q]').fill('ラテ');
  const rows = a.sheet.locator('[data-food-results] [data-item]');
  await expect(rows.first()).toBeVisible();
  await expect(pending).toHaveText('ほかの候補を読み込み中…');
  const ids = () => rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-item')!));
  const shown = await ids();
  expect(shown.filter((id) => id.startsWith('kal:'))).toEqual([]);
  answer();
  await expect(pending).toHaveCount(0);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(a.sheet.locator('[data-food-results] [data-item^="kal:"]').first()).toBeAttached();
  expect((await ids()).slice(0, shown.length)).toEqual(shown);
});

test('a chain menu’s row: the shop’s mark and Kalori’s picture hotlinked (no referrer); its amount: the shop, the values’ trust, its kalori.jp page, the picture failing: its tile', async ({ browser }) => {
  const a = await search(browser, newRecord(), 'A');
  const row = a.sheet.locator('[data-food-results] [data-item="kal:900001"]');
  await expect(row.locator('[data-thumb="img"] img')).toHaveAttribute('src', 'https://assets.kalori.jp/products/tameshi/generated/g/900001_200.webp');
  await expect(row.locator('[data-shop]')).toBeVisible();
  await expect(row).toContainText('店のメニュー：');
  // no picture: the category's tile, and no mark on a generic food's row
  await a.sheet.locator('[data-food-q]').fill('みほん');
  await expect(a.sheet.locator('[data-item="kal:900003"] [data-thumb="cat"]')).toBeVisible();
  await a.sheet.locator('[data-food-q]').fill('ごはん');
  await expect(a.sheet.locator('[data-food-results] [data-item^="mext:"]').first()).toBeVisible();
  await expect(a.sheet.locator('[data-food-results] [data-item^="mext:"] [data-shop]')).toHaveCount(0);
  await a.sheet.locator('[data-food-q]').fill('ためし丼');
  await openRow(row);
  await a.sheet.locator('[data-food-open-more]').click();
  const pic = a.sheet.locator('[data-food-pic]');
  await expect.poll(() => a.imgs.some((i) => i.url.endsWith('/900001_400.webp'))).toBe(true);
  await expect(pic.locator('[data-thumb="cat"]')).toBeVisible();
  await expect(pic.locator('img')).toHaveCount(0);
  // the amount's head: the shop and category, how far the values are its own, its page on kalori.jp
  await expect(a.sheet.locator('[data-food-shop]')).toHaveText('店のメニュー：ためし食堂 · 丼・定食');
  await expect(a.sheet.locator('[data-food-trust="p"]')).toContainText('公式の値（PFCは推定）');
  const link = a.sheet.locator('[data-food-kalori]');
  await expect(link).toHaveAttribute('href', 'https://kalori.jp/ja/shops/tameshi/products/900001/');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(a.imgs.filter((i) => !/^https:\/\/assets\.kalori\.jp\/products\/(tameshi|mihon)\/generated\/g\/\d+_(200|400)\.webp$/.test(i.url) || i.referer)).toEqual([]);
});

test('a chain menu Kalori says may be gone: 販売終了かも on its row and beside its values’ trust', async ({ browser }) => {
  const a = await search(browser, newRecord(), 'A');
  await a.sheet.locator('[data-food-q]').fill('おわり亭');
  const row = a.sheet.locator('[data-food-results] [data-item="kal:900020"]');
  await expect(row.locator('[data-food-ended]')).toHaveText('販売終了かも', { timeout: 15_000 });
  await openRow(row);
  await a.sheet.locator('[data-food-open-more]').click();
  await expect(a.sheet.locator('[data-food-trust="p"][data-food-ended]')).toHaveText('公式の値（PFCは推定） · 販売終了かも');
});

test('a chain menu with only its fibre or salt estimated: its values’ trust says so', async ({ browser }) => {
  const a = await search(browser, newRecord(), 'A');
  await a.sheet.locator('[data-food-q]').fill('よるそば');
  const row = a.sheet.locator('[data-food-results] [data-item="kal:900021"]');
  await expect(row.locator('[data-brand]')).toHaveText('おわり亭', { timeout: 15_000 });
  await expect(row.locator('[data-food-ended]')).toHaveCount(0);
  await openRow(row);
  await a.sheet.locator('[data-food-open-more]').click();
  await expect(a.sheet.locator('[data-food-trust="s"]')).toHaveText('公式の値（食物繊維・塩分は推定）');
});

test('the shop chips: typed, the results’ shops; a tap writes the name, the field focused; ✕ resets; よく行く店 once I log one', async ({ browser }) => {
  const a = await search(browser, newRecord(), 'A');
  const q = a.sheet.locator('[data-food-q]');
  const chips = a.sheet.locator('[data-food-shops]');
  await expect(a.sheet.locator('[data-food-results] [data-item="kal:900001"]')).toBeVisible({ timeout: 15_000 });
  // one shop in the results: no chips
  await expect(chips).toHaveCount(0);
  await q.fill('カレー');
  await expect(chips).toHaveAttribute('data-food-shops', 'in');
  await expect(chips.locator('[data-shop-chip]')).toHaveText([/ためし食堂\s*1/, /みほん珈琲\s*1/]);
  await chips.locator('[data-shop-chip="tameshi"]').click();
  await expect(q).toHaveValue('ためし食堂 カレー');
  await expect(q).toBeFocused();
  await expect(a.sheet.locator('[data-food-results] [data-item]')).toHaveCount(1);
  await expect(a.sheet.locator('[data-food-results] [data-item="kal:900004"]')).toBeVisible();
  // a shop named: no chips; ✕: the query gone, and none of mine yet: no よく行く店
  await expect(chips).toHaveCount(0);
  await a.sheet.getByRole('button', { name: 'クリア' }).click();
  await expect(q).toHaveValue('');
  await expect(a.sheet.locator('[data-food-recent], .note').first()).toBeVisible();
  await expect(chips).toHaveCount(0);
  // logged by its ＋: then よく行く店, a tap the shop's whole menu
  await q.fill('みほんカレー');
  await a.sheet.locator('[data-food-results] li:has([data-item="kal:900005"]) [data-quick]').click();
  await expect(q).toHaveValue('');
  await expect(chips).toHaveAttribute('data-food-shops', 'often');
  await expect(chips).toContainText('よく行く店');
  // さいきん's row says its shop too
  await expect(a.sheet.locator('[data-food-recent] [data-item="kal:900005"] [data-brand]')).toHaveText('みほん珈琲');
  await chips.locator('[data-shop-chip="mihon"]').click();
  await expect(q).toHaveValue('みほん珈琲 ');
  await expect(q).toBeFocused();
  // (its blend, its curry, its latte once in its five states)
  await expect(a.sheet.locator('[data-food-results] [data-item]')).toHaveCount(3);
});

test('a chain menu’s sizes and milks: two chip groups, a pick keeps the ×n; a serving counted (×2 → ×3)', async ({ browser }) => {
  const a = await search(browser, newRecord(), 'A');
  await a.sheet.locator('[data-food-q]').fill('みほんラテ');
  const row = a.sheet.locator('[data-food-results] [data-item="kal:900010"]');
  await expect(row).toContainText('Tall・ミルク');
  await openRow(row);
  const open = a.sheet.locator('[data-food-open]');
  const kcal = open.locator('[data-food-open-kcal]');
  await expect(open.locator('[data-states="size"] [data-state]')).toHaveText([/^Short/, /^Tall/, /^Grande/]);
  await expect(open.locator('[data-states="milk"] [data-state]')).toHaveText([/^ミルク/, /^豆乳/]);
  await expect(open.locator('[data-states] [aria-pressed="true"]')).toHaveText([/^Tall/, /^ミルク/]);
  await expect(kcal).toHaveText('190 kcal');
  // ×0.5 → ×1 → ×1.5 → ×2: each chip says its kcal at it
  for (let i = 0; i < 2; i++) await open.locator('[data-step="1"]').click();
  await expect(open.locator('.mult')).toHaveText('×2');
  await expect(open.locator('[data-state="Grande"] small')).toHaveText('480 kcal');
  await open.locator('[data-state="Grande"]').click();
  await open.locator('[data-state="豆乳"]').click();
  await expect(open).toHaveAttribute('data-food-open', 'kal:900013');
  await expect(open.locator('.mult')).toHaveText('×2');
  await expect(kcal).toHaveText('430 kcal');
  await expect(open.locator('[data-state="Short"] small')).toHaveText('280 kcal');
  // a serving past ×2 counts whole ones (a custom food's goes by halves)
  await open.locator('[data-step="1"]').click();
  await expect(open.locator('.mult')).toHaveText('×3');
  await expect(kcal).toHaveText('645 kcal');
});

test('a day with a chain menu logged: its id shard (kal/, ~11 KB), never the 1.2 MB file; 最新の値にする from it', async ({ browser }) => {
  const rec = newRecord();
  const a = await search(browser, rec, 'A');
  await a.sheet.locator('[data-food-results] li:has([data-item="kal:900001"]) [data-quick]').click({ timeout: 15_000 });
  await expect.poll(() => rec.sent.filter((e) => e.type === 'food' && e.ok).length).toBe(1);
  // the next launch: the chain menu's kcal fixed since (its shard: here the fixture's items, 1180 → 1200 kcal)
  const asked: string[] = [];
  const fixed = JSON.parse(DATA) as { cols: Record<string, unknown[]> };
  fixed.cols.kcal[fixed.cols.id.indexOf('900001')] = 1200;
  await a.page.context().route(/\/food\/(kalori\.json|kal\/\d+\.json)(\?|$)/, (route) => {
    const f = /\/food\/([^?]+)/.exec(route.request().url())![1];
    asked.push(f);
    return route.fulfill({ status: 200, contentType: 'application/json', body: f === 'kalori.json' ? DATA : JSON.stringify(fixed) });
  });
  await a.page.reload();
  await islandUp(a.page);
  await openKenkou(a.page, 'food');
  const fresh = a.sheet.locator('[data-day-fresh]');
  await expect(fresh).toContainText('この日の記録を最新の値にする（1件）', { timeout: 15_000 });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatch(/^kal\/\d+\.json$/);
});

test('the search’s open asks for neither big dataset: さいきん’s chain menu from its id shard (its shop), the first kana typed brings both', async ({ browser }) => {
  const rec = newRecord();
  const a = await search(browser, rec, 'A');
  await a.sheet.locator('[data-food-q]').fill('みほんカレー');
  await a.sheet.locator('[data-food-results] li:has([data-item="kal:900005"]) [data-quick]').click({ timeout: 15_000 });
  await expect.poll(() => rec.sent.filter((e) => e.type === 'food' && e.ok).length).toBe(1);
  // the next launch, at 夕ごはん's search
  const asked: string[] = [];
  a.page.on('request', (r) => {
    const f = /\/food\/(products\.json|kalori\.json|kal\/\d+\.json)/.exec(r.url())?.[1];
    if (f) asked.push(f.replace(/\d+/, 'n'));
  });
  // (the shard held till さいきん's row is up, as on a loaded CI runner: the row then takes its shop)
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  await a.page.context().route(/\/food\/kal\/\d+\.json(\?|$)/, async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: 'application/json', body: DATA });
  });
  await a.page.reload();
  await islandUp(a.page);
  await openKenkou(a.page, 'food');
  await a.sheet.locator('[data-add=d]').click();
  await expect(a.sheet.locator('[data-food-recent] [data-item="kal:900005"]')).toBeVisible({ timeout: 15_000 });
  release();
  await expect(a.sheet.locator('[data-food-recent] [data-item="kal:900005"] [data-brand]')).toHaveText('みほん珈琲');
  expect(asked).toEqual(['kal/n.json']);
  await a.sheet.locator('[data-food-q]').pressSequentially('み');
  await expect.poll(() => [...asked].sort()).toEqual(['kal/n.json', 'kalori.json', 'products.json']);
});

test('the guest’s phone has the chain menus too: the same file, its rows and their pictures', async ({ browser }) => {
  const g = await search(browser, newRecord(), 'G');
  await expect(g.sheet.locator('[data-food-results] [data-item="kal:900001"]')).toBeVisible({ timeout: 15_000 });
  await expect(g.sheet.locator('[data-food-none]')).toHaveCount(0);
  expect(g.auth).toEqual([undefined]);
  await expect.poll(() => g.imgs.some((i) => i.url.endsWith('/900001_200.webp'))).toBe(true);
});

test('the demo has the chain menus: its search finds a chain’s row with its shop', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  const { auth } = await serveChains(context);
  const page = await context.newPage();
  await page.goto('?demo&date=2026-11-04T12:30&critter=none&visitor=none');
  await expect(page.getByRole('button', { name: 'けんこう', exact: true })).toBeVisible({ timeout: 15_000 });
  await openKenkou(page, 'food');
  const sheet = page.locator('dialog[open] :is(.titlebar, [data-food-sheet])');
  await sheet.locator('[data-add=l]').click();
  await sheet.locator('[data-food-q]').fill('ためし丼');
  const row = sheet.locator('[data-food-results] [data-item="kal:900001"]');
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.locator('[data-brand]')).toHaveText('ためし食堂');
  expect(auth).toEqual([undefined]);
});

test('a chain menu whose name states its weight (「肉骨茶の素 18g」): grams of it typed, servings = g ÷ 18, kept as 「20g」; ×20 says 量を確認', async ({ browser }) => {
  const rec = newRecord();
  const a = await search(browser, rec, 'A', undefined, true);
  await a.sheet.locator('[data-food-q]').fill('肉骨茶');
  const row = a.sheet.locator('[data-food-results] [data-item="kal:900030"]');
  await expect(row).toBeVisible({ timeout: 15_000 });
  await openRow(row);
  const open = a.sheet.locator('[data-food-open]');
  const grams = open.locator('[data-grams]');
  await expect(open.locator('[data-food-named]')).toHaveText('名前の 18g を1食分として計算します');
  await expect(grams).toHaveValue('18');
  await open.locator('[data-step="1"]').tap();
  await expect(open.locator('.mult')).toHaveText('×1.5');
  await expect(grams).toHaveValue('27');
  // the 2026-11-22 slip: ×20 (360 g of the mix, 130 g of salt) says so; 20 g typed is 1.1 servings, nothing
  await grams.fill('360');
  await expect(open.locator('[data-food-big]')).toHaveAttribute('data-food-big', 'salt');
  await grams.fill('20');
  await expect(open.locator('[data-food-big]')).toHaveCount(0);
  await expect(open.locator('[data-food-open-kcal]')).toHaveText('50 kcal');
  await expect(open.locator('.mult')).toHaveText('20g');
  // the amount level: its grams beside the kcal, the field the same
  await open.locator('[data-food-open-more]').tap();
  await expect(a.sheet.locator('[data-food-g]')).toHaveText('（20g）');
  await expect(a.sheet.locator('[data-grams]')).toHaveValue('20');
  await a.sheet.locator('[data-done]').tap();
  await expect.poll(() => rec.sent.filter((e) => e.type === 'food').map((e) => [e.data.g, (e.data.f as { u?: string }).u, (e.data.f as { sv?: true }).sv])).toEqual([[111.1, '20g', true]]);
  // the day's row says the grams it was logged by
  await a.sheet.locator('[data-food-finish]').tap();
  await popped(a.sheet.page());
  await expect(a.sheet.locator('[data-entry]')).toContainText('20g');
  // opened again: the same 20 g typed
  await a.sheet.locator('[data-entry]').tap();
  await expect(a.sheet.locator('[data-grams]')).toHaveValue('20');
});
