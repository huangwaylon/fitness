// お金の管理's 取り込み (docs/finance.md "The desk's import"; desk/ImportPanel.svelte): at 1440×900 on the e2e record
// (e2e/record.ts: the relay's real code) seeded with made-up money (moneyDesk.ts). An お金 export's CSV dropped; a
// Shift_JIS table chosen; a mapping kept by its header; at 1024 a bank statement's look-alike in view, no sideways
// scroll; the default split kept on this computer; 1,000 statement lines drawn a window at a time. The bank import's
// flow: money-desk-bank.spec.ts. Synthetic shops and amounts only; parsing and staging in detail:
// desk/importFormats.test.ts, importStage.test.ts, bankStage.test.ts.
import { expect, test, type Page } from './fixtures.ts';
import { DESK, openDesk, row, seeded, shot } from './moneyDesk.ts';

const bank = (d: string, shop: string, out: string | number, bal: number, inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
const LINES = [bank('2026年10月1日', 'ミドリ商店', 1500, 98500), bank('2026年10月2日', 'ATM', 10000, 88500), bank('2026年10月3日', 'サクラ食堂', 1200, 87300),
  bank('2026年10月4日', 'アオバ薬局', 800, 86500), bank('2026年10月5日', '給与', '', 286500, 200000)];
const STATEMENT = ['入出金明細', ...LINES].join('\n');
/** 「取引日,摘要,お支払金額,お預り金額,残高 / 2026/10/05,ミドリ商店,"1,500",,98500 / 2026/10/06,ﾍﾝｷﾝ,,500,99000」 in Shift_JIS. */
const SJIS_CSV = 'juaI+JP6LJNFl3YsgqiOeJWli+CKeiyCqJdhguiL4Ip6LI5jjYINCjIwMjYvMTAvMDUsg36DaIOKj6STWCwiMSw1MDAiLCw5ODUwMA0KMjAyNi8xMC8wNizN3bfdLCw1MDAsOTkwMDANCg==';

const rows = (page: Page, group?: string) => page.locator(`[data-imp-row]${group ? `[data-group="${group}"]` : ''}`);
const imp = (page: Page, i: number) => page.locator(`[data-imp-row="${i}"]`);
const show = (page: Page, view: string) => page.locator(`[data-imp-show="${view}"]`).click();
async function pasteIn(page: Page, text: string) {
  await page.locator('[data-imp-paste]').fill(text);
  await page.locator('[data-imp-load]').click();
}
async function commit(page: Page) {
  await page.locator('[data-imp-commit]').click();
  await page.locator('[data-imp-yes]').click();
}

test.describe('the desk: 取り込み', () => {
  test.use(DESK);

  test('an お金 export\'s CSV dropped: its payers and shares, the file\'s ids (one already in the record), a deleted row excluded', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    const csv = '\ufeff日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID\r\n2026-10-10,パン,Groceries,B,20,80,"1,200",支出,,0,ex-1\r\n'
      + '2026-10-11,米,Groceries,A,50,50,2000,支出,,0,ex-2\r\n2026-10-12,x,Other,A,100,0,10,支出,削除,0,ex-3\r\n2026-09-01,スーパー,Groceries,A,50,50,300,支出,,0,e2e-00\r\n';
    await page.locator('[data-imp-drop]').evaluate((el, text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'okane-2026-10.csv', { type: 'text/csv' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, csv);
    await expect(page.locator('[data-imp-format]')).toHaveValue('export');
    await expect(rows(page, 'new')).toHaveCount(3);
    await expect(imp(page, 2)).toHaveAttribute('data-inc', 'false');
    await expect(imp(page, 2).locator('[data-imp-why]')).toHaveText('Deleted in the file');
    await expect(page.locator('[data-imp-show="dup"]')).toHaveText('Imported 1');
    for (const i of [0, 1]) await imp(page, i).locator('[data-col="desc"]').click();
    await expect(page.locator('[data-imp-commit]')).toHaveText('Import 2');
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok).map((s) => [s.data.id, s.data.payer, s.data.ps, s.data.amt])).toEqual([['ex-1', 'B', 8000, 1200], ['ex-2', 'A', 5000, 2000]]);
    await page.locator('[data-tab="entries"]').click();
    await expect(row(page, 'ex-1')).toBeVisible();
  });

  test('a Shift_JIS bank CSV chosen: converted, its columns mapped, money in never includable', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await page.locator('[data-imp-file]').setInputFiles({ name: 'meisai.csv', mimeType: 'text/csv', buffer: Buffer.from(SJIS_CSV, 'base64') });
    await expect(page.locator('[data-imp-enc]')).toHaveAttribute('data-imp-enc', 'converted from Shift_JIS');
    await expect(page.locator('[data-imp-format]')).toHaveValue('generic');
    await expect(page.locator('[data-map="amt"]')).toHaveValue('2');
    await expect(rows(page)).toHaveCount(1);
    await expect(imp(page, 0).locator('[data-col="desc"]')).toHaveText('ミドリ商店');
    await expect(imp(page, 0).locator('[data-col="amt"]')).toHaveText('¥1,500');
    await show(page, 'credit');
    await expect(imp(page, 1).locator('[data-imp-why]')).toContainText('Money in');
    await expect(imp(page, 1).locator('[data-imp-inc]')).toBeDisabled();
    await imp(page, 1).locator('[data-col="desc"]').click();
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'false');
    await expect(page.locator('[data-imp-include-all]')).toBeDisabled();
    await expect(page.locator('[data-imp-commit]')).toHaveText('Import 0');
  });
});

test.describe('the desk: 取り込み at 1024', () => {
  test.use({ ...DESK, viewport: { width: 1024, height: 768 } });

  test('a bank statement at 1024: a look-alike of a phone\'s entry linked, Show in view; no sideways scroll; the other\'s yen whole', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    // (the seed's e2e-20: ¥700 on 2026-10-01)
    expect([seeded(20).d, seeded(20).amt]).toEqual(['2026-10-01', 700]);
    await pasteIn(page, ['入出金明細', ...LINES.slice(0, 2), bank('2026年10月3日', 'コンビニ カエデ', 700, 87800), bank('2026年10月4日', 'サクラ食堂', 1200, 86600)].join('\n'));
    const like = page.locator('[data-imp-line]').nth(2);
    await expect(like).toHaveAttribute('data-inc', 'true');
    await expect(like.locator('[data-imp-why]')).toContainText('Looks like 2026-10-01');
    await expect(like.locator('[data-imp-own="e2e-20"]')).toBeInViewport();
    for (const i of [0, 1, 3]) await page.locator('[data-imp-line]').nth(i).locator('[data-col="d"]').click();
    const grid = page.locator('[data-imp-grid]');
    expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // (the other's yen whole beside the presets: 80 : 20 of ¥1,500)
    const first = page.locator('[data-imp-line]').first();
    await expect(first.locator('[data-imp-other]')).toHaveText('うめ ¥300');
    expect(await first.locator('[data-imp-other]').evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right)).toBe(true);
    await shot(page, 'desk-import-1024');
    await like.locator('[data-imp-own="e2e-20"]').click();
    await expect(page.locator('[data-desk-drawer="e2e-20"]')).toBeVisible();
  });
});

test.describe('the desk: 取り込み, the mapping kept', () => {
  test.use(DESK);

  test('a headerless table\'s mapping is never kept under its first row (money); a header\'s is, by its names', async ({ page, context }) => {
    await openDesk(page, context);
    // (an older copy's mapping kept under a row of money: dropped as the kept ones are read)
    await page.evaluate(() => localStorage.setItem('island.money.importMaps', JSON.stringify({ '2026-10-01\u001fパン\u001f300': { map: { d: 0, amt: 2, credit: -1, desc: 1, cat: -1, payer: -1, ps: -1, id: -1, bal: -1 }, header: false } })));
    await page.locator('[data-tab="import"]').click();
    await page.locator('[data-imp-paste]').fill('2026-11-01,スーパー,3200,メモ\n2026-11-02,カフェ,800,');
    await page.locator('[data-imp-load]').click();
    await page.locator('[data-map="cat"]').selectOption('3');
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('island.money.importMaps') ?? '{}') as Record<string, unknown>);
    expect(await kept()).toEqual({});
    await page.locator('[data-imp-reset]').click();
    await page.locator('[data-imp-paste]').fill('日付,店,金額\n2026-11-01,スーパー,3200');
    await page.locator('[data-imp-load]').click();
    await page.locator('[data-map="desc"]').selectOption('1');
    expect(Object.keys(await kept())).toEqual(['日付\u001f店\u001f金額']);
  });

  test('the import\'s default split kept on this computer (50 : 50 for the next file); the config\'s default share untouched', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    await pasteIn(page, STATEMENT);
    await page.locator('[data-imp-split="5000"]').click();
    const first = () => page.locator('[data-imp-line]').first();
    await first().locator('[data-col="d"]').click();
    await expect(first().locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await page.locator('[data-tab="import"]').click();
    await pasteIn(page, STATEMENT);
    await expect(page.locator('[data-imp-split="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await first().locator('[data-col="d"]').click();
    await expect(first().locator('[data-imp-other]')).toHaveText('うめ ¥750');
    expect(rec.sent.filter((s) => s.type === 'fin_c')).toEqual([]);
  });
});

test.describe('the desk: 取り込み, a big file', () => {
  test.use(DESK);

  // A busy statement (1,000 made-up rows: 3,000 timed out on CI's chromium-x3, three copies at once, 7760f6090; 1,000 is still ~10× the window): the staging list draws a window (as the table), so loading it,
  // toggling rows and switching the filter stay quick; the last row reached by the keyboard, edited in place.
  test('1,000 lines pasted: a window of lines drawn, every line reachable, a memo edited at the end', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    const N = 1000;
    let bal = 9_000_000;
    const lines = ['入出金明細', ...Array.from({ length: N }, (_, i) => bank(`2026年${1 + (i % 12)}月${1 + (i % 28)}日`, `ミセ${i}`, 100 + (i % 900), (bal -= 100 + (i % 900))))];
    await page.locator('[data-imp-paste]').fill(lines.join('\n'));
    const t0 = Date.now();
    await page.locator('[data-imp-load]').click();
    await expect(page.locator('[data-imp-show="new"]')).toHaveText(`To review ${N}`);
    const loaded = Date.now() - t0;
    const grid = page.locator('[data-imp-grid]');
    await expect(grid).toHaveAttribute('data-rows', String(N));
    // a line toggled, all shown included, the filter switched
    const t1 = Date.now();
    await page.locator('[data-imp-line]').first().locator('[data-col="d"]').click();
    await expect(page.locator('[data-imp-n]')).toHaveAttribute('data-imp-n', '1');
    await page.locator('[data-imp-include-all]').click();
    await expect(page.locator('[data-imp-n]')).toHaveAttribute('data-imp-n', String(N));
    const ticked = Date.now() - t1;
    const t2 = Date.now();
    await page.locator('[data-imp-show="in"]').click();
    await expect(grid).toHaveAttribute('data-rows', String(N));
    await page.locator('[data-imp-show="new"]').click();
    await expect(grid).toHaveAttribute('data-rows', String(N));
    const filtered = Date.now() - t2;
    test.info().annotations.push({ type: 'perf', description: `load ${loaded} ms, tick ${ticked} ms, filter ×2 ${filtered} ms` });
    expect(await page.locator('[data-imp-line]').count()).toBeLessThan(120);
    // the end of the list by the keyboard (End): the last line drawn and focused, its memo edited (Enter)
    await page.locator('[data-imp-line]').first().focus();
    await page.keyboard.press('End');
    const lastLine = page.locator(`[data-imp-pos="${N - 1}"]`);
    await expect(lastLine).toBeFocused();
    await page.keyboard.press('Enter');
    await page.locator('[data-imp-edit]').fill('ミセ最後');
    await page.locator('[data-imp-edit]').press('Enter');
    await expect(lastLine.locator('[data-col="desc"]')).toHaveText('ミセ最後');
    await expect(lastLine).toHaveAttribute('data-inc', 'true');
  });
});
