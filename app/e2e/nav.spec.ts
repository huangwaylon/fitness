// The navigation journeys (docs/design.md "Navigation"): each with ‹, ✕ and Esc (and the system's back for the viewer and
// the rooms), landing exactly where it came from. A skeleton: each area package turns its own journey on (test.fixme →
// test) as it adopts the rules (WP1 settings/rooms, WP2 food, WP3 お金, WP4 travel, WP5 English, WP6 the viewer).
// Helpers: e2e/nav.ts (navState, back, close, expectLands).
import { expect, test } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu } from './hud.ts';
import { back, close, expectLands, navState } from './nav.ts';

test.use({ viewport: { width: 393, height: 852 } });
const island = async (page: import('./fixtures.ts').Page) => {
  await page.goto('?demo&date=2026-11-04T12:00');
  await islandUp(page);
};

test.fixme('1 設定 → 共有 → ‹ → 設定; ✕ → the island (WP1)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'settings');
  await page.locator('dialog[open] [data-settings-shares]').click();
  await expectLands(page, { canBack: true });
  await back(page, 'chevron');
  await expectLands(page, { title: '設定', canBack: false });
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

test.fixme('3 ごはん search → amount → ‹ ‹ → the meal; a changed amount ✕ asks (WP2)', async ({ page }) => {
  await island(page);
  await back(page, 'chevron');
  await back(page, 'chevron');
  await close(page, 'x');
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
});

test.fixme('4 お金 設定 → 定期の支出 → ‹ → 設定, ✕ on the right (WP3)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'money');
  await back(page, 'chevron');
  await expectLands(page, { title: '設定' });
});

test.fixme('5 island → tent → ‹ しま: history.length unchanged; goBack never re-enters the tent (WP1)', async ({ page }) => {
  await island(page);
  const was = (await navState(page)).history;
  // into the tent by its door, out by 「‹ しま」
  await expectLands(page, { route: '/', history: was });
  await page.goBack();
  await expect(page).not.toHaveURL(/\/tent/);
});

test.fixme('6 英語 すごろく → /sugoroku → ‹ 英語 → 英語 on すごろく; the next opening on the remembered tab, no stale ask (WP5)', async ({ page }) => {
  await island(page);
  await fromMenu(page, 'english');
  await expectLands(page, { sheets: 1 });
});

test.fixme('7 an undo banner (姿) outlives ✕ (WP1)', async ({ page }) => {
  await island(page);
  await close(page, 'x');
  await expect(page.locator('[data-toast-act]')).toBeVisible();
});

test.fixme('8 the viewer: a trip → goBack → the list, still on the viewer (WP6)', async ({ page }) => {
  await page.goBack();
  await expectLands(page, { canBack: false });
});
