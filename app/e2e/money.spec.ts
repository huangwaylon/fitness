// お金 in the island app (docs/finance.md): a member's menu tile opens the sheet (the demo's made-up ledger, the pinned
// day), the old shared-expense app's screen, its wiring tap by tap: the balance said from the viewer's side; an add
// (a refused amount said at its field first) moves it by the other's share and lists under its day; an edit, and its
// trash's キャンセル handing back what was typed; a delete through its confirmation to 削除ずみ and back; the split's
// presets, slider and payer over the live breakdown; a recurring month as one tick (its instance id) or the
// variable-amount form; a cost's form (add with its refusals, edit, stop, start again, delete); ‹ the month › and the
// summary; 設定's sections; the discard question, one ✕ and the focus coming back; the tap targets; ✕ back to the
// island; the guest has no tile. What the screens compute is vitest's (components/finance/view.test.ts, source.test.ts,
// lib/finance/*.test.ts); the /money app's own paths are money-app.spec. WebKit taps, Chromium clicks.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu, unfoldMenu } from './hud.ts';
import { editSaysSave, formOpensAtItsTop } from './moneyForm.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = '2026-11-20T12:00';
let how: 'tap' | 'click' = 'click';
const press = (l: Locator) => l[how]();
const net = async (page: Page) => Number(await page.locator('[data-fin-balance]').getAttribute('data-fin-balance'));
const Y = '[¥￥]'; // (the yen sign: formatYen's half-width ¥; the band's own glyph aside)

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
/** 設定 → 定期の支出. */
async function toRecurring(page: Page) {
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-open-recurring]'));
  await expect(page.locator('[data-fin-recur]')).toBeVisible();
}
/** A cost's row in 定期の支出, by its id: its status (data-state) and its line. */
const tplRow = (page: Page, id: string) => page.locator(`[data-fin-tpl="${id}"]`);
/** A finger's drag on `l` by (dx, dy), from its right end's middle (else `at`): pointer events, a touch's (WebKit's
 *  tap can't drag, and the rows' and sheets' swipes are pointer events). */
async function drag(l: Locator, dx: number, dy: number, at?: { x: number; y: number }) {
  const b = (await l.boundingBox())!;
  const x = at?.x ?? b.x + b.width - 24, y = at?.y ?? b.y + b.height / 2;
  const ev = { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 };
  await l.dispatchEvent('pointerdown', { ...ev, clientX: x, clientY: y });
  for (let i = 1; i <= 6; i++) await l.dispatchEvent('pointermove', { ...ev, clientX: x + (dx * i) / 6, clientY: y + (dy * i) / 6 });
  await l.dispatchEvent('pointerup', { ...ev, buttons: 0, clientX: x + dx, clientY: y + dy });
}
/** A row swiped open: its trailing 削除 shown. */
async function swipeOpen(page: Page, id: string) {
  const row = page.locator(`[data-fin-entry="${id}"]`);
  await expect(page.locator('[data-fin-list][data-fin-swipe]')).toHaveCount(1);
  await row.scrollIntoViewIfNeeded();
  await drag(row.locator('.entry__slide'), -120, 0);
  await expect(row).toHaveAttribute('data-swiped', '');
}

test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));

test('an add: a refused amount said at its field first; then it moves the balance by the other’s share and lists under 今日', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  expect(before).toBeGreaterThan(0);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', new RegExp(`^うめからもらう分は${Y}${before.toLocaleString('en-US')}$`));
  const spend = Number(await page.locator('[data-fin-spend]').getAttribute('data-fin-spend'));
  await press(page.locator('[data-fin-add]'));
  // nothing typed: 追加 sunk; over the 1億 bound: refused, said at the field, the form kept; the error goes as it's edited
  const amt = page.locator('[data-fin-field="amt"]'), err = page.locator('[data-fin-error="amt"]');
  await expect(page.locator('[data-fin-save]')).toBeDisabled();
  await amt.fill('100,000,001');
  await press(page.locator('[data-fin-save]'));
  await expect(err).toHaveText('1億円以下で入力してください。');
  await expect(amt).toHaveAttribute('aria-invalid', 'true');
  await amt.fill('100,000,002');
  await expect(err).toHaveCount(0);
  await press(page.locator('[data-fin-save]'));
  await expect(err).toBeVisible();
  await amt.fill('abc');
  await press(page.locator('[data-fin-save]'));
  await expect(err).toHaveText('1250のように金額を入力してください。');
  await amt.fill('1,000');
  await expect(err).toHaveCount(0);
  await press(page.locator('[data-fin-note="コンビニ"]'));
  // カテゴリー: chips (radios), one checked
  await press(page.locator('[data-fin-cat="外食"]'));
  await press(page.locator('[data-fin-cat="食費"]'));
  await expect(page.locator('[data-fin-field="cat"] input:checked')).toHaveCount(1);
  await expect(page.locator('[data-fin-cat="食費"] input')).toBeChecked();
  // the payer's default (the demo's even split), its breakdown in yen
  await expect(page.locator('[data-fin-split="even"]')).toHaveAttribute('data-checked', 'true');
  await expect(page.locator('[data-fin-parts]')).toHaveText(new RegExp(`あなた：${Y}500・うめ：${Y}500`));
  await save(page);
  await expect.poll(() => net(page)).toBe(before + 500);
  await expect(page.locator('[data-fin-spend]')).toHaveAttribute('data-fin-spend', String(spend + 1000));
  const day = page.locator('[data-fin-day="2026-11-20"]');
  await expect(day.locator('.entry-section__title')).toHaveText('今日');
  await expect(day.locator('[data-fin-entry]')).toHaveCount(2);
  await expect(day).toContainText('コンビニ');
  await expect(day).toContainText(new RegExp(`${Y}1,000`));
});

test('支出を追加 raises the keyboard: a field holds the focus by the tap’s end (iOS raises it only for a focus in the tap), then 金額', async ({ page }) => {
  await openMoney(page);
  await page.evaluate(() => addEventListener('click', () => ((window as unknown as { atTap: string }).atTap = document.activeElement?.tagName ?? ''), { once: true }));
  await press(page.locator('[data-fin-add]'));
  expect(await page.evaluate(() => (window as unknown as { atTap: string }).atTap)).toBe('INPUT');
  await expect(page.locator('[data-fin-field="amt"]')).toBeFocused();
  // closed, the focus back on 支出を追加, never the primer (a focus there would raise the keyboard again)
  await press(page.locator('[data-fin-sheet="money.form"] [data-nav-close]'));
  await expect(page.locator('[data-fin-add]')).toBeFocused();
});

test('the form opens at its top, 金額 focused; 追加 in its title bar, sunk until an amount is typed; an edit’s verb is 保存', async ({ page }) => {
  await openMoney(page);
  await formOpensAtItsTop(page, press);
  await editSaysSave(page, press, page.locator('[data-fin-entry="edemo-2026-11-18"]'));
});

test('while お金 is up the page’s ground and theme-color are お金’s (Safari tints its bars from them), the island’s back on ✕', async ({ page }) => {
  await open(page);
  const tint = () => page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor,
    document.querySelector('meta[name="theme-color"]')?.getAttribute('content')]);
  const island = await tint();
  expect(island[2]).not.toBe('#f7f5f2');
  await fromMenu(page, 'money', how);
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
  await expect.poll(tint).toEqual(['rgb(247, 245, 242)', 'rgb(247, 245, 242)', '#f7f5f2']);
  await press(page.locator('[data-fin-close]'));
  await expect(page.locator('dialog[open] [data-money]')).toHaveCount(0);
  await expect.poll(tint).toEqual(island);
});

test('the split: presets, the slider and a payer switch move the live breakdown; the share saved is the one shown', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  await press(page.locator('[data-fin-add]'));
  const parts = page.locator('[data-fin-parts]');
  await expect(parts).toHaveCount(0); // (no amount, no breakdown)
  await page.locator('[data-fin-field="amt"]').fill('800');
  await expect(parts).toHaveText(new RegExp(`あなた：${Y}400・うめ：${Y}400`));
  // カスタム opens on the payer's default (50 %), the presets in the slider's order
  await press(page.locator('[data-fin-split="custom"]'));
  await expect(page.locator('[data-fin-slider]')).toHaveValue('50');
  await press(page.locator('[data-fin-preset="100"]'));
  await expect(parts).toHaveText(new RegExp(`あなた：${Y}800・うめ：${Y}0`));
  await page.locator('[data-fin-slider]').evaluate((el: HTMLInputElement) => ((el.value = '25'), el.dispatchEvent(new Event('input', { bubbles: true }))));
  await expect(parts).toHaveText(new RegExp(`あなた：${Y}200・うめ：${Y}600`));
  await press(page.locator('[data-fin-preset="0"]'));
  await expect(parts).toHaveText(new RegExp(`あなた：${Y}0・うめ：${Y}800`));
  // うめ paying: the share set stays the payer's (her 0 %), the breakdown from her side
  await press(page.locator('[data-fin-payer="B"]'));
  await expect(parts).toHaveText(new RegExp(`うめ：${Y}0・あなた：${Y}800`));
  await press(page.locator('[data-fin-payer="A"]'));
  await save(page);
  await expect.poll(() => net(page)).toBe(before + 800);
});

test('an edit: the form’s trash asks, キャンセル hands back what was typed, 保存 keeps it', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  const row = page.locator('[data-fin-entry="edemo-2026-11-18"]');
  await expect(row).toContainText('電車');
  await press(row.locator('[data-fin-edit]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('2,400');
  await page.locator('[data-fin-field="amt"]').fill('3,000');
  await press(page.locator('[data-fin-remove]'));
  await expect(page.locator('[data-fin-confirm]')).toHaveText(new RegExp(`^電車・${Y}2,400は下の「削除ずみ」に移ります。`));
  // a question: its title the question, no ✕ (キャンセル is its way out), over the form (still open under it)
  const ask = page.locator('[data-fin-sheet="money.confirm"]');
  await expect(ask.locator('.navbar h2')).toHaveText('この記録を削除しますか？');
  await expect(ask.locator('[data-nav-close], [data-nav-back]')).toHaveCount(0);
  await expect(page.locator('dialog[open] [data-fin-sheet="money.form"]')).toHaveCount(1);
  await press(page.locator('[data-confirm-no]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('3,000');
  await save(page);
  await expect(page.locator('.banner[role="status"]')).toContainText('保存しました');
  await expect(row).toContainText(new RegExp(`${Y}3,000`));
  // ウェイ paid, even: うめ's half went from ¥1,200 to ¥1,500
  await expect.poll(() => net(page)).toBe(before + 300);
});

test('a delete asks first (no earlier toast over its sentence), goes to 削除ずみ and comes back with 元に戻す: the row in view and focused', async ({ page }) => {
  await openMoney(page);
  const row = page.locator('[data-fin-entry="edemo-2026-11-18"]');
  const before = await net(page);
  // an add's 追加しました still up: the confirmation opened over it dismisses it
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('500');
  await save(page);
  await expect(page.locator('.banner[role="status"]')).toContainText('追加しました');
  await swipeOpen(page, 'edemo-2026-11-18');
  await press(page.locator('[data-fin-delete="edemo-2026-11-18"]'));
  await expect(page.locator('[data-fin-confirm]')).toHaveText(new RegExp(`^電車・${Y}2,400は下の「削除ずみ」に移ります。`));
  await expect(page.locator('.banner[role="status"]')).toHaveCount(0);
  await press(page.locator('[data-confirm-yes]'));
  await expect(row).toHaveCount(0);
  await expect.poll(() => net(page)).toBe(before + 250 - 1200);
  const gone = page.locator('[data-fin-deleted]');
  await expect(gone.locator('summary')).toHaveText('削除ずみ・1件');
  await press(gone.locator('summary'));
  await press(page.locator('[data-fin-restore="edemo-2026-11-18"]'));
  await expect(row).toBeVisible();
  await expect.poll(() => net(page)).toBe(before + 250);
  await expect(gone).toHaveCount(0);
  // the focus on the row back (its ✎, or the row while it saves), never <body>; the row on screen
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-fin-entry="edemo-2026-11-18"]'))).toBe(true);
  await expect(row).toBeInViewport();
});

test('定期の支出: a fixed cost is one tick (its month’s instance); a variable one opens the form on the cost, the amount typed', async ({ page }) => {
  await openMoney(page);
  const before = await net(page);
  const video = page.locator('[data-fin-unpaid="tdemo-video#2026-11"]');
  await expect(video).toContainText('未記録');
  await press(page.locator('[data-fin-record="tdemo-video#2026-11"]'));
  await expect(video).toHaveCount(0);
  await expect(page.locator('[data-fin-recurring] [data-fin-entry="tdemo-video#2026-11"]')).toBeVisible();
  // うめ paid ¥1,490 at half: ウェイ owes her ¥745 of it
  await expect.poll(() => net(page)).toBe(before - 745);
  // 電気代 (うめ's, 金額は変動): the form, an ADD of the month's instance, prefilled but for the amount
  await expect(page.locator('[data-fin-unpaid="tdemo-power#2026-11"]')).toContainText('金額は変動');
  await press(page.locator('[data-fin-record="tdemo-power#2026-11"]'));
  const form = page.locator('[data-fin-form="expense"]');
  await expect(form.locator('[data-fin-field="amt"]')).toHaveValue('');
  await expect(form.locator('[data-fin-field="desc"]')).toHaveValue('電気代');
  await expect(form.locator('[data-fin-cat="光熱費"] input')).toBeChecked();
  await expect(form.locator('[data-fin-payer="B"]')).toHaveAttribute('data-checked', 'true');
  await expect(form.locator('[data-fin-field="date"]')).toHaveValue('2026-11-15');
  await form.locator('[data-fin-field="amt"]').fill('6,000');
  await save(page);
  await expect(page.locator('[data-fin-unpaid="tdemo-power#2026-11"]')).toHaveCount(0);
  await expect(page.locator('[data-fin-recurring] [data-fin-entry="tdemo-power#2026-11"]')).toContainText(new RegExp(`${Y}6,000`));
  await expect.poll(() => net(page)).toBe(before - 745 - 3000);
});

test('a new cost: each refusal at its field, in the form’s order; saved, it is listed and 未記録 on the ledger', async ({ page }) => {
  await openMoney(page);
  await toRecurring(page);
  await expect(tplRow(page, 'tdemo-rent')).toContainText('毎月27日・あなたの支払い・未記録');
  await press(page.locator('[data-fin-tpl-add]'));
  // a future cost's payer is 支払う人; nothing said of months a new cost hasn't got
  await expect(page.locator('[data-fin-tpl-form]').getByRole('radiogroup', { name: '支払う人' })).toHaveCount(1);
  await expect(page.locator('[data-fin-tpl-desk-only]')).toHaveCount(0);
  // 追加 in the footer bar (a level of 設定: ‹ back to 定期の支出), sunk until it has a name; the list's ＋ gone with its level
  const save = page.locator('dialog[open] > .foot.slim [data-fin-tpl-save]');
  await expect(save).toBeDisabled();
  await expect(page.locator('[data-fin-sheet="money.template"] .navbar [data-nav-back]')).toHaveAccessibleName('定期の支出に戻る');
  await expect(page.locator('[data-fin-tpl-add]')).toHaveCount(0);
  await page.locator('[data-fin-field="tpl-name"]').fill('ジム');
  await page.locator('[data-fin-field="tpl-amt"]').fill('8o00');
  await press(save);
  await expect(page.locator('[data-fin-error="tpl-amt"]')).toHaveText('金額は円単位の整数、または変動する場合は空にしてください。');
  await page.locator('[data-fin-field="tpl-amt"]').fill('8000');
  await page.locator('[data-fin-field="tpl-day"]').fill('40');
  await press(save);
  await expect(page.locator('[data-fin-error="tpl-day"]')).toHaveText('毎月の日付は 1〜31で指定してください。');
  await page.locator('[data-fin-field="tpl-day"]').fill('10');
  await press(save);
  await expect(page.locator('[data-fin-recur]')).toContainText('ジム');
  await press(page.locator('[data-fin-sheet="money.recurring"] [data-nav-close]'));
  await expect(page.locator('[data-fin-recurring] [data-fin-unpaid]')).toHaveCount(4);
  await expect(page.locator('[data-fin-recurring]')).toContainText(/ジム未記録\s*¥8,000/);
});

test('a cost edited, stopped, started again and deleted: the list and the ledger follow; its recorded months stay', async ({ page }) => {
  await openMoney(page);
  await toRecurring(page);
  const video = tplRow(page, 'tdemo-video'), edit = video.locator('button');
  /** Back on 定期の支出, the form's level gone (its pop's motion over). */
  const back = () => expect(page.locator('[data-fin-tpl-form]')).toHaveCount(0);
  // edit: the amount; the month's unrecorded row says the new one
  await press(edit);
  await expect(page.locator('[data-fin-field="tpl-amt"]')).toHaveValue('1,490');
  await page.locator('[data-fin-field="tpl-amt"]').fill('1,990');
  await press(page.locator('[data-fin-tpl-save]'));
  await back();
  await expect(video).toContainText(`¥1,990・毎月5日・うめの支払い・未記録`);
  // stopped (as of last month): 停止中, off the ledger; started again: 未記録
  await press(edit);
  await press(page.locator('[data-fin-tpl-retire]'));
  await back();
  await expect(video).toHaveAttribute('data-state', 'stopped');
  await press(edit);
  await expect(page.locator('[data-fin-tpl-retire]')).toHaveText('この支出を再開する');
  await press(page.locator('[data-fin-tpl-retire]'));
  await back();
  await expect(video).toHaveAttribute('data-state', 'unpaid');
  // deleted (through its confirmation): gone from the list and the ledger, October's recorded instance kept
  await press(edit);
  await press(page.locator('[data-fin-tpl-delete]'));
  await press(page.locator('[data-confirm-yes]'));
  await expect(page.locator('[data-fin-recur]')).toBeVisible();
  await expect(video).toHaveCount(0);
  await press(page.locator('[data-fin-sheet="money.recurring"] [data-nav-close]'));
  await expect(page.locator('[data-fin-unpaid="tdemo-video#2026-11"]')).toHaveCount(0);
  await press(page.locator('[data-fin-prev]'));
  await expect(page.locator('[data-fin-recurring] [data-fin-entry="tdemo-video#2026-10"]')).toBeVisible();
});

test('‹ the month ›: › stops at this month; last month’s entries, recorded costs and settlement; an add there dated its 1st; the summary’s two views', async ({ page }) => {
  await openMoney(page);
  const nav = page.locator('[data-fin-month]');
  await expect(nav).toHaveAttribute('data-fin-month', '2026-11');
  await expect(page.locator('[data-fin-next]')).toBeDisabled();
  await press(page.locator('[data-fin-prev]'));
  await expect(nav).toHaveAttribute('data-fin-month', '2026-10');
  await expect(nav.locator('h2')).toHaveText('10月');
  await expect(page.locator('[data-fin-next]')).toBeEnabled();
  // October: every cost recorded (no tick), the settlement titled 精算 under its day, nothing of November
  await expect(page.locator('[data-fin-recurring] [data-fin-entry]')).toHaveCount(3);
  await expect(page.locator('[data-fin-unpaid]')).toHaveCount(0);
  const settle = page.locator('[data-fin-day="2026-10-31"]');
  await expect(settle.locator('.entry-section__title')).toHaveText('10月31日(土)');
  await expect(settle.locator('[data-fin-entry="edemo-settle"]')).toContainText('精算');
  await expect(page.locator('[data-fin-entry="edemo-2026-11-18"]')).toHaveCount(0);
  // each person's figures add up to the month's 支出, 負担 and 支払い alike (the toggle this device's)
  const sum = () => page.locator('[data-fin-person] .summary__person-amount').evaluateAll((els) => els.reduce((n, el) => n + Number(el.textContent!.replace(/\D/g, '')), 0));
  const spend = Number(await page.locator('[data-fin-spend]').getAttribute('data-fin-spend'));
  expect(await sum()).toBe(spend);
  await expect(page.locator('[data-fin-sum-view]')).toHaveAttribute('data-fin-sum-view', 'share');
  await press(page.locator('[data-fin-sum-option="paid"]'));
  await expect(page.locator('[data-fin-sum-view]')).toHaveAttribute('data-fin-sum-view', 'paid');
  await expect(page.locator('[data-fin-sum-option="paid"] input')).toBeChecked();
  await expect(page.locator('[data-fin-person="A"]')).toContainText('あなたの支払い');
  expect(await sum()).toBe(spend);
  // an add from a past month is dated its 1st
  await press(page.locator('[data-fin-add]'));
  await expect(page.locator('[data-fin-field="date"]')).toHaveValue('2026-10-01');
  await press(page.locator('[data-fin-sheet="money.form"] [data-nav-close]'));
  // September: no entry, but its costs unrecorded (a past month can still be recorded); back up to this month
  await press(page.locator('[data-fin-prev]'));
  await expect(page.locator('[data-fin-unpaid="tdemo-rent#2026-09"]')).toBeVisible();
  await expect(page.locator('[data-fin-summary]')).toHaveCount(0);
  await press(page.locator('[data-fin-next]'));
  await press(page.locator('[data-fin-next]'));
  await expect(nav).toHaveAttribute('data-fin-month', '2026-11');
  await expect(page.locator('[data-fin-next]')).toBeDisabled();
});

test('設定: 定期の支出 N件, the categories, default splits and note presets read-only, ホームに追加; no この端末を外す in the island; one ✕', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-settings]'));
  const sheet = page.locator('[data-fin-settings-sheet]');
  await expect(page.locator('[data-fin-open-recurring]')).toHaveText('3件を管理');
  // read-only text, not chips like the form's
  await expect(sheet.locator('[data-fin-set-cats]')).toHaveText('食費・外食・日用品・家賃・光熱費・交通・旅行・その他');
  await expect(sheet.locator('[data-fin-set-notes]')).toHaveText('スーパー・コンビニ・ランチ・ドラッグストア');
  await expect(sheet.locator('[data-fin-set-cats] button, [data-fin-set-notes] button')).toHaveCount(0);
  await expect(sheet.locator('.settings__value')).toContainText(['あなたが支払ったとき、あなたの負担は50%', 'うめが支払ったとき、うめの負担は50%']);
  await expect(page.locator('[data-fin-pairhome]')).toContainText('Safariでこのリンクを開く');
  await expect(page.locator('[data-fin-pairhome] .home-link')).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/money\/$/);
  await expect(page.locator('[data-fin-unpair]')).toHaveCount(0);
  // the ✕ only: no second close in a footer
  const dlg = page.locator('[data-fin-sheet="money.settings"]');
  await expect(dlg.getByRole('button', { name: '閉じる' })).toHaveCount(1);
  await expect(dlg.locator('footer')).toHaveCount(0);
  await press(dlg.locator('[data-nav-close]'));
  await expect(sheet).toHaveCount(0);
});

test('the /money app’s 設定: already on the home screen, so only the pairing code for another device (no Safari steps, no link)', async ({ page }) => {
  await page.goto(`money/?demo&date=${DATE}`);
  await press(page.locator('[data-fin-settings]'));
  const home = page.locator('[data-fin-pairhome]');
  await expect(home.locator('.field__label')).toHaveText('ほかの端末をつなぐ');
  await expect(home).not.toContainText('Safari');
  await expect(home.locator('.home-link, [data-fin-copy]')).toHaveCount(0);
  await expect(home.locator('[data-fin-mint]')).toBeVisible();
  await expect(page.locator('[data-fin-unpair]')).toBeVisible();
});

test('a typed form asks before ✕ throws it away (破棄する / 編集を続ける); an untouched one closes at once', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-add]'));
  await press(page.locator('[data-nav-close]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('1200');
  await press(page.locator('[data-nav-close]'));
  await expect(page.locator('[data-discard-ask]')).toHaveText('入力した内容を破棄しますか？');
  await press(page.locator('[data-discard-keep]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue(/^1,?200$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-yes]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  // a cost's form too
  await toRecurring(page);
  await press(page.locator('[data-fin-tpl-add]'));
  await page.locator('[data-fin-field="tpl-name"]').fill('ジム');
  await press(page.locator('[data-fin-sheet="money.template"] [data-nav-close]'));
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-yes]'));
  await expect(page.locator('[data-fin-tpl-form]')).toHaveCount(0);
});

test('one ✕ on screen: the page’s hidden while its sheet is up; closing 設定 gives ⚙ the focus back; ✕ back to the island', async ({ page }) => {
  await openMoney(page);
  const close = page.locator('[data-fin-close]');
  await expect(close).toBeVisible();
  // (a page's ✕ says what it closes: docs/design.md "Navigation")
  await expect(close).toHaveAccessibleName('お金を閉じる');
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
  await press(page.locator('[data-fin-sheet="money.settings"] [data-nav-close]'));
  await expect(page.locator('[data-fin-settings-sheet]')).toHaveCount(0);
  await expect(gear).toBeFocused();
  // the page's ✕: back to the island, no sheet left
  await press(close);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('a delete from the form: the focus on 支出を追加 (its row gone), never <body>; a form opened then dismisses the toast', async ({ page }) => {
  await openMoney(page);
  const row = page.locator('[data-fin-entry="edemo-2026-11-18"]');
  await press(row.locator('[data-fin-edit]'));
  await press(page.locator('[data-fin-remove]'));
  await press(page.locator('[data-confirm-yes]'));
  await expect(row).toHaveCount(0);
  await expect(page.locator('[data-fin-add]')).toBeFocused();
  await expect(page.locator('.banner[role="status"]')).toContainText('削除しました');
  // the 削除しました toast still up: a form opened over it takes it away (never over the form's fields or buttons)
  await press(page.locator('[data-fin-add]'));
  await expect(page.locator('[data-fin-form]')).toBeVisible();
  await expect(page.locator('.banner[role="status"]')).toHaveCount(0);
  await press(page.locator('[data-fin-sheet="money.form"] [data-nav-close]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
});

test('every small control has a full tap target (44px) under its look', async ({ page }) => {
  await openMoney(page);
  // (44 px, less a sub-pixel: Linux Chromium measured min-height 44px as 43.99997)
  const TAP = 43.9;
  const hit = (l: Locator) => l.evaluate((el) => {
    const r = el.getBoundingClientRect(), b = getComputedStyle(el, '::before');
    return Math.min(Math.max(r.width, parseFloat(b.width) || 0), Math.max(r.height, parseFloat(b.height) || 0));
  });
  for (const l of [page.locator('[data-fin-record]').first(), page.locator('[data-fin-sum-option="paid"]'), page.locator('[data-fin-add-bar]')])
    expect(await hit(l)).toBeGreaterThanOrEqual(TAP);
  await press(page.locator('[data-fin-add]'));
  expect(await hit(page.locator('[data-fin-note]').first())).toBeGreaterThanOrEqual(TAP);
  expect(await hit(page.locator('[data-fin-cat]').first())).toBeGreaterThanOrEqual(TAP);
  // a segmented option (支払った人, 分担) is a whole tap target itself
  expect((await page.locator('[data-fin-payer="A"]').boundingBox())!.height).toBeGreaterThanOrEqual(TAP);
  expect((await page.locator('[data-fin-split="even"]').boundingBox())!.height).toBeGreaterThanOrEqual(TAP);
  await press(page.locator('[data-fin-split="custom"]'));
  expect(await hit(page.locator('[data-fin-preset]').first())).toBeGreaterThanOrEqual(TAP);
  // (a tap at the hit's edge, past the look, lands)
  const note = page.locator('[data-fin-note]').first();
  const box = (await note.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y - 3);
  await expect(note).toHaveAttribute('aria-pressed', 'true');
});

test('the guest has no お金 tile: ほか is 結婚式 (its ボット, none in the demo; 設定 is the menu’s gear)', async ({ page }) => {
  await open(page, '&as=G');
  await unfoldMenu(page, how);
  await expect(page.locator('[data-menu-tile="money"]')).toHaveCount(0);
  await expect(page.locator('[data-menu-group="other"] [data-menu-tile]')).toHaveCount(1);
});

// ---- the phone review's fixes (2026-12-08) ----

/** An element's computed background, and whether it's see-through. */
const fill = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
const CLEAR = /^(transparent|rgba\(0, 0, 0, 0\))$/;

test('破棄する and a failed load’s retry are filled buttons, never white on white (fin.css’s button reset spares the kit’s .btn)', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('500');
  await press(page.locator('[data-nav-close]'));
  const yes = page.locator('[data-discard-yes]');
  await expect(yes).toBeVisible();
  expect(await fill(yes)).not.toMatch(CLEAR);
  expect(await fill(yes)).not.toBe(await fill(page.locator('[data-discard-ask]').locator('xpath=ancestor::dialog[1]')));
  await press(yes);
  // ui/LoadError's row inside お金: its retry the surface on the card's sunken ground
  const probe = await page.locator('[data-money]').evaluate((host) => {
    host.insertAdjacentHTML('beforeend', '<div class="card load-error" data-probe><div class="row"><button class="btn">retry</button></div></div>');
    const card = host.querySelector('[data-probe]')!, btn = card.querySelector('button')!;
    const out = [getComputedStyle(btn).backgroundColor, getComputedStyle(card).backgroundColor];
    card.remove();
    return out;
  });
  expect(probe[0]).not.toMatch(CLEAR);
  expect(probe[0]).not.toBe(probe[1]);
});

test('a row: its button names the amount (VoiceOver); a swipe left shows 削除, hidden from the tab order and VoiceOver till then; it asks first', async ({ page }) => {
  await openMoney(page);
  const row = page.locator('[data-fin-entry="edemo-2026-11-18"]'), del = row.locator('[data-fin-delete]');
  await expect(row.locator('[data-fin-edit]')).toHaveAccessibleName(/電車.*2,400/);
  await expect(del).toHaveAttribute('aria-hidden', 'true');
  await expect(del).toHaveAttribute('tabindex', '-1');
  // a vertical drag is the list's scroll, a right one nothing
  await expect(page.locator('[data-fin-list][data-fin-swipe]')).toHaveCount(1);
  await row.scrollIntoViewIfNeeded();
  await drag(row.locator('.entry__slide'), 0, 60);
  await drag(row.locator('.entry__slide'), 80, 0);
  await expect(row).not.toHaveAttribute('data-swiped');
  await swipeOpen(page, 'edemo-2026-11-18');
  await expect(del).not.toHaveAttribute('aria-hidden');
  await expect(del).toHaveAttribute('tabindex', '0');
  await expect(del).toBeInViewport({ ratio: 1 });
  // a tap elsewhere closes it, opening nothing
  await press(page.locator('[data-fin-spend]'));
  await expect(row).not.toHaveAttribute('data-swiped');
  await expect(page.locator('dialog [data-fin-sheet]')).toHaveCount(0);
  await swipeOpen(page, 'edemo-2026-11-18');
  await press(del);
  await expect(page.locator('[data-fin-confirm]')).toBeVisible();
  await press(page.locator('[data-confirm-no]'));
  await expect(row).toBeVisible();
  await expect(row).not.toHaveAttribute('data-swiped');
});

test('the band’s ＋ stays in reach however far the list scrolls, and opens the add form with the keyboard', async ({ page }) => {
  await openMoney(page);
  await expect(page.locator('[data-fin-add-bar]')).toHaveAccessibleName('支出を追加');
  await page.locator('[data-money]').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(page.locator('[data-fin-add]')).not.toBeInViewport();
  await expect(page.locator('[data-fin-add-bar]')).toBeInViewport({ ratio: 1 });
  await press(page.locator('[data-fin-add-bar]'));
  await expect(page.locator('[data-fin-form="expense"]')).toBeVisible();
  await expect(page.locator('[data-fin-field="amt"]')).toBeFocused();
  // the number pad has no Return key: no enterkeyhint promised
  await expect(page.locator('[data-fin-field="amt"]')).not.toHaveAttribute('enterkeyhint');
});

test('half-height sheets (設定, a delete’s question) have a grabber and go with a drag down; the forms none; a typed settlement still asks', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-settings]'));
  const settings = page.locator('[data-fin-sheet="money.settings"]');
  const grabber = page.locator('dialog[open]:has([data-fin-sheet="money.settings"]) > [data-sheet-grabber]');
  await expect(grabber).toBeVisible();
  // a short drag springs back; a long one dismisses
  await drag(settings.locator('.navbar h2'), 0, 30);
  await expect(settings).toBeVisible();
  await drag(settings.locator('.navbar h2'), 0, 320);
  await expect(settings).toHaveCount(0);
  // the delete's question (from a row's swipe)
  await swipeOpen(page, 'edemo-2026-11-18');
  await press(page.locator('[data-fin-delete="edemo-2026-11-18"]'));
  await drag(page.locator('[data-fin-sheet="money.confirm"] .navbar h2'), 0, 200);
  await expect(page.locator('[data-fin-confirm]')).toHaveCount(0);
  await expect(page.locator('[data-fin-entry="edemo-2026-11-18"]')).toBeVisible();
  // a full-height form: no grabber
  await press(page.locator('[data-fin-add]'));
  await expect(page.locator('[data-fin-form]')).toBeVisible();
  await expect(page.locator('dialog[open] [data-sheet-grabber]')).toHaveCount(0);
  await press(page.locator('[data-nav-close]'));
  // last month's settlement, its form half-height: typed, a drag down asks first
  await press(page.locator('[data-fin-prev]'));
  await press(page.locator('[data-fin-entry="edemo-settle"] [data-fin-edit]'));
  await expect(page.locator('[data-fin-form="settle"]')).toBeVisible();
  await page.locator('[data-fin-field="amt"]').fill('31000');
  await drag(page.locator('[data-fin-sheet="money.form"] .navbar h2'), 0, 320);
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-keep]'));
  await expect(page.locator('[data-fin-form="settle"]')).toBeVisible();
});

test('every sheet’s bar is the one NavBar: the title centred, ✕ on the right, ‹ only on a level (named for the one below); a form’s verb in its footer bar', async ({ page }) => {
  await openMoney(page);
  const centred = async (sheet: string, back: string | null) => {
    const bar = page.locator(`[data-fin-sheet="${sheet}"] .navbar`);
    const [b, x, h] = await Promise.all([bar.boundingBox(), bar.locator('[data-nav-close]').boundingBox(), bar.locator('h2').boundingBox()]);
    expect(x!.x).toBeGreaterThanOrEqual(h!.x + h!.width);
    expect(Math.abs(h!.x + h!.width / 2 - (b!.x + b!.width / 2))).toBeLessThan(2);
    if (back === null) await expect(bar.locator('[data-nav-back]')).toHaveCount(0);
    else {
      await expect(bar.locator('[data-nav-back]')).toHaveAccessibleName(back);
      expect((await bar.locator('[data-nav-back]').boundingBox())!.x + 44).toBeLessThanOrEqual(h!.x + 1);
    }
    return h!;
  };
  await press(page.locator('[data-fin-settings]'));
  await centred('money.settings', null);
  await press(page.locator('[data-fin-open-history]'));
  await centred('money.history', '設定に戻る');
  await press(page.locator('[data-fin-sheet="money.history"] [data-nav-back]'));
  await centred('money.settings', null);
  await press(page.locator('[data-fin-sheet="money.settings"] [data-nav-close]'));
  await press(page.locator('[data-fin-add]'));
  const title = await centred('money.form', null);
  expect((await page.locator('[data-fin-save]').boundingBox())!.y).toBeGreaterThan(title.y + title.height);
});

test('設定’s levels: 定期の支出 and a cost’s form push inside it; ‹ back one, scrolled and focused where it was; ✕ closes 設定 from any; Esc is ‹; a typed cost asks on ‹', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-settings]'));
  const dlg = page.locator('dialog[open]:has([data-fin-sheet])');
  await expect(page.locator('dialog[open] [data-fin-sheet]')).toHaveCount(1);
  await press(page.locator('[data-fin-open-recurring]'));
  await expect(page.locator('[data-fin-sheet="money.recurring"] .navbar h2')).toHaveText('定期の支出');
  // one sheet the while: a level, not a second dialog
  await expect(page.locator('dialog[open] [data-fin-sheet]')).toHaveCount(1);
  await press(tplRow(page, 'tdemo-rent').locator('button'));
  await expect(page.locator('[data-fin-field="tpl-name"]')).toHaveValue('家賃');
  // a typed cost: ‹ asks; 編集を続ける keeps it; 破棄する goes back to the list, the row it came from focused
  await page.locator('[data-fin-field="tpl-name"]').fill('家賃2');
  await press(page.locator('[data-fin-sheet="money.template"] [data-nav-back]'));
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-keep]'));
  await expect(page.locator('[data-fin-field="tpl-name"]')).toHaveValue('家賃2');
  await page.keyboard.press('Escape');
  await press(page.locator('[data-discard-yes]'));
  await expect(page.locator('[data-fin-tpl-form]')).toHaveCount(0);
  await expect(tplRow(page, 'tdemo-rent').locator('button')).toBeFocused();
  // Esc: ‹ to 設定, its 定期の支出 button focused; then ✕ (no ‹ left) closes it
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-fin-settings-sheet]')).toBeVisible();
  await expect(page.locator('[data-fin-open-recurring]')).toBeFocused();
  await expect(dlg.locator('[data-nav-back]:visible')).toHaveCount(0);
  await press(page.locator('[data-fin-open-recurring]'));
  await press(page.locator('[data-fin-sheet="money.recurring"] [data-nav-close]'));
  await expect(page.locator('dialog[open] [data-fin-sheet]')).toHaveCount(0);
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
});

test('an edit’s 履歴 is a level inside its form: ‹ back to the form as typed; ✕ from it asks for the typed form', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-entry="edemo-2026-11-18"] [data-fin-edit]'));
  await page.locator('[data-fin-field="amt"]').fill('3,000');
  await press(page.locator('[data-fin-entry-history]'));
  await expect(page.locator('[data-fin-sheet="money.history"] .navbar h2')).toHaveText('履歴: 電車');
  await expect(page.locator('[data-fin-save]')).toHaveCount(0);
  await press(page.locator('[data-fin-sheet="money.history"] [data-nav-back]'));
  await expect(page.locator('[data-fin-field="amt"]')).toHaveValue('3,000');
  await expect(page.locator('[data-fin-entry-history]')).toBeFocused();
  await press(page.locator('[data-fin-entry-history]'));
  await press(page.locator('[data-fin-sheet="money.history"] [data-nav-close]'));
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await press(page.locator('[data-discard-yes]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
});

test('Esc on an open row closes the row only, not お金', async ({ page }) => {
  await openMoney(page);
  await swipeOpen(page, 'edemo-2026-11-18');
  await page.locator('[data-fin-delete="edemo-2026-11-18"]').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-fin-entry="edemo-2026-11-18"]')).not.toHaveAttribute('data-swiped', '');
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
});

test('amounts: grouped off focus (¥7,300), a digit typed on still an amount; the cost form likewise', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-add]'));
  const amt = page.locator('[data-fin-field="amt"]');
  await amt.fill('7300');
  await page.locator('[data-fin-field="desc"]').focus();
  await expect(amt).toHaveValue('7,300');
  // a digit typed on after the grouping: the commas go as it's typed (never malformed grouping), back off focus
  await amt.focus();
  await page.keyboard.press('End');
  await page.keyboard.type('1');
  await expect(amt).toHaveValue('73001');
  await page.locator('[data-fin-field="desc"]').focus();
  await expect(amt).toHaveValue('73,001');
  // the grouping alone is no change: an edit opened and left closes at once
  await save(page);
  await press(page.locator('[data-fin-entry="edemo-2026-11-18"] [data-fin-edit]'));
  await expect(amt).toHaveValue('2,400');
  await amt.focus();
  await page.locator('[data-fin-field="desc"]').focus();
  await press(page.locator('[data-nav-close]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  await toRecurring(page);
  await press(page.locator('[data-fin-tpl-add]'));
  await page.locator('[data-fin-field="tpl-amt"]').fill('12000');
  await page.locator('[data-fin-field="tpl-name"]').focus();
  await expect(page.locator('[data-fin-field="tpl-amt"]')).toHaveValue('12,000');
  await page.locator('[data-fin-field="tpl-amt"]').fill('200000000');
  await page.locator('[data-fin-field="tpl-name"]').fill('ジム');
  await press(page.locator('[data-fin-tpl-save]'));
  await expect(page.locator('[data-fin-error="tpl-amt"]')).toHaveText('1億円以下で入力してください。');
});

test('destructive verbs: red words on a plain row, last in their form; only a confirmation’s verb is filled red', async ({ page }) => {
  await openMoney(page);
  await press(page.locator('[data-fin-entry="edemo-2026-11-18"] [data-fin-edit]'));
  const remove = page.locator('[data-fin-remove]');
  await expect(page.locator('[data-fin-form] > :last-child')).toHaveAttribute('data-fin-remove', '');
  await expect(remove).toHaveClass(/\bdanger-row\b/);
  const red = await remove.evaluate((el) => getComputedStyle(el).color);
  expect(await fill(remove)).not.toBe(red);
  await press(remove);
  expect(await fill(page.locator('[data-confirm-yes]'))).toBe(red);
  await press(page.locator('[data-confirm-no]'));
  await press(page.locator('[data-nav-close]'));
  await toRecurring(page);
  await press(tplRow(page, 'tdemo-video').locator('button'));
  await expect(page.locator('[data-fin-tpl-delete]')).toHaveClass(/\bdanger-row\b/);
});

test('copy and states: 定期の支出 rows each with a chevron and no 「タップ」 hint; the busy ring breathes under reduced motion', async ({ page }) => {
  await openMoney(page);
  await toRecurring(page);
  const rows = page.locator('[data-fin-tpl]');
  await expect(rows.locator('.recurring__chevron svg')).toHaveCount(await rows.count());
  await expect(page.locator('[data-fin-recur]')).not.toContainText('タップ');
  await page.keyboard.press('Escape');
  const spin = () => page.locator('[data-money]').evaluate((host) => {
    const s = host.appendChild(document.createElement('span'));
    s.className = 'spin';
    const name = getComputedStyle(s).animationName;
    s.remove();
    return name;
  });
  expect(await spin()).toBe('fin-spin');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await spin()).toBe('fin-breathe');
});

test('a larger text size (Dynamic Type’s, set by hand: Playwright’s WebKit has no iOS text size): the band, the rows and the form fit at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openMoney(page);
  // (iOS's AX1-ish: 16px × 1.4; fin.css's --rem is what -apple-system-body sets on an iPhone)
  await page.addStyleTag({ content: '[data-money], [data-fin-sheet] { --rem: 22.4px !important; }' });
  const off = (sel: string) => page.evaluate((s) => {
    const w = document.documentElement.clientWidth, out: string[] = [];
    for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > w + 0.5 || r.left < -0.5)) out.push(`${s} ${Math.round(r.left)}…${Math.round(r.right)}`);
    }
    return out;
  }, sel);
  expect(await page.locator('.entry__desc').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(19);
  for (const sel of ['.header-actions .fbtn', '[data-fin-say]', '[data-fin-entry] .entry__amount', '[data-fin-entry] .entry__main', '[data-fin-person]', '.chart__item'])
    expect(await off(sel)).toEqual([]);
  await press(page.locator('[data-fin-add]'));
  for (const sel of ['[data-fin-cat]', '[data-fin-note]', '[data-fin-payer]', '[data-fin-save]'])
    expect(await off(sel)).toEqual([]);
});

test('no island kit inside お金: the category chips are the memo chips’ look (the picked one the accent), the band’s ＋ a plain glyph', async ({ page }) => {
  await openMoney(page);
  const look = (l: Locator) => l.evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderTopColor, radius: s.borderTopLeftRadius, shadow: s.boxShadow, bg: s.backgroundColor, font: s.fontFamily, height: s.height };
  });
  expect((await look(page.locator('[data-fin-add-bar]'))).shadow).toBe('none');
  await press(page.locator('[data-fin-add]'));
  const memo = await look(page.locator('[data-fin-note]').first());
  const cat = page.locator('[data-fin-cat]:not([data-checked])').first();
  expect(await look(cat)).toEqual(memo);
  expect(memo.shadow).toBe('none');
  // picked: the accent fill, as a pressed memo chip's
  await press(page.locator('[data-fin-note]').first());
  const picked = await look(page.locator('[data-fin-cat][data-checked]'));
  // (after the fill's 120ms transition)
  await expect.poll(async () => (await look(page.locator('[data-fin-note][aria-pressed="true"]'))).bg).toBe(picked.bg);
  expect(picked.shadow).toBe('none');
});
