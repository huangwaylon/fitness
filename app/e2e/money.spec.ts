// お金 in the island app (docs/finance.md): a member's menu tile opens the sheet (the demo's made-up ledger, the pinned
// day), the old shared-expense app's screen: the balance said from the viewer's side, an expense added moves it by the
// other's share and lists under its day, a refused amount is said at its field, an unrecorded recurring month is one
// tick (its instance id) or the form, a delete goes through its confirmation to the deleted list and back, the form's
// trash hands back what was typed on キャンセル, the split's presets, 設定 (ホームに追加, 定期の支出 and a cost's form),
// and ✕ back to the island; the guest has no tile. WebKit taps, Chromium clicks.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu, unfoldMenu } from './hud.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = '2026-11-20T12:00';
let how: 'tap' | 'click' = 'click';
const press = (l: Locator) => l[how]();
const net = async (page: Page) => Number(await page.locator('[data-fin-balance]').getAttribute('data-fin-balance'));
const Y = '[¥￥]'; // (the yen sign as the engine's ICU writes it: WebKit ¥, Chromium ￥)

async function open(page: Page, q = '') {
  await page.goto(`?demo&date=${DATE}${q}`);
  await islandUp(page);
}
async function openMoney(page: Page) {
  await open(page);
  await fromMenu(page, 'money', how);
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
}
/** The form's 追加 / 保存, the form gone. */
async function save(page: Page) {
  await press(page.locator('[data-fin-save]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
}

test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));

test('the balance from the viewer’s side; an expense added moves it by the other’s share and lists under 今日', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  expect(before).toBeGreaterThan(0);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', new RegExp(`^うめからもらう分は${Y}${before.toLocaleString('en-US')}$`));
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('1,000');
  await press(page.locator('[data-fin-note="コンビニ"]'));
  await page.locator('[data-fin-field="cat"]').selectOption('食費');
  // the payer's default (the demo's even split), its breakdown in yen
  await expect(page.locator('[data-fin-split="even"]')).toHaveAttribute('data-checked', 'true');
  await expect(page.locator('[data-fin-parts]')).toHaveText(new RegExp(`あなた：${Y}500・うめ：${Y}500`));
  await save(page);
  await expect.poll(() => net(page)).toBe(before + 500);
  const day = page.locator('[data-fin-day="2026-11-20"]');
  await expect(day.locator('.entry-section__title')).toHaveText('今日');
  await expect(day.locator('[data-fin-entry]')).toHaveCount(2);
  await expect(day).toContainText('コンビニ');
  await expect(day).toContainText(new RegExp(`${Y}1,000`));
});

test('a refused amount is said at its field, from the value refused; nothing saved', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-add]'));
  await press(page.locator('[data-fin-save]'));
  await expect(page.locator('[data-fin-error="amt"]')).toHaveText('1250のように金額を入力してください。');
  await expect(page.locator('[data-fin-form]')).toBeVisible();
  await page.locator('[data-fin-field="amt"]').fill('1');
  await expect(page.locator('[data-fin-error="amt"]')).toHaveCount(0);
});

test('カスタム’s presets: うめが全額 puts the whole of it on her', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('800');
  await press(page.locator('[data-fin-split="custom"]'));
  await press(page.locator('[data-fin-preset="0"]'));
  await expect(page.locator('[data-fin-parts]')).toHaveText(new RegExp(`あなた：${Y}0・うめ：${Y}800`));
  await save(page);
  await expect.poll(() => net(page)).toBe(before + 800);
});

test('定期の支出: an unrecorded fixed cost is one tick (its month’s instance); a variable one opens the form', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  const video = page.locator('[data-fin-unpaid="tdemo-video#2026-11"]');
  await expect(video).toContainText('未記録');
  await press(page.locator('[data-fin-record="tdemo-video#2026-11"]'));
  await expect(video).toHaveCount(0);
  await expect(page.locator('[data-fin-recurring] [data-fin-entry="tdemo-video#2026-11"]')).toBeVisible();
  // うめ paid ¥1,490 at half: ウェイ owes her ¥745 of it
  await expect.poll(() => net(page)).toBe(before - 745);
  await press(page.locator('[data-fin-record="tdemo-power#2026-11"]'));
  await expect(page.locator('[data-fin-form="expense"] [data-fin-field="amt"]')).toHaveValue('');
});

test('a delete asks first, goes to 削除ずみ and comes back with 元に戻す', async ({ page }) => {
  await openMoney(page);
  const row = page.locator('[data-fin-entry="edemo-2026-11-18"]');
  await expect(row).toContainText('電車');
  const before = await net(page);
  await press(page.locator('[data-fin-delete="edemo-2026-11-18"]'));
  await expect(page.locator('[data-fin-confirm]')).toHaveText(new RegExp(`^電車・${Y}2,400は下の「削除ずみ」に移ります。`));
  await press(page.locator('[data-confirm-yes]'));
  await expect(row).toHaveCount(0);
  await expect.poll(() => net(page)).toBe(before - 1200);
  const gone = page.locator('[data-fin-deleted]');
  await expect(gone.locator('summary')).toHaveText('削除ずみ・1件');
  await press(gone.locator('summary'));
  await press(page.locator('[data-fin-restore="edemo-2026-11-18"]'));
  await expect(row).toBeVisible();
  await expect.poll(() => net(page)).toBe(before);
  await expect(gone).toHaveCount(0);
});

test('the form’s trash asks, and キャンセル goes back to the form as it was typed', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-entry="edemo-2026-11-18"] [data-fin-edit]'));
  await page.locator('[data-fin-field="amt"]').fill('2,5');
  await press(page.locator('[data-fin-remove]'));
  await press(page.locator('[data-confirm-no]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('2,5');
  await expect(page.locator('[data-fin-entry="edemo-2026-11-18"]')).toBeVisible();
});

test('設定: ホームに追加 is there, 定期の支出 lists each cost’s month, and a new cost shows as 未記録 on the ledger', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-settings]'));
  await expect(page.locator('[data-fin-pairhome]')).toContainText('Safariでこのリンクを開く');
  await press(page.locator('[data-fin-open-recurring]'));
  await expect(page.locator('[data-fin-tpl="tdemo-rent"]')).toContainText(`毎月27日・あなたの支払い・未記録`);
  await press(page.locator('[data-fin-tpl-add]'));
  await page.locator('[data-fin-field="tpl-name"]').fill('ジム');
  await page.locator('[data-fin-field="tpl-amt"]').fill('8000');
  await page.locator('[data-fin-field="tpl-day"]').fill('40');
  await press(page.locator('[data-fin-tpl-save]'));
  await expect(page.locator('[data-fin-error="tpl-day"]')).toHaveText('毎月の日付は 1〜31で指定してください。');
  await page.locator('[data-fin-field="tpl-day"]').fill('10');
  await press(page.locator('[data-fin-tpl-save]'));
  await expect(page.locator('[data-fin-recur]')).toContainText('ジム');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-fin-recurring]')).toContainText('ジム');
});

test('a typed form asks before ✕ throws it away (破棄する / 編集を続ける); an untouched one closes at once', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-add]'));
  await press(page.locator('[data-fin-sheet-close]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('1200');
  await press(page.locator('[data-fin-sheet-close]'));
  await expect(page.locator('[data-discard-ask]')).toHaveText('入力した内容を破棄しますか？');
  await press(page.locator('[data-discard-keep]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('1200');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-yes]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  // a cost's form too
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-open-recurring]'));
  await press(page.locator('[data-fin-tpl-add]'));
  await page.locator('[data-fin-field="tpl-name"]').fill('ジム');
  await press(page.locator('[data-fin-sheet="money.template"] [data-fin-sheet-close]'));
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-yes]'));
  await expect(page.locator('[data-fin-tpl-form]')).toHaveCount(0);
});

test('one ✕ on screen: the page’s is hidden while its sheet is up; closing 設定 gives ⚙ the focus back', async ({ page }) => {
  await openMoney(page);
  const close = page.locator('[data-fin-close]');
  await expect(close).toBeVisible();
  const gear = page.locator('[data-fin-settings]');
  await gear.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-fin-settings-sheet]')).toBeVisible();
  await expect(close).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-fin-settings-sheet]')).toHaveCount(0);
  await expect(close).toBeVisible();
  await expect(gear).toBeFocused();
  // ✕ by tap / click: the same
  await press(gear);
  await press(page.locator('[data-fin-sheet="money.settings"] [data-fin-sheet-close]'));
  await expect(page.locator('[data-fin-settings-sheet]')).toHaveCount(0);
  await expect(gear).toBeFocused();
});

test('every small control has a full tap target (44px) under its look', async ({ page }) => {
  await openMoney(page);
  const hit = (l: Locator) => l.evaluate((el) => {
    const r = el.getBoundingClientRect(), b = getComputedStyle(el, '::before');
    return Math.min(Math.max(r.width, parseFloat(b.width) || 0), Math.max(r.height, parseFloat(b.height) || 0));
  });
  for (const l of [page.locator('[data-fin-delete]').first(), page.locator('[data-fin-record]').first(), page.locator('[data-fin-paid-toggle]')])
    expect(await hit(l)).toBeGreaterThanOrEqual(44);
  await press(page.locator('[data-fin-add]'));
  expect(await hit(page.locator('[data-fin-note]').first())).toBeGreaterThanOrEqual(44);
  expect((await page.locator('[data-fin-field="cat"]').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await press(page.locator('[data-fin-split="custom"]'));
  expect(await hit(page.locator('[data-fin-preset]').first())).toBeGreaterThanOrEqual(44);
  // (a tap at the hit's edge, past the look, lands)
  const note = page.locator('[data-fin-note]').first();
  const box = (await note.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y - 3);
  await expect(note).toHaveAttribute('aria-pressed', 'true');
});

test('✕ closes お金 back to the island', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-close]'));
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('the guest has no お金 tile: ほか is 結婚式 (its ボット, none in the demo; 設定 is the menu’s gear)', async ({ page }) => {
  await open(page, '&as=G');
  await unfoldMenu(page, how);
  await expect(page.locator('[data-menu-tile="money"]')).toHaveCount(0);
  await expect(page.locator('[data-menu-group="other"] [data-menu-tile]')).toHaveCount(1);
});
