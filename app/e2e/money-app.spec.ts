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
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめからもらう分は[¥￥][\d,]+$/);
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
  await expect(page.locator('[data-fin-pair-msg]')).toHaveText('コードが違うか、期限切れです');
  await page.locator('[data-fin-pair-field]').fill(record.paircode('A').toLowerCase());
  await press(page.locator('[data-fin-pair-go]'));
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('island.me'))).toBe('"A"');
  // the relay gone: the add shows at once, saving, and waits in the queue
  record.offline(true);
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('777');
  await page.locator('[data-fin-field="cat"]').selectOption('Groceries');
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
  await expect(page.locator('[data-fin-say]')).toHaveAttribute('aria-label', /^うめからもらう分は[¥￥]388$/);
  // 設定 → この端末を外す: back to the pairing, the money gone. A browser tab shares the island's storage: its key stays
  // (the island signed in as it was), the page asks for a code again, a reload too (standalone.svelte.ts unpair)
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-unpair]'));
  await press(page.locator('[data-confirm-yes]'));
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  const kept = () => page.evaluate(() => [localStorage.getItem('island.key'), JSON.parse(localStorage.getItem('island.queue') ?? '[]').length, localStorage.getItem('island.moneyOff')]);
  expect(await kept()).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/), 0, '1']);
  await page.reload();
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  await ctx.close();
});

test('この端末を外す in the home-screen app (its own storage): the key goes too', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
  await record.pair(ctx, 'A');
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-unpair]'));
  await press(page.locator('[data-confirm-yes]'));
  await expect(page.locator('[data-fin-pair]')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.me'), localStorage.getItem('island.moneyOff')])).toEqual([null, null, null]);
  await ctx.close();
});

test('an op the record refuses is said (保存できませんでした), not left looking saved', async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
  await record.pair(ctx, 'A');
  // (an op the record can't take, waiting in this phone's queue as the page opens: an amount of 0)
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const data = { id: 'e-refused', k: 'x', d: '2026-11-20', amt: 0, payer: 'A', ps: 5000, desc: '', cat: 'Groceries' };
    localStorage.setItem('island.queue', JSON.stringify([{ id: 'q-refused', type: 'fin_e', data, queuedAt: 1, tries: 0, nextAt: 0 }]));
  });
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await expect(page.locator('.banner[role="status"]')).toContainText('保存できませんでした。');
  expect(record.sent.filter((s) => s.type === 'fin_e' && !s.ok)).toHaveLength(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('island.queue') ?? '[]').length)).toBe(0);
  await ctx.close();
});

test("設定's pairing code goes after its 5 minutes: 期限切れ, and another can be made", async ({ browser }) => {
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  await page.clock.install();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await press(page.locator('[data-fin-settings]'));
  await press(page.locator('[data-fin-mint]'));
  const code = page.locator('[data-fin-code]');
  await expect(code).toHaveAttribute('data-fin-code', /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  // still there just short of 5 minutes, gone at them
  await page.clock.runFor(5 * 60_000 - 5_000);
  await expect(code).toBeVisible();
  await page.clock.runFor(6_000);
  await expect(code).toHaveCount(0);
  await expect(page.locator('[data-fin-code-expired]')).toContainText('期限が切れました');
  await press(page.locator('[data-fin-mint]'));
  await expect(page.locator('[data-fin-code]')).toBeVisible();
  await expect(page.locator('[data-fin-code-expired]')).toHaveCount(0);
  await ctx.close();
});

test("a launch on lie-fi is お金's cached shell at once, with its copy (never the network's 3 s first)", { tag: '@chromium' }, async ({ browser }) => {
  // (Chromium only: WebKit's Playwright build neither routes a worker's fetches nor takes it offline, as sw-liefi.spec)
  const record = newRecord();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'allow' });
  await record.pair(ctx, 'A');
  const page = await ctx.newPage();
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  // lie-fi: the page the worker asks for answered 5 s late (serve-build `?e2eSlow=`), the relay hung
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route(/relay|\/api/, async (route) => (await gate, await route.abort('timedout').catch(() => {})));
  const t0 = Date.now();
  const again = await page.goto('money/?e2eSlow=5000', { waitUntil: 'commit' });
  expect(again?.fromServiceWorker()).toBe(true);
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  // well under the 3 s the network-first navigation waited (NET_FALLBACK_MS) before the cached shell
  expect(Date.now() - t0).toBeLessThan(2_500);
  release();
  await ctx.close();
});
