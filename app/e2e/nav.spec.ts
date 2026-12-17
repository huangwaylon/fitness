// The navigation journeys (docs/design.md "Navigation"): each with ‹, ✕ and Esc (and the system's back for the viewer and
// the rooms), landing exactly where it came from. A skeleton: each area package turns its own journey on (test.fixme →
// test) as it adopts the rules (WP1 settings/rooms, WP2 food, WP3 お金, WP4 travel, WP5 English, WP6 the viewer).
// Helpers: e2e/nav.ts (navState, back, close, expectLands).
import { PINNED_DATE, expect, test } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu, openFood } from './hud.ts';
import { tapSettled } from './dresser.ts';
import { campDoor, camTo, geo } from './island.ts';
import { roomUp, tapTent } from './rooms.ts';
import { back, close, expectLands, navState } from './nav.ts';

test.use({ viewport: { width: 393, height: 852 } });
const island = async (page: import('./fixtures.ts').Page) => {
  await page.goto(`?demo&date=${PINNED_DATE}`);
  await islandUp(page);
};

// (共有 is the menu's own tile since 2026-12-08: 設定's levels are 姿 and 図鑑)
test('1 設定 → 図鑑 → a kind → ‹ ‹ → 設定 (Esc as ‹); ✕ → the island (WP1)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'settings');
  await page.locator('dialog[open] [data-settings-zukan]').click();
  await expectLands(page, { title: '図鑑', canBack: true, sheets: 1 });
  await page.locator('dialog[open] [data-zukan="fish"]').click();
  await expectLands(page, { canBack: true, sheets: 1 });
  await back(page, 'chevron');
  await expectLands(page, { title: '図鑑', canBack: true });
  await expect(page.locator('dialog[open] [data-zukan="fish"]')).toBeFocused();
  await back(page, 'esc');
  await expectLands(page, { title: '設定', canBack: false, sheets: 1 });
  await expect(page.locator('[data-settings-zukan]')).toBeFocused();
  await close(page, 'x');
  await expectLands(page, { sheets: 0 });
});

test('2 旅行 a day → its trail → ‹ → the day (WP4)', async ({ page }) => {
  // (the trail's map its stub: the level, not MapLibre, is what's checked)
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await island(page);
  await fromMenu(page, 'travel');
  const sheet = page.locator('dialog[open]');
  await sheet.locator('[data-trip="seattle"]').click();
  await expectLands(page, { title: 'Seattle', canBack: true });
  // a hike day opened, its トレイル: the trail pushed as a level inside 旅行 (no トレイル sheet over it)
  const day = sheet.locator('section[data-day="2"]');
  await day.locator('[data-day-head="2"]').click();
  for (const via of ['chevron', 'esc'] as const) {
    await day.locator('[data-trail-open="lake-22"]').click();
    await expect(sheet.locator('[data-travel] [data-trail-view="lake-22"]')).toBeVisible();
    await expect(page.locator('dialog[open] [data-hiking]')).toHaveCount(0);
    await expectLands(page, { sheets: 1, canBack: true });
    // ‹ (and Esc, the same) back to the day, still open, the focus on its トレイル
    await back(page, via);
    await expect(sheet.locator('[data-trail-view]')).toHaveCount(0);
    await expectLands(page, { title: 'Seattle', canBack: true });
    await expect(day.locator('[data-day-tip="2"]')).toBeVisible();
    await expect(day.locator('[data-trail-open="lake-22"]')).toBeFocused();
  }
  // ✕ from the trail: the whole sheet
  await day.locator('[data-trail-open="lake-22"]').click();
  await close(page, 'x');
  await expectLands(page, { sheets: 0 });
});

// ‹ restores the list's own scroll, never the leaving trip's scroller (first in the document while it slides out):
// scrolled there, its 日程's day tracker ran on a trip gone (a TypeError each ‹) and the list came back at its top
// (ui-state/levels.svelte.ts liveScroller). A short screen, so Okinawa's row is scrolled to.
test('2b 旅行 a trip low in the list → 準備, a camp, 日程 → ‹ → the list where it was, no page error (WP4)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 664 });
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await island(page);
  await fromMenu(page, 'travel');
  const sheet = page.locator('dialog[open]'), list = sheet.locator('[data-trip-list]');
  // (the list scrolled down to its last pass, past where it opens: no tab bar under it, okinawa's is in view at once)
  await sheet.locator('[data-trip="seattle"]').scrollIntoViewIfNeeded();
  const was = await list.evaluate((el) => el.scrollTop);
  expect(was, 'the list scrolled to the row').toBeGreaterThan(0);
  await sheet.locator('[data-trip="okinawa"]').click();
  await sheet.locator('[data-trip-tab="prep"]').click();
  await sheet.locator('[data-camp]').first().click();
  await expect(page.locator('dialog[open] [data-camp-sheet]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open] [data-camp-sheet]')).toHaveCount(0);
  await sheet.locator('[data-trip-tab="days"]').click();
  await back(page, 'chevron');
  await expect(sheet.locator('[data-trip-view]')).toHaveCount(0);
  await expect(sheet.locator('[data-trip="okinawa"]')).toBeFocused();
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeCloseTo(was, -1);
  expect(errors).toEqual([]);
});

// すごろく's menu sits inside 英語's own level: its ‹ restores the menu's scroll, not the leaving 遊び方's (liveScroller's
// `:scope >`: any `.lvl` round the menu matched before).
test('2c すごろく’s menu scrolled → 遊び方 → ‹ → the menu where it was', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 330 }); // (short enough that the menu scrolls)
  await page.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await island(page);
  await fromMenu(page, 'english');
  await page.locator('dialog[open] [data-en-tab="game"]').click();
  // (the shown level's: the leaving one is inert while it slides out)
  const menu = page.locator('dialog[open] [data-sugoroku][data-level="menu"] > .lvl:not([inert]) .sheet-scroll');
  await menu.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  const was = await menu.evaluate((el) => el.scrollTop);
  expect(was, 'the menu scrolled').toBeGreaterThan(0);
  await page.locator('dialog[open] [data-sg-how]').click();
  await expect(page.locator('dialog[open] [data-sugoroku]')).toHaveAttribute('data-level', 'how');
  await back(page, 'chevron');
  await expect(page.locator('dialog[open] [data-sugoroku]')).toHaveAttribute('data-level', 'menu');
  await expect.poll(() => menu.evaluate((el) => el.scrollTop)).toBeCloseTo(was, -1);
});

test('3 ごはん search → amount → ‹ ‹ → the meal; a changed amount ✕ asks (WP2)', async ({ page }) => {
  await openFood(page);
  const top = page.locator('dialog[open]').first();
  const amount = async () => {
    await top.locator('[data-add=b]').click();
    await expectLands(page, { title: '朝ごはん', canBack: true });
    await expect(top.locator('[data-nav-back]')).toHaveAccessibleName('ごはんに戻る');
    await top.locator('[data-food-q]').fill('ごはん');
    const rice = top.locator('[data-food-results] [data-item="mext:01088"]').first();
    await expect(rice).toBeVisible({ timeout: 15_000 });
    await rice.click();
    // (its in-place open's 150 ms height first: くわしく moves down meanwhile, and a tap then went down on it and up on
    // the values above it, a click on neither: under load in WebKit, the amount level never opened)
    await top.locator('[data-food-open]').evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
    await top.locator('[data-food-open-more]').click();
    // each level its own title (the meal under it), ‹ named after the one below
    await expectLands(page, { title: '量', canBack: true });
    await expect(top.locator('[data-food-q]')).toHaveCount(0); // (the search's open row folded away with it)
    await expect(top.locator('[data-amount-meal]')).toHaveText('朝ごはん');
    await expect(top.locator('[data-nav-back]')).toHaveAccessibleName('朝ごはんに戻る');
  };
  await amount();
  await back(page, 'chevron');
  await expectLands(page, { title: '朝ごはん', canBack: true });
  await back(page, 'chevron');
  await expectLands(page, { title: 'ごはん', canBack: false, sheets: 1 });
  await expect(top.locator('[data-add=b]')).toBeFocused(); // back on what opened the search

  // changed: ✕ asks (編集を続ける keeps it), Esc is ‹ and asks too; 破棄する closes the sheet
  await amount();
  await top.locator('[data-step="1"]').click();
  await close(page, 'x');
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await page.locator('[data-discard-keep]').click();
  await expectLands(page, { title: '量', sheets: 1 });
  await top.locator('[data-step="1"]').focus();
  await back(page, 'esc');
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await page.locator('[data-discard-keep]').click();
  await close(page, 'x');
  await page.locator('[data-discard-yes]').click();
  await expectLands(page, { sheets: 0 });
});

test('4 お金 設定 → 定期の支出 → ‹ → 設定, ✕ on the right (WP3)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'money');
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
  await page.locator('[data-fin-settings]').click();
  await expectLands(page, { title: '設定', canBack: false, sheets: 2 });
  await page.locator('[data-fin-open-recurring]').click();
  // a level inside 設定 (no sheet more), ‹ named for 設定, ✕ at the bar's right end
  await expectLands(page, { title: '定期の支出', canBack: true, sheets: 2 });
  const bar = page.locator('dialog[open] [data-fin-sheet] .navbar');
  await expect(bar.locator('[data-nav-back]')).toHaveAccessibleName('設定に戻る');
  const [b, x] = await Promise.all([bar.boundingBox(), bar.locator('[data-nav-close]').boundingBox()]);
  expect(x!.x + x!.width).toBeGreaterThan(b!.x + b!.width - 12);
  await back(page, 'chevron');
  await expectLands(page, { title: '設定', canBack: false, sheets: 2 });
  await expect(page.locator('[data-fin-open-recurring]')).toBeFocused();
  // Esc is ‹ on a level; ✕ closes 設定 whole from one
  await page.locator('[data-fin-open-recurring]').click();
  await back(page, 'esc');
  await expectLands(page, { title: '設定', canBack: false });
  await page.locator('[data-fin-open-history]').click();
  await expectLands(page, { title: '変更履歴', canBack: true });
  await close(page, 'x');
  await expectLands(page, { sheets: 1 });
});

test('5 island → tent → ‹ しま, twice: no entry added past the first visit\'s; goBack never re-enters the tent (WP1)', async ({ page }) => {
  await page.goto('about:blank');
  await island(page);
  await page.waitForFunction(() => (window as unknown as { __world?: unknown }).__world);
  const was = (await navState(page)).history;
  // into the tent by its door (the camera at the campsite, my villager near the door), out by 「‹ しま」: back to the
  // island's own entry (history.back: the tent's stays ahead of it, as forward, so the length is the first visit's)
  const visit = async () => {
    const g = await geo(page);
    await camTo(page, g.CAMS.oku);
    const door = campDoor(g);
    await page.evaluate(([x, z]) => (window as unknown as { __world: { put(x: number, z: number): void } }).__world.put(x, z), [door[0] + 70, door[1] - 40] as const);
    await tapTent(page);
    await expect(page).toHaveURL(/\/tent\?/, { timeout: 30_000 });
    await roomUp(page, 'tent');
    await page.getByRole('button', { name: 'しまに戻る' }).click();
    await expectLands(page, { route: '/', history: was + 1 });
  };
  await visit();
  await visit();
  // the system's back: off the island to the page before it, never into the tent again
  await page.goBack();
  await expect(page).not.toHaveURL(/\/tent/);
});

test('6 英語 すごろく → /sugoroku → ‹ 英語 → 英語 on すごろく; the next opening on the remembered tab, no stale ask (WP5)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'english');
  await expectLands(page, { sheets: 1, title: 'English Study', canBack: false });
  const en = page.locator('dialog[open] [data-english]');
  // the same bar tools on every tab: ⚙ before ✕
  const gear = page.locator('dialog[open] [data-english] .navbar [data-en-gear]');
  await expect(gear).toBeVisible();
  await page.locator('dialog[open] [data-en-tab="phrases"]').click();
  await expect(gear).toBeVisible();
  await page.locator('dialog[open] [data-en-tab="game"]').click();
  await expect(en).toHaveAttribute('data-level', 'game');
  await expect(gear).toBeVisible();
  // a game on its own screen (one entry pushed from the island's)
  const was = await page.evaluate(() => history.length);
  await page.locator('dialog[open] [data-sg-new]').click();
  await page.locator('dialog[open] [data-sg-start]').click();
  await expect(page).toHaveURL(/\/sugoroku\?.*m=local/);
  await expectLands(page, { sheets: 0, history: was + 1 });
  // the page's way back: 「‹ 英語」 (英語に戻る), no ✕ and no ‹ of a title bar
  const pill = page.locator('[data-sg-leave]');
  await expect(pill).toHaveAccessibleName('英語に戻る');
  await expect(page.locator('[data-sugoroku] .navbar [data-nav-close], [data-sugoroku] .navbar [data-nav-back]')).toHaveCount(0);
  await pill.click();
  // the island's own entry again (history.back(): nothing added), 英語 on すごろく
  await expect(page).not.toHaveURL(/sugoroku/);
  await expect(en).toHaveAttribute('data-level', 'game');
  await expectLands(page, { sheets: 1, history: was + 1 });
  // ✕, then the next opening: the tab it was left on, not an ask
  await close(page, 'x');
  await expectLands(page, { sheets: 0 });
  await fromMenu(page, 'english');
  await expect(en).toHaveAttribute('data-level', 'game');
  // ホーム picked, ✕ (Esc on a top level), and the next opening is on ホーム: the game's ask was taken once
  await page.locator('dialog[open] [data-en-tab="home"]').click();
  await expect(en).toHaveAttribute('data-level', 'home');
  await close(page, 'esc');
  await expectLands(page, { sheets: 0 });
  await fromMenu(page, 'english');
  await expect(en).toHaveAttribute('data-level', 'home');
  expect((await navState(page)).canBack).toBe(false);
});

test('7 an undo banner (姿) outlives ✕ (WP1)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'settings');
  await page.locator('dialog[open] [data-push="look"]').click();
  await expectLands(page, { title: '姿', canBack: true });
  await page.locator('dialog[open] [data-look-tab=villager]').click();
  await tapSettled(page.locator('dialog[open] [data-villager=raymond]'));
  // ✕ from the level: the sheet goes, 「姿を変えました」 and its 取り消す stay
  await close(page, 'x');
  await expectLands(page, { sheets: 0 });
  await expect(page.locator('[data-toast-act]')).toBeVisible();
  await expect(page.getByRole('button', { name: '取り消す' })).toBeVisible();
});

// 8 the viewer: a trip → goBack → the list, still on the viewer (WP6): the viewer's own build and suite,
// e2e-pub/trips.spec.ts and trails.spec.ts ("… a history entry …", journey 8)
