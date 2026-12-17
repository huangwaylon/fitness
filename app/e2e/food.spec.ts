// ごはん (docs/design.md "Gohan"): the meal log, けんこう's sheet's second tab (the HUD's dumbbell). Open it, search ごはん, add
// 茶碗1杯 to 朝ごはん and see the day's total go up; another person's day is read-only (no ＋, no entry to tap), and the
// guest sees the members' meals and logs its own. On `?demo` (its meal rows: model/food.ts over store/demo/rows.ts).
import { readFileSync } from 'node:fs';
import { expect, press, test, type Locator, type Page } from './fixtures.ts';
import { dlg, foodSheet as sheet, openFood, openFoodSheet } from './hud.ts';
import { animsDone, popped } from './nav.ts';
import { lowContrast } from './contrast.ts';

const DATE = '2026-11-04T12:30';
/** The open sheet (its banner, its box). */
/** ごはん's tab in it: the title bar and ごはん's scroller (健康's, hidden beside it, left out). */
const total = (page: Page) => sheet(page).locator('[data-food-total]');
const kcalOf = async (page: Page) => Number((await total(page).textContent())!.replace(/[^\d]/g, ''));


/** A row opened in place has come to rest: its 150 ms height and fade played, and the sheet's scroll (smooth, when it
 *  brings the row under the field) still, so a tap inside it lands where it was aimed. */
const settled = (page: Page) => dlg(page).evaluate(async (d) => {
  await Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
  const sc = d.querySelector('[data-food-sheet]');
  const frame = () => new Promise((ok) => requestAnimationFrame(ok));
  for (let last = -1; sc && sc.scrollTop !== last; await frame(), await frame()) last = sc.scrollTop;
});

/** A meal search's row → its amount level: the row opened in place, then its くわしく ›. (Settled first: a row open
 *  from the query before still closing (150 ms) moved the rows under the tap, lost in WebKit under load.) */
async function amountOf(page: Page, row: Locator) {
  await row.waitFor();
  await settled(page);
  await row.click({ timeout: 15_000 });
  await settled(page);
  await sheet(page).locator('[data-food-open-more]').click();
}

/** What sticks out past the open sheet's right edge (its first three, by class): nothing, on every level (once a
 *  level's slide-in has played). What a box inside the edge clips (a ChipRow scrolling sideways: the shop chips) doesn't. */
const overflowOf = async (page: Page) => {
  await popped(page); // (a level sliding out sticks out, translated)
  return dlg(page).evaluate(async (d) => {
    // (till none plays, a frame on: a level's slide-in starts at its stand-in's finish event, and that stand-in (Svelte's
    // 0 ms one, holding the level 32 px right) reads finished at once, so a check before that frame saw none and measured
    // the level shifted: a frame first, each time)
    for (let i = 0; i < 5; i++) {
      await new Promise(requestAnimationFrame);
      const on = d.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished');
      if (!on.length) break;
      await Promise.all(on.map((a) => a.finished.catch(() => {}))); // (one cancelled: done too)
    }
    const right = d.getBoundingClientRect().right;
    const out = (e: Element) => e.getBoundingClientRect().right > right + 0.5;
    const clipped = (e: Element) => {
      for (let p = e.parentElement; p && p !== d; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return !out(p);
      return false;
    };
    return [...d.querySelectorAll('*')].filter((e) => out(e) && !clipped(e)).map((e) => e.className).slice(0, 3);
  });
};
/** A form level's foot (FoodFoot): the kit's slim one-line bar, its one verb (`verb`) a normal-size button at its
 *  trailing edge, never the old full-width one. */
async function expectSlimFoot(page: Page, verb = '[data-done]') {
  await popped(page);
  const foot = sheet(page).locator('[data-food-foot]');
  await expect(foot).toHaveCount(1);
  await animsDone(page.locator('dialog[open]').last());
  const f = (await foot.boundingBox())!, v = (await foot.locator(verb).boundingBox())!;
  expect(f.height).toBeLessThanOrEqual(52);
  expect(f.x + f.width - (v.x + v.width)).toBeLessThanOrEqual(24); // at the trailing edge (the content's)
  expect(v.width).toBeLessThan(f.width * 0.6);
  // each of its buttons drawn 36 but its hit 44 tall (its ::after): a tap 3px over or under its box still lands on it
  const reach = await foot.evaluate((el) => [...el.querySelectorAll('.btn')].map((b) => {
    const r = b.getBoundingClientRect(), x = (r.left + r.right) / 2;
    return [r.top - 3, r.bottom + 3].every((y) => b.contains(document.elementFromPoint(x, y)));
  }));
  expect(reach.length).toBeGreaterThan(0);
  expect(reach).not.toContain(false);
}

test('ごはん is けんこう’s second tab (no bowl in the HUD); search ごはん, add 茶碗1杯 to 朝ごはん, the day’s total goes up', async ({ page }) => {
  await page.goto(`?demo&date=${DATE}&critter=none&visitor=none`);
  await expect(page.locator('.hud-health')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.hud-food')).toHaveCount(0);

  await openFoodSheet(page);
  await expect(dlg(page).locator('[data-kenkou-tab]')).toHaveText(['健康', 'ごはん']);
  await expect(sheet(page).locator('.navbar h2')).toHaveText('ごはん');
  await expect(sheet(page).locator('select[data-pick=who]')).toHaveValue('A');
  await expect(sheet(page).locator('[data-meal] h3')).toHaveText(['朝ごはん', '昼ごはん', '夜ごはん', 'おやつ']);
  const before = await kcalOf(page);
  const breakfast = sheet(page).locator('section[data-meal=b] [data-entry]');
  const n = await breakfast.count();

  await sheet(page).locator('[data-add=b]').click();
  await expect(sheet(page).locator('.navbar h2')).toHaveText('朝ごはん');
  await sheet(page).locator('[data-food-q]').fill('ごはん');
  const rice = sheet(page).locator('[data-food-results] button', { hasText: 'ごはん（精白米）' }).first();
  await expect(rice).toBeVisible({ timeout: 15_000 }); // the catalog's first fetch
  await rice.click();
  await settled(page);
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('茶碗1杯'); // its default portion, opened in place under its row
  await expect(sheet(page).locator('[data-food-open-add]')).toContainText('234 kcal'); // 追加 says what it adds
  // the chosen portion's grams and 追加's kcal read at 4.5:1 (faded by opacity they were 3.8 and 3.9)
  expect(await lowContrast(page, { min: 4.5, root: 'dialog[open] [data-food-open]' })).toEqual([]);
  await sheet(page).locator('[data-food-open-add]').click();
  // back in the meal's search for the next food, this one listed at its top; 完了 → the day
  await expect(sheet(page).locator('.navbar h2')).toHaveText('朝ごはん');
  await expect(sheet(page).locator('[data-food-added] [data-added]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-food-q]')).toBeFocused();
  await sheet(page).locator('[data-food-finish]').click();

  await expect(sheet(page).locator('.navbar h2')).toHaveText('ごはん');
  await expect.poll(() => kcalOf(page)).toBe(before + 234);
  await expect(breakfast).toHaveCount(n + 1);
  await expect(breakfast.last()).toContainText('茶碗1杯（150g）');
  // it is mine: a tap opens its amount, with 保存 and 削除; 削除 takes it off again
  await breakfast.last().click();
  await expect(sheet(page).locator('[data-done]')).toHaveText('保存');
  await sheet(page).locator('[data-remove]').click();
  await expect.poll(() => kcalOf(page)).toBe(before);
});

test('a value the label doesn’t say: 「–」 in the amount, never 0.0; the day’s total of it 「≥」 (一部不明)', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=b]').click();
  await sheet(page).locator('[data-food-q]').fill('ほしいもスティック');
  // 業務スーパー's (its salt not on the label), never ライフ's スマイルライフほしいもスティック (0.1 g, the chain menus): the
  // two lazy datasets land in either order and the rows move as each comes, so the first match was either
  const row = sheet(page).locator('[data-food-results] [data-item="off:4942355268284"]');
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(sheet(page).locator('[data-food-pending]')).toHaveCount(0, { timeout: 15_000 });
  await settled(page);
  await row.click();
  await settled(page);
  await expect(sheet(page).locator('[data-food-open-live] [data-salt]')).toHaveText('–');
  await sheet(page).locator('[data-food-open-add]').click();
  await sheet(page).locator('[data-food-finish]').click();
  await expect(sheet(page).locator('[data-food-summary] [data-line=s] [data-partial]')).toHaveText('≥');
  await expect(sheet(page).locator('[data-food-summary] [data-line=p] [data-partial]')).toHaveCount(0);
  // the tile says so in words (no hover on a phone), its ceiling bar hatched: the known part only
  await sheet(page).locator('[data-food-more] summary').click();
  const salt = sheet(page).locator('[data-food-summary] [data-nutrient=s]');
  await expect(salt.locator('[data-partial]')).toHaveText('一部不明');
  // on the 目標 line, wrapping only at its spaces, never 「目 / 標」 (keep-all; how many lines is the
  // font's: two on an iPhone, three in CI's Linux Chromium)
  await expect(salt.locator('small')).toHaveText(/^一部不明 · 目標\s7\.5\sg\s以下$/);
  expect(await salt.locator('small').evaluate((e) => [getComputedStyle(e).wordBreak, e.querySelectorAll('wbr').length])).toEqual(['keep-all', 0]); // (it wraps at the spaces round 「 · 」)
  await expect(salt.locator('.bar')).toHaveClass(/partial/);
  await expect(sheet(page).locator('[data-food-summary] [data-nutrient=p] [data-partial]')).toHaveCount(0);
});

// On opening, an iPhone 15's whole screen (393 × 852) shows every meal's ＋: the summary is three short rows (the kcal and
// the goal, the bar and あと N, one line of P · F · C · 塩分), the tiles and the PFC behind くわしく (kept for the session).
test('the summary folds its details: every meal’s ＋ on screen at 393 × 852; くわしく opens the tiles and the PFC', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await openFood(page, { date: '2026-11-04T08:00' }); // the morning: breakfast in (the review's measure)
  for (const k of ['b', 'l', 'd', 's']) await expect(sheet(page).locator(`[data-add=${k}]`)).toBeInViewport({ ratio: 1 });
  const more = sheet(page).locator('[data-food-more]');
  await expect(more.locator('[data-line]')).toHaveText([/^P.* [\d.]+ g$/, /^F/, /^C/, /^塩分/]);
  await expect(more.locator('[data-nutrient=p]')).toBeHidden();
  await more.locator('summary').click();
  await expect(more.locator('[data-nutrient=p]')).toBeVisible();
  await expect(more.locator('[data-pfc=day]')).toBeVisible();
  await sheet(page).locator('[data-add=b]').click(); // a level and back: still open
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await expect(more.locator('[data-nutrient=p]')).toBeVisible();
});

// A keystroke draws 24 rows (its frame's cost is the rows', not the search's), the rest once the list's end nears.
test('search: 24 rows drawn first, the rest as the list’s end comes near', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=d]').click();
  await sheet(page).locator('[data-food-q]').fill('さ');
  const rows = sheet(page).locator('[data-food-results] > li');
  await expect(rows).toHaveCount(24, { timeout: 15_000 });
  await rows.last().scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count()).toBeGreaterThan(24);
});

// A query only a lazy dataset holds (a Kalori product, 「DFE 肉骨茶（バクテー）の素 18g」, its reading mid-name): never
// 見つかりませんでした while the chain menus are still coming (held here: 読み込み中), then the product itself in the
// results, not under 近いもの (the iOS walk-through 11-24: 見つかりませんでした over it).
test('search: a product only the chain menus hold, its reading mid-name: 読み込み中 till they land, then found, never 見つかりませんでした', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  await page.route(/\/food\/kalori\.json(\?|$)/, async (r) => { await held; await r.continue(); });
  await openFood(page);
  const s = sheet(page);
  await s.locator('[data-add=l]').click();
  await s.locator('[data-food-q]').fill('肉骨茶の素');
  await expect(s.locator('[data-food-pending]')).toBeVisible({ timeout: 15_000 });
  await expect(s.locator('[data-food-none]')).toHaveCount(0);
  release();
  await expect(s.locator('[data-food-results]').getByRole('button', { name: /肉骨茶（バクテー）の素/ })).toBeVisible({ timeout: 20_000 });
  await expect(s.locator('[data-food-none]')).toHaveCount(0);
  await expect(s.locator('[data-food-pending]')).toHaveCount(0, { timeout: 15_000 });
});

// What people type, not the catalog's name: nothing holds it whole, so 近いもの offers the foods holding most of it
// (food/search.ts nearby), under 見つかりませんでした and 自分で作る; a name breaks only at its brackets (ui/Phrases).
test('search: a long query nothing holds whole offers 近いもの; names break at their brackets', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=l]').click();
  await sheet(page).locator('[data-food-q]').fill('とんこつ醤油ラーメン味玉チャーシュー増し');
  await expect(sheet(page).locator('[data-food-none]')).toContainText('見つかりませんでした', { timeout: 15_000 });
  const near = sheet(page).locator('[data-food-near] > li');
  // the name holding the most of it first (a chain's 味玉チャーシュー醤油ラーメン with the chain menus in); the generic ones
  // stay in sight (search.ts CHAIN_NEAR_SHARE)
  await expect(near.first()).toContainText('醤油ラーメン');
  await expect(sheet(page).locator('[data-food-near]')).toContainText('豚骨醤油ラーメン');
  await expect(sheet(page).locator('[data-food-near]')).toContainText('ラーメン（醤油）');
  await expect(sheet(page).locator('[data-food-near]').locator('xpath=preceding-sibling::h3[1]')).toHaveText('近いもの');
  // a name wrapped by its parts: a <wbr> before 「（」 (kept with what follows) and after 「・」, none inside 「しょうゆ」
  await sheet(page).locator('[data-food-q]').fill('カップラーメン');
  const cup = sheet(page).locator('[data-food-results] li:has([data-item="eatout:cup_noodle"]) .nm');
  await expect(cup).toBeVisible();
  expect(await cup.locator('.phr').evaluate((e) => e.innerHTML.replace(/<(?!wbr)[^>]*>/g, ''))).toBe('カップラーメン<wbr>（しょうゆ・<wbr>レギュラー）');
});

// WebKit's text field is ~20 characters wide by itself: in an auto grid track it pushed the search box and the rows past
// the sheet's right edge on an iPhone 15 (the sheet clips them). Each level is checked: nothing wider than the sheet.
test('the day, the search and the amount all fit the sheet’s width', async ({ page }) => {
  await openFood(page);
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-add=b]').click();
  await sheet(page).locator('[data-food-q]').fill('ごはん');
  const rice = sheet(page).locator('[data-food-results] button', { hasText: 'ごはん（精白米）' }).first();
  await expect(rice).toBeVisible({ timeout: 15_000 });
  expect(await overflowOf(page)).toEqual([]);
  await rice.click();
  await settled(page);
  await expect(sheet(page).locator('[data-food-open-add]')).toBeVisible();
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-food-open-more]').click(); // くわしく ›: the amount level
  await expect(sheet(page).locator('[data-done]')).toBeVisible();
  expect(await overflowOf(page)).toEqual([]);
});

test('another person’s day is read-only; the guest sees the members’ meals and logs its own', async ({ page }) => {
  await openFood(page);
  await expect(sheet(page).locator('[data-add]')).toHaveCount(4); // my day: ＋ per meal and ✎ the goal
  await expect(sheet(page).locator('button[data-goal=kcal-goal]')).toHaveCount(1);
  await sheet(page).locator('select[data-pick=who]').selectOption('B');
  await expect(sheet(page).locator('[data-food-summary]')).toHaveClass(/pB/);
  await expect(sheet(page).locator('[data-goal=kcal-goal]')).toHaveText('目標 1,700 kcal 前後');
  expect(await sheet(page).locator('div.row[data-entry]').count()).toBeGreaterThan(0); // うめ's meals, shown
  await expect(sheet(page).locator('button[data-entry], [data-add], button[data-goal], button[data-repeat], [data-repeat-new]')).toHaveCount(0); // never changed here
  // the day before: still うめ's, still read-only; きょう comes back
  await sheet(page).locator('[data-nav=back]').click();
  await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-11-03');
  await expect(sheet(page).locator('[data-add]')).toHaveCount(0);
  await sheet(page).locator('[data-nav=today]').click();
  await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-11-04');

  // the guest's phone: its own day first (empty, with ＋), both members' a pick away
  await openFood(page, { as: 'G' });
  const who = sheet(page).locator('select[data-pick=who]');
  await expect(who).toHaveValue('G');
  await expect(who.locator('option')).toHaveCount(3);
  await expect(sheet(page).locator('[data-add]')).toHaveCount(4);
  await who.selectOption('A');
  expect(await sheet(page).locator('div.row[data-entry]').count()).toBeGreaterThan(0);
  await expect(sheet(page).locator('[data-add]')).toHaveCount(0);
});

// いつもの (a repeat): the days it fills come from it, marked 🔁 (never copied into the record). From うめ's phone (A's
// breakfast is the demo's repeat already) late on 11/4: 朝ごはん → いつものにする → 毎日, and past midnight 11/5 has
// the same items 🔁. One day's item changed (11/4) changes that day only; やめる (on 11/5) leaves 11/6 empty and 11/5 kept.
test('いつもの: a recurring 朝ごはん fills the next day; one day’s edit stays on that day; stopping empties tomorrow, today kept', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T23:40:00+09:00') });
  await page.clock.resume();
  await openFood(page, { as: 'B', date: null });
  const b = sheet(page).locator('section[data-meal=b]');
  const rows = b.locator('[data-entry]');
  const day = sheet(page).locator('[data-food-date]');
  const names = () => rows.locator('.nm').allTextContents();
  const amounts = () => rows.locator('.amt').allTextContents();
  await expect(day).toHaveAttribute('data-food-date', '2026-11-04');
  const items = await names();
  expect(items.length).toBeGreaterThan(0);
  const before = await amounts();
  const kcal = await kcalOf(page);
  await expect(b.locator('[data-repeat]')).toHaveCount(0);

  await b.locator('[data-repeat-new]').click();
  await expect(sheet(page).locator('.navbar h2')).toHaveText('朝ごはんのいつもの');
  const lv = sheet(page).locator('[data-food-repeat=b]');
  await expect(lv.locator('[data-days=all]')).toHaveAttribute('aria-pressed', 'true'); // 毎日 first
  await expect(lv.locator('[data-day][aria-pressed=true]')).toHaveCount(7);
  await expect(lv.locator('li .nm')).toHaveText(items);
  expect(await overflowOf(page)).toEqual([]);
  // 平日, then 毎日 again: the presets set the seven days
  await lv.locator('[data-days=weekdays]').click();
  await expect(lv.locator('[data-day][aria-pressed=true]')).toHaveCount(5);
  await lv.locator('[data-days=all]').click();
  await expectSlimFoot(page, '[data-rep-start]');
  await lv.locator('[data-rep-start]').click();

  // today looks the same, its items now the repeat's
  await expect(sheet(page).locator('.navbar h2')).toHaveText('ごはん');
  await expect(b.locator('button[data-repeat]')).toHaveText('毎日');
  await expect(b.locator('[data-repeat-new]')).toHaveCount(0);
  await expect(rows).toHaveCount(items.length);
  await expect(b.locator('[data-entry][data-rep]')).toHaveCount(items.length);
  expect(await names()).toEqual(items);
  expect(await kcalOf(page)).toBe(kcal);

  // past midnight: 11/5's breakfast is the same, 🔁
  await page.clock.fastForward('30:00');
  await expect(day).toHaveAttribute('data-food-date', '2026-11-05');
  await expect(b.locator('[data-entry][data-rep]')).toHaveCount(items.length);
  expect(await names()).toEqual(items);
  expect(await amounts()).toEqual(before);

  // 11/4's first item, one portion more: 11/4 changes (its items its own now, nothing doubled), 11/5 doesn't
  await sheet(page).locator('[data-nav=back]').click();
  await expect(day).toHaveAttribute('data-food-date', '2026-11-04');
  await rows.first().click();
  await expect(sheet(page).locator('[data-done]')).toHaveText('保存');
  await sheet(page).locator('[data-step="1"]').click();
  await sheet(page).locator('[data-done]').click();
  await expect(sheet(page).locator('.navbar h2')).toHaveText('ごはん');
  await expect(rows).toHaveCount(items.length);
  await expect(b.locator('[data-entry][data-rep]')).toHaveCount(0);
  expect(await names()).toEqual(items);
  const edited = await amounts();
  expect(edited[0]).not.toBe(before[0]);
  expect(edited.slice(1)).toEqual(before.slice(1));
  await expect(b.locator('button[data-repeat]')).toHaveText('毎日'); // still my repeat, to manage
  await b.locator('button[data-repeat]').click();
  await expect(lv.locator('[data-rep-fromday]')).toHaveText('この日の内容をいつものにする'); // 11/4 differs from it now
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹
  await sheet(page).locator('[data-nav=on]').click();
  await expect(day).toHaveAttribute('data-food-date', '2026-11-05');
  await expect(b.locator('[data-entry][data-rep]')).toHaveCount(items.length);
  expect(await amounts()).toEqual(before);

  // やめる (at once, 取り消す in its banner: it comes back from tomorrow, as it was): 11/5 keeps its breakfast; 11/6 has none
  await b.locator('button[data-repeat]').click();
  await expect(lv.locator('[data-rep-fromday]')).toHaveCount(0); // 11/5 is the repeat's own
  const stopped = async () => {
    await lv.locator('[data-rep-stop]').click();
    await expect(sheet(page).locator('.navbar h2')).toHaveText('ごはん');
    await expect(dlg(page).locator('.banner')).toContainText('朝ごはんのいつものをやめました');
  };
  await stopped();
  await dlg(page).locator('.banner').getByRole('button', { name: '取り消す' }).click();
  await expect(b.locator('button[data-repeat]')).toHaveText('毎日'); // mine again, managed
  await b.locator('button[data-repeat]').click();
  await stopped();
  await expect(b.locator('[data-entry][data-rep]')).toHaveCount(items.length);
  await expect(b.locator('[data-repeat]')).toHaveText('毎日'); // filling today still: shown, not managed
  await expect(b.locator('button[data-repeat], [data-repeat-new]')).toHaveCount(0);
  await page.clock.fastForward('24:00:00');
  await expect(day).toHaveAttribute('data-food-date', '2026-11-06');
  await expect(b.locator('[data-entry]')).toHaveCount(0);
  await expect(b.locator('[data-repeat]')).toHaveCount(0);
  await sheet(page).locator('[data-nav=back]').click();
  await expect(b.locator('[data-entry][data-rep]')).toHaveCount(items.length);
  await sheet(page).locator('[data-nav=back]').click();
  expect(await amounts()).toEqual(edited);
});

test('いつもの: someone else’s repeat is shown, 🔁, never managed; the level fits the sheet’s width', async ({ page }) => {
  await openFood(page, { as: 'B' });
  await sheet(page).locator('select[data-pick=who]').selectOption('A');
  const b = sheet(page).locator('section[data-meal=b]');
  await expect(b.locator('span[data-repeat]')).toContainText('毎日'); // the demo's: A's breakfast, every day
  expect(await b.locator('div.row[data-rep]').count()).toBeGreaterThan(0);
  await expect(sheet(page).locator('button[data-repeat], [data-repeat-new], button[data-entry]')).toHaveCount(0);

  // A's own phone: the chip opens the repeat (its items, the days, the three actions), nothing past the sheet's edge
  await openFood(page);
  await sheet(page).locator('section[data-meal=b] button[data-repeat]').click();
  const lv = sheet(page).locator('[data-food-repeat=b]');
  await expect(lv.locator('[data-rep-save]')).toHaveAttribute('aria-disabled', 'true'); // nothing changed yet
  await expect(lv.locator('[data-rep-stop]')).toBeVisible();
  expect(await overflowOf(page)).toEqual([]);
  await lv.locator('[data-day="5"]').click(); // 土 off
  await expect(lv.locator('[data-rep-save]')).toHaveAttribute('aria-disabled', 'false');
  await lv.locator('[data-rep-save]').click();
  await expect(sheet(page).locator('section[data-meal=b] button[data-repeat]')).toHaveText('月火水木金日'); // the one going on (from tomorrow); today keeps the old one's items
  // today's rows still carry the old one's id, but they are the same foods and amounts: nothing to take from the day
  await sheet(page).locator('section[data-meal=b] button[data-repeat]').click();
  await expect(lv.locator('[data-rep-save]')).toBeVisible();
  await expect(lv.locator('[data-rep-fromday]')).toHaveCount(0);
});

// グラフ (design.md "Gohan"): the kcal eaten over けんこう's periods, its range row (no Move card: けんこう has it). On the
// demo's 11/4: ウェイ's meals from 11/1 (11/4 still going), so 1週 has three finished bars and today's outlined.
test('グラフ: the kcal eaten per day with the average line; the period, ‹ and whose day; it fits the sheet', async ({ page }) => {
  await openFood(page);
  const tabs = sheet(page).locator('[data-tab]');
  await expect(tabs).toHaveText(['記録', 'グラフ']);
  await expect(sheet(page).locator('[data-tab=log]')).toHaveAttribute('aria-pressed', 'true'); // きろく on opening
  await expect(sheet(page).locator('select[data-pick=period]')).toHaveCount(0);
  await sheet(page).locator('[data-tab=chart]').click();
  await expect(sheet(page).locator('[data-tab=chart]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('select[data-pick=period]')).toHaveValue('week');
  await expect(sheet(page).locator('[data-food-summary]')).toHaveCount(0);

  const card = sheet(page).locator('[data-food-chart=k]');
  await expect(card).toHaveAttribute('data-person', 'A');
  await expect(card.locator('path.bar')).toHaveCount(4);
  await expect(card.locator('path.bar.now')).toHaveCount(1); // today: drawn, outlined
  const avg = Number((await card.locator('[data-intake-avg]').textContent())!.replace(/[^\d]/g, ''));
  expect(avg).toBeGreaterThan(0);
  await expect(card.locator('line.avg')).toHaveAttribute('data-avg', String(avg)); // the flat line at the average
  await expect(card.locator('path.goal')).toHaveCount(1); // ウェイ's kcal goal, solid
  // the goal solid, the average dashed (apart at a glance)
  expect(await card.locator('path.goal').evaluate((e) => getComputedStyle(e).strokeDasharray)).toBe('none');
  expect(await card.locator('line.avg').evaluate((e) => getComputedStyle(e).strokeDasharray)).not.toBe('none');
  await expect(card.locator('[data-intake-basis]')).toHaveText('1日平均 · 3日分'); // the finished days with a meal (today out)
  await expect(card.locator('[data-intake-basis] .k-avg')).toHaveCount(1); // its dashed swatch: the line's key
  await expect(card.locator('.key, [data-intake-sum]')).toHaveCount(0); // no key, no total
  await expect(sheet(page).locator('[data-metric]')).toHaveCount(0); // no Move card: けんこう has it
  expect(await overflowOf(page)).toEqual([]);

  // ‹: nothing before the first meal (the Move card's older activity no longer opens the past here)
  await expect(sheet(page).locator('[data-nav=back]')).toHaveAttribute('aria-disabled', 'true');

  // 3か月: a bar per week (each the daily average of its days with a meal), the same average
  await sheet(page).locator('select[data-pick=period]').selectOption('quarter');
  await expect(sheet(page).locator('.rl small')).toHaveText('1週ごとの1日平均');
  await expect(card.locator('path.bar')).toHaveCount(1);
  await expect(card.locator('line.avg')).toHaveAttribute('data-avg', String(avg));
  expect(await overflowOf(page)).toEqual([]);

  // whose day: うめ's, still グラフ and 3か月
  await sheet(page).locator('select[data-pick=who]').selectOption('B');
  await expect(sheet(page).locator('[data-tab=chart]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('select[data-pick=period]')).toHaveValue('quarter');
  await expect(card).toHaveAttribute('data-person', 'B');
  await sheet(page).locator('[data-tab=log]').click();
  await expect(sheet(page).locator('[data-food-summary]')).toHaveClass(/pB/);
});

test('グラフ on the guest’s phone: its own kcal only, a member’s too', async ({ page }) => {
  await openFood(page, { as: 'G' });
  await sheet(page).locator('[data-tab=chart]').click();
  // nothing logged yet: each intake card says so under its goal (the guest's own, set there)
  await expect(sheet(page).locator('[data-food-chart] [data-food-empty]')).toHaveCount(6);
  await expect(sheet(page).locator('[data-food-chart=k] button[data-goal]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-metric]')).toHaveCount(0);
  await sheet(page).locator('select[data-pick=who]').selectOption('A');
  await expect(sheet(page).locator('[data-food-chart=k] path.bar')).toHaveCount(4);
  expect(await overflowOf(page)).toEqual([]);
});

// "Warn, allow" (design.md "Gohan"): a kcal goal under my resting energy (the demo's profile: ウェイ, a man) or the safe
// floor gets a gentle note under the field as it's typed, and still saves; none for a usual goal or another nutrient.
test('a low kcal goal: a gentle note under the field (the resting energy), and it still saves; none for a usual one', async ({ page }) => {
  await openFood(page);
  const kcal = sheet(page).locator('button[data-goal=kcal-goal]');
  await kcal.click();
  const tray = sheet(page).locator('[data-food-summary] form.tray');
  const warn = tray.locator('[data-goal-warn]');
  await expect(warn).toHaveCount(0); // 2,200: a usual goal
  await tray.getByRole('textbox').fill('1300');
  await expect(warn).toHaveText(/^基礎代謝（約1,[5-9]\d\d kcal）より低い目安です。筋肉が減りやすくなります$/);
  await tray.getByRole('textbox').fill('1900');
  await expect(warn).toHaveCount(0);
  await tray.getByRole('textbox').fill('1300');
  await expect(warn).toHaveCount(1);
  await tray.getByRole('button', { name: '決定' }).click(); // allowed
  await expect(kcal).toHaveText('目標 1,300 kcal 前後');
  await expect(tray).toHaveCount(0);
  // the same note on グラフ's kcal card; not on another nutrient's
  await sheet(page).locator('[data-tab=chart]').click();
  const k = sheet(page).locator('[data-food-chart=k]');
  await k.locator('button[data-goal]').click();
  await expect(k.locator('form.tray [data-goal-warn]')).toContainText('基礎代謝');
  await k.locator('form.tray').getByRole('button', { name: 'キャンセル' }).click();
  const p = sheet(page).locator('[data-food-chart=p]');
  await p.locator('button[data-goal]').click();
  await p.locator('form.tray').getByRole('textbox').fill('10');
  await expect(p.locator('form.tray [data-goal-warn]')).toHaveCount(0);
});

// The goals (design.md "Gohan"): kcal at the summary's and the kcal chart's upper right, protein, fat, carbs and salt
// on their charts, each set in place with けんこう's control (GoalEdit), mine only; protein's default 1.6 g × the latest
// weigh-in until set, the others none.
test('the goals: set in place on my cards (kcal, protein, salt), shown on the day\'s summary; anyone else\'s read-only', async ({ page }) => {
  await openFood(page);
  // きろく: the kcal goal's chip; a tap opens its tray in the summary, no level
  const kcal = sheet(page).locator('button[data-goal=kcal-goal]');
  await expect(kcal).toHaveText('目標 2,200 kcal 前後');
  await kcal.click();
  const tray = sheet(page).locator('[data-food-summary] form.tray');
  await expect(tray).toContainText('カロリーの目標（1日）');
  await expect(tray.getByRole('textbox')).toHaveValue('2,200');
  await tray.getByRole('button', { name: '増やす' }).click();
  await tray.getByRole('button', { name: '決定' }).click();
  await expect(kcal).toHaveText('目標 2,250 kcal 前後');
  await expect(dlg(page).getByRole('status')).toContainText('カロリーの目標を変更しました');
  // (closed, or gone by itself: it glides as the tray's foot leaves and ends at UNDO_MS, so a click may find it moving or
  // detached; the hunt's WebKit waited 60 s on a closed banner, 12-10)
  const toastClose = dlg(page).getByRole('status').getByRole('button', { name: '閉じる' });
  await toastClose.click({ timeout: 5_000 }).catch(() => {});
  await expect(toastClose).toHaveCount(0);
  // the nutrient tiles: protein's default goal (1.6 g × ウェイ's weigh-in), salt's from the demo's profile (a man: 7.5 g,
  // model/profile.ts saltDefault), fat and carbs none yet
  await expect(sheet(page).locator('[data-nutrient=p] small')).toHaveText(/^目標 \d+\sg\s以上$/); // (no-break spaces: it wraps only after 目標)
  await expect(sheet(page).locator('[data-nutrient=s] small')).toHaveText(/^目標 7\.5\sg\s以下$/);
  await expect(sheet(page).locator('[data-nutrient=fa] small, [data-nutrient=c] small')).toHaveCount(0);

  // グラフ: a card each, kcal, protein, fat, carbs, salt, fibre (no alcohol: not tracked); each with its goal's chip
  await sheet(page).locator('[data-tab=chart]').click();
  const cards = sheet(page).locator('[data-food-chart]');
  await expect(cards).toHaveCount(6);
  expect(await cards.evaluateAll((cs) => cs.map((c) => c.getAttribute('data-food-chart')))).toEqual(['k', 'p', 'fa', 'c', 's', 'fi']);
  await expect(sheet(page).locator('[data-food-chart] h3')).toHaveText(['食べたカロリー', 'たんぱく質', '脂質', '炭水化物', '塩分', '食物繊維']);
  // protein's and carbs' icons: ごはん's own pictures (a fried egg, a bowl of rice), loaded at 3× the 24 px icon
  for (const k of ['p', 'c']) expect(await sheet(page).locator(`[data-food-chart=${k}] img[data-nutrient-pic=${k}]`).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(72);
  // each its direction: kcal near a value, protein at least, fat at most, carbs near a value, salt at most, fibre at
  // least
  expect(await cards.evaluateAll((cs) => cs.map((c) => c.getAttribute('data-goal-dir')))).toEqual(['target', 'atLeast', 'atMost', 'target', 'atMost', 'atLeast']);
  await expect(sheet(page).locator('[data-food-chart=k] [data-goal-line]')).toHaveCount(0); // (the chip says it)
  await expect(sheet(page).locator('[data-food-chart=k] button[data-goal]')).toHaveText('目標 2,250 kcal 前後');
  const protein = sheet(page).locator('[data-food-chart=p]');
  await expect(protein.locator('[data-intake-avg]')).toHaveText(/^\d+\.\d g$/);
  await expect(protein.locator('path.bar')).toHaveCount(4);
  await expect(protein.locator('path.goal')).toHaveCount(1); // the default, solid
  const salt = sheet(page).locator('[data-food-chart=s]');
  await expect(salt.locator('button[data-goal]')).toHaveText('目標 7.5 g 以下'); // the profile's default
  await expect(salt.locator('path.goal')).toHaveCount(1);
  // salt: 0.5 g steps from 7.5; 7.3 refused
  await salt.locator('button[data-goal]').click();
  const sTray = salt.locator('form.tray');
  await expect(sTray).toContainText('塩分の目標（1日）');
  await sTray.getByRole('textbox').fill('7.3');
  await sTray.getByRole('button', { name: '決定' }).click();
  await expect(sTray.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  await expect(sTray.locator('.hint')).toHaveText('1〜20 g・0.5 gごと');
  await sTray.getByRole('textbox').fill('');
  await sTray.getByRole('button', { name: '減らす' }).click();
  await expect(sTray.getByRole('textbox')).toHaveValue('7.0');
  await sTray.getByRole('button', { name: '決定' }).click();
  await expect(salt.locator('button[data-goal]')).toHaveText('目標 7.0 g 以下');
  await expect(salt.locator('path.goal')).toHaveCount(1);
  // protein: set over the default, then cleared back to it
  await protein.locator('button[data-goal]').click();
  await protein.locator('form.tray').getByRole('textbox').fill('130');
  await protein.locator('form.tray').getByRole('button', { name: '決定' }).click();
  await expect(protein.locator('button[data-goal]')).toHaveText('目標 130 g 以上');
  await protein.locator('button[data-goal]').click();
  await protein.locator('form.tray').getByRole('button', { name: '目標を外す' }).click();
  await expect(protein.locator('button[data-goal]')).not.toHaveText('目標 130 g 以上');
  expect(await overflowOf(page)).toEqual([]);

  // きろく shows them: salt's goal on its tile
  await sheet(page).locator('[data-tab=log]').click();
  await expect(sheet(page).locator('[data-nutrient=s] small')).toHaveText('目標 7.0 g 以下');
  // うめ's: shown, never set here
  await sheet(page).locator('select[data-pick=who]').selectOption('B');
  await expect(sheet(page).locator('span[data-goal=kcal-goal]')).toHaveText('目標 1,700 kcal 前後');
  await sheet(page).locator('[data-tab=chart]').click();
  await expect(sheet(page).locator('[data-food-chart] span[data-goal]')).toHaveCount(6);
  await expect(sheet(page).locator('[data-food-chart] button[data-goal]')).toHaveCount(0);
});

// マイレシピ: from a meal's search, レシピを作る (under the field, beside 食品を作る): a recipe of mine from two
// ingredients (ごはん 茶碗1杯 150 g = 234 kcal and 100 g typed = 156 kcal), 2人前; 保存 comes back to the search, which
// lists it at 195 kcal a serving; picked, its amount logs one serving (1人前) to the meal and きろく's total rises by it.
// Its amount opens it again (mine: the editor; 削除 asked twice). Everything fits the sheet's width.
test('マイレシピ: made from a meal’s search (2 ingredients, 2人前), listed there, logged as a serving; its amount opens the editor', async ({ page }) => {
  await openFood(page);
  const before = await kcalOf(page);
  const h2 = sheet(page).locator('.navbar h2');
  await expect(sheet(page).locator('[data-tab]')).toHaveText(['記録', 'グラフ']);
  await sheet(page).locator('[data-add=l]').click();
  // the つくる chips side by side, right under the field, inside the sheet (once the level has slid in)
  expect(await overflowOf(page)).toEqual([]);
  const [box, rb, cb] = await Promise.all([sheet(page).locator('form[role=search]'), sheet(page).locator('[data-recipe-new]'),
    sheet(page).locator('[data-custom-new]')].map(async (l) => (await l.boundingBox())!));
  await expect(sheet(page).locator('[data-recipe-new]')).toHaveAccessibleName('レシピを作る');
  await expect(sheet(page).locator('[data-custom-new]')).toHaveAccessibleName('食品を作る');
  // one short row of chips at 最近's right end: 最近 high enough for four rows over the iPhone's keyboard (~470 px left);
  // クイック only where nothing is found (its カロリーだけ記録)
  const row4 = await sheet(page).locator('[data-food-recent] li').nth(3).boundingBox();
  await expect(sheet(page).locator('[data-quick-new]')).toHaveCount(0);
  expect(row4!.y + row4!.height).toBeLessThanOrEqual(470);
  expect(rb.y).toBeGreaterThan(box.y + box.height - 1);
  expect(rb.y).toBeLessThan(box.y + box.height + 24);
  expect(Math.abs(rb.y - cb.y)).toBeLessThan(1);
  expect(cb.x).toBeGreaterThan(rb.x + rb.width);

  await sheet(page).locator('[data-recipe-new]').click();
  await expect(h2).toHaveText('新しいレシピ');
  const lv = sheet(page).locator('[data-recipe-level=edit]');
  await expect(lv.locator('[data-recipe-save]')).toHaveAttribute('aria-disabled', 'true'); // no name, no ingredient yet
  await expect(lv.locator('[data-recipe-why]')).toHaveText('名前と材料を入れてください'); // and says why
  await expect(lv.locator('[data-recipe-remove]')).toHaveCount(0);
  await lv.locator('[data-recipe-n]').fill('テストごはん');
  await expect(lv.locator('[data-recipe-sv]')).toHaveText('2人前');
  // 材料を追加: a trip, as a meal's: a row's ＋ puts it in as it comes, the amount's 追加 comes back here; 完了 the recipe
  await sheet(page).locator('[data-recipe-add]').click();
  await expect(h2).toHaveText('材料を追加');
  await expect(sheet(page).locator('[data-food-q]')).toBeFocused();
  await expect(sheet(page).locator('[data-food-recipes], [data-recipe-new]')).toHaveCount(0); // no recipe in a recipe
  const q = sheet(page).locator('[data-food-q]');
  const trip = sheet(page).locator('[data-food-added]');
  await q.fill('ごはん');
  const riceRow = sheet(page).locator('[data-food-results] li:has([data-item="mext:01088"])');
  await riceRow.locator('[data-quick]').click({ timeout: 15_000 });
  await expect(h2).toHaveText('材料を追加'); // still here
  await expect(trip.locator('h3')).toHaveText('追加した材料（1）');
  await expect(trip.locator('[data-added]')).toContainText('茶碗1杯（150g）');
  await q.fill('ごはん');
  await riceRow.locator('button.it').click();
  await expect(sheet(page).locator('[data-pick-meal]')).toHaveCount(0); // an ingredient: no meal
  await sheet(page).locator('[data-grams]').fill('100');
  await expect(sheet(page).locator('[data-done]')).toHaveText('追加 156 kcal'); // grams typed: 追加 says the kcal
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-done]').click();
  await expect(h2).toHaveText('材料を追加');
  await expect(trip.locator('[data-added]')).toHaveCount(2);
  await expect(q).toBeFocused();
  await trip.locator('[data-food-finish]').click();
  await expect(h2).toHaveText('新しいレシピ');
  await expect(lv.locator('[data-recipe-item]')).toHaveCount(2);
  await expect(lv.locator('[data-recipe-item]').first()).toContainText('茶碗1杯（150g）');
  await expect(lv.locator('[data-recipe-n]')).toHaveValue('テストごはん'); // the draft kept across the levels
  await expect(lv.locator('[data-recipe-live-per]')).toHaveText('195 kcal');
  await expect(lv.locator('[data-recipe-live-total]')).toHaveText('全部で 390 kcal（250g） · 2人前なので 1人前は 195 kcal');
  // 3人前 and back: the serving follows
  await lv.locator('[data-sv-step="1"]').click();
  await expect(lv.locator('[data-recipe-live-per]')).toHaveText('130 kcal');
  await lv.locator('[data-sv-step="-1"]').click();
  expect(await overflowOf(page)).toEqual([]);
  // made from 昼ごはん's search: 保存して追加, one serving logged too
  await expect(lv.locator('[data-recipe-save]')).toHaveText('保存して追加');
  await expect(lv.locator('[data-recipe-why]')).toHaveCount(0); // a name and ingredients: nothing to say
  await expectSlimFoot(page, '[data-recipe-save]');
  await lv.locator('[data-recipe-save]').click();

  // back in the search, the serving on this trip; the recipe listed first (the latest changed), a serving's kcal
  await expect(h2).toHaveText('昼ごはん');
  await expect(sheet(page).locator('[data-food-added] [data-added]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-food-added] [data-added]')).toContainText('テストごはん');
  const row = sheet(page).locator('[data-food-recipes] [data-recipe]').first();
  await expect(row.locator('.nm')).toHaveText('テストごはん');
  await expect(row).toContainText('195 kcal');
  await expect(row).toContainText('2人前');
  await row.click();
  await expect(h2).toHaveText('レシピの量'); // its own title, the meal under it
  await expect(sheet(page).locator('[data-amount-meal]')).toHaveText('昼ごはん');
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('1人前');
  await expect(sheet(page).locator('[data-pick-meal=l]')).toHaveAttribute('aria-pressed', 'true'); // the meal's own
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('195');
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-step="-1"]').click(); // half a serving
  await expect(sheet(page).locator('.mult')).toHaveText('×0.5');
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('98');
  await sheet(page).locator('[data-done]').click();
  await sheet(page).locator('[data-food-finish]').click(); // 完了: the day
  await expect(h2).toHaveText('ごはん');
  await expect.poll(() => kcalOf(page)).toBe(before + 293); // 保存して追加's serving and this half
  await expect(sheet(page).locator('section[data-meal=l] [data-entry]').last()).toContainText('テストごはん');
  await expect(sheet(page).locator('section[data-meal=l] [data-entry]').last()).toContainText('1人前×0.5（62.5g）');

  // mine: its amount opens the editor, 保存 waits until something changes; 削除 at once (取り消す in its banner), back to the search
  await sheet(page).locator('[data-add=d]').click();
  await sheet(page).locator('[data-food-recipes] [data-recipe]', { hasText: 'テストごはん' }).click();
  await expect(sheet(page).locator('[data-amount-open]')).toHaveText('レシピを開く');
  await sheet(page).locator('[data-amount-open]').click();
  await expect(h2).toHaveText('レシピ');
  await expect(lv.locator('[data-recipe-n]')).toHaveValue('テストごはん');
  await expect(lv.locator('[data-recipe-save]')).toHaveAttribute('aria-disabled', 'true');
  await lv.locator('[data-recipe-remove]').click();
  await expect(h2).toHaveText('夜ごはん');
  const recipe = sheet(page).locator('[data-food-recipes] [data-recipe]', { hasText: 'テストごはん' });
  await expect(recipe).toHaveCount(0);
  await dlg(page).locator('.banner').getByRole('button', { name: '取り消す' }).click(); // made again, as it was
  await expect(recipe).toHaveCount(1);
});

// Everyone's recipes: うめ's phone finds ウェイ's おうちカレー in a meal's search; its amount opens it read-only, whose
// ごはんに追加 comes back to the amount; logged; and copied (a recipe of うめ's own, opened in the editor).
// A recipe begun is never lost to a stray tap (health plan C4): its ‹, ✕ and Esc ask first; 編集を続ける keeps it,
// 破棄する goes on (‹: the search; ✕: the sheet closed). Untouched, ‹ goes back at once.
test('マイレシピ: a recipe begun asks before ‹, ✕ or Esc throw it away', async ({ page }) => {
  await openFood(page);
  const h2 = sheet(page).locator('.navbar h2');
  const ask = page.locator('dialog[open] [data-discard-ask]');
  await sheet(page).locator('[data-add=l]').click();
  await sheet(page).locator('[data-recipe-new]').click();
  await expect(h2).toHaveText('新しいレシピ');
  await sheet(page).getByRole('button', { name: '戻る' }).click(); // untouched
  await expect(h2).toHaveText('昼ごはん');
  await expect(ask).toHaveCount(0);
  await sheet(page).locator('[data-recipe-new]').click();
  const name = sheet(page).locator('[data-recipe-n]');
  await name.fill('テストごはん');
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await expect(ask).toContainText('入力した内容を破棄しますか？');
  await page.locator('dialog[open] [data-discard-keep]').click();
  await expect(h2).toHaveText('新しいレシピ');
  await expect(name).toHaveValue('テストごはん');
  await name.focus();
  await page.keyboard.press('Escape');
  await expect(ask).toBeVisible();
  await page.locator('dialog[open] [data-discard-keep]').click();
  await sheet(page).locator('.navbar button.nav.close').click();
  await expect(ask).toBeVisible();
  await page.locator('dialog[open] [data-discard-yes]').click();
  await expect(dlg(page)).toHaveCount(0);
});

test('マイレシピ: someone else’s recipe in the meal search opens in the editor from its amount (no 削除), logged and copied', async ({ page }) => {
  await openFood(page, { as: 'B' });
  const before = await kcalOf(page);
  const h2 = sheet(page).locator('.navbar h2');
  await sheet(page).locator('[data-add=d]').click();
  const curry = sheet(page).locator('[data-food-recipes] [data-recipe]', { hasText: 'おうちカレー' });
  await expect(curry).toHaveCount(1);
  await expect(curry).toContainText('4人前');
  await curry.click();
  const per = Number((await sheet(page).locator('[data-food-live] .k').textContent())!.replace(/（.*/, '').replace(/[^\d]/g, '')); // (not its grams)
  expect(per).toBeGreaterThan(0);
  await sheet(page).locator('[data-amount-open]').click();
  // anyone's to edit since 2026-11-20 (e2e/food-shared.spec.ts): the editor, who made it, no 削除 (its creator's)
  const view = sheet(page).locator('[data-recipe-level=edit]');
  await expect(view.locator('[data-recipe-n]')).toHaveValue('おうちカレー');
  await expect(view).toContainText('のレシピ');
  await expect(view.locator('[data-recipe-remove]')).toHaveCount(0);
  await expect(view.locator('[data-recipe-items] li')).toHaveCount(6);
  // its picture: the ingredients' with one, 2 × 2 (たまねぎ, にんじん, ごはん … have one)
  await expect(view.locator('[data-recipe-hero] [data-thumb=img]')).toHaveCount(Number(await view.locator('[data-recipe-hero]').getAttribute('data-recipe-hero')));
  expect(Number(await view.locator('[data-recipe-hero]').getAttribute('data-recipe-hero'))).toBeGreaterThanOrEqual(2);
  expect(await overflowOf(page)).toEqual([]);

  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: its amount
  await expect(h2).toHaveText('レシピの量');
  await expect(sheet(page).locator('[data-pick-meal=d]')).toHaveAttribute('aria-pressed', 'true');
  await sheet(page).locator('[data-done]').click();
  await sheet(page).locator('[data-food-finish]').click(); // 完了: the day
  await expect.poll(async () => Math.abs((await kcalOf(page)) - (before + per))).toBeLessThanOrEqual(1); // (the day sums unrounded kcal)
  await expect(sheet(page).locator('section[data-meal=d] [data-entry]').last()).toContainText('おうちカレー');

  // the copy: mine now, in the editor (its name, servings and ingredients), and in the search as うめ's too
  const now = await kcalOf(page);
  await sheet(page).locator('[data-add=s]').click();
  await curry.click();
  await sheet(page).locator('[data-amount-open]').click();
  // its banner above the level's 削除 / 保存, never on them: measured in the page once it has slid in (its life is
  // 2.2 s, banners.ts said: a check a round trip after the level's four came after it had gone, WebKit hunt 12-15)
  const slidIn = page.waitForFunction(() => {
    const b = [...document.querySelectorAll('dialog[open] .banner')].find((e) => e.textContent?.includes('コピーしました'));
    const foot = document.querySelector('dialog[open] [data-recipe-level=edit] [data-food-foot]');
    if (!b || !foot || b.getAnimations().some((a) => a.playState !== 'finished')) return null;
    return { bottom: b.getBoundingClientRect().bottom, acts: foot.getBoundingClientRect().top };
  }, null, { polling: 'raf', timeout: 10_000 });
  await view.locator('[data-recipe-copy]').click();
  const { bottom, acts } = (await (await slidIn).jsonValue())!;
  expect(bottom).toBeLessThanOrEqual(acts);
  const lv = sheet(page).locator('[data-recipe-level=edit]');
  await expect(lv.locator('[data-recipe-n]')).toHaveValue('おうちカレー');
  await expect(lv.locator('[data-recipe-sv]')).toHaveText('4人前');
  await expect(lv.locator('[data-recipe-item]')).toHaveCount(6);
  await expect(lv.locator('[data-recipe-remove]')).toHaveCount(1);
  // ‹ takes the banner away with the level
  const banner = dlg(page).locator('.banner');
  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: the amount
  await expect(banner).toHaveCount(0);
  await expect(h2).toHaveText('レシピの量');
  await expect(sheet(page).locator('[data-amount-meal]')).toHaveText('おやつ');
  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: the search
  await expect(curry).toHaveCount(2);

  // typed: the matching ones; one → its amount (the meal's own) → 追加
  await sheet(page).locator('[data-food-q]').fill('カレー');
  await expect(curry.first()).toBeVisible();
  await curry.first().click();
  await expect(sheet(page).locator('[data-pick-meal=s]')).toHaveAttribute('aria-pressed', 'true');
  await sheet(page).locator('[data-done]').click();
  await sheet(page).locator('[data-food-finish]').click(); // 完了: the day
  await expect.poll(async () => Math.abs((await kcalOf(page)) - (now + per))).toBeLessThanOrEqual(1);
});

// うめ has ウェイ's おうちカレー open (hers to edit too) when he deletes it on his phone (two tabs of one demo: its taps
// shared): hers turns read-only, 「削除されました」, never an editor whose 保存 would be refused (review 5).
test('マイレシピ: someone else’s recipe deleted while open turns read-only, with a note', async ({ page, context }) => {
  const curry = (p: Page) => sheet(p).locator('[data-food-recipes]').getByRole('button', { name: /おうちカレー/ });
  await openFood(page, { as: 'B' });
  await sheet(page).locator('[data-add=d]').click();
  await curry(page).click();
  await sheet(page).locator('[data-amount-open]').click();
  const view = sheet(page).locator('[data-recipe-level=view]');
  await expect(sheet(page).locator('[data-recipe-level=edit] [data-recipe-n]')).toHaveValue('おうちカレー');
  await expect(view).toHaveCount(0);

  const his = await context.newPage();
  await openFood(his);
  await sheet(his).locator('[data-add=d]').click();
  await curry(his).click();
  await sheet(his).locator('[data-amount-open]').click();
  await sheet(his).locator('[data-recipe-level=edit] [data-recipe-remove]').click(); // at once (取り消す in its banner)
  await expect(curry(his)).toHaveCount(0);

  await page.bringToFront();
  await expect(view.locator('[data-recipe-gone]')).toHaveText('削除されました');
  await expect(sheet(page).locator('[data-recipe-level=edit]')).toHaveCount(0);
  await expect(view.locator('input, [data-recipe-save], [data-recipe-remove], [data-recipe-log]')).toHaveCount(0);
  await expect(view.locator('[data-recipe-items] li')).toHaveCount(6);
});

// A recipe at a glance (the user 2026-11-09: "some small indicator to help distinguish between plain ingredients and my
// recipes", "include in the icon at least a few of the images of the underlying ingredients", "tap into a my recipe of
// someone else and see the underlying ingredients"): a recipe's box holds its ingredients' pictures, the most grams
// first, and a small pot at its corner; a plain food's has none. ウェイ's serving of his おうちカレー (two days ago, the
// demo's) on his day, from うめ's phone and the guest's: a tap opens it in the editor (anyone's to edit: no 削除,
// コピーして編集 instead), its six ingredients with their amounts. On ウェイ's own phone: the search's recipe row and
// さいきん's both the plate; his entry's amount opens it, his to edit (レシピを見る).
test('マイレシピ at a glance: its ingredients in its box and the pot; someone else’s, a tap from their day, no 削除', async ({ page }) => {
  for (const as of ['B', 'G'] as const) {
    await openFood(page, { as });
    await sheet(page).locator('select[data-pick=who]').selectOption('A');
    await sheet(page).locator('[data-nav=back]').click();
    await sheet(page).locator('[data-nav=back]').click();
    await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-11-02');
    const row = sheet(page).locator('section[data-meal=l] button[data-recipe-open=cdemoa1]');
    await expect(row).toContainText('おうちカレー');
    const th = row.locator('[data-thumb]');
    await expect(th).toHaveAttribute('data-thumb', 'plate', { timeout: 15_000 });
    await expect(th).toHaveAttribute('data-plate', '4'); // ごはん, たまねぎ, 鶏もも, じゃがいも: 4 of 6
    await expect(row.locator('[data-recipe-mark]')).toBeVisible();
    expect((await th.boundingBox())!.width).toBe(40); // the row's box, no bigger
    // the pot only on a recipe; every other row of the day stays a div (read-only)
    await expect(sheet(page).locator('[data-meal] [data-recipe-mark]')).toHaveCount(1);
    await expect(sheet(page).locator('button[data-entry]:not([data-recipe-open]), [data-add]')).toHaveCount(0);
    await row.click();
    const view = sheet(page).locator('[data-recipe-level=edit]');
    await expect(view.locator('[data-recipe-n]')).toHaveValue('おうちカレー');
    await expect(view).toContainText('のレシピ');
    await expect(view.locator('[data-recipe-remove], [data-recipe-log]')).toHaveCount(0);
    await expect(view.locator('[data-recipe-copy]')).toHaveCount(1);
    const items = view.locator('[data-recipe-items] li');
    await expect(items).toHaveCount(6);
    await expect(items.first()).toContainText('300g');
    await expect(view.locator('[data-recipe-items] [data-thumb]')).toHaveCount(6);
    // the hero: the pictured ones, the most grams first (ごはん 600 g leads)
    await expect(view.locator('[data-recipe-hero] [data-thumb=img]')).toHaveCount(4, { timeout: 15_000 });
    expect(await overflowOf(page)).toEqual([]);
    await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: back on his day
    await expect(row).toBeFocused();
  }

  await openFood(page);
  await sheet(page).locator('[data-add=d]').click();
  await expect(sheet(page).locator('[data-food-recipes] [data-recipe=cdemoa1] [data-thumb]')).toHaveAttribute('data-thumb', 'plate', { timeout: 15_000 });
  await expect(sheet(page).locator('[data-food-recent] [data-item="recipe:cdemoa1"] [data-thumb]')).toHaveAttribute('data-thumb', 'plate');
  await expect(sheet(page).locator('[data-food-recent] [data-recipe-mark]')).toHaveCount(1); // plain foods: no pot
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await sheet(page).locator('[data-nav=back]').click();
  await sheet(page).locator('[data-nav=back]').click();
  await sheet(page).locator('button[data-entry=fdemo20261102acurry]').click(); // mine (the demo's entry): its amount
  await sheet(page).locator('[data-amount-open]').click();
  await expect(sheet(page).locator('[data-recipe-level=edit] [data-recipe-n]')).toHaveValue('おうちカレー');
});

// The title bar (the user: "move the user selector to the left of the title in the same row"): whose day left of
// 健康 | ごはん (centred), ✕ at the right; a level's ‹ and title take the pill's and the switch's place.
// グラフ's period sits in the range row, right of きょう, at the row's right end.
test('whose day sits in the title bar, left of 健康 | ごはん; a level’s ‹ takes its place; グラフ’s period beside きょう; きろく’s emoji', async ({ page }) => {
  await openFood(page);
  const bar = sheet(page).locator('.navbar');
  const who = bar.locator('select[data-pick=who]');
  await expect(who).toHaveValue('A');
  await expect(who).toHaveAccessibleName('誰のごはん：ウェイ');
  const [w, ttl, x, d] = await Promise.all([who, bar.locator('nav'), bar.locator('button.close'), dlg(page)].map(async (l) => (await l.boundingBox())!));
  expect(w.x + w.width).toBeLessThanOrEqual(ttl.x + 1);
  expect(Math.abs(w.y + w.height / 2 - (ttl.y + ttl.height / 2))).toBeLessThan(4);
  expect(Math.abs(ttl.x + ttl.width / 2 - (d.x + d.width / 2))).toBeLessThan(3); // centred
  expect(x.x).toBeGreaterThan(ttl.x + ttl.width);
  expect(w.height).toBeGreaterThanOrEqual(44);
  await expect(sheet(page).locator('.food select[data-pick=who]')).toHaveCount(0); // not under the tabs any more
  await expect(sheet(page).locator('[data-tab] [data-emoji]')).toHaveCount(2); // 記録 📝 · グラフ 📊 (no part of their names)
  await expect(sheet(page).locator('[data-tab=log] [data-emoji]')).toHaveAttribute('data-emoji', '📝');
  await expect(sheet(page).locator('[data-tab=log]')).toHaveText('記録');

  await sheet(page).locator('[data-add=b]').click(); // a level: ‹, no pill, no switch
  await expect(bar.locator('h2')).toHaveText('朝ごはん');
  await expect(who).toHaveCount(0);
  await expect(bar.locator('[data-kenkou-tab]')).toHaveCount(0);
  await expect(bar.getByRole('button', { name: '戻る' })).toBeVisible();
  await bar.getByRole('button', { name: '戻る' }).click();
  await expect(who).toBeVisible();

  await sheet(page).locator('[data-tab=chart]').click();
  await expect(who).toBeVisible();
  expect(await overflowOf(page)).toEqual([]); // (the tab's content has slid in)
  const [tabs, today, per] = await Promise.all([sheet(page).locator('[data-tab=chart]'), sheet(page).locator('[data-nav=today]'),
    sheet(page).locator('select[data-pick=period]')].map(async (l) => (await l.boundingBox())!));
  const back = (await sheet(page).locator('[data-nav=back]').boundingBox())!;
  expect(Math.abs(per.y + per.height / 2 - (back.y + back.height / 2))).toBeLessThan(3); // in the range row
  expect(per.x).toBeGreaterThan(today.x + today.width); // right of きょう
  expect(Math.abs(per.x + per.width - (tabs.x + tabs.width))).toBeLessThan(3); // at the row's right end
  expect(per.height).toBeGreaterThanOrEqual(44);
});

test('a いつもの’s entry: opened and ‹ leaves the day the repeat’s; 保存 takes the day out of it; 削除 has とりけす', async ({ page }) => {
  await openFood(page);
  const b = sheet(page).locator('section[data-meal=b]');
  const reps = b.locator('[data-entry][data-rep]');
  const n = await reps.count();
  expect(n).toBeGreaterThan(0); // the demo's: ウェイ's breakfast, every day
  await reps.first().click();
  await expect(sheet(page).locator('[data-done]')).toHaveText('保存'); // open at once
  await expect(sheet(page).locator('[data-once]')).toHaveText('変更はこの日だけです（いつものはそのまま）');
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('茶碗1杯');
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await expect(reps).toHaveCount(n); // ‹ changed nothing
  await expect(reps.first()).toBeFocused(); // back on what opened it
  await reps.first().click();
  await sheet(page).locator('[data-done]').click(); // 保存, unchanged: the day is its own now
  await expect(reps).toHaveCount(0);
  await expect(b.locator('[data-entry]')).toHaveCount(n);
  await expect(b.locator('button[data-repeat]')).toHaveText('毎日'); // still the repeat's days on the chip

  // 削除: one tap, the banner low with 取り消す, which puts it back
  const before = await kcalOf(page);
  const first = await b.locator('[data-entry] .nm').first().textContent();
  await b.locator('[data-entry]').first().click();
  await sheet(page).locator('[data-remove]').click();
  await expect(b.locator('[data-entry]')).toHaveCount(n - 1);
  const banner = dlg(page).locator('.banner');
  await expect(banner).toContainText(`「${first}」を削除しました`);
  const [bb, d] = [(await banner.boundingBox())!, (await dlg(page).boundingBox())!];
  expect(bb.y).toBeGreaterThan(d.y + d.height / 2); // docked low, off the day's top
  await banner.getByRole('button', { name: '取り消す' }).click();
  await expect(b.locator('[data-entry]')).toHaveCount(n);
  await expect.poll(() => kcalOf(page)).toBe(before);
  await expect(b.locator('[data-entry] .nm')).toContainText([first!]);
  // the next level opened leaves the banner behind (its 取り消す was for the day)
  await b.locator('[data-entry]').first().click();
  await sheet(page).locator('[data-remove]').click();
  await expect(banner).toBeVisible();
  await b.locator('[data-entry]').first().click();
  await expect(banner).toHaveCount(0);
});

test('＋ focuses the search; counted portions step ½ 1 1½ 2 3, rice by half, from ×0.5; drinks in ml; a ×1.5 reopens; the confirmation low', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=d]').click();
  await expect(sheet(page).locator('[data-food-q]')).toBeFocused(); // in the tap: the iPhone's keyboard comes up
  await sheet(page).locator('[data-food-q]').fill('焼き鳥');
  const yakitori = sheet(page).locator('[data-food-results] button', { hasText: '焼き鳥' }).first();
  await expect(yakitori).toBeVisible({ timeout: 15_000 });
  await yakitori.click();
  await settled(page);
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('1本');
  const [less, more, mult] = [sheet(page).locator('[data-step="-1"]'), sheet(page).locator('[data-step="1"]'), sheet(page).locator('.mult')];
  await expect(less).toHaveAttribute('aria-disabled', 'false');
  await less.click();
  await expect(mult).toHaveText('×0.5'); // half a 本, the floor
  await expect(less).toHaveAttribute('aria-disabled', 'true');
  await less.click({ force: true }); // (Playwright waits on aria-disabled; the tap is swallowed)
  await expect(mult).toHaveText('×0.5');
  for (const x of ['×1', '×1.5', '×2', '×3']) { // halves up to 2, then whole 本
    await more.click();
    await expect(mult).toHaveText(x);
  }

  await sheet(page).locator('[data-food-q]').fill('ごはん');
  const rice = sheet(page).locator('[data-food-results] button', { hasText: 'ごはん（精白米）' }).first();
  await expect(rice).toBeVisible();
  await expect(rice.locator('.kc small')).toHaveText('茶碗1杯（150g）'); // the portion in a few words, its weight once
  await rice.click();
  await settled(page);
  await more.click();
  await more.click();
  await more.click();
  await expect(mult).toHaveText('×2.5'); // 茶碗: by half past 2 too

  // a piece food's 1人前 is counted: おにぎり steps 1½, 2, 3
  await sheet(page).locator('[data-food-q]').fill('おにぎり');
  await sheet(page).locator('[data-food-results] [data-item="dishes:onigiri-shake"]').click();
  await settled(page);
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('1人前');
  await more.click();
  await more.click();
  await more.click();
  await expect(mult).toHaveText('×3');

  await sheet(page).locator('[data-food-q]').fill('生ビール'); // (a new query closes the row open)
  const beer = sheet(page).locator('[data-food-results] button', { hasText: '生ビール' }).first();
  await expect(beer).toBeVisible();
  await beer.click();
  await settled(page);
  await expect(sheet(page).locator('.grams .u')).toHaveText('ml');
  await more.click();
  await expect(mult).toHaveText('×1.5'); // a ジョッキ and a half
  await sheet(page).locator('[data-food-open-add]').click();
  const banner = dlg(page).locator('.banner');
  await expect(banner).toHaveText(/夜ごはんに追加しました/);
  const [bb, d] = [(await banner.boundingBox())!, (await dlg(page).boundingBox())!];
  expect(bb.y).toBeGreaterThan(d.y + d.height / 2);

  // 食パン 6枚切1枚 ×1.5: listed by its label and grams, and it reopens at ×1.5
  await sheet(page).locator('[data-food-q]').fill('食パン');
  await sheet(page).locator('[data-food-results] [data-item="mext:01026"]').click();
  await settled(page);
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('6枚切1枚');
  await more.click();
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('90');
  await sheet(page).locator('[data-food-open-add]').click();
  await sheet(page).locator('[data-food-finish]').click(); // 完了: the day
  const rows = sheet(page).locator('section[data-meal=d] [data-entry]');
  await expect(rows.last().locator('.amt')).toHaveText('6枚切1枚×1.5（90g）');
  expect((await rows.locator('.amt').allTextContents()).filter((a) => a.includes('）（'))).toEqual([]); // never a weight twice
  await rows.last().click();
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toContainText('6枚切1枚');
  await expect(mult).toHaveText('×1.5');
});

test('whose day is kept for the session; an empty past day says きろく なし (no 0 kcal, no tiles); › shows tomorrow’s いつもの only', async ({ page }) => {
  await openFood(page);
  const who = sheet(page).locator('select[data-pick=who]');
  await who.selectOption('B');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'けんこう', exact: true }).click(); // (on ごはん: the tab shown last)
  await expect(who).toHaveValue('B'); // kept, as けんこう's
  await who.selectOption('A');

  // tomorrow: ウェイ's breakfast いつもの fills it, shown only
  await sheet(page).locator('[data-nav=on]').click();
  await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-11-05');
  expect(await sheet(page).locator('section[data-meal=b] div.row[data-rep]').count()).toBeGreaterThan(0);
  await expect(sheet(page).locator('[data-add], button[data-entry], button[data-goal], [data-repeat-new]')).toHaveCount(0);
  await expect(sheet(page).locator('[data-nav=on]')).toHaveAttribute('aria-disabled', 'true'); // no further
  await sheet(page).locator('[data-nav=today]').click();

  // 11/3, a whole day under ウェイ's resting energy: the soft line asking after drinks, snacks and oil; 11/2 none
  await sheet(page).locator('[data-nav=back]').click();
  await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-11-03');
  await expect(sheet(page).locator('[data-food-low]')).toBeVisible();
  await sheet(page).locator('[data-nav=back]').click();
  await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-11-02');
  await expect(sheet(page).locator('[data-food-low]')).toHaveCount(0);
  // 10/31: before ウェイ's first meal (11/1)
  for (let i = 0; i < 2; i++) await sheet(page).locator('[data-nav=back]').click();
  await expect(sheet(page).locator('[data-food-date]')).toHaveAttribute('data-food-date', '2026-10-31');
  await expect(sheet(page).locator('[data-food-total]')).toHaveText('記録なし');
  await expect(sheet(page).locator('[data-nutrient], [data-food-chip]')).toHaveCount(0);

  // the guest's first view: 0 kcal today, no zero tiles
  await openFood(page, { as: 'G' });
  await expect(sheet(page).locator('[data-food-total]')).toHaveText('0 kcal');
  await expect(sheet(page).locator('[data-nutrient]')).toHaveCount(0);
});

test('search rows: a product’s brand on its second line, the same name, brand and kcal once; ✓ says 一致; no つくる while typing', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await expect(sheet(page).locator('[data-recipe-new]')).toBeVisible();
  await sheet(page).locator('[data-food-q]').fill('サラダチキン');
  await expect(sheet(page).locator('[data-recipe-new], [data-custom-new]')).toHaveCount(0); // room for the results
  const rows = sheet(page).locator('[data-food-results] button.it');
  await expect(rows.first()).toBeVisible({ timeout: 15_000 });
  // ✓n in words on the row itself (a title alone never shows on an iPhone)
  const agree = sheet(page).locator('[data-food-results] [data-verified]').first();
  await expect(agree).toHaveAttribute('aria-label', /^\d+件の資料で同じ値$/);
  await expect(agree).toHaveText(/^✓( \d+件の資料で一致)?$/); // in words on a free second line, else a ✓ beside the name
  await expect.poll(() => sheet(page).locator('[data-food-results] [data-brand]').count(), { timeout: 20_000 }).toBeGreaterThan(0); // the products, lazily
  const keys = await rows.evaluateAll((bs) => bs.map((b) => `${b.querySelector('.nm')?.textContent}|${b.querySelector('[data-brand]')?.textContent ?? ''}|${b.getAttribute('data-per100')}`));
  expect(new Set(keys).size).toBe(keys.length);
  expect(await overflowOf(page)).toEqual([]);
  // with nothing else on its second line, ✓n goes there: the row two lines, as tall as the rest
  await sheet(page).locator('[data-food-q]').fill('豚ロース 赤肉');
  const lean = rows.filter({ has: page.locator('.nm', { hasText: /^豚ロース 赤肉 生$/ }) });
  await expect(lean.locator('.meta [data-verified]')).toHaveCount(1);
  await expect(lean.locator('.meta [data-verified]')).toHaveText('✓ 2件の資料で一致');
  expect((await lean.boundingBox())!.height).toBeLessThanOrEqual(72);
});

// The everyday name (foodUi.ts glossOf): an older snapshot's catalogue name now, else the data's vetted gloss (never a
// raw alias or the English); and each row's category tile (FoodThumb, 48 px; the recipe's
// ingredients 40 px), the rows no taller.
test('search rows: a category tile, no raw alias or English under the name, the rows as tall; the recipe’s ingredients’ tiles and 鶏もも肉', async ({ page }) => {
  await openFood(page, { as: 'B' });
  await sheet(page).locator('[data-add=d]').click();
  await sheet(page).locator('[data-food-q]').fill('キャッサバでん粉');
  const row = sheet(page).locator('[data-food-results] button.it', { hasText: 'キャッサバでん粉' }).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.locator('[data-gloss]')).toHaveCount(0); // its alias タピオカ: not a vetted gloss
  await expect(row.locator('.meta')).not.toContainText('100gあたり');
  await sheet(page).locator('[data-food-q]').fill('コーヒー牛乳');
  const milk = sheet(page).locator('[data-food-results] button.it', { hasText: 'コーヒー牛乳' }).first();
  await expect(milk).toBeVisible();
  await expect(milk.locator('[data-gloss]')).toHaveCount(0); // never Coffee milk
  await sheet(page).locator('[data-food-q]').fill('うど');
  const rows = sheet(page).locator('[data-food-results] button.it');
  await expect(rows.first()).toBeVisible();
  for (let i = 0; i < 3; i++) {
    const th = rows.nth(i).locator('[data-thumb]');
    await expect(th).toHaveAttribute('data-thumb', /^(cat|img)$/); // a picture, else the category's tile
    const [b, r] = await Promise.all([th.boundingBox(), rows.nth(i).boundingBox()]);
    expect([b!.width, b!.height].map(Math.round)).toEqual([48, 48]);
    expect(r!.height).toBeLessThanOrEqual(72);
  }
  await expect(sheet(page).locator('[data-food-results] button.it', { hasText: 'うど 生' }).first().locator('[data-thumb]')).toHaveAttribute('data-cat', '野菜');
  expect(await overflowOf(page)).toEqual([]);

  await sheet(page).locator('[data-food-q]').fill('');
  await sheet(page).locator('[data-food-recipes] [data-recipe]', { hasText: 'おうちカレー' }).click();
  await sheet(page).locator('[data-amount-open]').click();
  const th = sheet(page).locator('[data-recipe-level=edit] [data-recipe-items] [data-thumb]'); // (someone else's: theirs to edit too)
  await expect(th).toHaveCount(6);
  await dlg(page).evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished))); // the level's slide-in
  const b = await th.first().boundingBox();
  expect([b!.width, b!.height].map(Math.round)).toEqual([40, 40]);
  await expect(th.first()).toHaveAttribute('data-cat', '肉');
  await expect(sheet(page).locator('[data-recipe-items] li').first().locator('[data-gloss]')).toHaveText('鶏もも肉'); // the snapshot's older name
  expect(await overflowOf(page)).toEqual([]);
});

// The amount: no picture area without a picture (a product's: the compact card, the name first), the data's 「これは…」
// line under the name (food-data descriptions.json), and no line without an everyday name or a description.
test('the amount: the compact card while there are no pictures, its 「これは…」 line, none without a gloss or a description', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await sheet(page).locator('[data-food-q]').fill('キャッサバでん粉');
  await amountOf(page, sheet(page).locator('[data-food-results] button.it', { hasText: 'キャッサバでん粉' }).first());
  const head = sheet(page).locator('.card.head');
  await expect(head.locator('h3')).toHaveText('キャッサバでん粉');
  await expect(head.locator('[data-food-about] [data-desc]')).toHaveText('キャッサバの根のでん粉。タピオカとも');
  expect(await overflowOf(page)).toEqual([]);
  // a packaged product never has a picture (its category's tile in the rows): the compact card, the name first
  const back = () => sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: the search, its field
  await back();
  await sheet(page).locator('[data-food-q]').fill('THE 餅');
  await amountOf(page, sheet(page).locator('[data-food-results] button.it', { hasText: 'THE 餅' }).first());
  await expect(head.locator('h3')).toHaveText('THE 餅');
  await expect(head.locator('[data-thumb]')).toHaveCount(0);
  await back();
  await sheet(page).locator('[data-food-q]').fill('キャベツ');
  // (one row for キャベツ in its states: 生 shown; a chain's キャベツ, in by now, aside)
  await amountOf(page, sheet(page).locator('[data-food-results] button.it:not([data-item^="kal:"])').filter({ has: page.locator('.nm', { hasText: /^キャベツ(✓|$)/ }) }));
  await expect(head.locator('h3')).toHaveText('キャベツ 生');
  await expect(head.locator('[data-food-about]')).toHaveCount(0); // an everyday food: no line
});

// The amount's layout (docs/design.md "Gohan" Amount) on an iPhone 15's whole screen: the most a raw food shows (its
// picture, 3 states and their line, 4 portions) without a scroll; the kcal with its grams, the per-100 g values closed
// behind 「100gあたりの栄養」 under P · F · C (closed again on the next open); the meal in the foot over 「追加 298 kcal」,
// gone while grams are typed.
test('the amount: 豚ロース fits on the screen, kcal（g） in the head, 100gあたりの栄養 closed, the meal in the foot but while typing', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  const open = async () => {
    await openFood(page);
    await sheet(page).locator('[data-add=l]').click();
    await sheet(page).locator('[data-food-q]').fill('豚ロース');
    await amountOf(page, sheet(page).locator('[data-food-results] button.it').filter({ has: page.locator('.nm', { hasText: /^豚ロース 脂身つき(✓|$)/ }) }));
    await expect(sheet(page).locator('[data-food-pic] [data-thumb]')).toHaveAttribute('data-thumb', /img|under/);
  };
  await open();
  expect(await dlg(page).locator('[data-food-sheet]').evaluate((b) => b.scrollHeight - b.clientHeight)).toBeLessThanOrEqual(0);
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('298');
  await expect(sheet(page).locator('[data-food-g]')).toHaveText('（120g）'); // the kcal's amount beside it
  const per = sheet(page).locator('[data-food-per]');
  await expect(per).toHaveText(/^100gあたりの栄養/);
  // (a toggle under P · F · C, never beside the kcal, where it read as the kcal's unit)
  expect((await per.boundingBox())!.y).toBeGreaterThan((await sheet(page).locator('.head .nut').boundingBox())!.y);
  await expect(per).toHaveAttribute('aria-expanded', 'false');
  await expect(sheet(page).locator('.head .per')).toHaveCount(0);
  await per.click();
  await expect(sheet(page).locator('.head .per')).toContainText('248 kcal');
  const meals = sheet(page).locator('[data-pick-meal]');
  await expect(meals).toHaveCount(4);
  await expect(sheet(page).locator('[data-food-foot] [data-pick-meal]')).toHaveCount(0); // the meal in the content, the foot the verb's
  for (const b of await meals.all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectSlimFoot(page);
  await sheet(page).locator('[data-grams]').focus();
  await expect(sheet(page).locator('[data-done-kcal]')).toHaveText('298 kcal');
  await sheet(page).locator('[data-grams]').blur();
  await expect(meals).toHaveCount(4);
  await expect(sheet(page).locator('[data-done]')).toHaveText('追加 298 kcal'); // every add says its kcal
  expect(await overflowOf(page)).toEqual([]);
  await open(); // nothing remembered
  await expect(sheet(page).locator('[data-food-per]')).toHaveAttribute('aria-expanded', 'false');
  // 量を確認: 2 kg (4,967 kcal) is a slip, not a meal; back to 120 g, nothing (amountCheck; FoodOpen's the same)
  const slip = sheet(page).locator('[data-food-live] [data-food-big]');
  await expect(slip).toHaveCount(0);
  await sheet(page).locator('[data-grams]').fill('2000');
  await expect(slip).toHaveAttribute('data-food-big', 'kcal');
  await sheet(page).locator('[data-grams]').fill('120');
  await expect(slip).toHaveCount(0);
});

test('a drink’s amount: its grams and its per-100 values in ml (「100mlあたりの栄養」)', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=l]').click();
  await sheet(page).locator('[data-food-q]').fill('生ビール');
  await amountOf(page, sheet(page).locator('[data-food-results] [data-item="eatout:beer_nama"]'));
  await expect(sheet(page).locator('[data-food-g]')).toHaveText(/ml）$/);
  await expect(sheet(page).locator('[data-food-per]')).toHaveText(/^100mlあたりの栄養/);
});

// A food in its states (food data's vg/st: 豚ロース 脂身つき 生 · 焼き · ゆで) is one row: its name without the state,
// the state its kcal is for filled and the others after it; a word of the query picks the state.
test('search: one row per food in its states, the state filled; 豚ロース 焼き shows 焼き; 焼きいも its own name', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  const rows = sheet(page).locator('[data-food-results] button.it');
  await sheet(page).locator('[data-food-q]').fill('豚ロース');
  const loin = rows.filter({ has: page.locator('.nm', { hasText: /^豚ロース 脂身つき$/ }) });
  await expect(loin).toHaveCount(1, { timeout: 15_000 });
  await expect(loin.locator('[data-state]')).toHaveText('生');
  await expect(loin.locator('.sts > *')).toHaveText(['生', 'ゆで', '焼き']); // in process order
  const [on, off] = await loin.locator('.sts > *').evaluateAll((els) => els.slice(0, 2).map((e) => getComputedStyle(e).backgroundColor));
  expect(on).not.toBe(off); // the shown one on its chip
  await expect(rows.filter({ hasText: /豚ロース 脂身つき (焼き|ゆで)$/ })).toHaveCount(0);
  await sheet(page).locator('[data-food-q]').fill('豚ロース 焼き');
  await expect(rows.first().locator('[data-state]')).toHaveText('焼き');
  await sheet(page).locator('[data-food-q]').fill('焼きいも');
  await expect(rows.first().locator('.nm')).toHaveText(/^焼きいも(✓|$)/);
  await expect(rows.first().locator('[data-state]')).toHaveText('焼き');
  expect(await overflowOf(page)).toEqual([]);
});

// The pictures (static/food-img: generated イメージ in sprite sheets, lib/food/images.ts imgOf): a food with one shows
// it in its row's box (no size change) and on its amount at 104 px beside the name with the イメージ badge; a sheet that fails to load
// leaves the category's tile; データの出典 says they are generated.
test('pictures: ごはん’s row and amount show its イメージ (badge, alt), the box unchanged; a broken sheet keeps the tile; the credit', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await sheet(page).locator('[data-food-q]').fill('ごはん');
  const rice = sheet(page).locator('[data-food-results] button.it', { hasText: 'ごはん（精白米）' }).first();
  const th = rice.locator('[data-thumb]');
  await expect(th).toHaveAttribute('data-thumb', 'img', { timeout: 15_000 });
  const b = (await th.boundingBox())!;
  expect([b.width, b.height].map(Math.round)).toEqual([48, 48]);
  await amountOf(page, rice);
  const pic = sheet(page).locator('[data-food-pic]');
  await expect(pic.locator('[data-thumb]')).toHaveAttribute('data-thumb', 'img');
  await expect(pic).toHaveAccessibleName('ごはん（精白米）のイメージを拡大');
  await expect(pic.locator('.badge')).toHaveText('イメージ');
  const p = (await pic.locator('[data-thumb]').boundingBox())!;
  expect([p.width, p.height].map(Math.round)).toEqual([104, 104]);
  const [pr, nr] = await sheet(page).locator('.card.head').evaluate((h) => [h.querySelector('[data-food-pic]')!.getBoundingClientRect().right, h.querySelector('h3')!.getBoundingClientRect().left]);
  expect(pr).toBeLessThan(nr); // beside the name
  expect(await overflowOf(page)).toEqual([]);
  // a tap: it enlarged, its name, the badge and that it is generated; Esc, ✕ and a tap outside close it, the focus back
  const big = page.locator('[data-food-photo]');
  await pic.click();
  await expect(big).toBeVisible();
  await expect(big.getByRole('img', { name: 'ごはん（精白米）のイメージ' })).toBeVisible();
  await expect(big.locator('h3')).toHaveText('ごはん（精白米）');
  await expect(big.locator('.badge')).toHaveText('イメージ');
  await expect(big.locator('[data-photo-credit]')).toHaveText('AI生成のイメージ（実物と異なる場合があります）');
  await expect(big).not.toContainText('水稲めし'); // never MEXT's official name (こめ［水稲めし］精白米 うるち米)
  await page.keyboard.press('Escape');
  await expect(big).toHaveCount(0);
  await expect(pic).toBeFocused();
  await expect(page.locator('dialog[open]')).toHaveCount(1); // the sheet stays
  await pic.click();
  await big.getByRole('button', { name: '閉じる' }).click();
  await expect(big).toHaveCount(0);
  await expect(pic).toBeFocused();
  await pic.click();
  await page.mouse.click(10, 10); // outside its card
  await expect(big).toHaveCount(0);
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await sheet(page).locator('[data-food-credits] button').click();
  await expect(sheet(page).locator('[data-credit-img]')).toContainText('AI生成のイメージ');
});

// The build cuts the products' ids out of the pictures' index (scripts/food-shards.ts: index.json 772 → 308 KB): their
// part (off.json) comes once a product's row is drawn, never for a day without one.
test('pictures: a product’s from the index’s products part, asked for once a product’s row is drawn, not for the day', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => void (/\/food-img\/(index|off)\.json/.test(r.url()) && asked.push(/(index|off)\.json/.exec(r.url())![0])));
  await openFood(page);
  await expect.poll(() => asked).toContain('index.json');
  await sheet(page).locator('[data-add=s]').click();
  await expect(sheet(page).locator('[data-food-q]')).toBeVisible();
  expect(asked).not.toContain('off.json');
  await sheet(page).locator('[data-food-q]').fill('四川豆板醤');
  const th = sheet(page).locator('[data-food-results] [data-item="off:0078895138771"] [data-thumb]');
  await expect(th).toHaveAttribute('data-thumb', 'img', { timeout: 15_000 });
  expect(asked.filter((f) => f === 'off.json')).toHaveLength(1);
});

// While the amount's picture (a detail sheet) is on its way, the row's thumbnail (in already) stands in, scaled up: never
// the category's tile with an イメージ badge, then a swap.
test('pictures: the amount shows the row’s thumbnail until its own picture is in, the badge only on a picture', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((ok) => (release = ok));
  await page.route('**/food-img/d-*.webp', async (r) => { await held; await r.continue(); });
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await sheet(page).locator('[data-food-q]').fill('ごはん');
  const rice = sheet(page).locator('[data-food-results] button.it', { hasText: 'ごはん（精白米）' }).first();
  await expect(rice.locator('[data-thumb]')).toHaveAttribute('data-thumb', 'img', { timeout: 15_000 });
  await amountOf(page, rice);
  const pic = sheet(page).locator('[data-food-pic]');
  await expect(pic.locator('[data-thumb]')).toHaveAttribute('data-thumb', 'under');
  await expect(pic.locator('.badge')).toHaveText('イメージ');
  release();
  await expect(pic.locator('[data-thumb]')).toHaveAttribute('data-thumb', 'img');
});

test('pictures: a sheet that fails to load leaves the category’s tile, no broken image', async ({ page }) => {
  await page.route('**/food-img/t-*.webp', (r) => r.abort());
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await sheet(page).locator('[data-food-q]').fill('ごはん');
  const th = sheet(page).locator('[data-food-results] button.it', { hasText: 'ごはん（精白米）' }).first().locator('[data-thumb]');
  await expect(th).toBeVisible({ timeout: 15_000 });
  await expect(th.locator('canvas')).toHaveCount(0); // the failed cell is taken out
  await expect(th).toHaveAttribute('data-thumb', 'cat');
  await expect(th).toHaveAttribute('data-cat', '主食');
});

// 状態 (a food in its states): one chip per state with that state's kcal; a portion label the state also has stays
// picked at its own grams (1/2枚 125 g 生 → 90 g 焼き), typed grams stay; the line says why for 生 or 乾; 追加 logs the
// state picked, and 最近 keeps it.
test('状態: 鶏もも 皮つき 生 → 焼き keeps 1/2枚 at 90 g, logs 焼き, 最近 keeps it; typed grams stay; スパゲッティ 乾’s line', async ({ page }) => {
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await sheet(page).locator('[data-food-q]').fill('鶏もも');
  await amountOf(page, sheet(page).locator('[data-food-results] button.it').filter({ has: page.locator('.nm', { hasText: /^鶏もも肉 皮つき(✓|$)/ }) }));
  const chips = sheet(page).locator('[data-states] [data-state]');
  await expect(chips).toHaveText([/^生/, /^ゆで/, /^焼き/]);
  await expect(sheet(page).locator('[data-state=生]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('[data-state-why]')).toHaveText('パックの重さなら生');
  await expect(sheet(page).locator('.chip[aria-pressed=true][data-portion]')).toContainText('1/2枚');
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('125');
  await expect(sheet(page).locator('[data-state=焼き] small')).toHaveText('198 kcal'); // its kcal at 90 g, before it is picked
  await sheet(page).locator('[data-state=焼き]').click();
  await expect(sheet(page).locator('[data-state=焼き]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('.card.head h3')).toHaveText('鶏もも肉 皮つき 焼き');
  await expect(sheet(page).locator('.chip[aria-pressed=true][data-portion]')).toContainText('1/2枚');
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('90');
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('198');
  await expect(sheet(page).locator('[data-state-why]')).toHaveCount(0);
  // typed grams read as the editors read them: 「1,200」 is 1,200 g, 「150g」 150 g
  await sheet(page).locator('[data-grams]').fill('1,200');
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('2,640');
  // typed grams stay typed across a switch
  await sheet(page).locator('[data-grams]').fill('150g');
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('330');
  await sheet(page).locator('[data-state=ゆで]').click();
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('150g');
  await sheet(page).locator('[data-state=焼き]').click();
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('150g');
  await sheet(page).locator('[data-done]').click();
  await expect(sheet(page).locator('[data-food-added] [data-added]').first()).toContainText('鶏もも肉 皮つき 焼き');
  // 最近: the state as logged, its amount opened on it
  await sheet(page).locator('[data-food-q]').fill('');
  const recent = sheet(page).locator('[data-food-recent] button.it').first();
  await expect(recent.locator('.nm')).toHaveText('鶏もも肉 皮つき 焼き');
  await amountOf(page, recent);
  await expect(sheet(page).locator('[data-state=焼き]')).toHaveAttribute('aria-pressed', 'true');
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  // スパゲッティ: ゆで by default, no line; 乾 first, its line
  await sheet(page).locator('[data-food-q]').fill('スパゲッティ');
  await amountOf(page, sheet(page).locator('[data-food-results] button.it').filter({ has: page.locator('.nm', { hasText: /^スパゲッティ(✓|$)/ }) }).first());
  await expect(chips.first()).toHaveText(/^乾/);
  await expect(sheet(page).locator('[data-state=ゆで]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('[data-state-why]')).toHaveCount(0);
  await sheet(page).locator('[data-state=乾]').click();
  await expect(sheet(page).locator('[data-state-why]')).toHaveText('ゆでる前の重さなら乾');
  expect(await overflowOf(page)).toEqual([]);
  // キャベツ 生: no パックの重さ line (only meat's and fish's); the state changed, ‹ asks first
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await page.locator('[data-discard-yes]').click();
  await sheet(page).locator('[data-food-q]').fill('キャベツ');
  await amountOf(page, sheet(page).locator('[data-food-results] [data-item="mext:06061"]'));
  await expect(sheet(page).locator('[data-state=生]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).locator('[data-state-why]')).toHaveCount(0);
  // 豚ロース 脂身つき 生 → 焼き: the cut's words stay (MEXT's own name drops them), its portions through the yield
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await sheet(page).locator('[data-food-q]').fill('豚ロース');
  await amountOf(page, sheet(page).locator('[data-food-results] [data-item="mext:11123"]'));
  await expect(sheet(page).locator('.chip[aria-pressed=true][data-portion]')).toContainText('1枚（とんかつ用）');
  await sheet(page).locator('[data-state=焼き]').click();
  await expect(sheet(page).locator('.card.head h3')).toHaveText('豚ロース 脂身つき 焼き');
  await expect(sheet(page).locator('[data-portion]')).toHaveText([/^1枚（とんかつ用）90g/, /^薄切り1枚15g/, /^1人前75g/, /^100g/]);
  await expect(sheet(page).locator('.chip[aria-pressed=true][data-portion]')).toContainText('1枚（とんかつ用）');
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('90');
});

test('category tiles: the same tint and picture at night as by day (one light theme)', async ({ page }) => {
  const tint = async (time: string) => {
    await openFood(page, { date: `2026-11-04T${time}` });
    await sheet(page).locator('[data-add=s]').click();
    await sheet(page).locator('[data-food-q]').fill('うど');
    const th = sheet(page).locator('[data-food-results] [data-thumb]').first();
    await expect(th).toBeVisible({ timeout: 15_000 });
    const pic = sheet(page).locator('[data-food-results] [data-thumb=img] canvas').first();
    await expect(pic).toBeVisible();
    return [await th.evaluate((e) => getComputedStyle(e).backgroundColor), await pic.evaluate((e) => getComputedStyle(e).filter)];
  };
  const [day, dayPic] = await tint('12:30');
  const [night, nightPic] = await tint('21:30');
  expect(night).toBe(day);
  expect([dayPic, nightPic]).toEqual(['none', 'none']);
});

// マイ食品 (the user: "create my own food and record its calories for future use in case there's a food not in the
// existing database"): a search that finds nothing offers 自分で作る, the typed text its name; 保存 goes on to its
// amount (by the serving: no weight, so no grams), logged at once; next time the search offers it, and its amount
// opens it (mine: its editor, 削除 asked twice).
test('マイ食品: made from a search that finds nothing (no weight), logged at once; offered next time, its amount opens the editor', async ({ page }) => {
  await openFood(page);
  const before = await kcalOf(page);
  const h2 = sheet(page).locator('.navbar h2');
  await sheet(page).locator('[data-add=l]').click();
  await sheet(page).locator('[data-food-q]').fill('会社の弁当');
  const none = sheet(page).locator('[data-food-none]');
  await expect(none).toBeVisible({ timeout: 15_000 }); // the catalog's first fetch, then nothing
  await expect(none.locator('.note')).toHaveText('「会社の弁当」は見つかりませんでした。自分で作って保存できます'); // one line of words
  await none.locator('[data-custom-make]').click();
  await expect(h2).toHaveText('新しいマイ食品');
  const lv = sheet(page).locator('[data-custom-level=edit]');
  const save = lv.locator('[data-custom-save]');
  await expectSlimFoot(page, '[data-custom-save]');
  await expect(lv.locator('[data-custom-n]')).toHaveValue('会社の弁当');
  await expect(lv.locator('[data-custom-u]')).toHaveValue(''); // 1食 its placeholder: typing 1杯 gives 1杯, not 1食1杯
  await expect(lv.locator('[data-custom-u]')).toHaveAttribute('placeholder', '1食');
  await expect(lv.locator('[data-custom-g]')).toHaveValue('');
  await expect(save).toHaveAttribute('aria-disabled', 'true'); // no kcal yet
  await expect(lv.locator('[data-custom-remove]')).toHaveCount(0);
  expect(await overflowOf(page)).toEqual([]);
  await lv.locator('[data-custom-k]').fill('６５０'); // full-width, as the Japanese keyboard types it
  await expect(save).toHaveAttribute('aria-disabled', 'false');
  await expect(save).toHaveText('保存して追加'); // made from a meal: saved and one serving logged, in one tap
  await save.click();

  // back in the meal's search, one serving (1食) of it added
  await expect(h2).toHaveText('昼ごはん');
  await expect(sheet(page).locator('[data-food-added] [data-added]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-food-added] [data-added] [data-pick=amount] option:checked')).toHaveText('1食');
  await sheet(page).locator('[data-food-finish]').click(); // 完了: the day

  await expect(h2).toHaveText('ごはん');
  await expect.poll(() => kcalOf(page)).toBe(before + 650);
  const row = sheet(page).locator('section[data-meal=l] [data-entry]').last();
  await expect(row).toContainText('会社の弁当');
  await expect(row.locator('.amt')).toHaveText('1食'); // never a nominal weight
  // tapped: its amount by the serving: by half servings (×0.5 saved: 「1食×0.5」, 325 kcal), no grams anywhere
  await row.click();
  await expect(sheet(page).locator('[data-grams]')).toHaveCount(0);
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toHaveText('1食');
  await expect(sheet(page).locator('[data-food-per]')).toHaveText(/^1食あたり/);
  await sheet(page).locator('[data-food-per]').click();
  await expect(sheet(page).locator('.amt .head .per')).toContainText('650 kcal');
  await expect(sheet(page).locator('.amt .head')).not.toContainText('100g');
  await sheet(page).locator('[data-step="1"]').click();
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('975'); // ×1.5
  await expect(sheet(page).locator('[data-amount-open]')).toHaveCount(0); // an entry: no opening its food
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-step="-1"]').click();
  await sheet(page).locator('[data-step="-1"]').click();
  await expect(sheet(page).locator('.mult')).toHaveText('×0.5'); // half a serving, the floor
  await expect(sheet(page).locator('[data-step="-1"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('325');
  await sheet(page).locator('[data-done]').click(); // 保存
  await expect(row.locator('.amt')).toHaveText('1食×0.5'); // in servings still
  await expect.poll(() => kcalOf(page)).toBe(before + 325);

  // the next search: under マイ食品 (all of them before anything is typed; the matching ones when typed)
  await sheet(page).locator('[data-add=d]').click();
  const mine = sheet(page).locator('[data-food-customs] [data-custom]', { hasText: '会社の弁当' });
  await expect(mine).toHaveCount(1);
  await sheet(page).locator('[data-food-q]').fill('弁当');
  await expect(mine).toBeVisible();
  await expect(mine).toContainText('650 kcal');
  await expect(sheet(page).locator('[data-food-results]')).toBeVisible({ timeout: 15_000 });
  await expect(sheet(page).locator('[data-food-found]')).toHaveText('食品'); // the catalog's rows under their own heading, after マイ食品
  await expect(sheet(page).locator('[data-custom-make]')).toHaveCount(0); // something found: the ＋ under the field only

  // its amount → my editor (保存 waits; 削除 at once, 取り消す in its banner), back to the search
  await amountOf(page, mine);
  await expect(sheet(page).locator('[data-amount-open]')).toHaveText('マイ食品を開く');
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-amount-open]').click();
  await expect(h2).toHaveText('マイ食品');
  await expect(lv.locator('[data-custom-k]')).toHaveValue('650');
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await lv.locator('[data-custom-remove]').click();
  await expect(h2).toHaveText('夜ごはん');
  await expect(mine).toHaveCount(0);
  await dlg(page).locator('.banner').getByRole('button', { name: '取り消す' }).click(); // made again, as it was
  await expect(mine).toHaveCount(1);
  await sheet(page).getByRole('button', { name: '戻る' }).click();
  await expect.poll(() => kcalOf(page)).toBe(before + 325); // the meal logged stays
});

// With a weight: made while picking a recipe's ingredient (the editor goes on to the ingredient's amount, by grams too),
// P/F/C typed; a weight too light for its kcal is refused before 保存; the recipe's totals include it.
test('マイ食品 with a weight, made while adding a recipe ingredient: P/F/C, its amount by grams, the recipe total includes it', async ({ page }) => {
  await openFood(page);
  const h2 = sheet(page).locator('.navbar h2');
  await sheet(page).locator('[data-add=l]').click();
  await sheet(page).locator('[data-recipe-new]').click();
  const rl = sheet(page).locator('[data-recipe-level=edit]');
  await rl.locator('[data-recipe-n]').fill('バーと ごはん');
  await sheet(page).locator('[data-recipe-add]').click();
  await expect(sheet(page).locator('[data-food-customs] [data-custom]')).toHaveCount(2); // the demo's, everyone's
  await expect(sheet(page).locator('[data-custom-new]')).toHaveAccessibleName('食品を作る'); // alone under the field
  expect(await overflowOf(page)).toEqual([]);
  await sheet(page).locator('[data-food-q]').fill('てづくりバー');
  const none = sheet(page).locator('[data-food-none]');
  await expect(none).toBeVisible({ timeout: 15_000 });
  await none.locator('[data-custom-make]').click();
  const lv = sheet(page).locator('[data-custom-level=edit]');
  const save = lv.locator('[data-custom-save]');
  await expect(lv.locator('[data-custom-n]')).toHaveValue('てづくりバー');
  await lv.locator('[data-custom-u]').fill('1本');
  await lv.locator('[data-custom-k]').fill('240');
  await lv.locator('[data-custom-g]').fill('10'); // 2,400 kcal per 100 g: no food is that dense
  await expect(lv.locator('[data-custom-g]')).toHaveAttribute('aria-invalid', 'true');
  await expect(lv.locator('[data-custom-g-hint]')).toContainText('多すぎます');
  await expect(lv.locator('[data-custom-g-hint]')).toHaveCSS('color', 'rgb(173, 63, 43)'); // --coral-text (the fill --c-coral read 2.2:1)
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await lv.locator('[data-custom-g]').fill('１２０');
  await lv.locator('[data-custom-nut=p]').fill('20');
  await lv.locator('[data-custom-nut=fa]').fill('8');
  await lv.locator('[data-custom-nut=c]').fill('22.5');
  await expect(lv.locator('[data-custom-g]')).toHaveAttribute('aria-invalid', 'false');
  expect(await overflowOf(page)).toEqual([]);
  await save.click();

  // the ingredient's amount: its serving (with its weight), 100g, the grams field
  await expect(h2).toHaveText('材料');
  await expect(sheet(page).locator('.chip[aria-pressed=true]')).toHaveText('1本120g');
  await expect(sheet(page).locator('[data-portion="100g"]')).toHaveCount(1);
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('120');
  await expect(sheet(page).locator('[data-food-live] .k')).toContainText('240');
  await expect(sheet(page).locator('[data-food-live]')).toContainText('20.0');
  await expect(sheet(page).locator('[data-pick-meal]')).toHaveCount(0);
  await sheet(page).locator('[data-done]').click();
  await expect(h2).toHaveText('材料を追加'); // back to the ingredient search's trip; 完了: the recipe
  await sheet(page).locator('[data-food-finish]').click();

  await expect(h2).toHaveText('新しいレシピ');
  await expect(rl.locator('[data-recipe-n]')).toHaveValue('バーと ごはん'); // the draft kept across the levels
  await expect(rl.locator('[data-recipe-item]')).toHaveCount(1);
  await expect(rl.locator('[data-recipe-item]').first()).toContainText('てづくりバー');
  await expect(rl.locator('[data-recipe-item]').first()).toContainText('1本（120g）');
  await expect(rl.locator('[data-recipe-live-total]')).toHaveText('全部で 240 kcal（120g） · 2人前なので 1人前は 120 kcal');
  await expect(rl.locator('[data-recipe-live-per]')).toHaveText('120 kcal'); // 2人前
  await rl.locator('[data-recipe-save]').click();
  // back in the meal's search: the recipe (a serving's kcal), and the custom food with its weight
  await expect(h2).toHaveText('昼ごはん');
  await popped(page);
  await expect(sheet(page).locator('[data-food-recipes] [data-recipe]', { hasText: 'バーと ごはん' })).toContainText('120 kcal');
  await expect(sheet(page).locator('[data-food-customs] [data-custom]', { hasText: 'てづくりバー' })).toContainText('1本（120g）');
});

// Everyone's: うめ's phone finds ウェイ's 社食の日替わり定食 in a meal's search; its amount opens it in the editor (hers
// to edit too, no 削除: e2e/food-shared.spec.ts), whose ‹ comes back to the amount; logged (by the serving) and copied
// (a custom food of うめ's own, in the editor); ウェイ's phone sees うめ's おにぎり (by weight) in its search.
test('マイ食品: someone else’s opens in the editor from its amount (no 削除), logged and copied; the partner’s are in the search', async ({ page }) => {
  await openFood(page, { as: 'B' });
  const before = await kcalOf(page);
  const h2 = sheet(page).locator('.navbar h2');
  await sheet(page).locator('[data-add=l]').click();
  const teishoku = sheet(page).locator('[data-food-customs] [data-custom]', { hasText: '社食の日替わり定食' });
  await expect(teishoku).toHaveCount(1);
  await expect(teishoku).toContainText('1個');
  await amountOf(page, teishoku);
  await sheet(page).locator('[data-amount-open]').click();
  const view = sheet(page).locator('[data-custom-level=edit]');
  await expect(view.locator('[data-custom-n]')).toHaveValue('社食の日替わり定食');
  await expect(view).toContainText('のマイ食品');
  await expect(view.locator('[data-custom-k]')).toHaveValue('650');
  await expect(view.locator('[data-custom-remove]')).toHaveCount(0);
  expect(await overflowOf(page)).toEqual([]);

  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: its amount
  await expect(h2).toHaveText('量');
  await expect(sheet(page).locator('[data-grams]')).toHaveCount(0);
  await expect(sheet(page).locator('[data-pick-meal=l]')).toHaveAttribute('aria-pressed', 'true');
  await sheet(page).locator('[data-done]').click();
  await sheet(page).locator('[data-food-finish]').click(); // 完了: the day
  await expect(h2).toHaveText('ごはん');
  await expect.poll(() => kcalOf(page)).toBe(before + 650);
  await expect(sheet(page).locator('section[data-meal=l] [data-entry]').last()).toContainText('社食の日替わり定食');
  await expect(sheet(page).locator('section[data-meal=l] [data-entry] .amt').last()).toHaveText('1個');

  // the copy: うめ's own, in the editor (削除 there), in the search beside ウェイ's
  // docked low, the banner covers the search's rows: swiped away (with an undo, a swipe down ends it: Toast.svelte),
  // not waited out (2.6 s, 2 s more after a pointer rests on it)
  const banner = dlg(page).locator('.banner');
  if (await banner.count()) {
    const bb = (await banner.boundingBox())!;
    await page.mouse.move(bb.x + bb.width / 3, bb.y + bb.height / 2);
    await page.mouse.down();
    await page.mouse.move(bb.x + bb.width / 3, bb.y + bb.height / 2 + 24, { steps: 3 });
    await page.mouse.up();
    await page.mouse.move(0, 0);
  }
  await expect(banner).toHaveCount(0);
  await sheet(page).locator('[data-add=d]').click();
  await amountOf(page, teishoku);
  await sheet(page).locator('[data-amount-open]').click();
  await view.locator('[data-custom-copy]').click();
  const lv = sheet(page).locator('[data-custom-level=edit]');
  await expect(lv.locator('[data-custom-n]')).toHaveValue('社食の日替わり定食');
  await expect(lv.locator('[data-custom-k]')).toHaveValue('650');
  await expect(lv.locator('[data-custom-remove]')).toHaveCount(1);
  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: the amount
  await sheet(page).getByRole('button', { name: '戻る' }).click(); // ‹: the search
  await expect(teishoku).toHaveCount(2);

  // ウェイ's phone: うめ's おにぎり in a meal's search, by weight (its serving and 100g)
  await openFood(page);
  await sheet(page).locator('[data-add=s]').click();
  await sheet(page).locator('[data-food-q]').fill('おにぎり');
  const oni = sheet(page).locator('[data-food-customs] [data-custom]', { hasText: '手作りおにぎり（鮭）' });
  await expect(oni).toContainText('1個（110g）');
  await oni.click(); // opened in place: by weight
  await settled(page);
  await expect(sheet(page).locator('[data-grams]')).toHaveValue('110');
  await expect(sheet(page).locator('[data-food-open-kcal]')).toHaveText('180 kcal');
});

// Several foods a trip (the user approved, 2026-11-05: "after 追加, stay in the meal's search"): a row's own ＋ logs
// it as it comes (its default portion), the field cleared and focused for the next; 追加 of a row opened in place stays
// to the search too; the trip's foods are listed under the field, ✕ takes one back; 完了 → the day.
test('several foods a trip: a row’s ＋ logs it at once, 追加 in place stays in the search, ✕ takes one back, 完了 ends it', async ({ page }) => {
  await openFood(page);
  const s = sheet(page);
  const dinner = s.locator('section[data-meal=d] [data-entry]');
  const n0 = await dinner.count();
  await s.locator('[data-add=d]').click();
  const q = s.locator('[data-food-q]');
  const added = s.locator('[data-food-added] [data-added]');
  await expect(s.locator('[data-food-added]')).toHaveCount(0); // nothing yet
  await q.fill('ごはん');
  const quickOf = (id: string) => s.locator(`[data-food-results] li:has([data-item="${id}"]) [data-quick]`);
  await expect(quickOf('mext:01088')).toBeVisible({ timeout: 15_000 });
  await expect(quickOf('mext:01088')).toHaveAttribute('aria-label', '「ごはん（精白米）」をそのまま追加');
  await quickOf('mext:01088').click();
  await expect(added).toHaveCount(1);
  await expect(q).toHaveValue('');
  await expect(q).toBeFocused(); // in the tap: the keyboard stays up
  await expect(added.first()).toContainText('茶碗1杯（150g）');
  await q.fill('みそ汁');
  await quickOf('dishes:miso-tofu-wakame').click();
  await expect(added).toHaveCount(2);
  // one set up in place: its 追加 stays here, the field cleared and focused
  await q.fill('卵');
  await s.locator('[data-food-results] [data-item="mext:12004"]').click();
  await settled(page);
  await s.locator('[data-step="1"]').click();
  await s.locator('[data-food-open-add]').click();
  await expect(s.locator('.navbar h2')).toHaveText('夜ごはん');
  await expect(added).toHaveCount(3);
  await expect(added.last()).toContainText('1個（M）×1.5（75g）');
  await expect(q).toBeFocused();
  await expect(s.locator('[data-food-added] h3')).toHaveText('追加したもの（3）');
  expect(await overflowOf(page)).toEqual([]);
  // ✕: taken back (it was only just logged)
  await s.locator('[data-food-added] [data-unadd]').nth(1).click();
  await expect(added).toHaveCount(2);
  await expect(s.locator('[data-food-added]')).not.toContainText('味噌汁');
  await s.locator('[data-food-finish]').click();
  await expect(s.locator('.navbar h2')).toHaveText('ごはん');
  await expect(dinner).toHaveCount(n0 + 2);
  await expect(dinner.nth(n0)).toContainText('ごはん（精白米）');
  await expect(dinner.nth(n0 + 1)).toContainText('卵（全卵・生）');
});

/** `first` clicked, then さいきん's ＋ as soon as it's there (a microtask or so after the click): a double tap inside
 *  FoodSearch's QUICK_HOLD_MS (350 ms); false when the second ＋ never came. (A frame apart was over 350 ms on a loaded
 *  WebKit runner: the second logged too.) */
const doubleTap = (page: Page, first: string) => dlg(page).evaluate(async (d, first) => {
  d.querySelector<HTMLElement>(first)!.click();
  let qa: HTMLElement | null = null;
  // (Svelte's flush is a microtask: a few of those, then a task at a time)
  for (let i = 0; !qa && i < 40; i++) {
    await (i < 3 ? Promise.resolve() : new Promise((r) => setTimeout(r)));
    qa = d.querySelector<HTMLElement>('[data-food-recent] [data-quick]');
  }
  qa?.click();
  return !!qa;
}, first);

// Review 4: a row's ＋ tapped twice fast logs one food: the clear swaps in さいきん, its first row the food just added
// with its own ＋ under the finger; anything typed meanwhile is a new tap. The ingredient trip's ✕ takes out that one
// (each its own id, not its index).
test('a fast second ＋ is held (after a row’s ＋ or its 追加), a typed one isn’t; the ingredient trip’s ✕ takes out that one', async ({ page }) => {
  await openFood(page);
  const s = sheet(page);
  const q = s.locator('[data-food-q]');
  const added = s.locator('[data-food-added] [data-added]');
  await s.locator('[data-add=d]').click();
  await q.fill('ごはん');
  await expect(s.locator('[data-food-results] li:has([data-item="mext:01088"]) [data-quick]')).toBeVisible({ timeout: 15_000 });
  // the two clicks a moment apart (a double tap): the second on さいきん's ＋, there by then
  expect(await doubleTap(page, '[data-food-results] li:has([data-item="mext:01088"]) [data-quick]')).toBe(true);
  await expect(added).toHaveCount(1);
  // a row opened in place: its 追加 and, a frame later, さいきん's ＋ under the finger: held the same (review 5)
  await q.fill('ごはん');
  await s.locator('[data-food-results] [data-item="mext:01088"]').click();
  await settled(page);
  expect(await doubleTap(page, '[data-food-open-add]')).toBe(true);
  await expect(added).toHaveCount(2);
  await q.fill('みそ汁');
  await s.locator('[data-food-results] li:has([data-item="dishes:miso-tofu-wakame"]) [data-quick]').click();
  await expect(added).toHaveCount(3);
  await s.locator('[data-food-finish]').click();

  // a recipe's ingredients: three by ＋, the middle one's ✕
  await s.locator('[data-add=l]').click();
  await s.locator('[data-recipe-new]').click();
  await s.locator('[data-recipe-add]').click();
  for (const [w, id] of [['ごはん', 'mext:01088'], ['みそ汁', 'dishes:miso-tofu-wakame'], ['卵', 'mext:12004']]) {
    await q.fill(w);
    await s.locator(`[data-food-results] li:has([data-item="${id}"]) [data-quick]`).click({ timeout: 15_000 });
  }
  await expect(added).toHaveCount(3);
  const ids = await added.evaluateAll((els) => els.map((e) => e.getAttribute('data-added')));
  await added.nth(1).locator('[data-unadd]').click();
  await expect(added).toHaveCount(2);
  expect(await added.evaluateAll((els) => els.map((e) => e.getAttribute('data-added')))).toEqual([ids[0], ids[2]]);
  await expect(added.nth(1)).toContainText('卵');
  await s.locator('[data-food-finish]').click();
  await expect(s.locator('[data-recipe-level=edit] [data-recipe-item]')).toHaveCount(2);
});

// Review 4: opened before the catalog is in (slow, offline), a row in place and a recipe take the catalog's once it
// comes: さいきん's ごはん its portions (茶碗1杯 alone, as logged, till then), the recipe's ingredients their tiles.
async function catalogHeld(page: Page) {
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  await page.route('**/food/index.json*', async (r) => { await held; await r.continue(); });
  await openFood(page);
  await sheet(page).locator('[data-add=d]').click();
  return release;
}
test('opened before the catalog is in: the row in place takes its portions when it comes', async ({ page }) => {
  const release = await catalogHeld(page);
  const s = sheet(page);
  await s.locator('[data-food-recent] [data-item="mext:01088"]').click();
  const portions = s.locator('[data-food-open] [data-portion]');
  await expect(portions.first()).toBeVisible();
  const before = await portions.count();
  release();
  await expect.poll(() => portions.count(), { timeout: 15_000 }).toBeGreaterThan(before);
});
test('opened before the catalog is in: the recipe’s ingredients take their tiles when it comes', async ({ page }) => {
  const release = await catalogHeld(page);
  const s = sheet(page);
  await s.locator('[data-food-recipes] [data-recipe]').first().click();
  await s.locator('[data-amount-open]').click(); // its amount → the recipe
  const tiles = s.locator('[data-recipe-items] [data-thumb]');
  await expect(tiles.first()).toBeVisible();
  const known = () => tiles.evaluateAll((els) => els.filter((e) => e.getAttribute('data-cat') && e.getAttribute('data-cat') !== 'その他').length);
  const before = await known();
  release();
  await expect.poll(known, { timeout: 15_000 }).toBeGreaterThan(before);
});

// A row opened in place (the user, 2026-11-07: "see and configure settings right away instead of having to add first
// and then edit"; docs/design.md "Gohan" Search): a food row's tap opens the amount's controls under it, kept on the
// screen (its own ＋ hidden meanwhile); 焼き ×2 there and 追加 logs 180 g, 558 kcal on this trip, the field cleared and
// focused; くわしく › opens the amount level at what was set (‹ back to the search as left); one row at a time, closed by Esc (the sheet stays), its row again or a new query; ＋ still
// logs in one tap. 豚ロース 焼き ×2 + ごはん 大盛り in one trip: 10 taps (×1.5 on the way to ×2), no level.
test('a row opened in place: 焼き ×2 and 追加 in the search, its ＋ hidden; くわしく carries it, ‹ keeps it; one at a time; Esc; ＋ still one tap', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await openFood(page);
  const s = sheet(page);
  const q = s.locator('[data-food-q]');
  const added = s.locator('[data-food-added] [data-added]');
  const box = s.locator('[data-food-open]');
  const c = { taps: 0 };
  const tap = async (l: Locator) => { c.taps++; await l.click({ timeout: 15_000 }); };
  await tap(s.locator('[data-add=d]'));
  await q.fill('豚ロース');
  const pork = s.locator('[data-food-results] [data-item="mext:11123"]');
  await tap(pork);
  await settled(page);
  await expect(pork).toHaveAttribute('aria-expanded', 'true');
  await expect(box).toHaveCount(1);
  await expect(q).not.toBeFocused(); // the keyboard down: room for it
  await expect(s.locator('.navbar h2')).toHaveText('夜ごはん'); // no level
  await tap(box.locator('[data-state=焼き]'));
  await tap(box.locator('[data-step="1"]'));
  await tap(box.locator('[data-step="1"]')); // ×1.5, ×2
  await expect(box.locator('.mult')).toHaveText('×2');
  await expect(box.locator('[data-grams]')).toHaveValue('180');
  const add = s.locator('[data-food-open-add]');
  await expect(add).toBeInViewport({ ratio: 1 }); // kept on the screen
  await expect(add).toContainText('558 kcal');
  await expect(pork.locator('.kc:not(.lk)')).toBeHidden(); // the row's own 生 298 kcal steps aside: nothing contradicts
  await expect(pork.locator('[data-food-open-row-kcal]')).toHaveText('558 kcal'); // the live one in its place
  await expect(pork.locator('[data-states]')).toBeHidden();
  // one add for an open row: its own ＋ (the default portion) hidden, back once it's closed
  const porkPlus = s.locator('[data-food-results] li:has([data-item="mext:11123"]) [data-quick]');
  await expect(porkPlus).toBeHidden();
  await expect(s.locator('[data-food-open-more]')).toHaveText('詳しく›');
  await expect(s.locator('[data-food-open-more]')).toHaveAccessibleName('豚ロース 脂身つき 焼きを詳しく見る');
  await expect(box.locator('[data-food-open-live] dt')).toHaveText(['たんぱく質', '脂質', '炭水化物', '塩分']); // (no fibre: 0)
  await tap(add);
  await expect(added).toHaveCount(1);
  await expect(added.first()).toContainText('豚ロース 脂身つき 焼き');
  await expect(added.first()).toContainText('1枚（とんかつ用）×2（180g）');
  await expect(added.first()).toContainText('558 kcal');
  await expect(box).toHaveCount(0);
  await expect(q).toHaveValue('');
  await expect(q).toBeFocused(); // in the tap: the keyboard up for the next food
  await q.fill('ごはん');
  const rice = s.locator('[data-food-results] [data-item="mext:01088"]');
  await tap(rice);
  await settled(page);
  await tap(box.locator('[data-portion=大盛り]'));
  await expect(add).toContainText('390 kcal');
  await tap(add);
  await tap(s.locator('[data-food-finish]'));
  expect(c.taps).toBe(10);
  await popped(page);
  const dinner = s.locator('section[data-meal=d] [data-entry]');
  await expect(dinner.filter({ hasText: '豚ロース 脂身つき 焼き' })).toContainText('558');
  await expect(dinner.filter({ hasText: 'ごはん（精白米）' })).toContainText('大盛り（250g）');

  // くわしく ›: the amount level at what was set (the state, ×2, the grams, the meal); its 追加 says the kcal too
  await s.locator('[data-add=d]').click();
  await q.fill('豚ロース');
  await pork.click({ timeout: 15_000 });
  await settled(page);
  await box.locator('[data-state=焼き]').click();
  await box.locator('[data-step="1"]').click();
  await box.locator('[data-step="1"]').click();
  await s.locator('[data-food-open-more]').click();
  await expect(s.locator('.card.head h3')).toHaveText('豚ロース 脂身つき 焼き');
  await expect(s.locator('[data-food-live] .k')).toContainText('558');
  await expect(s.locator('.mult')).toHaveText('×2');
  await expect(s.locator('[data-grams]')).toHaveValue('180');
  await expect(s.locator('[data-pick-meal=d]')).toHaveAttribute('aria-pressed', 'true');
  await expect(s.locator('[data-done]')).toHaveText('追加 558 kcal');
  await s.getByRole('button', { name: '戻る' }).click();
  // ‹: the search as it was left: the query, the row open at what was set, the focus on its くわしく
  await expect(q).toHaveValue('豚ロース');
  await expect(pork).toHaveAttribute('aria-expanded', 'true');
  await expect(box.locator('[data-state=焼き]')).toHaveAttribute('aria-pressed', 'true');
  await expect(box.locator('[data-grams]')).toHaveValue('180');
  await expect(s.locator('[data-food-open-more]')).toBeFocused();

  // one at a time; its row again, Esc (the sheet stays) and a new query close it
  const lean = s.locator('[data-food-results] button.it').nth(1);
  await lean.click();
  await settled(page);
  await expect(box).toHaveCount(1);
  await expect(pork).toHaveAttribute('aria-expanded', 'false');
  await expect(lean).toHaveAttribute('aria-expanded', 'true');
  await expect(porkPlus).toBeVisible(); // its row closed: its ＋ back
  await lean.click();
  await expect(box).toHaveCount(0);
  await pork.click();
  await settled(page);
  await expect(box).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await pork.click();
  await q.fill('ごはん');
  await expect(box).toHaveCount(0);

  // ＋ still logs as it comes, in one tap, nothing opened
  await s.locator('[data-food-results] li:has([data-item="mext:01088"]) [data-quick]').click();
  await expect(added).toHaveCount(1);
  await expect(added.first()).toContainText('茶碗1杯（150g）');
  await expect(box).toHaveCount(0);
});

// ‹ from a level over the search finds it as it was left (the user, 2026-11-14: the search term was gone after a
// food's details): the query, the scroll, the row open at what was set, the focus on what opened the level; the
// recipe's ingredient search too. A food logged from it starts it afresh (its field cleared: the row-opened test).
test('‹ from くわしく keeps the search: query, scroll, open row and focus; the ingredient search keeps its query', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await openFood(page);
  const s = sheet(page);
  const q = s.locator('[data-food-q]');
  const sc = dlg(page).locator('[data-food-sheet]');
  await s.locator('[data-add=l]').click();
  await q.fill('牛丼');
  const rows = s.locator('[data-food-results] > li > button.it');
  await expect(rows.nth(12)).toBeVisible({ timeout: 15_000 });
  await expect(s.locator('[data-food-pending]')).toHaveCount(0, { timeout: 15_000 }); // (one come in later: the next test)
  await rows.nth(12).scrollIntoViewIfNeeded();
  await rows.nth(12).click();
  await settled(page);
  const open = s.locator('[data-food-open]');
  await expect(open).toHaveCount(1);
  const id = await open.getAttribute('data-food-open');
  await expect.poll(() => sc.evaluate((e) => e.scrollTop)).toBeGreaterThan(400); // (its scroll under the field, smooth)
  await settled(page);
  const top = await sc.evaluate((e) => e.scrollTop);
  await open.locator('[data-step="1"]').click(); // ×1.5
  const at = (await open.boundingBox())!;
  await s.locator('[data-food-open-more]').click();
  await expect(s.locator('[data-food-q]')).toHaveCount(0); // the amount level
  await expect(s.locator('.mult')).toHaveText('×1.5');
  await s.getByRole('button', { name: '戻る' }).click();
  await expect(q).toHaveValue('牛丼');
  await expect(open).toHaveAttribute('data-food-open', id!);
  await expect(open.locator('.mult')).toHaveText('×1.5');
  await expect(s.locator('[data-food-open-more]')).toBeFocused();
  await settled(page);
  expect(Math.abs((await sc.evaluate((e) => e.scrollTop)) - top)).toBeLessThan(2);
  expect(Math.abs((await open.boundingBox())!.y - at.y)).toBeLessThan(2); // the row where it was

  // the recipe's ingredient search: a row's amount, ‹, the query still there and the focus on that row
  await s.getByRole('button', { name: '戻る' }).click();
  await s.locator('[data-add=l]').click();
  await s.locator('[data-recipe-new]').click();
  await s.locator('[data-recipe-add]').click();
  await q.fill('ごはん');
  const rice = s.locator('[data-food-results] [data-item="mext:01088"]');
  await rice.click({ timeout: 15_000 });
  await expect(s.locator('[data-grams]')).toBeVisible();
  await s.getByRole('button', { name: '戻る' }).click();
  await expect(q).toHaveValue('ごはん');
  await expect(rice).toBeFocused();
});

// The chain menus come in while くわしく is open (CI, 2026-11-14: the row 42 px lower after ‹): their shop chips go over
// the rows, and ‹ still finds the row where it was on the screen, the chips above it; come in after ‹, it stays too. (The
// chain menus a fixture of a few, so once the parser is let go they're in: e2e/fixtures/kalori.json.)
for (const late of [false, true]) test(`‹ from くわしく: the chain menus come in ${late ? 'after ‹' : 'meanwhile'}, the row where it was`, async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  const DATA = readFileSync(new URL('./fixtures/kalori.json', import.meta.url), 'utf8');
  await page.route(/\/food\/kalori\.json(\?|$)/, async (r) => { await held; await r.fulfill({ status: 200, contentType: 'application/json', body: DATA }); });
  await page.setViewportSize({ width: 393, height: 852 });
  await openFood(page);
  const s = sheet(page);
  const q = s.locator('[data-food-q]');
  await s.locator('[data-add=l]').click();
  await q.fill('カレー');
  const rows = s.locator('[data-food-results] > li > button.it');
  await expect(rows.nth(12)).toBeVisible({ timeout: 15_000 });
  await expect(s.locator('[data-food-shops]')).toHaveCount(0); // (no chain menus yet: no shop chips)
  await rows.nth(12).scrollIntoViewIfNeeded();
  await rows.nth(12).click();
  const open = s.locator('[data-food-open]');
  await expect(open).toBeInViewport({ ratio: 1 });
  await settled(page);
  const at = (await open.boundingBox())!.y;
  const parser = page.workers().find((w) => w.url().includes('dataset.worker'))!;
  const done = new Promise((ok) => parser.once('close', ok));
  await s.locator('[data-food-open-more]').click();
  await expect(s.locator('[data-food-q]')).toHaveCount(0);
  const come = async () => {
    release();
    await done; // (the chain menus in: the parser let go with nothing left to parse)
  };
  if (!late) await come();
  await s.getByRole('button', { name: '戻る' }).click();
  if (late) {
    await expect(s.locator('[data-food-shops]')).toHaveCount(0);
    await settled(page);
    await come();
  }
  await expect(s.locator('[data-food-shops]')).toBeVisible();
  await expect(s.locator('[data-food-open-more]')).toBeFocused();
  // (the row back where it was once the list's last layout is in: a loaded runner's WebKit laid the chips' row out a
  // frame after the scroll was put back, the row 6 px low for a moment)
  await expect.poll(async () => Math.abs((await open.boundingBox())!.y - at)).toBeLessThan(2);
});

// The balance views (docs/design.md "Gohan", the food review's approved features): each meal's protein chip (the leaf's at
// a third of the day's goal), the day's PFC balance against the 食事摂取基準's ranges, グラフ's average day over its range, and the fibre
// card with its goal (from the profile: ウェイ, a man of 35, 22 g).
test('the balance views: a meal’s protein chip, the PFC bar, the period’s average, fibre with its goal', async ({ page }) => {
  await openFood(page);
  const s = sheet(page);
  // each entry of the day with its 40px picture box (its picture, else its category's tile), the row no taller for it
  const th = s.locator('[data-meal] [data-entry] [data-thumb]');
  expect(await th.count()).toBe(await s.locator('[data-meal] [data-entry]').count());
  expect((await th.first().boundingBox())!.width).toBe(40);
  // each meal with entries has its protein, green once at the per-meal target
  const chips = s.locator('[data-meal] [data-meal-protein]');
  expect(await chips.count()).toBeGreaterThan(0);
  for (const c of await chips.all()) {
    const n = Number(await c.getAttribute('data-meal-protein'));
    const aim = Number(await c.getAttribute('data-aim'));
    await expect(c).toHaveText(`たんぱく質 ${Math.round(n)}g`);
    expect([aim, (await c.getAttribute('data-met')) === ''].join()).toBe([aim, n >= aim].join());
  }
  // the breakfast (いつもの: rice and natto, 11.6 g) is under ウェイ's per-meal aim
  await expect(s.locator('section[data-meal=b] [data-meal-protein]')).toHaveText(/^たんぱく質 12g/);
  await expect(s.locator('section[data-meal=b] [data-meal-protein]')).not.toHaveAttribute('data-met');
  // the day's PFC: three shares adding up to 100 %, each against its range
  const pfc = s.locator('[data-food-summary] [data-pfc=day]');
  await expect(pfc.locator('[data-pfc-of]')).toHaveCount(3);
  const pcts = await pfc.locator('.bar i').evaluateAll((is) => is.map((i) => Number(i.getAttribute('data-pct'))));
  expect(Math.abs(pcts.reduce((a, b) => a + b, 0) - 100)).toBeLessThanOrEqual(2);
  await expect(pfc.locator('[data-pfc-of=p] small')).toContainText('13〜20%');
  await expect(pfc.locator('[data-pfc-of=fa] small')).toContainText('20〜30%');
  await expect(pfc.locator('[data-pfc-of=c] small')).toContainText('50〜65%');
  await expect(pfc.locator('.bar')).toHaveAttribute('aria-label', /^たんぱく質 \d+%、脂質 \d+%、炭水化物 \d+%$/);
  // fibre: the day's tile with its default goal (the 食事摂取基準's by the profile)
  await expect(s.locator('[data-food-summary] [data-nutrient=fi] small')).toHaveText(/^目標 22\sg\s以上$/);
  expect(await overflowOf(page)).toEqual([]);

  // グラフ: on top the range's average day (its finished days, to yesterday: 記録 n日), with its own PFC bar; a longer
  // period's from further back, still to yesterday (きろく has none)
  await expect(s.locator('[data-food-avg]')).toHaveCount(0);
  await s.locator('[data-tab=chart]').click();
  const avg = s.locator('[data-food-avg]');
  await expect(avg.locator('h3')).toHaveText('1日平均');
  await expect(avg.locator('[data-avg-range]')).toHaveText(/^10\/29〜11\/3 · [1-6]日分$/);
  await expect(avg.locator('[data-avg-kcal]')).toHaveText(/^[\d,]+ kcal$/);
  await expect(avg.locator('[data-pfc=avg] [data-pfc-of]')).toHaveCount(3);
  await s.locator('select[data-pick=period]').selectOption('month');
  await expect(avg.locator('[data-avg-range]')).toHaveText(/^10\/\d+〜11\/3 · \d+日分$/);
  await expect(avg.locator('[data-avg-range]')).not.toHaveText(/^10\/29〜/);
  await s.locator('select[data-pick=period]').selectOption('week');
  // fibre at least its default; no alcohol card (not tracked)
  const fi = s.locator('[data-food-chart=fi]');
  await expect(fi.locator('button[data-goal]')).toHaveText('目標 22 g 以上');
  await expect(fi.locator('path.bar')).toHaveCount(4);
  await expect(fi.locator('path.goal')).toHaveCount(1);
  await expect(s.locator('[data-food-chart=al]')).toHaveCount(0);
  // fibre's goal set in place: whole grams, 5–60
  await fi.locator('button[data-goal]').click();
  const tray = fi.locator('form.tray');
  await expect(tray).toContainText('食物繊維の目標（1日）');
  await tray.getByRole('textbox').fill('25');
  await tray.getByRole('button', { name: '決定' }).click();
  await expect(fi.locator('button[data-goal]')).toHaveText('目標 25 g 以上');
  await s.locator('[data-tab=log]').click();
  await expect(s.locator('[data-food-summary] [data-nutrient=fi] small')).toHaveText(/^目標 25\sg\s以上$/);
});

// Copy a meal (the user approved, 2026-11-05): on my day an empty meal offers 「昨日と同じ」 (my own the day
// before) and 「〇〇と おなじ」 (another's that day: everyone sees every meal, so the guest too), each with what it holds;
// one tap copies it in as new entries of mine, its banner's 取り消す takes them out again.
test('copy a meal: the members’ on the guest’s phone, 昨日と同じ on mine; one tap, new entries of mine; とりけす', async ({ page }) => {
  await openFood(page, { as: 'G' });
  const s = sheet(page);
  const lunch = s.locator('section[data-meal=l]');
  await expect(lunch.locator('[data-entry]')).toHaveCount(0);
  await expect(lunch.locator('[data-copy]')).toHaveCount(2); // ウェイ's and うめ's lunches; no day before of its own
  const a = lunch.locator('[data-copy=A]');
  await expect(a).toContainText('と同じ');
  await expect(a).toContainText(/1品 · \d+ kcal/);
  expect(await overflowOf(page)).toEqual([]);
  const before = await kcalOf(page).catch(() => 0);

  await a.click();
  await expect(lunch.locator('[data-entry]')).toHaveCount(1);
  await expect(lunch.locator('[data-entry]')).toContainText('カレーライス（チキン）');
  await expect(lunch.locator('[data-copy]')).toHaveCount(0); // not empty any more
  const banner = dlg(page).locator('.banner');
  await expect(banner).toContainText('昼ごはんに1品コピーしました');
  await expect.poll(() => kcalOf(page)).toBeGreaterThan(before);
  await banner.getByRole('button', { name: '取り消す' }).click();
  await expect(lunch.locator('[data-entry]')).toHaveCount(0);

  await lunch.locator('[data-copy=B]').click();
  await expect(lunch.locator('[data-entry]')).toContainText('おにぎり（鮭）');
  // mine: it opens its amount (保存 / 削除)
  await lunch.locator('[data-entry]').click();
  await expect(s.locator('[data-done]')).toHaveText('保存');
  await s.getByRole('button', { name: '戻る' }).click();
  // うめ's day is untouched, read-only, nothing to copy there
  await s.locator('select[data-pick=who]').selectOption('B');
  await expect(s.locator('section[data-meal=l] [data-entry]')).toHaveCount(1);
  await expect(s.locator('[data-copy]')).toHaveCount(0);

  // my own the day before: ウェイ's dinner yesterday (焼き鮭定食)
  await openFood(page);
  const dinner = sheet(page).locator('section[data-meal=d]');
  await expect(dinner.locator('[data-entry]')).toHaveCount(0);
  const prev = dinner.locator('[data-copy=prev]');
  await expect(prev).toContainText('昨日と同じ');
  await prev.click();
  await expect(dinner.locator('[data-entry]')).toHaveCount(1);
  await expect(dinner.locator('[data-entry]')).toContainText('焼き鮭定食');
});

// 最新の値にする (docs/design.md "Gohan"): the food data fixed since an entry was logged (here: the shipped dishes.json
// served with カレーライス（チキン） at 150 kcal / 100 g, not the 143 the demo's lunch was logged with). My day offers its
// entries' foods as they are now, one link (「この日の記録を最新の値にする（n件）」); a tap re-snapshots them (ordinary
// edits); nothing changes by itself; anyone else's day never offers it.
test('最新の値にする: a day whose entry’s food was corrected since offers its values now; a tap takes them, mine only', async ({ page }) => {
  await page.route('**/food/dishes.json*', async (route) => {
    const res = await route.fetch();
    // (by column: scripts/food-data.ts, ids without their idPrefix)
    const d = (await res.json()) as { idPrefix: string; cols: { id: string[]; kcal: number[] } };
    const at = d.cols.id.indexOf('curry-chicken');
    expect([d.idPrefix, at >= 0]).toEqual(['dishes:', true]);
    d.cols.kcal[at] = 150;
    await route.fulfill({ response: res, json: d });
  });
  await openFood(page);
  const s = sheet(page);
  const before = await kcalOf(page);
  const lunch = s.locator('section[data-meal=l]');
  const curry = lunch.locator('[data-entry]', { hasText: 'カレーライス（チキン）' });
  await expect(curry).toContainText('729');
  // the catalogue comes a moment after the day: only the corrected food offers it
  const fresh = s.locator('[data-day-fresh]');
  await expect(fresh).toHaveText('この日の記録を最新の値にする（1件）', { timeout: 15_000 });
  await s.locator('[data-day-fresh-go]').click();
  await expect(dlg(page).getByRole('status')).toContainText('1件を最新の値にしました');
  await expect(curry).toContainText('765');
  await expect(fresh).toHaveCount(0);
  expect(await kcalOf(page)).toBe(before + 36);
  // the partner's day: read-only, never offered (only the owner edits an entry)
  await s.locator('select[data-pick=who]').selectOption('B');
  await expect(s.locator('[data-food-summary]')).toHaveClass(/pB/);
  await expect(s.locator('[data-entry]').first()).toBeVisible();
  await expect(fresh).toHaveCount(0);
});

// クイック (the user approved, 2026-11-05: "kcal and protein only, for eating out"): from 見つかりませんでした's
// カロリーだけ記録 (its form: the query its name, クイック if blank, kcal needed, the nutrients optional; the ⚡ chip folded
// into it, food review 11/19: never used) or a kcal typed in the search (its ＋ logs it at once); one entry by the
// serving, no マイ食品 saved.
test('クイック: the form from カロリーだけ記録 (the query its name, kcal, protein), a kcal typed logged at once; one entry each, no マイ食品', async ({ page }) => {
  await openFood(page);
  const s = sheet(page);
  const h2 = s.locator('.navbar h2');
  const before = await kcalOf(page);
  await s.locator('[data-add=d]').click();
  await s.locator('[data-food-q]').fill('ぽこぺん亭');
  await expect(s.locator('[data-food-none]')).toBeVisible({ timeout: 15_000 });
  await s.locator('[data-food-none] [data-quick-new]').click();
  await expect(h2).toHaveText('カロリーだけ記録');
  const lv = s.locator('[data-custom-level=quick]');
  await expect(lv.locator('[data-custom-k]')).toBeFocused(); // in the tap: the number pad comes up
  await expect(lv.locator('[data-custom-n]')).toHaveValue('ぽこぺん亭');
  await expect(lv.locator('[data-custom-n]')).toHaveAttribute('placeholder', 'カロリーだけ');
  await expect(lv.locator('[data-custom-u], [data-custom-g]')).toHaveCount(0); // no serving, no weight
  const add = lv.locator('[data-custom-save]');
  await expect(add).toHaveText('追加');
  await expect(add).toHaveAttribute('aria-disabled', 'true'); // kcal first
  await lv.locator('[data-custom-n]').fill('ラーメン屋');
  await lv.locator('[data-custom-k]').fill('850');
  await lv.locator('[data-custom-nut=p]').fill('30');
  expect(await overflowOf(page)).toEqual([]);
  await add.click();
  // back in the meal's search, listed
  await expect(h2).toHaveText('夜ごはん');
  const added = s.locator('[data-food-added] [data-added]');
  await expect(added).toHaveCount(1);
  await expect(added.first()).toContainText('ラーメン屋');
  await expect(added.first()).toContainText('850 kcal');
  // a kcal typed: offered as カロリーだけ記録, its ＋ logs it at once (named カロリーだけ)
  await s.locator('[data-food-q]').fill('６５０');
  const row = s.locator('[data-food-quick] li');
  await expect(row).toContainText('カロリーだけ記録');
  await expect(row).toContainText('650 kcal');
  await row.locator('[data-quick]').click();
  await expect(added).toHaveCount(2);
  await s.locator('[data-food-finish]').click();
  await expect.poll(() => kcalOf(page)).toBe(before + 1500);
  const rows = s.locator('section[data-meal=d] [data-entry]');
  await expect(rows.filter({ hasText: 'ラーメン屋' }).locator('.amt')).toHaveText('1食');
  await expect(rows.filter({ hasText: 'カロリーだけ' })).toHaveCount(1);
  // nothing saved as a マイ食品
  await s.locator('[data-add=s]').click();
  await expect(s.locator('[data-food-customs]')).not.toContainText('ラーメン屋');
});

// The tap counts the food review measured (2026-11; before: a repeat meal 3 taps an item from 最近, a new 3-item
// breakfast 9 taps + 7 characters, a konbini lunch 8 + 10, a 650 kcal meal out 4 + 8 as a new マイ食品), from the open
// sheet. The user's targets: a repeat meal in ≤ 3, a new 3-item breakfast in ≤ 5 plus typing.
test('tap counts: the same meal as yesterday in 1, a new 3-item meal in 5, a konbini lunch in 7, a meal out by kcal in 3', async ({ page }) => {
  await openFood(page);
  const s = sheet(page);
  const c = { taps: 0, chars: 0 };
  const tap = async (sel: string) => { c.taps++; await s.locator(sel).first().click(); };
  const type = async (text: string) => { c.chars += text.length; await s.locator('[data-food-q]').fill(text); };
  const count = (k: string) => s.locator(`section[data-meal=${k}] [data-entry]`).count();
  const run = async (name: string, go: () => Promise<void>) => {
    c.taps = c.chars = 0;
    await go();
    console.log(`TAPS ${name}: ${c.taps} taps + ${c.chars} characters`);
    return { ...c };
  };
  // the same dinner as yesterday (焼き鮭定食)
  const same = await run('the same meal as yesterday', async () => {
    await tap('section[data-meal=d] [data-copy=prev]');
    await expect.poll(() => count('d')).toBe(1);
  });
  // ご飯 + みそ汁 + 卵, each by its row's ＋
  const n0 = await count('s');
  const fresh = await run('a new 3-item meal', async () => {
    await tap('[data-add=s]');
    for (const [q, id] of [['ごはん', 'mext:01088'], ['みそ汁', 'dishes:miso-tofu-wakame'], ['卵', 'mext:12004']]) {
      await type(q);
      await expect(s.locator(`[data-food-results] li:has([data-item="${id}"]) [data-quick]`)).toBeVisible({ timeout: 15_000 });
      await tap(`[data-food-results] li:has([data-item="${id}"]) [data-quick]`);
    }
    await tap('[data-food-finish]');
    await expect.poll(() => count('s')).toBe(n0 + 3);
  });
  // おにぎり ×2 (＋ ＋: 1½, then 2) + サラダチキン
  const l0 = await count('l');
  const konbini = await run('a konbini lunch', async () => {
    await tap('[data-add=l]');
    await type('おにぎり');
    await tap('[data-food-results] [data-item="dishes:onigiri-shake"]');
    await settled(page);
    await tap('[data-step="1"]');
    await tap('[data-step="1"]');
    await expect(s.locator('.mult')).toHaveText('×2');
    await tap('[data-food-open-add]');
    await type('サラダチキン');
    await tap('[data-food-results] li:has([data-item="eatout:saladchicken"]) [data-quick]');
    await tap('[data-food-finish]');
    await expect.poll(() => count('l')).toBe(l0 + 2);
  });
  // a 650 kcal meal out: its kcal typed, its ＋
  const out = await run('a meal out by kcal', async () => {
    await tap('[data-add=d]');
    await type('650');
    await tap('[data-food-quick] [data-quick]');
    await tap('[data-food-finish]');
    await expect.poll(() => count('d')).toBe(2);
  });
  expect([same, fresh, konbini, out]).toEqual([{ taps: 1, chars: 0 }, { taps: 5, chars: 7 }, { taps: 7, chars: 10 }, { taps: 3, chars: 3 }]);
});

// The lazy datasets (the products, the chain menus) land a second or so into a search, the shop chips (44 px) over the
// rows: a press on 追加 then lifted over another row or nothing and its tap was lost (WebKit under load: the row-opened
// test red now and then). The chips land in their line, held for them under the field (FoodSearch's `slot`), so the
// tap lands.
test('a press on an open row’s 追加 while the chain menus come in still lands: the row stays where it was', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/food\/(products|kalori)\.json(\?|$)/, async (r) => { await held; await r.continue(); });
  await page.setViewportSize({ width: 393, height: 852 });
  await openFood(page);
  const s = sheet(page);
  await s.locator('[data-add=d]').click();
  await s.locator('[data-food-q]').fill('豚ロース');
  await s.locator('[data-food-results] [data-item="mext:11123"]').click();
  await settled(page);
  const add = s.locator('[data-food-open-add]');
  const b = (await add.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  release();
  await expect(s.locator('[data-food-pending]')).toHaveCount(0, { timeout: 15_000 });
  await expect(s.locator('[data-food-shops]')).toBeAttached(); // (the chips came in over the rows)
  expect(Math.abs((await add.boundingBox())!.y - b.y)).toBeLessThan(b.height / 4);
  await page.mouse.up();
  await expect(s.locator('[data-food-added] [data-added]')).toHaveCount(1);
});

// The same on a short list (the user's tap a moment into a search): the chain menus' chips land over the rows, which
// had no scroll to make up for them (the sheet scrolled by them before: 44 px down under the finger, the tap lost or
// on another row). The products held all along (their rows would make the list long), the chain menus a fixture's
// two for ハンバーガー, at two shops: the chips in their held line, the menus' rows under the generic ones.
test('a tap on a short list while the chain menus come in still lands: the rows stay where they were', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const DATA = readFileSync(new URL('./fixtures/kalori.json', import.meta.url), 'utf8').replace('ためしカレー', 'ためしハンバーガー').replace('みほんカレー', 'みほんハンバーガー');
  await page.route(/\/food\/products\.json(\?|$)/, () => new Promise(() => {}));
  await page.route(/\/food\/kalori\.json(\?|$)/, async (r) => { await held; await r.fulfill({ status: 200, contentType: 'application/json', body: DATA }); });
  await openFood(page);
  const s = sheet(page);
  await s.locator('[data-add=d]').click();
  await s.locator('[data-food-q]').fill('ハンバーガー');
  const rows = s.locator('[data-food-results] > li > button.it');
  await expect(rows).toHaveCount(2);
  await s.locator('[data-food-q]').blur();
  await settled(page);
  const id = await rows.last().getAttribute('data-item');
  const row = s.locator(`[data-food-results] [data-item="${id}"]`), li = row.locator('xpath=..');
  const b = (await li.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  release();
  await expect(s.locator('[data-shop-chip]')).toHaveCount(2); // (the chips over the rows, the menus' two rows under them)
  await expect(rows).toHaveCount(4);
  await settled(page);
  expect(Math.abs((await li.boundingBox())!.y - b.y)).toBeLessThan(1); // (its li: the button pressed is 2 px lower, :active)
  await page.mouse.up();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
});

// The search's trip after a row's ＋ (food review 11/19: 17 removals within a minute of logging, 16 % edited after):
// each entry just added shows its amount as a small dropdown (「茶碗1杯（150g） ▾」), switched in place, never removed
// and added again. And a マイ食品 named like a seasoning or a soup base asks gently for its 塩分 while that is blank.
// Taps on the phone (WebKit's iPhone 15), clicks on Chromium; SHOTS=<dir>: each at 393×852.
test.describe('the trip’s amount, a seasoning’s salt', () => {
  test.use({ viewport: { width: 393, height: 852 } });
  for (const [time, tod] of [['12:30', 'day']] as const) {
    test(`a row’s ＋, then its amount switched in place (${tod}): the entry changed, its kcal with it`, async ({ page, browserName }, info) => {
      const shot = async (name: string) => {
        if (!process.env.SHOTS) return;
        await settled(page);
        await page.screenshot({ path: `${process.env.SHOTS}/w4-${name}-${tod}-${info.project.name}.png` });
      };
      await openFood(page, { date: `2026-11-04T${time}` });
      await expect(page.locator('html')).toHaveAttribute('data-tod', tod);
      const s = sheet(page);
      const dinner = s.locator('section[data-meal=d] [data-entry]');
      const n0 = await dinner.count();
      await press(s.locator('[data-add=d]'), browserName);
      await s.locator('[data-food-q]').fill('ごはん');
      const plus = s.locator('[data-food-results] li:has([data-item="mext:01088"]) [data-quick]');
      await expect(plus).toBeVisible({ timeout: 15_000 });
      await press(plus, browserName);
      const added = s.locator('[data-food-added] [data-added]');
      await expect(added).toHaveCount(1);
      const pick = added.locator('[data-pick=amount]');
      await expect(pick.locator('option:checked')).toHaveText('茶碗1杯（150g）');
      await expect(pick).toHaveAccessibleName('「ごはん（精白米）」の量');
      await expect(added.locator('.kc')).toHaveText('234 kcal');
      expect(await overflowOf(page)).toEqual([]);
      await shot('trip');
      await press(pick, browserName);
      await pick.selectOption({ label: '茶碗1杯×2（300g）' });
      await expect(pick.locator('option:checked')).toHaveText('茶碗1杯×2（300g）');
      await expect(added.locator('.kc')).toHaveText('468 kcal');
      await expect(added, 'the same entry, changed').toHaveCount(1);
      await press(s.locator('[data-food-finish]'), browserName);
      await expect(dinner).toHaveCount(n0 + 1);
      await expect(dinner.nth(n0)).toContainText('茶碗1杯×2（300g）');
    });

    test(`マイ食品 named like a soup base (${tod}): 塩分 asked for while blank, gone once typed; never for a protein bar`, async ({ page, browserName }, info) => {
      await openFood(page, { date: `2026-11-04T${time}` });
      const s = sheet(page);
      await press(s.locator('[data-add=l]'), browserName);
      await press(s.locator('[data-custom-new]'), browserName);
      const lv = s.locator('[data-custom-level=edit]');
      const ask = lv.locator('[data-custom-salt-hint]');
      await lv.locator('[data-custom-n]').fill('プロテインバー');
      await expect(ask).toHaveCount(0);
      await lv.locator('[data-custom-n]').fill('キムチ鍋の素');
      await expect(ask).toHaveText('調味料は塩分が多めです。わかれば入れてください');
      await expect(ask).not.toContainText(/誤|正しくありません/);
      // right under 塩分 (before 食物繊維), the card's only note while it shows
      const [sb, ab, fb] = await Promise.all(['[data-custom-nut=s]', '[data-custom-salt-hint]', '[data-custom-nut=fi]'].map((q) => lv.locator(q).boundingBox()));
      expect(ab!.y).toBeGreaterThan(sb!.y + sb!.height - 1);
      expect(ab!.y + ab!.height).toBeLessThan(fb!.y);
      await expect(ask.locator('xpath=ancestor::section[1]').locator('p.hint')).toHaveCount(1);
      if (process.env.SHOTS) {
        await settled(page);
        await ask.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/w4-salt-${tod}-${info.project.name}.png` });
      }
      await lv.locator('[data-custom-nut=s]').fill('3.2');
      await expect(ask).toHaveCount(0);
      expect(await overflowOf(page)).toEqual([]);
    });
  }
});
