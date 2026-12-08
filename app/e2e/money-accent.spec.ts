// お金's colours (docs/finance.md "The phone"): the palette on the /money app and in the island's sheet, and
// its アクセントカラー in 設定: five swatches, the chosen one applied at once to the page and the sheet over it (and to
// nothing of the island's), kept on this phone (localStorage island.money.accent) across a reload and shared with the
// island's sheet in the same browser. The desk (お金の管理, ≥ 900 px) in the same palette and accent, with the same
// swatches in its 設定. Contrast is vitest's (components/finance/fin.test.ts). WebKit taps, Chromium clicks.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu } from './hud.ts';
import { DESK, openDesk } from './moneyDesk.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = '2026-11-20T12:00';
let how: 'tap' | 'click' = 'click';
const press = (l: Locator) => l[how]();
test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));

const bg = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
const swatch = (page: Page, name: string) => page.locator(`label.swatch:has([data-fin-accent-option="${name}"])`);

test('設定 → アクセントカラー: five swatches, indigo first; pine paints the page and the sheet at once and stays after a reload', async ({ page }) => {
  await page.goto(`money/?demo&date=${DATE}`);
  const add = page.locator('[data-fin-add]');
  await expect(add).toBeVisible();
  // the old app's ground and its indigo
  await expect.poll(() => bg(page.locator('[data-money]'))).toBe('rgb(247, 245, 242)');
  await expect.poll(() => bg(add)).toBe('rgb(61, 78, 139)');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f7f5f2');

  await press(page.locator('[data-fin-settings]'));
  const group = page.locator('[data-fin-accents]');
  await expect(group).toHaveAttribute('role', 'radiogroup');
  await expect(group).toHaveAccessibleName('アクセントカラー');
  await expect(group.locator('input')).toHaveCount(5);
  expect(await group.locator('input').evaluateAll((l) => l.map((e) => (e as HTMLInputElement).value))).toEqual(['indigo', 'pine', 'teal', 'plum', 'sepia']);
  await expect(group.locator('[data-fin-accent-option="indigo"]')).toBeChecked();
  await expect(page.locator('[data-fin-settings-sheet]')).toContainText('この端末だけの設定です。');

  await press(swatch(page, 'pine'));
  await expect(group.locator('[data-fin-accent-option="pine"]')).toBeChecked();
  // at once: the sheet and the page under it
  await expect.poll(() => page.locator('[data-fin-sheet="money.settings"]').evaluate((e) => getComputedStyle(e).getPropertyValue('--accent').trim())).toBe('#2c5c46');
  await expect.poll(() => bg(add)).toBe('rgb(44, 92, 70)');
  expect(await page.evaluate(() => localStorage.getItem('island.money.accent'))).toBe('pine');

  await page.reload();
  await expect(add).toBeVisible();
  await expect.poll(() => bg(add)).toBe('rgb(44, 92, 70)');
  await press(page.locator('[data-fin-settings]'));
  await expect(page.locator('[data-fin-accent-option="pine"]')).toBeChecked();
  await press(swatch(page, 'indigo'));
  await expect.poll(() => bg(add)).toBe('rgb(61, 78, 139)');
});

test("the island's sheet: the same palette and the same chosen accent; the island's ✕ untouched, the page's theme colour お金's", async ({ page }) => {
  await page.goto(`?demo&date=${DATE}`);
  await page.evaluate(() => localStorage.setItem('island.money.accent', 'plum'));
  await page.reload();
  await islandUp(page);
  await fromMenu(page, 'money', how);
  const view = page.locator('dialog[open] [data-money]');
  await expect(view).toBeVisible();
  await expect(view).toHaveAttribute('data-fin-accent', 'plum');
  await expect.poll(() => bg(view.locator('[data-fin-add]'))).toBe('rgb(107, 58, 110)');
  await expect.poll(() => bg(view)).toBe('rgb(247, 245, 242)');
  // the page's theme colour お金's while it's up (Safari's bars: MoneySheet's holdTint; money.spec has its way back)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f7f5f2');
});

test.describe('the desk (お金の管理)', () => {
  test.use(DESK);
  test('the same palette and this device’s accent; its 設定 offers the swatches, applied at once and followed from another tab', async ({ page, context }) => {
    await context.addInitScript(() => localStorage.getItem('island.money.accent') ?? localStorage.setItem('island.money.accent', 'teal'));
    await openDesk(page, context);
    const desk = page.locator('[data-desk]');
    const tab = page.locator('[data-tab="entries"]');
    await expect(desk).toHaveAttribute('data-fin-accent', 'teal');
    await expect.poll(() => bg(desk)).toBe('rgb(247, 245, 242)');
    await expect.poll(() => bg(page.locator('[data-desk-table]'))).toBe('rgb(255, 255, 255)');
    // the shown sheet tab: white, its words in the accent
    await expect.poll(() => bg(tab)).toBe('rgb(255, 255, 255)');
    await expect.poll(() => tab.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(31, 92, 107)');

    await page.locator('[data-tab="settings"]').click();
    const group = page.locator('[data-desk-accents]');
    await expect(group).toHaveAccessibleName(/^Accent/);
    await expect(group.locator('input')).toHaveCount(5);
    await expect(group.locator('[data-desk-accent-option="teal"]')).toBeChecked();
    await group.locator('label:has([data-desk-accent-option="plum"])').click();
    await expect(desk).toHaveAttribute('data-fin-accent', 'plum');
    await expect.poll(() => page.locator('[data-tab="settings"]').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(107, 58, 110)');
    expect(await page.evaluate(() => localStorage.getItem('island.money.accent'))).toBe('plum');

    // the phone view's 設定 in another tab of this browser: the desk follows
    const other = await context.newPage();
    await other.goto(`money/`);
    await other.evaluate(() => localStorage.setItem('island.money.accent', 'sepia'));
    await expect(desk).toHaveAttribute('data-fin-accent', 'sepia');
    await expect(group.locator('[data-desk-accent-option="sepia"]')).toBeChecked();
    await other.close();
  });
});
