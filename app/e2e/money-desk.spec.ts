// お金の管理, the desk view of /money/ on a wide screen (components/finance/desk/, docs/finance.md "The desktop"), at
// 1440×900 with a mouse, on a record of its own (e2e/record.ts: the relay's real code) seeded with made-up money: a cell
// edited in place (Enter saves), a bulk change previewed (its count and balance change) then sent as one group and
// undone with ⌘Z, a row's 履歴 from fin_log, the export's file contents, and the guest told 「メンバー専用」 with nothing
// of the money asked for. Shots under SHOTS=<dir>.
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { newRecord } from './record.ts';
import type { Who } from './relay.ts';

const PAGE = 'money/';
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

const CATS = ['Groceries', 'Dining', 'Household', 'Travel', 'Rent', 'Other'];
const DESCS = ['スーパー', 'カフェ', 'ドラッグストア', '電車', '家賃', '日用品', 'パン屋', '映画'];

/** Made-up money: 36 entries over Sep–Nov 2026 (amounts and splits from the index, no randomness), a settlement and
 *  one deleted row, a template and the config. */
function seed(rec: ReturnType<typeof newRecord>): void {
  rec.event('A', 'fin_c', { id: 'cfg', cats: CATS, split: { A: 5000, B: 5000 }, notes: ['ランチ', 'コンビニ'] });
  for (let i = 0; i < 36; i++) {
    const m = 9 + Math.floor(i / 12), day = 1 + ((i * 7) % 28);
    const r = rec.event(i % 3 ? 'A' : 'B', 'fin_e', {
      id: `e2e-${String(i).padStart(2, '0')}`, k: 'x', d: `2026-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      amt: 300 + ((i * 1370) % 9000), payer: i % 3 ? 'A' : 'B', ps: [5000, 6000, 7000][i % 3], desc: DESCS[i % DESCS.length], cat: CATS[i % CATS.length]
    });
    expect(r.ok).toBe(true);
  }
  rec.event('B', 'fin_e', { id: 'e2e-settle', k: 's', d: '2026-10-31', amt: 5000, payer: 'B', ps: 0, desc: '精算', cat: '' });
  rec.event('A', 'fin_e', { id: 'e2e-gone', k: 'x', d: '2026-10-05', amt: 999, payer: 'A', ps: 5000, desc: '二重', cat: 'Other', del: Date.parse('2026-10-06T00:00:00Z') });
  rec.event('A', 'fin_t', { id: 'rent', desc: '家賃', cat: 'Rent', payer: 'A', amt: 90000, ps: null, months: [], day: 27, from: '2026-09', to: null });
}

async function open(page: Page, context: BrowserContext, who: Who = 'A') {
  const rec = newRecord();
  seed(rec);
  await rec.pair(context, who);
  await page.goto(PAGE);
  // (the record's rows in: 37 shown, the deleted one hidden)
  if (who !== 'G') await expect(page.locator('[data-desk-table]')).toHaveAttribute('data-rows', '37');
  return rec;
}
const row = (page: Page, id: string) => page.locator(`[data-desk-table] [data-id="${id}"]`);
const cell = (page: Page, id: string, col: string) => row(page, id).locator(`[data-col="${col}"]`);
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` });
}

test('a cell edited in place: Enter saves it to the record, Esc drops an edit, the totals follow', async ({ page, context }) => {
  const rec = await open(page, context);
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  await expect(page.locator('[data-desk-table]')).toHaveAttribute('data-rows', '37'); // the deleted one hidden
  await shot(page, 'desk-table');
  const before = Number(await page.locator('[data-total-spend]').getAttribute('data-total-spend'));

  await cell(page, 'e2e-35', 'amt').dblclick();
  const input = page.locator('[data-desk-edit]');
  await input.fill('4500');
  await input.press('Enter');
  await expect(cell(page, 'e2e-35', 'amt')).toHaveText(/^[¥￥]4,500$/); // (the ICU's yen sign: WebKit's half-width)
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.data.id === 'e2e-35').map((s) => [s.data.amt, s.ok])).toEqual([[4500, true]]);
  const was = 300 + ((35 * 1370) % 9000);
  await expect(page.locator('[data-total-spend]')).toHaveAttribute('data-total-spend', String(before - was + 4500));

  // Esc: nothing sent
  await cell(page, 'e2e-35', 'desc').dblclick();
  await page.locator('[data-desk-edit]').fill('なし');
  await page.locator('[data-desk-edit]').press('Escape');
  await expect(cell(page, 'e2e-35', 'desc')).not.toContainText('なし');
  expect(rec.sent.filter((s) => s.data.id === 'e2e-35')).toHaveLength(1);
});

test('a refused cell value keeps its editor: the text as typed, aria-invalid, the reason at the cell; Esc reverts', async ({ page, context }) => {
  const rec = await open(page, context);
  const amt = cell(page, 'e2e-35', 'amt');
  const was = await amt.textContent();
  await amt.dblclick();
  const input = page.locator('[data-desk-edit]');
  await input.fill('abc');
  await input.press('Enter');
  await expect(input).toHaveValue('abc');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[data-desk-cell-error]')).toHaveText('金額は1円〜1億円で');
  await expect(page.locator('[data-desk-toast]')).toHaveCount(0);
  await shot(page, 'desk-bad-edit');
  // edited, the reason goes; a bad date the same
  await input.fill('12');
  await expect(page.locator('[data-desk-cell-error]')).toHaveCount(0);
  await input.press('Escape');
  await expect(amt).toHaveText(was!);
  await cell(page, 'e2e-35', 'd').dblclick();
  await page.locator('[data-desk-edit]').fill('');
  await page.locator('[data-desk-edit]').press('Enter');
  await expect(page.locator('[data-desk-edit]')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[data-desk-cell-error]')).toBeVisible();
  await page.locator('[data-desk-edit]').press('Escape');
  await expect(page.locator('[data-desk-edit]')).toHaveCount(0);
  expect(rec.sent.filter((s) => s.data.id === 'e2e-35')).toHaveLength(0);
});

test('書き出す’s menu closes on Esc, a click outside and when a dialog opens; 支出を追加 says why it can’t save, centred', async ({ page, context }) => {
  await open(page, context);
  const menu = page.locator('details.menu:has([data-desk-export])');
  await page.locator('[data-desk-export]').click();
  await expect(menu).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveAttribute('open', '');
  await expect(page.locator('[data-desk-export]')).toBeFocused();
  await page.locator('[data-desk-export]').click();
  await page.locator('[data-desk-filters]').click({ position: { x: 600, y: 4 } });
  await expect(menu).not.toHaveAttribute('open', '');
  await page.locator('[data-desk-export]').click();
  await page.locator('[data-desk-add]').click();
  await expect(menu).not.toHaveAttribute('open', '');
  // 保存 with nothing typed: the amount's reason at its field, focused; a date emptied: its own
  const form = page.locator('[data-desk-form="x"]');
  await expect(form).toBeVisible();
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-f-error="amt"]')).toHaveText('1250のように金額を入力してください。');
  await expect(page.locator('[data-f-amt]')).toBeFocused();
  await page.locator('[data-f-amt]').fill('1200');
  await expect(page.locator('[data-f-error="amt"]')).toHaveCount(0);
  await page.locator('[data-f-date]').fill('');
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-f-error="date"]')).toBeVisible();
  // centred with a margin, not a bottom sheet
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const box = (await page.locator('dialog[open]').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(32);
  expect(900 - (box.y + box.height)).toBeGreaterThanOrEqual(32);
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
  await shot(page, 'desk-add-bad');
});

test('the desk’s words are the phone’s, and one yen sign throughout', async ({ page, context }) => {
  await open(page, context);
  await expect(page.locator('[data-sort="desc"]')).toHaveText('メモ');
  await expect(cell(page, 'e2e-35', 'amt')).toHaveText(/^¥[\d,]+$/);
  await expect(page.locator('[data-desk-totals] .bal')).toHaveText(/^[+−]?¥[\d,]+$/);
  await page.locator('[data-tab="recur"]').click();
  await expect(page.locator('[data-recur-new]')).toHaveText('＋ 定期の支出を追加');
  await expect(page.locator('[data-desk-recur]')).toContainText('✓ 記録ずみ');
  await page.locator('[data-tab="cfg"]').click();
  await expect(page.locator('[data-desk-config] h2')).toHaveText(['カテゴリー', /^既定の分担/, 'よく使うメモ']);
});

test('a bulk change: previewed with its count and balance change, sent as one batch, undone with ⌘Z', async ({ page, context }) => {
  const rec = await open(page, context);
  await page.locator('[data-f="q"]').fill('カフェ'); // e2e-01, -09, -17, -25, -33
  await expect(page.locator('[data-desk-table]')).toHaveAttribute('data-rows', '5');
  // (the URL written once the typing pauses: deskParts debounced)
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('カフェ');
  await page.locator('[data-desk-all]').check();
  await expect(page.locator('[data-desk-bulk]')).toHaveAttribute('data-desk-bulk', '5');
  await page.locator('[data-bulk-payer]').selectOption('B');
  await page.locator('[data-bulk-payer-go]').click();
  const pv = page.locator('[data-desk-preview]');
  await expect(pv).toHaveAttribute('data-count', '3'); // e2e-09 and -33 were B's already (i % 3 = 0)
  expect(Number(await pv.getAttribute('data-delta'))).toBeLessThan(0);
  await shot(page, 'desk-preview');
  const balance = await page.locator('[data-desk-balance]').getAttribute('data-desk-balance');
  await page.locator('[data-desk-bulk-yes]').click();
  for (const id of ['e2e-01', 'e2e-09', 'e2e-17', 'e2e-25', 'e2e-33']) await expect(cell(page, id, 'payer')).toHaveText('うめ');
  await expect.poll(() => rec.sent.filter((s) => s.data.payer === 'B' && s.ok).length).toBe(3);
  await expect(page.locator('[data-desk-balance]')).not.toHaveAttribute('data-desk-balance', balance!);

  await expect(page.locator('[data-desk-undo]')).toBeEnabled(); // (the record took it)
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('body').press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  for (const id of ['e2e-01', 'e2e-17', 'e2e-25']) await expect(cell(page, id, 'payer')).toHaveText('ウェイ');
  for (const id of ['e2e-09', 'e2e-33']) await expect(cell(page, id, 'payer')).toHaveText('うめ');
  await expect(page.locator('[data-desk-balance]')).toHaveAttribute('data-desk-balance', balance!);
  await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(6);
  await expect(page.locator('[data-desk-toast]')).toContainText('取り消した');
});

test('a delete asks for 「削除」 typed first; a row’s 履歴 lists who changed what', async ({ page, context }) => {
  const rec = await open(page, context);
  await row(page, 'e2e-30').locator('[data-desk-check]').click();
  await page.locator('[data-bulk-del]').click();
  const yes = page.locator('[data-desk-bulk-yes]');
  await expect(yes).toBeDisabled();
  await page.locator('[data-desk-word]').fill('削除');
  await yes.click();
  await expect(page.locator('[data-desk-table]')).toHaveAttribute('data-rows', '36');
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-30' && typeof s.data.del === 'number').length).toBe(1);

  await page.locator('[data-f="del"]').check();
  await row(page, 'e2e-30').locator('[data-desk-history]').click();
  const drawer = page.locator('[data-desk-drawer="e2e-30"]');
  await expect(drawer.locator('[data-log-seq]')).toHaveCount(2);
  await expect(drawer.locator('[data-log-seq]').first().locator('[data-log-field="del"]')).toContainText('有効');
  await expect(drawer.locator('[data-log-seq]').first().locator('[data-log-field="del"]')).toContainText('削除');
  await shot(page, 'desk-history');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('export: the CSV holds the rows in view, the XLSX is a workbook', async ({ page, context }) => {
  await open(page, context);
  await page.locator('[data-f="kind"]').selectOption('s');
  await expect(page.locator('[data-desk-table]')).toHaveAttribute('data-rows', '1');
  await page.locator('[data-desk-export]').click();
  const [csv] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export="csv"]').click()]);
  expect(csv.suggestedFilename()).toBe('okane-2026-11-04.csv');
  const text = readFileSync((await csv.path())!, 'utf8');
  expect(text.split('\r\n')).toEqual(['\ufeff日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID', expect.stringMatching(/^2026-10-31,精算,,うめ,100,0,5000,精算,,-?\d+,e2e-settle$/), '']);

  await page.locator('[data-desk-export]').click();
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export="xlsx"]').click()]);
  const bytes = readFileSync((await xlsx.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.toString('utf8')).toContain('e2e-settle');
});

test('the guest: 「メンバー専用」, the money never asked for', async ({ page, context }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    const body = r.postData() ?? '';
    if (/"kinds"\s*:\s*"fin"|"finlog"|"fin_/.test(body)) asked.push(body);
  });
  const rec = await open(page, context, 'G');
  await expect(page.locator('[data-desk-guest]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'メンバー専用' })).toBeVisible();
  await expect(page.locator('[data-desk-table]')).toHaveCount(0);
  expect(asked).toEqual([]);
  expect(rec.sent).toEqual([]);
  await shot(page, 'desk-guest');
});

test('定期: the month grid shows what is recorded, a click records a due month; 設定 opens on the config', async ({ page, context }) => {
  const rec = await open(page, context);
  await page.locator('[data-tab="recur"]').click();
  await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('recur');
  const rent = page.locator('[data-grid-row="rent"]');
  await expect(rent.locator('[data-cell="2026-08"]')).toHaveAttribute('data-state', 'off');
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'due');
  await rent.locator('[data-cell="2026-11"] button').click();
  await expect(rent.locator('[data-cell="2026-11"]')).toHaveAttribute('data-state', 'rec');
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'rent#2026-11').map((s) => [s.data.amt, s.data.ps, s.ok])).toEqual([[90000, 5000, true]]);
  await page.locator('[data-recur-item="rent"]').click();
  await expect(page.locator('[data-r-amt]')).toHaveValue('90000');
  await shot(page, 'desk-recur');
  await page.locator('[data-tab="cfg"]').click();
  await expect(page.locator('[data-desk-config] li')).toHaveCount(CATS.length + 2);
  await shot(page, 'desk-config');
});

test('精算: prefilled with who owes whom and how much, one save brings the balance to 0', async ({ page, context }) => {
  const rec = await open(page, context);
  await expect(page.locator('[data-desk-table]')).toHaveAttribute('data-rows', '37');
  const net = Number(await page.locator('[data-desk-balance]').getAttribute('data-desk-balance'));
  expect(net).toBeGreaterThan(0); // うめ owes ウェイ
  await page.locator('[data-desk-settle]').click();
  await expect(page.locator('[data-f-amt]')).toHaveValue(String(net));
  await expect(page.locator('[data-f-payer]')).toHaveValue('B');
  await shot(page, 'desk-settle');
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-desk-balance]')).toHaveAttribute('data-desk-balance', '0');
  await expect.poll(() => rec.sent.filter((s) => s.data.k === 's').map((s) => [s.data.amt, s.data.payer, s.data.ps, s.ok])).toEqual([[net, 'B', 0, true]]);
});
