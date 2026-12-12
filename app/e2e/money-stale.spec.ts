// A money edit made over a copy the other phone had changed (review LM-04, docs/backend.md "API" `base`): the record
// refuses it `stale`, the phone says so in お金's words and shows the entry as it now stands; on /money and in the
// island's sheet. On a record of its own (e2e/record.ts, the relay's real code). WebKit taps, Chromium clicks.
import { expect, howOf, test, type Browser, type How, type Locator, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';
import { islandUp } from './island.ts';
import { fromMenu } from './hud.ts';

test.use({ viewport: { width: 393, height: 852 } });
let how: How = 'click';
const press = (l: Locator) => l[how]();
test.beforeEach(({}, info) => void (how = howOf(info.project.name)));

const STALE = 'ほかの端末で変更されていたため、保存できませんでした。内容を確認して、もう一度編集してください。';
const entry = { id: 'e-stale', k: 'x', d: '2026-11-20', amt: 1000, payer: 'A', ps: 5000, desc: 'スーパー', cat: '食費' };

async function phone(browser: Browser) {
  const record = newRecord();
  expect(record.event('A', 'fin_e', entry)).toMatchObject({ ok: true });
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await ctx.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await record.pair(ctx, 'A');
  return { record, ctx, page: await ctx.newPage() };
}

/** The entry opened from this phone's copy; meanwhile the other phone changes its amount; then a note saved here. */
async function editStale(page: Page, record: ReturnType<typeof newRecord>) {
  const row = page.locator(`[data-fin-entry="${entry.id}"]`);
  await expect(row).toBeVisible();
  await press(row.locator('[data-fin-edit]'));
  await expect(page.locator('[data-fin-field="desc"]')).toBeVisible();
  // うめ's phone: the amount changed, this page not told yet
  expect(record.event('B', 'fin_e', { ...entry, amt: 1500 })).toMatchObject({ ok: true });
  await page.locator('[data-fin-field="desc"]').fill('スーパー（まとめ買い）');
  await press(page.locator('[data-fin-save]'));
}

test('/money: an edit from a stale copy is refused and said; the entry read again shows the other phone’s amount', async ({ browser }) => {
  const { record, ctx, page } = await phone(browser);
  await page.goto('money/');
  await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
  await editStale(page, record);
  await expect(page.locator('.banner[role="status"]')).toContainText(STALE);
  expect(record.sent.filter((s) => s.type === 'fin_e').map((s) => s.ok)).toEqual([false]);
  // the record kept the other phone's, never this one's
  expect(record.rowsOf('fin_e').map(([, d]) => [d.amt, d.desc])).toEqual([[1500, 'スーパー']]);
  await expect(page.locator(`[data-fin-entry="${entry.id}"]`)).toContainText('1,500');
  await ctx.close();
});

test('the island’s お金 sheet: the same stale edit refused, said in お金’s words, the entry read again', async ({ browser }) => {
  const { record, ctx, page } = await phone(browser);
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'money', how);
  await editStale(page, record);
  await expect(page.locator('.banner[role="status"]')).toContainText(STALE);
  expect(record.sent.filter((s) => s.type === 'fin_e').map((s) => s.ok)).toEqual([false]);
  expect(record.rowsOf('fin_e').map(([, d]) => [d.amt, d.desc])).toEqual([[1500, 'スーパー']]);
  await expect(page.locator(`[data-fin-entry="${entry.id}"]`)).toContainText('1,500');
  await ctx.close();
});
