// お金's change history (docs/finance.md "History"): the desk's 変更履歴 tab at 1440×900 (a bulk change one group of n
// that opens to its rows, a ⌘Z 取り消し, a sync run labelled, the filters, the CSV), the 履歴 drawer of an entry, a
// recurring cost and the config, a feed read refused for the budget said calmly (a row's own 履歴 still read); the
// phone's 設定 → 変更履歴 (the partner's edit in words), an entry's 履歴 from its form, offline and the budget's notes;
// the guest shown none of it. On a record of its own (e2e/record.ts: the relay's real code); the words, the grouping,
// the paging: components/finance/history.test.ts. WebKit taps on the phone, Chromium clicks.
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';
import { RELAY } from './relay.ts';
import { DESK, openDesk, row, seeded, shot, table, UNDO } from './moneyDesk.ts';

/** Every finlog the relay is asked for answered as the budget's refusal (the relay's 429), but a row's own (`id`). */
async function budgetTight(page: Page) {
  await page.route(`${RELAY}/**`, (route) => {
    const body = JSON.parse(route.request().postData() || '{}') as { action?: string; id?: string };
    if (body.action === 'finlog' && body.id === undefined)
      return route.fulfill({ status: 429, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":false,"error":"budget","pct":91}' });
    return route.fallback();
  });
}
/** The budget's calm note: the desk's English, the phone's Japanese. */
const CALM = 'Can’t load right now. Wait a little and try again.';
const CALM_JA = '今は読み込めません。少し待ってからもう一度お試しください。';

test.describe('the desk: 変更履歴', () => {
  test.use(DESK);
  const groups = (page: Page) => page.locator('[data-desk-log] [data-log-group]');

  test('a bulk change is one group of n that opens to its rows; ⌘Z reads 取り消し; the partner\'s edit in words; filters by person, type and month; もっと見る', async ({ page, context }) => {
    const rec = await openDesk(page, context, { edit: true });
    // the カフェ rows to Rent in bulk, then undone
    await page.locator('[data-f="q"]').fill('カフェ');
    await expect(table(page)).toHaveAttribute('data-rows', '5');
    await page.locator('[data-desk-all]').check();
    await page.locator('[data-bulk-cat]').selectOption('Rent');
    await page.locator('[data-desk-bulk-yes]').click();
    await expect.poll(() => rec.sent.filter((s) => s.data.cat === 'Rent' && s.ok).length).toBe(5);
    await expect(page.locator('[data-desk-undo]')).toBeEnabled();
    await page.locator('body').press(UNDO);
    await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(10);
    // うめ's phone: an amount, and the rent's
    expect(rec.event('B', 'fin_e', { ...seeded(2), amt: 3400 })).toMatchObject({ ok: true });
    expect(rec.event('B', 'fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 95000, ps: null, months: [], day: 27, from: '2026-09', to: null })).toMatchObject({ ok: true });

    await page.locator('[data-tab="history"]').click();
    await expect(groups(page).first()).toContainText('家賃 ¥90,000 → ¥95,000');
    await expect(groups(page).nth(1).locator('.who')).toHaveText('うめ');
    await expect(groups(page).nth(1).locator('.when')).toHaveText(/^2026-11-04 12:\d\d$/);
    await expect(groups(page).nth(1)).toContainText(`ドラッグストア ¥3,040 → ¥3,400`);
    // (ウェイ paid, 70 % his: うめ owes ¥1,020 of ¥3,400 where she owed ¥912 of ¥3,040)
    await expect(groups(page).nth(1).locator('.net')).toHaveText('Balance: うめ owes ウェイ ¥108');
    const undo = groups(page).nth(2), bulk = groups(page).nth(3);
    await expect(undo).toHaveAttribute('data-log-group', 'undo');
    await expect(undo).toContainText('Undo (5)');
    await expect(bulk).toHaveAttribute('data-log-group', 'bulk');
    await expect(bulk).toHaveAttribute('data-log-n', '5');
    await expect(bulk).toContainText('ウェイ');
    await expect(bulk).toContainText('Bulk change (5)');
    await expect(bulk.locator('[data-log-row]')).toHaveCount(0);
    await bulk.locator('button[aria-expanded]').click();
    await expect(bulk.locator('[data-log-row]')).toHaveCount(5);
    await expect(bulk.locator('[data-log-row="e2e-01"] [data-log-field="cat"]')).toHaveText('Category Dining → Rent');
    await shot(page, 'desk-history');
    // 30 lines a page (the seed's own rows are singles), もっと見る for older
    await expect(groups(page)).toHaveCount(30);
    await page.locator('[data-log-feed-more]').click();
    await expect.poll(() => groups(page).count()).toBeGreaterThan(30);

    // by person: うめ's only (the seed's rows sent from her phone among them)
    await page.locator('[data-lf="who"]').selectOption('B');
    await expect(groups(page).first()).toContainText('家賃');
    await expect(groups(page).locator('.who').filter({ hasNotText: 'うめ' })).toHaveCount(0);
    // and a recurring cost's
    await page.locator('[data-lf="type"]').selectOption('fin_t');
    await expect(groups(page)).toHaveCount(1);
    // by month: none in October (every change was made today)
    await page.locator('[data-lf="who"]').selectOption('');
    await page.locator('[data-lf="type"]').selectOption('');
    await page.locator('[data-lf="month"]').selectOption('2026-10');
    await expect(page.locator('[data-desk-log]')).toContainText('No changes yet');
    await page.locator('[data-lf="month"]').selectOption('2026-11');
    await expect(groups(page)).toHaveCount(30);
  });

  test('a member\'s group of several reads Bulk change (2) by its member; the CSV holds the filtered history, formula-like text kept as text', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    expect(rec.events('A', [
      { type: 'fin_e', data: { id: 's1', k: 'x', d: '2026-11-02', amt: 1200, payer: 'A', ps: 5000, desc: '=1+1', cat: '' } },
      { type: 'fin_e', data: { id: 's2', k: 'x', d: '2026-11-03', amt: 800, payer: 'B', ps: 5000, desc: 'パン', cat: '' } }
    ])).toMatchObject({ ok: true });
    await page.locator('[data-tab="history"]').click();
    const bulk = groups(page).first();
    await expect(bulk).toHaveAttribute('data-log-group', 'bulk');
    await expect(bulk.locator('.what')).toHaveText('Bulk change (2)');
    await bulk.locator('button[aria-expanded]').click();
    await expect(bulk.locator('[data-log-row]')).toHaveCount(2);
    const who = (await bulk.locator('.who').textContent())!.trim();

    await page.locator('[data-lf="who"]').selectOption('A');
    await expect(groups(page).first()).toHaveAttribute('data-log-group', 'bulk');
    const [csv] = await Promise.all([page.waitForEvent('download'), page.locator('[data-log-export]').click()]);
    expect(csv.suggestedFilename()).toBe('okane-history-2026-11-04.csv');
    const lines = readFileSync((await csv.path())!, 'utf8').split('\r\n');
    expect(lines[0]).toBe('﻿When,Who,Batch,Kind,ID,Subject,Change,Balance effect (A side),Group');
    // (newest first: the group's two rows, then the seed's own by A, every one A's)
    expect(lines.slice(1, 3)).toEqual([
      expect.stringMatching(/^2026-11-04 12:\d\d,[^,]+,Bulk change \(2\),Entry,s2,パン,added \/ Amount: ¥800 \/ .*,-400,\S+$/),
      expect.stringMatching(/^2026-11-04 12:\d\d,[^,]+,Bulk change \(2\),Entry,s1,'=1\+1,"added \/ Amount: ¥1,200 \/ .*",600,\S+$/)
    ]);
    expect(lines.slice(1, -1).every((l) => l.split(',')[1] === who)).toBe(true);
    expect(lines.at(-1)).toBe('');
  });

  test('履歴 drawers: a recurring cost\'s, the config\'s, an entry\'s ⌘Z read 取り消し; a feed read refused for the budget is said calmly, a row\'s own still read', async ({ page, context }) => {
    await openDesk(page, context, { edit: true });
    // an amount edited in its cell, then ⌘Z
    await row(page, 'e2e-34').locator('[data-col="amt"]').dblclick();
    await page.locator('[data-desk-edit]').fill('4321');
    await page.locator('[data-desk-edit]').press('Enter');
    await expect(row(page, 'e2e-34').locator('[data-col="amt"]')).toHaveText('¥4,321');
    await expect(page.locator('[data-desk-undo]')).toBeEnabled();
    await page.locator('body').press(UNDO);
    await expect(row(page, 'e2e-34').locator('[data-col="amt"]')).not.toHaveText('¥4,321');
    await row(page, 'e2e-34').locator('[data-desk-history]').click();
    const drawer = page.locator('[data-desk-drawer="e2e-34"]');
    await expect(drawer.locator('[data-log-seq]')).toHaveCount(3);
    await expect(drawer.locator('[data-log-seq]').first()).toHaveAttribute('data-log-kind', 'undo');
    await expect(drawer.locator('[data-log-seq]').first().locator('.tag')).toHaveText('Undo');
    await expect(drawer.locator('[data-log-seq]').nth(1).locator('[data-log-field="amt"] .now')).toHaveText('¥4,321');
    await page.keyboard.press('Escape');

    await page.locator('[data-tab="recurring"]').click();
    await page.locator('[data-recur-item="rent"]').click();
    await page.locator('[data-r-history]').click();
    await expect(page.locator('[data-desk-drawer="rent"][data-desk-drawer-type="fin_t"] [data-log-seq] .tag')).toHaveText('Added');
    await page.locator('[data-desk-drawer-close]').click();
    await page.locator('[data-tab="settings"]').click();
    await page.locator('[data-cfg-history]').click();
    await expect(page.locator('[data-desk-drawer="cfg"] [data-log-field="cats"]')).toContainText('Groceries');
    await page.locator('[data-desk-drawer-close]').click();

    await budgetTight(page);
    await page.locator('[data-tab="history"]').click();
    await expect(page.locator('[data-log-error="budget"]')).toHaveText(CALM);
    await page.locator('[data-tab="entries"]').click();
    await row(page, 'e2e-35').locator('[data-desk-history]').click();
    await expect(page.locator('[data-desk-drawer="e2e-35"] [data-log-seq]')).toHaveCount(1);
  });

  test('Esc and the 履歴 drawer: the search box\'s Esc stays the box\'s (clears, then leaves it), then one Esc closes the drawer', async ({ page, context }) => {
    await openDesk(page, context);
    await row(page, 'e2e-35').locator('[data-desk-history]').click();
    const drawer = page.locator('[data-desk-drawer="e2e-35"]');
    await expect(drawer.locator('[data-log-seq]')).toHaveCount(1);
    const q = page.locator('[data-f="q"]');
    await q.fill('パン');
    await q.press('Escape');
    await expect(q).toHaveValue('');
    await expect(drawer).toBeVisible();
    await q.press('Escape');
    await expect(q).not.toBeFocused();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  });

  test('the guest: no 変更履歴, nothing of it asked for', async ({ page, context }) => {
    const asked: string[] = [];
    page.on('request', (r) => void (r.url().startsWith(RELAY) && asked.push(r.postData() ?? '')));
    await openDesk(page, context, { who: 'G' });
    await expect(page.locator('[data-desk-guest]')).toBeVisible();
    await expect(page.locator('[data-tab="history"], [data-desk-log], [data-desk-history]')).toHaveCount(0);
    expect(asked.filter((b) => b.includes('finlog'))).toEqual([]);
  });
});

test.describe('the phone: 変更履歴', () => {
  test.use({ viewport: { width: 393, height: 852 } });
  let how: 'tap' | 'click' = 'click';
  const press = (l: Locator) => l[how]();
  test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));
  async function phone(browser: Browser, record: ReturnType<typeof newRecord>) {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, serviceWorkers: 'block' });
    await record.pair(ctx, 'A');
    const page = await ctx.newPage();
    await page.goto('money/');
    await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
    return { ctx, page };
  }
  const SUPER = { id: 'e-1', k: 'x', d: '2026-11-03', amt: 3200, payer: 'B', ps: 5000, desc: 'スーパー', cat: '' };

  test('設定 → 変更履歴 lists the partner\'s edit in words; an entry\'s 履歴 from its form; ✕ goes back where it came from', async ({ browser }) => {
    const record = newRecord();
    expect(record.event('B', 'fin_e', SUPER)).toMatchObject({ ok: true });
    expect(record.event('B', 'fin_e', { ...SUPER, amt: 3400 })).toMatchObject({ ok: true });
    const { ctx, page } = await phone(browser, record);
    await press(page.locator('[data-fin-settings]'));
    await press(page.locator('[data-fin-open-history]'));
    const list = page.locator('[data-fin-history="all"] [data-fin-change]');
    await expect(list).toHaveCount(2);
    await expect(list.first()).toContainText('スーパー ¥3,200 → ¥3,400');
    await expect(list.first()).toContainText(/うめ・11\/4 12:\d\d/);
    await expect(list.first()).toHaveAttribute('aria-label', /^うめ・11\/4 12:\d\d・スーパー ¥3,200 → ¥3,400$/);
    await expect(list.nth(1)).toContainText('スーパー 追加 ¥3,200');
    await expect(page.locator('[data-fin-history] [data-fin-history-more]')).toHaveCount(0);
    await shot(page, 'phone-history');
    await press(page.locator('[data-fin-sheet="money.history"] [data-fin-sheet-close]'));
    await expect(page.locator('[data-fin-settings-sheet]')).toBeVisible();
    await press(page.locator('[data-fin-sheet="money.settings"] [data-fin-sheet-close]'));

    await press(page.locator('[data-fin-entry="e-1"] [data-fin-edit]'));
    await page.locator('[data-fin-field="desc"]').fill('スーパーX');
    await press(page.locator('[data-fin-entry-history]'));
    await expect(page.locator('[data-fin-history="e-1"] [data-fin-change]')).toHaveCount(2);
    await press(page.locator('[data-fin-sheet="money.history"] [data-fin-sheet-close]'));
    // (back on the form, as typed)
    await expect(page.locator('[data-fin-field="desc"]')).toHaveValue('スーパーX');
    await ctx.close();
  });

  test('a batch of several (a member\'s group): 一括変更 2件, a chevron that opens to its rows', async ({ browser }) => {
    const record = newRecord();
    expect(record.events('B', [{ type: 'fin_e', data: SUPER }, { type: 'fin_e', data: { ...SUPER, id: 'e-2', desc: 'パン' } }])).toMatchObject({ ok: true });
    const { ctx, page } = await phone(browser, record);
    await press(page.locator('[data-fin-settings]'));
    await press(page.locator('[data-fin-open-history]'));
    const several = page.locator('[data-fin-history="all"] [data-fin-change="bulk"]');
    // (the chevron turned a quarter when open: its transform's matrix, b = sin 90°)
    const caret = () => several.locator('.hist__caret').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).b);
    await expect(several.locator('.entry__desc')).toHaveText('一括変更 2件');
    expect(await caret()).toBe(0);
    await expect(several.locator('.entry__meta')).toHaveText(/^うめ・11\/4 12:\d\d$/);
    await expect(several.locator('[data-fin-change-row]').first()).toBeHidden();
    await press(several.locator('summary'));
    await expect.poll(caret).toBe(1);
    await expect(several.locator('[data-fin-change-row]')).toHaveCount(2);
    await expect(several.locator('[data-fin-change-row]').first()).toBeVisible();
    await ctx.close();
  });

  test('offline: a calm note and no read; a feed read refused for the budget: a calm note under a warning, and 再読み込み reads again', async ({ browser }) => {
    const record = newRecord();
    expect(record.event('B', 'fin_e', SUPER)).toMatchObject({ ok: true });
    const { ctx, page } = await phone(browser, record);
    await budgetTight(page);
    await press(page.locator('[data-fin-settings]'));
    await press(page.locator('[data-fin-open-history]'));
    await expect(page.locator('[data-fin-history-note="budget"]')).toHaveText(CALM_JA);
    // the budget back: 再読み込み reads it
    await page.unroute(`${RELAY}/**`);
    await press(page.locator('[data-fin-history-retry]'));
    await expect(page.locator('[data-fin-history="all"] [data-fin-change]')).toHaveCount(1);
    await expect(page.locator('[data-fin-history-note]')).toHaveCount(0);
    await budgetTight(page);
    await press(page.locator('[data-fin-sheet="money.history"] [data-fin-sheet-close]'));
    const asked: string[] = [];
    page.on('request', (r) => void asked.push(r.postData() ?? ''));
    await ctx.setOffline(true);
    await press(page.locator('[data-fin-open-history]'));
    await expect(page.locator('[data-fin-history-note="offline"]')).toHaveText('変更履歴はオンラインのときに見られます。');
    expect(asked.filter((b) => b.includes('finlog'))).toEqual([]);
    await ctx.close();
  });

  test('the guest: no 変更履歴 row nor 履歴 link', async ({ page }) => {
    await page.goto('money/?demo&as=G&date=2026-11-20T12:00');
    await expect(page.locator('[data-fin-members]')).toContainText('メンバー専用');
    await expect(page.locator('[data-fin-open-history], [data-fin-entry-history], [data-fin-history]')).toHaveCount(0);
  });
});
