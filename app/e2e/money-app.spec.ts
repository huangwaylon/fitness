// お金's own app (/money/, docs/finance.md "The /money app"): bare (no island chunk, no three.js), its own manifest; the
// demo's ledger at the pinned day; the guest refused (メンバー専用); on a record of its own (e2e/record.ts, the relay's
// real code): a one-time code from the island pairs it, and an add made with the relay out of reach waits in the queue
// (保存中…) and goes once it's back. WebKit taps, Chromium clicks.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = '2026-11-20T12:00';
let how: 'tap' | 'click' = 'click';
const press = (l: Locator) => l[how]();
test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));

/** Every script the page asked for. */
function scripts(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => void (r.resourceType() === 'script' && urls.push(r.url())));
  return urls;
}

test("/money/ loads bare: お金's manifest, its ledger, never an island chunk nor three.js", async ({ page }) => {
  const js = scripts(page);
  await page.goto(`money/?demo&date=${DATE}`);
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめがウェイに[¥￥][\d,]+払う分だよ$/);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /\/money\/manifest\.webmanifest$/);
  await expect(page).toHaveTitle('お金');
  await page.waitForLoadState('networkidle');
  expect(js.filter((u) => /three\.module|Island3D|AppShell|IslandScene|maplibre/.test(u))).toEqual([]);
  // (its first load's bytes are the build's check: scripts/load-budget.ts /money)
  expect(js.length).toBeGreaterThan(5);
});

test('/money without its slash ends on /money/ (the manifest scope)', async ({ page }) => {
  await page.goto(`money?demo&date=${DATE}`);
  await expect(page.locator('[data-money]')).toBeVisible();
  expect(new URL(page.url()).pathname).toMatch(/\/money\/$/);
});

test('the guest is refused: メンバー専用, no rows, no ＋', async ({ page }) => {
  await page.goto(`money/?demo&as=G&date=${DATE}`);
  await expect(page.locator('[data-fin-members]')).toContainText('メンバー専用');
  await expect(page.locator('[data-fin-entry], [data-fin-add], [data-fin-balance]')).toHaveCount(0);
});

test('a one-time code pairs it; an add with the relay out of reach waits (保存中…) and goes once it is back', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
  await record.pair(ctx, 'A', { key: false });
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-fin-pair="code"]')).toBeVisible();
  // a wrong code first, then the member's own
  await page.locator('[data-fin-pair-field]').fill('ABCD-EFGH');
  await press(page.locator('[data-fin-pair-go]'));
  await expect(page.locator('[data-fin-pair-msg]')).toHaveText('コードが違うか、期限切れだよ');
  await page.locator('[data-fin-pair-field]').fill(record.paircode('A').toLowerCase());
  await press(page.locator('[data-fin-pair-go]'));
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('island.me'))).toBe('"A"');
  // the relay gone: the add shows at once, saving, and waits in the queue
  record.offline(true);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('777');
  await press(page.locator('[data-fin-cat="Groceries"]'));
  await press(page.locator('[data-fin-save]'));
  const saving = page.locator('[data-fin-entry][data-fin-pending]');
  await expect(saving).toHaveCount(1);
  const row = page.locator(`[data-fin-entry="${await saving.getAttribute('data-fin-entry')}"]`);
  await expect(row).toContainText(/[¥￥]777/);
  await expect(row).toContainText('保存中…');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('island.queue') ?? '[]').filter((e: { type: string }) => e.type === 'fin_e').length)).toBe(1);
  // back: it goes (the phone's online event sends the queue), the record keeps it, the row settles
  record.offline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(row).not.toHaveAttribute('data-fin-pending', 'true', { timeout: 15_000 });
  expect(record.sent.filter((s) => s.type === 'fin_e' && s.ok && s.data.amt === 777)).toHaveLength(1);
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめがウェイに[¥￥]388払う分だよ$/);
  // この端末を外す: back to the pairing, nothing kept
  await press(page.locator('[data-fin-unpair]'));
  await press(page.locator('[data-confirm-yes]'));
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.queue')])).toEqual([null, null]);
  await ctx.close();
});

test('a paired device removed from the desk’s list (外す): its token refused, the app back to pairing', async ({ browser }) => {
  const record = newRecord();
  const phone = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
  await record.pair(phone, 'B', { key: false });
  const page = await phone.newPage();
  await page.goto('money/');
  await page.locator('[data-fin-pair-field]').fill(record.paircode('B'));
  await press(page.locator('[data-fin-pair-go]'));
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  // a device token, never B's key
  expect(await page.evaluate(() => localStorage.getItem('island.key'))).toMatch(/^d1b[0-9a-f]{88}$/);
  // A's desk (the member's own key) lists it under 設定 and removes it, asked once more
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await record.pair(desk, 'A');
  const d = await desk.newPage();
  await d.goto('money/');
  await d.locator('[data-tab="cfg"]').click();
  await expect(d.locator('[data-fin-devices="1"] [data-fin-device]')).toContainText('お金');
  await d.locator('[data-fin-device-revoke]').click();
  await d.locator('[data-fin-device-yes]').click();
  await expect(d.locator('[data-fin-devices="0"]')).toBeVisible();
  await d.reload();
  await d.locator('[data-tab="cfg"]').click();
  await expect(d.locator('[data-fin-devices="0"]')).toBeVisible();
  // the phone's next read is refused: pairing again, nothing kept
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.me')])).toEqual([null, null]);
  await Promise.all([phone.close(), desk.close()]);
});
