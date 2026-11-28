// お金 in the island app (docs/finance.md): a member's menu tile opens the sheet (the demo's made-up ledger, the pinned
// day); an expense added moves the balance by the other's share, the balance is said as a sentence, a recurring month
// is one tap (its instance id), 精算 squares it, a delete acts at once and 取り消す brings it back; the guest has no
// tile and its snapshot no money. WebKit taps, Chromium clicks.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu, unfoldMenu } from './hud.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = '2026-11-20T12:00';
let how: 'tap' | 'click' = 'click';
const press = (l: Locator) => l[how]();
const net = async (page: Page) => Number(await page.locator('[data-fin-balance]').getAttribute('data-fin-balance'));

async function open(page: Page, q = '') {
  await page.goto(`?demo&date=${DATE}${q}`);
  await islandUp(page);
}
async function openMoney(page: Page) {
  await open(page);
  await fromMenu(page, 'money', how);
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
}
/** The form's 保存, the form gone. */
async function save(page: Page) {
  await press(page.locator('[data-fin-save]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
}

test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));

test('the balance as a sentence; an expense added moves it by the other’s share and lists under its day', async ({ page }) => {
  await openMoney(page);
  const fig = page.locator('[data-fin-say]');
  const before = await net(page);
  expect(before).toBeGreaterThan(0);
  // (the yen sign as the engine's ICU writes it: WebKit ¥, Chromium ￥)
  await expect(fig).toHaveAttribute('aria-label', new RegExp(`^うめがウェイに[¥￥]${before.toLocaleString('en-US')}払う分だよ$`));
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('1,000');
  await press(page.locator('[data-fin-note="コンビニ"]'));
  await press(page.locator('[data-fin-cat="食費"]'));
  // the split's live breakdown: half each (the demo's default), in yen
  await expect(page.locator('[data-fin-parts]')).toHaveText(/ウェイ [¥￥]500.*うめ [¥￥]500/);
  await save(page);
  await expect.poll(() => net(page)).toBe(before + 500);
  const day = page.locator('[data-fin-day="2026-11-20"] [data-fin-entry]');
  await expect(day).toHaveCount(2);
  await expect(page.locator('[data-fin-day="2026-11-20"]')).toContainText('コンビニ');
  await expect(page.locator('[data-fin-day="2026-11-20"]')).toContainText(/[¥￥]1,000/);
});

test('a missing amount and category are said at their fields; nothing saved', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-add]'));
  await press(page.locator('[data-fin-save]'));
  await expect(page.locator('[data-fin-error="amt"]')).toHaveText('金額を入れてね');
  await expect(page.locator('[data-fin-error="cat"]')).toHaveText('カテゴリーを選んでね');
  await expect(page.locator('[data-fin-form]')).toBeVisible();
});

test('定期: a fixed cost recorded in one tap (its month’s instance), then 記録ずみ; a variable one opens the form', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  await press(page.locator('[data-fin-tab="recur"]'));
  const video = page.locator('[data-fin-tpl="tdemo-video"]');
  await expect(video).toHaveAttribute('data-state', 'due');
  await press(page.locator('[data-fin-record="tdemo-video"]'));
  await expect(video).toHaveAttribute('data-state', 'recorded');
  // うめ paid ¥1,490 at half: ウェイ owes her ¥745 of it
  await expect.poll(() => net(page)).toBe(before - 745);
  await press(page.locator('[data-fin-record="tdemo-power"]'));
  await expect(page.locator('[data-fin-form="expense"] [data-fin-field="amt"]')).toHaveValue('');
});

test('精算 squares the balance: the debtor pays what’s owed, then 精算ずみ', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  await press(page.locator('[data-fin-settle]'));
  await expect(page.locator('[data-fin-form="settle"] [data-fin-field="amt"]')).toHaveValue(String(before));
  await expect(page.locator('[data-fin-payer="B"]')).toHaveAttribute('aria-pressed', 'true');
  await save(page);
  await expect.poll(() => net(page)).toBe(0);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', '精算ずみだよ');
  await expect(page.locator('[data-fin-settle]')).toHaveCount(0);
});

test('a delete acts at once and 取り消す brings the entry back', async ({ page }) => {
  await openMoney(page);
  const row = page.locator('[data-fin-entry="edemo-2026-11-18"]');
  await expect(row).toContainText('電車');
  const before = await net(page);
  await press(row);
  await press(page.locator('[data-fin-remove]'));
  await expect(row).toHaveCount(0);
  expect(await net(page)).toBe(before - 1200);
  await expect(page.locator('[data-toast-act]')).toHaveText('取り消す');
  await press(page.locator('[data-toast-act]'));
  await expect(row).toBeVisible();
  await expect.poll(() => net(page)).toBe(before);
});

test('the guest has no お金 tile: ほか is 結婚式 and 設定 (its ボット slot, none in the demo)', async ({ page }) => {
  await open(page, '&as=G');
  await unfoldMenu(page, how);
  await expect(page.locator('[data-menu-tile="money"]')).toHaveCount(0);
  await expect(page.locator('[data-menu-group="other"] [data-menu-tile]')).toHaveCount(2);
});
