// けっこんしき (docs/wedding.md): the wedding board's sheet from the menu's pill, over the demo's made-up board
// (store/demo/rows.ts: the record's rows through the store, components/wedding/board.svelte.ts), on the unified kit: the
// banner (the photo under the countdown, the names' plate, the day, the rose ring with its percent and count), the chips and their counts (pinned),
// the lifted sections and the months, ticking (a ticked row stays put), a row opened in place (its checklist ticked,
// who finished it, the old Sheet's tick in a soft line, 完了), 編集 and ＋ in a form sheet (every missing field said
// at once, the checklist renamed and grown, 削除 with とりけす), the letter (rendered safely, written with the format
// tools, キャンセル and 保存 over a keyboard; a changed draft's キャンセル and ✕ ask first; an unchanged save sends nothing; two phones' crossed saves:
// both versions, mine marked, これにする with とりけす, ふたつを合わせる), 設定, ⚙'s level (names, ‹ right after typing, categories
// with とりけす, the deleted list, 完全に削除 after its ask) and the guest's board, a member's (`?demo&as=G`). Logic tier:
// nothing here is drawn 3D. Pictures under SHOTS=<dir>.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { fromMenu, hudMenu, unfoldMenu } from './hud.ts';
import { islandUp } from './island.ts';
import { shot } from './shots.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DAY = 'date=2026-11-06T12:00';
/** The board's sheet (its title bar, scroller, ＋ and tab bar). */
const root = (p: Page) => p.locator('dialog[open] .wd');
/** The level shown (設定 popped still fading out is inert). */
const lvl = (p: Page) => root(p).locator('.lvl:not([inert])');
/** Its one scroller. */
const sheet = (p: Page) => lvl(p).locator('[data-wedding]');
const card = (p: Page, id: string) => sheet(p).locator(`[data-wed-task="${id}"]`);
const bar = (p: Page) => lvl(p).locator('.navbar');
const gear = (p: Page) => bar(p).locator('[data-wed-settings]');
/** The task form (a form sheet over the board). */
const form = (p: Page) => p.locator('dialog[open]:has(> .inner > [data-wed-form])');
const banner = (p: Page) => p.locator('dialog[open] .banner');
/** The animations on `el` played out. */
const played = (el: Locator) => el.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
/** The island as `as` (A, B or G), the board's sheet open from the menu and grown to its place (Sheet's pop: a box
 *  measured during it is scaled, CI run 42235342027's ＋ above the last row). */
async function board(p: Page, as = 'A') {
  await p.goto(`?demo&as=${as}&${DAY}`);
  await fromMenu(p, 'wedding');
  await expect(sheet(p).locator('[data-wed-top]')).toBeVisible();
  await played(p.locator('dialog[open].full'));
}
/** A row opened, its slide over: a tap inside it mid-slide (the row clipped, scrolled into view and unscrolled as it
 *  grows) landed beside 編集. */
async function open(p: Page, id: string) {
  await card(p, id).locator('.head').click();
  await played(card(p, id).locator('.more'));
}
/** A banner just raised (`text`), slid in: a tap under it then waits for it to go instead of landing on it as it
 *  rises over the bottom rows (the dismissing tap of a 保存しました, not 編集: CI run 42235342027). */
async function bannerIn(p: Page, text: string) {
  await expect(banner(p)).toContainText(text);
  await played(banner(p));
}

test('the menu\'s けっこんしき opens the board over the island, ＋ ⚙ in its bar on both tabs; ✕ closes it; its tabs follow 言語', async ({ page }) => {
  await board(page);
  await expect(hudMenu(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(root(page).locator('[data-wed-tab]')).toHaveText(['プラン', 'メモ']);
  await expect(root(page).locator('[data-wed-tab="plan"]')).toHaveAttribute('aria-current', 'page');
  // the same tools on every tab (docs/design.md "Tabs")
  for (const t of ['notes', 'plan']) {
    await expect(bar(page).locator('[data-wed-add]')).toBeVisible();
    await expect(gear(page)).toHaveAccessibleName('設定');
    await root(page).locator(`[data-wed-tab="${t}"]`).click();
  }
  await expect(sheet(page).locator('[data-wed-tick]').first()).toBeVisible();
  // our photo, in
  await expect.poll(() => sheet(page).locator('[data-wed-top] > img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(1200);
  await bar(page).locator('.close').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(hudMenu(page)).toBeFocused();
  // 設定 → 言語 with the board kept mounted (Sheet's keep): its tabs follow
  await fromMenu(page, 'settings');
  const dlg = page.locator('dialog[open]');
  await dlg.locator('select[data-pick="lang"]').selectOption('en');
  await expect(dlg.locator('.navbar')).toContainText('Settings');
  await dlg.locator('.titlebar .close').click();
  await fromMenu(page, 'wedding');
  await expect(root(page).locator('[data-wed-tab]')).toHaveText(['Plan', 'Notes']);
});

test('the plan: the countdown, the ring, the chips\' counts, 期限切れ and 今月 lifted, the months, the wedding\'s month', async ({ page }) => {
  await board(page);
  await expect(sheet(page).locator('[data-wed-days]')).toHaveAttribute('data-wed-days', '336');
  await expect(sheet(page).locator('[data-wed-names]')).toHaveText('たろう & はなこ');
  // (2 done + 1/3 + 1/3 of 8)
  await expect(sheet(page).locator('[data-wed-progress]')).toHaveAttribute('data-wed-progress', '33');
  await expect(sheet(page).locator('[data-wed-top] [data-wed-progress]')).toHaveAccessibleName('準備 33%、8件中2件完了');
  await expect(sheet(page).locator('[data-wed-progress] [data-wed-tally]')).toHaveText('2 / 8');
  const counts = Object.fromEntries(await sheet(page).locator('[data-wed-filter]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-wed-filter'), Number(e.getAttribute('data-count'))])));
  expect(counts).toEqual({ all: 8, overdue: 1, soon: 1, later: 4, done: 2 });
  // the chips in one row
  const ys = await sheet(page).locator('[data-wed-filter]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ys).size).toBe(1);
  const groups = await sheet(page).locator('[data-wed-group]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wed-group')));
  expect(groups).toEqual(['overdue', 'thisMonth', '2026-12', '2027-01', '2027-03', '2027-10']);
  await expect(sheet(page).locator('[data-wed-group="overdue"] [data-wed-task]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-wed-group="thisMonth"] h3')).toContainText('11月 · 今月');
  await expect(sheet(page).locator('[data-wed-group="2027-01"] h3')).toContainText('2027年1月');
  await expect(sheet(page).locator('[data-wed-group="2027-03"] h3')).toHaveText(/^3月/);
  await expect(sheet(page).locator('[data-wed-group="2027-10"] h3')).toContainText('式の月');
  await expect(sheet(page).locator('[data-wed-group="2027-10"] [data-wed-group-tally]')).toHaveAttribute('data-wed-group-tally', '0/1');
});

test('finished rows: hidden under すべて, shown on asking; who finished one inside it, the old Sheet\'s in a soft line', async ({ page }) => {
  await board(page);
  await expect(card(page, 'wdemo01')).toHaveCount(0);
  await sheet(page).locator('[data-wed-showdone]').click();
  await expect(card(page, 'wdemo01')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('island.weddingDone'))).toBe('1');
  // who finished it, inside the opened row only: a member's, muted; the old Sheet's says so
  await open(page, 'wdemo09');
  await expect(card(page, 'wdemo09').locator('[data-wed-by="A"]')).toBeVisible();
  await open(page, 'wdemo01');
  await expect(card(page, 'wdemo01').locator('[data-wed-imported]')).toHaveText('前のボードで完了');
  await expect(card(page, 'wdemo09').locator('[data-wed-by]')).toHaveCount(0); // (one row open at a time)
  // the finished months come before 今月
  const all = await sheet(page).locator('[data-wed-group]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wed-group')));
  expect(all.slice(0, 4)).toEqual(['overdue', '2026-10', 'thisMonth', '2026-12']);
  await shot(page, 'e2e-plan');
});

// The board's tasks are 「準備」: やること is only the shared list's name (docs/design.md "One spelling a term").
test('the board calls its tasks 準備, never やること: ＋, show/hide finished, the form\'s titles and 削除, 設定\'s deleted list', async ({ page, browserName }) => {
  await board(page);
  const tap = (l: Locator) => (browserName === 'webkit' ? l.tap() : l.click());
  await expect(root(page).locator('[data-wed-add]')).toHaveAccessibleName('準備を追加');
  await expect(sheet(page).locator('[data-wed-showdone]')).toContainText('完了した準備を表示');
  await tap(sheet(page).locator('[data-wed-showdone]'));
  await expect(sheet(page).locator('[data-wed-showdone]')).toHaveText('完了した準備を隠す');
  await expect(root(page)).not.toContainText('やること');
  await tap(root(page).locator('[data-wed-add]'));
  await expect(form(page).locator('.navbar')).toContainText('新しい準備');
  await form(page).locator('.navbar .close').click();
  await expect(form(page)).toHaveCount(0);
  await open(page, 'wdemo02');
  await tap(card(page, 'wdemo02').locator('[data-wed-edit]'));
  await expect(form(page).locator('.navbar')).toContainText('準備を編集');
  await expect(form(page).locator('[data-wed-remove]')).toHaveText('この準備を削除');
  await expect(form(page)).not.toContainText('やること');
  await form(page).locator('.navbar .close').click();
  await expect(form(page)).toHaveCount(0);
  await tap(gear(page));
  await expect(sheet(page).getByRole('heading', { name: '削除した準備' })).toBeVisible();
  await expect(root(page)).not.toContainText('やること');
});

// 375 × 667 (compact): the banner lower, its type and ring smaller, nothing in it overlapping (the tilted names plate
// sat on the countdown's foot and the day's line); 393 × 852 unchanged (184 px).
for (const vp of [{ width: 393, height: 852, band: 184 }, { width: 375, height: 667, band: 152 }]) {
  test(`the banner at ${vp.width} × ${vp.height}: ${vp.band} px tall, countdown, names, day and ring apart, all inside it`, async ({ page }) => {
    await page.setViewportSize(vp);
    await board(page);
    const top = sheet(page).locator('[data-wed-top]');
    const boxes = await top.evaluate((el) => {
      const r = (s: string) => { const b = (s ? el.querySelector(s)! : el).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { band: r(''), days: r('.days'), names: r('[data-wed-names]'), when: r('.when'), prep: r('.prep') };
    });
    expect(Math.round(boxes.band.b - boxes.band.t)).toBe(vp.band);
    const parts = { days: boxes.days, names: boxes.names, when: boxes.when, prep: boxes.prep };
    for (const [k, b] of Object.entries(parts)) {
      expect(b.l >= boxes.band.l && b.r <= boxes.band.r && b.t >= boxes.band.t && b.b <= boxes.band.b, `${k} inside the banner`).toBe(true);
    }
    const ks = Object.keys(parts) as (keyof typeof parts)[];
    for (let i = 0; i < ks.length; i++) for (const k of ks.slice(i + 1)) {
      const a = parts[ks[i]], b = parts[k];
      expect(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${ks[i]} and ${k} apart`).toBe(true);
    }
    await shot(page, `e2e-banner-${vp.height}`);
  });
}

test('a slice: 期限切れ only, its heading counting its rows; the chips stay pinned as the plan scrolls', async ({ page }) => {
  // (659 px tall: the demo's eight rows scroll past the banner)
  await page.setViewportSize({ width: 393, height: 659 });
  await board(page);
  await sheet(page).locator('[data-wed-filter="overdue"]').click();
  await expect(sheet(page).locator('[data-wed-task]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-wed-group-tally]')).toHaveAttribute('data-wed-group-tally', '0/1');
  // the chips stay pinned as the plan scrolls
  await sheet(page).locator('[data-wed-filter="all"]').click();
  expect(await sheet(page).evaluate((el) => (el.scrollTo({ top: 600 }), el.scrollTop))).toBeGreaterThan(0);
  // the filters' band at the scroller's top (its chip inside it, under the band's padding)
  const top = (await sheet(page).boundingBox())!.y;
  await expect.poll(async () => Math.abs((await sheet(page).locator('.filters').boundingBox())!.y - top)).toBeLessThan(6);
  const chip = await sheet(page).locator('[data-wed-filter="soon"]').boundingBox();
  expect(chip!.height).toBeGreaterThanOrEqual(32);
  expect(chip!.y - top).toBeGreaterThanOrEqual(0);
  expect(chip!.y - top).toBeLessThan(20);
});

test('reopened, the plan is すべて again', async ({ page }) => {
  await board(page);
  await sheet(page).locator('[data-wed-filter="later"]').click();
  await bar(page).locator('.close').click();
  await fromMenu(page, 'wedding');
  await expect(sheet(page).locator('[data-wed-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
});

test('ticking: the tick marks it done with my name, it stays where it was, the counts follow; again, it is open again', async ({ page }) => {
  await board(page);
  await sheet(page).locator('[data-wed-filter="soon"]').click();
  await sheet(page).locator('[data-wed-tick="wdemo03"]').click();
  await expect(card(page, 'wdemo03')).toHaveAttribute('data-done', 'true');
  await expect(sheet(page).locator('[data-wed-filter="done"]')).toHaveAttribute('data-count', '3');
  await expect(sheet(page).locator('[data-wed-filter="soon"]')).toHaveAttribute('data-count', '0');
  await expect(sheet(page).locator('[data-wed-task]')).toHaveCount(1); // (held where it was)
  await expect(sheet(page).locator('[data-wed-progress] [data-wed-tally]')).toHaveAttribute('data-wed-tally', '3/8');
  await open(page, 'wdemo03');
  await expect(card(page, 'wdemo03').locator('[data-wed-by="A"]')).toHaveText(/.が完了$/);
  await sheet(page).locator('[data-wed-tick="wdemo03"]').click();
  await expect(card(page, 'wdemo03')).not.toHaveAttribute('data-done', 'true');
  // choosing the filter again lets the held rows go
  await sheet(page).locator('[data-wed-tick="wdemo03"]').click();
  await sheet(page).locator('[data-wed-filter="all"]').click();
  await expect(card(page, 'wdemo03')).toHaveCount(0);
});

test('a row opens in place: its checklist ticks (links safe), 完了 and back', async ({ page }) => {
  await board(page);
  await open(page, 'wdemo02');
  await expect(card(page, 'wdemo02').locator('.head')).toHaveAttribute('aria-expanded', 'true');
  await expect(card(page, 'wdemo02').locator('[data-wed-title]')).toHaveText('招待客リストを作る');
  // a URL in an item is a link, safely
  const link = sheet(page).locator('[data-wed-sub="wdemo02c"] a');
  await expect(link).toHaveAttribute('href', 'https://example.com/form');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await sheet(page).locator('[data-wed-sub-tick="wdemo02b"]').click();
  await expect(sheet(page).locator('[data-wed-sub="wdemo02b"]')).toHaveAttribute('data-done', 'true');
  await expect(card(page, 'wdemo02').locator('[data-wed-tally]')).toHaveAttribute('data-wed-tally', '2/3');
  // 完了 on the open row: done, then back
  await card(page, 'wdemo02').locator('[data-wed-page-tick]').click();
  await expect(card(page, 'wdemo02')).toHaveAttribute('data-done', 'true');
  await card(page, 'wdemo02').locator('[data-wed-page-tick]').click();
  await expect(card(page, 'wdemo02')).not.toHaveAttribute('data-done', 'true');
  await shot(page, 'e2e-task');
});

test('編集 in a form sheet: the title, category and checklist saved; ✕ changes nothing', async ({ page }) => {
  await board(page);
  await open(page, 'wdemo02');
  // the title and category changed, an item renamed, one added (Enter adds it, it doesn't save)
  await card(page, 'wdemo02').locator('[data-wed-edit]').click();
  await expect(form(page)).toBeVisible();
  await form(page).locator('[data-wed-field="title"]').fill('ゲストの リスト');
  await form(page).locator('[data-wed-cat-pick="衣装"]').click();
  await form(page).locator('[data-wed-sub-name="wdemo02a"]').fill('しんぞく');
  await form(page).locator('[data-wed-sub-field]').fill('せきの はいち');
  await form(page).locator('[data-wed-sub-field]').press('Enter');
  await expect(form(page)).toBeVisible();
  await expect(form(page).locator('[data-wed-sub-field]')).toHaveValue('');
  await shot(page, 'e2e-edit');
  await form(page).locator('[data-wed-save]').click();
  await expect(form(page)).toHaveCount(0);
  await expect(card(page, 'wdemo02').locator('[data-wed-title]')).toHaveText('ゲストの リスト');
  await expect(sheet(page).locator('[data-wed-sub="wdemo02a"]')).toContainText('しんぞく');
  await expect(card(page, 'wdemo02').locator('[data-wed-sub]')).toHaveCount(4);
  await expect(card(page, 'wdemo02').locator('[data-wed-tally]')).toHaveAttribute('data-wed-tally', '1/4');
  // ✕ changes nothing
  await card(page, 'wdemo02').locator('[data-wed-edit]').click();
  await form(page).locator('[data-wed-field="title"]').fill('べつの なまえ');
  await form(page).locator('.navbar .close').click();
  await expect(card(page, 'wdemo02').locator('[data-wed-title]')).toHaveText('ゲストの リスト');
});

test('削除 (in 編集): gone with its checklist; the banner\'s とりけす restores both', async ({ page }) => {
  await board(page);
  await open(page, 'wdemo02');
  await card(page, 'wdemo02').locator('[data-wed-edit]').click();
  await form(page).locator('[data-wed-remove]').click();
  await expect(form(page)).toHaveCount(0);
  await expect(card(page, 'wdemo02')).toHaveCount(0);
  await banner(page).locator('.act').click();
  await expect(card(page, 'wdemo02')).toBeVisible();
  await expect(card(page, 'wdemo02').locator('[data-wed-tally]')).toHaveAttribute('data-wed-tally', '1/3');
});

test('＋: a new task needs a title and a due day (both said at once); refused, the form stays; saved, it opens in its month', async ({ page }) => {
  await board(page);
  await root(page).locator('[data-wed-add]').click();
  await expect(form(page)).toBeVisible();
  await form(page).locator('[data-wed-save]').click();
  await expect(form(page).locator('[data-wed-error]')).toHaveCount(2);
  await form(page).locator('[data-wed-field="title"]').fill('ペーパーアイテムを たのむ');
  await form(page).locator('[data-wed-save]').click();
  await expect(form(page).locator('[data-wed-error]')).toHaveAttribute('data-wed-error', 'due');
  await form(page).locator('[data-wed-field="due"]').fill('2026-11-20');
  // a title the record refuses (nothing left once cleaned: a zero-width space): said, the form and its fields kept
  await form(page).locator('[data-wed-field="title"]').fill('\u200B');
  await form(page).locator('[data-wed-save]').click();
  await expect(banner(page)).toContainText('この準備は保存できませんでした');
  await expect(form(page).locator('[data-wed-field="due"]')).toHaveValue('2026-11-20');
  await form(page).locator('[data-wed-field="title"]').fill('ペーパーアイテムを たのむ');
  await form(page).locator('[data-wed-cat-pick="ペーパーアイテム"]').click();
  await form(page).locator('[data-wed-sub-field]').fill('いろを えらぶ');
  await shot(page, 'e2e-new');
  await form(page).locator('[data-wed-save]').click();
  await expect(form(page)).toHaveCount(0);
  const row = sheet(page).locator('[data-wed-group="thisMonth"] [data-wed-task]', { hasText: 'ペーパーアイテムを たのむ' });
  await expect(row.locator('.head')).toHaveAttribute('aria-expanded', 'true');
  await expect(row.locator('[data-wed-sub]')).toHaveText('いろを えらぶ');
  await expect(banner(page)).toContainText('追加しました');
  await expect(sheet(page).locator('[data-wed-filter="all"]')).toHaveAttribute('data-count', '9');
});

// A half-filled form never goes on a stray tap (health plan C4): ✕, the backdrop and Esc ask first, 「入力した内容を破棄
// しますか？」; 編集を続ける keeps it as it was, 破棄する closes it. Untouched, it closes at once.
test('a half-filled task form asks before ✕, the backdrop or Esc throw it away', async ({ page }) => {
  await board(page);
  const ask = page.locator('dialog[open] [data-discard-ask]');
  await root(page).locator('[data-wed-add]').click();
  await form(page).locator('.navbar button.nav.close').click(); // untouched: no question
  await expect(form(page)).toHaveCount(0);
  await expect(ask).toHaveCount(0);
  await root(page).locator('[data-wed-add]').click();
  await form(page).locator('[data-wed-field="title"]').fill('招待状を送る');
  await form(page).locator('.navbar button.nav.close').click();
  await expect(ask).toContainText('入力した内容を破棄しますか？');
  await expect(page.locator('dialog[open]').last().locator('.foot button')).toHaveText(['編集を続ける', '破棄する']); // a confirm: キャンセル's place first
  await page.locator('dialog[open] [data-discard-keep]').click();
  await expect(ask).toHaveCount(0);
  await expect(form(page).locator('[data-wed-field="title"]')).toHaveValue('招待状を送る');
  await page.mouse.click(196, 20); // the backdrop, over the form
  await expect(ask).toBeVisible();
  await page.locator('dialog[open] [data-discard-keep]').click();
  await form(page).locator('[data-wed-field="title"]').focus();
  await page.keyboard.press('Escape');
  await expect(ask).toBeVisible();
  await page.locator('dialog[open] [data-discard-yes]').click();
  await expect(form(page)).toHaveCount(0);
  await expect(sheet(page)).toBeVisible(); // only the form went
});

test('the ＋ in the title bar before ✕; the last row scrolls clear of the tab bar (659 px tall)', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  await board(page);
  // (like every sheet's ＋: in the NavBar's trailing side, ✕ last; review 11-24)
  const add = root(page).locator('.navbar [data-wed-add]');
  await expect(add).toBeVisible();
  const close = (await root(page).locator('.navbar .side.end > :last-child').boundingBox())!;
  expect((await add.boundingBox())!.x).toBeLessThan(close.x);
  const tabs = (await root(page).locator('.tabbar').boundingBox())!;
  await sheet(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  const last = (await sheet(page).locator('[data-wed-task]').last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(tabs.y);
  // the first row in view under the banner, its ring whole on the photo, clear of the type
  await sheet(page).evaluate((el) => el.scrollTo({ top: 0 }));
  const top = (await sheet(page).locator('[data-wed-top]').boundingBox())!;
  const ring = (await sheet(page).locator('[data-wed-progress]').boundingBox())!;
  const days = (await sheet(page).locator('[data-wed-days]').boundingBox())!;
  expect(ring.height).toBeGreaterThanOrEqual(100);
  expect(ring.y).toBeGreaterThanOrEqual(top.y);
  expect(ring.y + ring.height).toBeLessThanOrEqual(top.y + top.height);
  expect(days.x + days.width).toBeLessThanOrEqual(ring.x);
  const first = (await sheet(page).locator('[data-wed-task]').first().boundingBox())!;
  expect(first.y + first.height).toBeLessThan(tabs.y);
  await shot(page, 'e2e-659');
});

test('メモ: the note as a letter, links safe; 編集 with the format tools, 保存', async ({ page }) => {
  await board(page);
  await root(page).locator('[data-wed-tab="notes"]').click();
  const doc = sheet(page).locator('[data-wed-letter] [data-wed-doc]');
  await expect(doc.locator('h4').first()).toHaveText('メモ');
  await expect(doc.locator('strong').first()).toHaveText('予算');
  await expect(doc.locator('script, img')).toHaveCount(0);
  for (const a of await doc.locator('a').all()) {
    await expect(a).toHaveAttribute('href', /^https:\/\//);
    await expect(a).toHaveAttribute('rel', 'noopener noreferrer');
  }
  await shot(page, 'e2e-note');
  await sheet(page).locator('[data-wed-note-edit]').click();
  await expect(bar(page)).toContainText('メモを編集');
  await expect(root(page).locator('.tabbar')).toHaveCount(0); // (the tools take its place)
  const field = sheet(page).locator('[data-wed-note-field]');
  await field.fill('ケーキ');
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 3));
  await sheet(page).locator('[data-wed-fmt="b"]').click();
  await expect(field).toHaveValue('**ケーキ**');
  await sheet(page).locator('[data-wed-fmt="ul"]').click();
  await expect(field).toHaveValue('- **ケーキ**');
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await sheet(page).locator('[data-wed-fmt="link"]').click();
  await expect(field).toHaveValue('- **ケーキ**[リンク](https://)');
  await field.fill('- **ケーキ**');
  await sheet(page).locator('[data-wed-note-save]').click();
  await expect(doc.locator('li strong')).toHaveText('ケーキ');
  await expect(root(page).locator('.tabbar')).toBeVisible();
  await expect(sheet(page)).toContainText(/\d+月\d+日（.）に.+が更新/);
  await expect(banner(page)).toContainText('保存しました');
});

test('メモ being written: キャンセル and 保存 with the tools, a changed draft’s ✕ and キャンセル ask, 保存 in reach over a keyboard', async ({ page }) => {
  await board(page);
  await root(page).locator('[data-wed-tab="notes"]').click();
  await sheet(page).locator('[data-wed-note-edit]').click();
  await expect(sheet(page).locator('[data-wed-note-cancel]')).toBeVisible();
  await sheet(page).locator('[data-wed-note-field]').fill('まだ とちゅう');
  // ✕ asks: 編集を続ける keeps the draft; 破棄する closes, the next opening on メモ (the tab left), the letter as it was
  await bar(page).locator('.close').click();
  await page.locator('[data-discard-keep]').click();
  await expect(sheet(page).locator('[data-wed-note-field]')).toHaveValue('まだ とちゅう');
  await bar(page).locator('.close').click();
  await page.locator('[data-discard-yes]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await fromMenu(page, 'wedding');
  await expect(root(page).locator('[data-wed-tab="notes"]')).toHaveAttribute('aria-current', 'page');
  await expect(sheet(page).locator('[data-wed-note-field]')).toHaveCount(0);
  await sheet(page).locator('[data-wed-note-edit]').click();
  await sheet(page).locator('[data-wed-note-field]').fill('まだ とちゅう');
  // a keyboard's worth less screen: 保存 still on it
  await page.setViewportSize({ width: 393, height: 420 });
  await sheet(page).locator('[data-wed-note-field]').focus();
  await expect(sheet(page).locator('[data-wed-note-save]')).toBeInViewport({ ratio: 1 });
  await shot(page, 'e2e-note-keyboard');
  await sheet(page).locator('[data-wed-note-save]').click();
  await expect(sheet(page).locator('[data-wed-letter]')).toContainText('まだ とちゅう');
  // キャンセル: unchanged, at once; written in, asked first (破棄する: the note as it was)
  await sheet(page).locator('[data-wed-note-edit]').click();
  await sheet(page).locator('[data-wed-note-cancel]').click();
  await expect(page.locator('[data-discard-ask]')).toHaveCount(0);
  await sheet(page).locator('[data-wed-note-edit]').click();
  await sheet(page).locator('[data-wed-note-field]').fill('やめる ぶん');
  await expect(banner(page)).toHaveCount(0); // (保存しました gone: over the short screen's ask it covered 破棄する)
  await sheet(page).locator('[data-wed-note-cancel]').click();
  await page.locator('[data-discard-yes]').click();
  await expect(sheet(page).locator('[data-wed-letter]')).toContainText('まだ とちゅう');
});

test('two phones\' saves crossed: both versions under their writers, これにする keeps one and settles it', async ({ page, context }) => {
  await board(page, 'A');
  await root(page).locator('[data-wed-tab="notes"]').click();
  await sheet(page).locator('[data-wed-note-edit]').click();
  await sheet(page).locator('[data-wed-note-field]').fill('# かいじょう\n- **もりの チャペル** に へんこう？');
  // meanwhile B's phone saves its own (the demo's taps are both players', shared by their tabs)
  const b = await context.newPage();
  await board(b, 'B');
  await root(b).locator('[data-wed-tab="notes"]').click();
  await sheet(b).locator('[data-wed-note-edit]').click();
  await sheet(b).locator('[data-wed-note-field]').fill('- はなぞの テラス');
  await sheet(b).locator('[data-wed-note-save]').click();
  await expect(sheet(b).locator('[data-wed-letter]')).toContainText('はなぞの テラス');
  await b.close();
  // A saves over the version it began from: kept, the held one beside it
  await sheet(page).locator('[data-wed-note-save]').click();
  await expect(sheet(page).locator('[data-wed-conflict]')).toBeVisible();
  await expect(sheet(page).locator('[data-wed-version]')).toHaveCount(2);
  await expect(sheet(page).locator('[data-wed-version="current"]')).toHaveAttribute('data-wed-who', 'A');
  await expect(sheet(page).locator('[data-wed-version="other"]')).toHaveAttribute('data-wed-who', 'B');
  await expect(sheet(page).locator('[data-wed-version="current"] [data-wed-mine]')).toBeVisible();
  await expect(sheet(page).locator('[data-wed-version="other"] [data-wed-mine]')).toHaveCount(0);
  await expect(sheet(page).locator('[data-wed-note-edit]')).toHaveCount(0); // (choose first)
  await expect(banner(page)).toHaveCount(0); // (no 保存しました: it crossed)
  await shot(page, 'e2e-conflict');
  // これにする, then とりけす: both again
  await sheet(page).locator('[data-wed-pick="other"]').click();
  await expect(sheet(page).locator('[data-wed-letter]')).toContainText('はなぞの テラス');
  await banner(page).locator('.act').click();
  await expect(sheet(page).locator('[data-wed-version]')).toHaveCount(2);
  // ふたつを合わせる: the editor with both
  await sheet(page).locator('[data-wed-merge]').click();
  const field = sheet(page).locator('[data-wed-note-field]');
  await expect(field).toHaveValue(/はなぞの テラス[\s\S]*もりの チャペル/);
  await sheet(page).locator('[data-wed-note-save]').click();
  await expect(sheet(page).locator('[data-wed-conflict]')).toHaveCount(0);
  await expect(sheet(page).locator('[data-wed-letter]')).toContainText('はなぞの テラス');
  await expect(sheet(page).locator('[data-wed-letter]')).toContainText('もりの チャペル');
});

test('a note saved unchanged after the other phone\'s save sends nothing (no conflict)', async ({ page, context }) => {
  await board(page, 'A');
  await root(page).locator('[data-wed-tab="notes"]').click();
  await sheet(page).locator('[data-wed-note-edit]').click();
  const b = await context.newPage();
  await board(b, 'B');
  await root(b).locator('[data-wed-tab="notes"]').click();
  await sheet(b).locator('[data-wed-note-edit]').click();
  await sheet(b).locator('[data-wed-note-field]').fill('- はなぞの テラス');
  await sheet(b).locator('[data-wed-note-save]').click();
  await b.close();
  await sheet(page).locator('[data-wed-note-save]').click();
  await expect(sheet(page).locator('[data-wed-letter]')).toContainText('はなぞの テラス');
  await expect(sheet(page).locator('[data-wed-conflict]')).toHaveCount(0);
});

test('⚙ 設定 (a level): the names, a category added and removed, a deleted task restored, 完全に削除 after its ask', async ({ page }) => {
  await board(page);
  await gear(page).click();
  await expect(sheet(page)).toHaveAttribute('data-level', 'settings');
  await expect(bar(page).locator('h2')).toHaveText('設定');
  await expect(bar(page).locator('.back')).toHaveAccessibleName('結婚式に戻る');
  await expect(root(page).locator('[data-wed-add], [data-wed-settings], .tabbar')).toHaveCount(0);
  await sheet(page).locator('[data-wed-set="venue"]').fill('も'.repeat(150));
  await sheet(page).locator('[data-wed-set="venue"]').blur();
  await expect(sheet(page).locator('[data-wed-set="venue"]')).toHaveValue('も'.repeat(150));
  // the categories in Japanese (health plan C8); no time zone row
  // (one wedding, in Japan)
  await expect(sheet(page).locator('[data-wed-cat]')).toHaveText(['予算', '会場', '招待客', '業者', '衣装', '料理', 'ペーパーアイテム', '写真', '音楽', '美容', 'ギフト', '手続き', '新婚旅行', 'その他']);
  await expect(sheet(page).locator('[data-wed-set="tz"]')).toHaveCount(0);
  await sheet(page).locator('[data-wed-cat-field]').fill('ドリンク');
  await sheet(page).locator('[data-wed-cat-add]').click();
  await expect(sheet(page).locator('[data-wed-cat="ドリンク"]')).toBeVisible();
  // a category removed: とりけす brings it back
  await sheet(page).locator('[data-wed-cat-remove="写真"]').click();
  await expect(sheet(page).locator('[data-wed-cat="写真"]')).toHaveCount(0);
  await expect(banner(page)).toContainText('1件');
  await banner(page).locator('.act').click();
  await expect(sheet(page).locator('[data-wed-cat="写真"]')).toBeVisible();
  await sheet(page).locator('[data-wed-cat-remove="美容"]').click();
  await bannerIn(page, '美容');
  await expect(sheet(page).locator('[data-wed-cat="美容"]')).toHaveCount(0);
  await expect(sheet(page).locator('[data-wed-deleted]')).toHaveCount(1);
  await shot(page, 'e2e-settings');
  await sheet(page).locator('[data-wed-restore="wdemo07"]').click();
  await expect(sheet(page).locator('[data-wed-deleted]')).toHaveCount(0);
  // ‹ right after typing (no blur first): the name saved, the board still open, on the plan
  await sheet(page).locator('[data-wed-set="p1"]').fill('たろうさん');
  await bar(page).locator('.back').click();
  await bannerIn(page, '保存しました');
  await expect(sheet(page)).toHaveAttribute('data-tab', 'plan');
  await expect(sheet(page)).not.toHaveAttribute('data-level', 'settings');
  await expect(gear(page)).toBeFocused();
  await expect(sheet(page).locator('[data-wed-names]')).toHaveText('たろうさん & はなこ');
  await expect(card(page, 'wdemo07')).toBeVisible();
  // delete it again, then for good
  await open(page, 'wdemo07');
  await card(page, 'wdemo07').locator('[data-wed-edit]').click();
  await form(page).locator('[data-wed-remove]').click();
  await gear(page).click();
  await sheet(page).locator('[data-wed-purge]').click();
  const ask = page.locator('dialog[open]:has(> .inner > .acts)');
  await expect(ask).toContainText('1件');
  await shot(page, 'e2e-purge');
  await ask.locator('[data-action="purge"]').click();
  await expect(ask).toHaveCount(0);
  await expect(sheet(page).locator('[data-wed-deleted]')).toHaveCount(0);
});

test('the guest’s board is a member’s (2026-11-24): it ticks, with its name, and has every tab and tool', async ({ page }) => {
  await board(page, 'G');
  await expect(sheet(page)).not.toHaveAttribute('data-readonly', 'true');
  await expect(sheet(page).locator('[data-wed-days]')).toHaveAttribute('data-wed-days', '336');
  await expect(root(page).locator('[data-wed-tab]')).toHaveText(['プラン', 'メモ']);
  await expect(root(page).locator('[data-wed-add]')).toBeVisible();
  await expect(gear(page)).toBeVisible();
  await sheet(page).locator('[data-wed-filter="soon"]').click();
  await sheet(page).locator('[data-wed-tick="wdemo03"]').click();
  await expect(card(page, 'wdemo03')).toHaveAttribute('data-done', 'true');
  await open(page, 'wdemo03');
  await expect(card(page, 'wdemo03').locator('[data-wed-by="G"]')).toHaveText(/.が完了$/);
  await root(page).locator('[data-wed-tab="notes"]').click();
  await expect(sheet(page).locator('[data-wed-note-edit]')).toBeVisible();
});

test('the island paused under the board; offline before the first opening: the banner, もう一度 opens it once back', async ({ page, context }) => {
  await page.goto(`?demo&${DAY}`);
  await islandUp(page);
  await context.setOffline(true);
  await unfoldMenu(page);
  await page.locator('[data-hud-wedding]').click();
  await expect(page.getByText('オフラインです')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await context.setOffline(false);
  // (offline, the chunk wasn't asked for: lazySheet's unreachable; WebKit would keep its failed preloads, and the
  // retry reloaded the page) back online, もう一度 opens it in place, no reload
  let reloads = 0;
  page.on('load', () => reloads++);
  await page.getByRole('button', { name: 'もう一度' }).click();
  await expect(sheet(page).locator('[data-wed-top]')).toBeVisible();
  expect(reloads).toBe(0);
  await expect(page.locator('[data-covered][data-sheet]')).toHaveCount(1);
});
