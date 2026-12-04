// お金の管理's 取り込み (docs/finance.md "The desk's import"; desk/ImportPanel.svelte): at 1440×900 on the e2e record
// (e2e/record.ts: the relay's real code) seeded with made-up money (moneyDesk.ts). A bank statement pasted, rules
// written and saved (on the config), a 要確認 row fixed, the reconciliation to the yen, the commit as one undoable batch
// (変更履歴: 取り込み n件), the same statement again all 重複, ⌘Z; an お金 export's CSV dropped; a Shift_JIS bank CSV chosen.
// Synthetic shops and amounts only. The parsing, staging and ids in detail: desk/importParse.test.ts, importStage.test.ts.
import { expect, test, type Page } from './fixtures.ts';
import { DESK, openDesk, row, SEEDED, shot, table, UNDO } from './moneyDesk.ts';

const bank = (d: string, shop: string, out: string | number, bal: number, inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
const STATEMENT = ['入出金明細', bank('2026年10月1日', 'ミドリ商店', 1500, 98500), bank('2026年10月2日', 'ATM', 10000, 88500), bank('2026年10月3日', 'サクラ食堂', 1200, 87300),
  bank('2026年9月31日', 'ミドリ商店', 300, 87000), bank('2026年10月4日', '給与', '', 287000, 200000)].join('\n');
/** 「取引日,摘要,お支払金額,お預り金額,残高 / 2026/10/05,ミドリ商店,"1,500",,98500 / 2026/10/06,ﾍﾝｷﾝ,,500,99000」 in Shift_JIS. */
const SJIS_CSV = 'juaI+JP6LJNFl3YsgqiOeJWli+CKeiyCqJdhguiL4Ip6LI5jjYINCjIwMjYvMTAvMDUsg36DaIOKj6STWCwiMSw1MDAiLCw5ODUwMA0KMjAyNi8xMC8wNizN3bfdLCw1MDAsOTkwMDANCg==';

const rows = (page: Page, status?: string) => page.locator(`[data-imp-row]${status ? `[data-status="${status}"]` : ''}`);
async function pasteIn(page: Page, text: string) {
  await page.locator('[data-imp-paste]').fill(text);
  await page.locator('[data-imp-load]').click();
}

test.describe('the desk: 取り込み', () => {
  test.use(DESK);

  test('a bank statement: rules saved, a 要確認 fixed, reconciled, one batch; again all 重複; ⌘Z undoes', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    await pasteIn(page, STATEMENT);
    await expect(page.locator('[data-imp-format]')).toHaveValue('bank');
    await expect(rows(page)).toHaveCount(5);
    // no rules yet: every debit shared 未分類, the bad date 要確認, the salary money in
    await expect(rows(page, 'ok')).toHaveCount(3);
    await expect(rows(page, 'bad')).toHaveCount(1);
    await expect(rows(page, 'bad').locator('[data-imp-why]')).toContainText('Date unreadable');

    // the rules: ミドリ shared Groceries, ATM skipped
    await page.locator('[data-imp-rule-add]').click();
    await page.locator('[data-rule="0"] [data-rule-p]').fill('みどり');
    await page.locator('[data-rule="0"] [data-rule-cat]').fill('Groceries');
    await page.locator('[data-rule="0"] [data-rule-cat]').press('Tab');
    await page.locator('[data-imp-rule-add]').click();
    await page.locator('[data-rule="1"] [data-rule-p]').fill('ATM');
    await page.locator('[data-rule="1"] [data-rule-m]').selectOption('skip');
    await expect(rows(page, 'skip')).toHaveCount(2);
    await expect(page.locator('[data-imp-row="0"] [data-col="cat"]')).toHaveText('Groceries');
    // the unsaved rules survive the record changing under them (a cell edited on 記録: a new config object read)
    await page.locator('[data-tab="rec"]').click();
    await table(page).locator('[data-r="0"] [data-col="desc"]').dblclick();
    await page.locator('[data-desk-edit]').fill('Edited');
    await page.locator('[data-desk-edit]').press('Enter');
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok).length).toBe(1);
    await page.locator('[data-tab="imp"]').click();
    await expect(page.locator('[data-rule]')).toHaveCount(2);
    await expect(rows(page, 'skip')).toHaveCount(2);
    await expect(page.locator('[data-imp-row="2"] [data-imp-why]')).toContainText('No rule');
    // beside the rules at 1440, the last column's button whole (not clipped by the sheet)
    const grid = (await page.locator('[data-imp-grid]').boundingBox())!;
    const add = (await page.locator('[data-imp-row="2"] [data-imp-addrule]').boundingBox())!;
    expect(add.x + add.width).toBeLessThanOrEqual(grid.x + grid.width - 2);
    // 種別 whole in its select (スキップ), the reason on one line, its full text in the title
    const fits = await rows(page, 'skip').first().locator('[data-imp-kind]').evaluate((el: HTMLSelectElement) => {
      const cs = getComputedStyle(el), c = document.createElement('canvas').getContext('2d')!;
      c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      // (the select's arrow takes ~18px of its inner width)
      return c.measureText(el.selectedOptions[0].text).width + 18 <= el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    });
    expect(fits).toBe(true);
    for (const why of [page.locator('[data-imp-row="2"] [data-imp-why]'), rows(page, 'bad').locator('[data-imp-why]')]) {
      expect(await why.locator('.txt').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      await expect(why).toHaveAttribute('title', (await why.locator('.txt').textContent())!);
    }
    // a share typed to the hundredth (33.33 %) set on a row: kept exact
    await page.locator('[data-imp-row="0"] input[type="checkbox"]').check();
    await page.locator('[data-imp-bulk-share]').fill('33.33');
    await page.getByRole('button', { name: 'Set split' }).click();
    await page.getByRole('button', { name: 'Clear selection' }).click();
    await page.locator('[data-imp-rules-save]').click();
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_c' && s.ok).map((s) => s.data.rules)).toEqual([[{ p: 'みどり', m: 'share', cat: 'Groceries' }, { p: 'ATM', m: 'skip' }]]);
    await expect(page.locator('[data-imp-rules-save]')).toBeDisabled();

    // the 要確認 row's date fixed: reconciled to the yen (13,000 out = 3,000 + 10,000 skipped)
    await expect(page.locator('[data-imp-recon]')).toHaveAttribute('data-balanced', 'false');
    // Needs review: the Review filter
    await page.locator('[data-imp-review]').click();
    await expect(page.locator('[data-imp-show="bad"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await rows(page, 'bad').locator('[data-col="d"] button').click();
    await page.locator('[data-imp-edit]').fill('2026-09-30');
    await page.locator('[data-imp-edit]').press('Enter');
    await expect(rows(page, 'bad')).toHaveCount(0);
    await expect(page.locator('[data-imp-review]')).toHaveCount(0);
    await page.locator('[data-imp-show="all"]').click();
    await expect(page.locator('[data-imp-recon]')).toHaveAttribute('data-balanced', 'true');
    await expect(page.locator('[data-imp-recon] .stats')).toHaveAttribute('title', /¥13,000 = imported ¥3,000 \(3\) \+ skipped ¥10,000 \(1\)/);
    await expect(page.locator('[data-imp-recon] .stats')).toContainText('Skipped 2'); // (the ATM and the salary's money in)
    await expect(page.locator('[data-imp-matched]')).toBeVisible();
    await expect(page.locator('[data-imp-ok-yen]')).toHaveAttribute('data-imp-ok-yen', '3000');
    await shot(page, 'desk-import');

    // the preview, then one batch
    await page.locator('[data-imp-commit]').click();
    await expect(page.locator('[data-imp-preview]')).toHaveAttribute('data-count', '3');
    await expect(page.locator('[data-imp-count="skip"]')).toHaveText('Skip 2');
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok).length).toBe(4);
    expect(rec.sent.find((s) => s.type === 'fin_e' && s.data.desc === 'ミドリ商店' && s.data.d === '2026-10-01')?.data.ps).toBe(3333);
    await expect(rows(page, 'dup')).toHaveCount(3);
    await page.locator('[data-tab="rec"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 3));
    await page.locator('[data-tab="log"]').click();
    const first = page.locator('[data-desk-log] [data-log-group]').first();
    await expect(first).toHaveAttribute('data-log-group', 'import');
    await expect(first).toContainText('Import (3)');

    // the same statement again: every row taken is 重複, nothing to take
    await page.locator('[data-tab="imp"]').click();
    await page.locator('[data-imp-reset]').click();
    await pasteIn(page, STATEMENT);
    // (the fixed row too: its id is the statement row's, whatever was edited)
    await expect(rows(page, 'dup')).toHaveCount(3);
    await expect(rows(page, 'ok')).toHaveCount(0);
    await expect(rows(page, 'skip')).toHaveCount(2);
    await expect(page.locator('[data-imp-commit]')).toBeDisabled();

    // ⌘Z: the import undone (its entries deleted)
    await page.locator('body').press(UNDO);
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok && s.data.del !== undefined).length).toBe(3);
    await page.locator('[data-tab="rec"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  });

  test('an お金 export\'s CSV dropped: its payers and shares, the file\'s ids (one already in the record), a deleted row skipped', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    const csv = '\ufeff日付,メモ,カテゴリー,支払った人,分担A(%),分担B(%),金額,種別,状態,残高(A側),ID\r\n2026-10-10,パン,Groceries,B,20,80,"1,200",支出,,0,ex-1\r\n'
      + '2026-10-11,米,Groceries,A,50,50,2000,支出,,0,ex-2\r\n2026-10-12,x,Other,A,100,0,10,支出,削除,0,ex-3\r\n2026-09-01,スーパー,Groceries,A,50,50,300,支出,,0,e2e-00\r\n';
    await page.locator('[data-imp-drop]').evaluate((el, text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'okane-2026-10.csv', { type: 'text/csv' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, csv);
    await expect(page.locator('[data-imp-format]')).toHaveValue('export');
    await expect(rows(page, 'ok')).toHaveCount(2);
    await expect(rows(page, 'skip')).toHaveCount(1);
    await expect(rows(page, 'dup')).toHaveCount(1);
    await expect(rows(page, 'dup').locator('[data-imp-why]')).toContainText('Same ID already recorded');
    await page.locator('[data-imp-commit]').click();
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok).map((s) => [s.data.id, s.data.payer, s.data.ps, s.data.amt])).toEqual([['ex-1', 'B', 8000, 1200], ['ex-2', 'A', 5000, 2000]]);
    await page.locator('[data-tab="rec"]').click();
    await expect(row(page, 'ex-1')).toBeVisible();
  });

  test('a Shift_JIS bank CSV chosen: converted, its columns mapped, money in skipped', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    await page.locator('[data-imp-file]').setInputFiles({ name: 'meisai.csv', mimeType: 'text/csv', buffer: Buffer.from(SJIS_CSV, 'base64') });
    await expect(page.locator('[data-imp-enc]')).toHaveAttribute('data-imp-enc', 'converted from Shift_JIS');
    await expect(page.locator('[data-imp-format]')).toHaveValue('generic');
    await expect(page.locator('[data-map="amt"]')).toHaveValue('2');
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-imp-row="0"]')).toHaveAttribute('data-status', 'ok');
    await expect(page.locator('[data-imp-row="0"] [data-col="desc"]')).toHaveText('ミドリ商店');
    await expect(page.locator('[data-imp-row="0"] [data-col="amt"]')).toHaveText('¥1,500');
    await expect(page.locator('[data-imp-row="1"] [data-imp-why]')).toContainText('Money in');
    // money in is never taken: its 種別 can't be set to an expense, nor by a bulk set over it
    await expect(page.locator('[data-imp-row="1"] [data-imp-kind]')).toBeDisabled();
    await page.locator('[data-imp-all]').check();
    await page.locator('[data-imp-bulk-kind]').selectOption('x');
    await page.locator('[data-imp-bulk-kind] + button').click();
    await expect(page.locator('[data-imp-row="1"]')).toHaveAttribute('data-status', 'skip');
    await expect(page.locator('[data-imp-commit]')).toHaveText('Import (1)');
  });
});

test.describe('the desk: 取り込み, the mapping kept', () => {
  test.use(DESK);

  test('a headerless table\'s mapping is never kept under its first row (money); a header\'s is, by its names', async ({ page, context }) => {
    await openDesk(page, context);
    // (an older copy's mapping kept under a row of money: dropped as the kept ones are read)
    await page.evaluate(() => localStorage.setItem('island.money.importMaps', JSON.stringify({ '2026-10-01\u001fパン\u001f300': { map: { d: 0, amt: 2, credit: -1, desc: 1, cat: -1, payer: -1, ps: -1, id: -1, bal: -1 }, header: false } })));
    await page.locator('[data-tab="imp"]').click();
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
});

test.describe('the desk: 取り込み, a big file', () => {
  test.use(DESK);

  // A busy statement (1,000 made-up rows: 3,000 timed out on CI's chromium-x3, three copies at once, 7760f6090; 1,000 is still ~10× the window): the staging list draws a window (as the table), so loading it,
  // ticking a row and switching the filter stay quick; the last row reached by scrolling, edited in place.
  test('1,000 rows pasted: a window of rows drawn, every row reachable, a cell edited at the end', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    const N = 1000;
    const lines = ['入出金明細', ...Array.from({ length: N }, (_, i) => bank(`2026年${1 + (i % 12)}月${1 + (i % 28)}日`, `ミセ${i}`, 100 + (i % 900), 9_000_000 - i * 37))];
    await page.locator('[data-imp-paste]').fill(lines.join('\n'));
    const t0 = Date.now();
    await page.locator('[data-imp-load]').click();
    await expect(page.locator('[data-imp-commit]')).toHaveText(`Import (${N})`);
    const loaded = Date.now() - t0;
    const grid = page.locator('[data-imp-grid]');
    await expect(grid).toHaveAttribute('data-rows', String(N));
    // a row ticked, the filter switched: the bulk bar and the filtered list
    const t1 = Date.now();
    await rows(page).first().locator('input[type="checkbox"]').check();
    await expect(page.locator('[data-imp-bulk]')).toHaveAttribute('data-imp-bulk', '1');
    const ticked = Date.now() - t1;
    const t2 = Date.now();
    await page.locator('[data-imp-show="skip"]').click();
    await expect(grid).toHaveAttribute('data-rows', '0');
    await page.locator('[data-imp-show="all"]').click();
    await expect(grid).toHaveAttribute('data-rows', String(N));
    const filtered = Date.now() - t2;
    test.info().annotations.push({ type: 'perf', description: `load ${loaded} ms, tick ${ticked} ms, filter ×2 ${filtered} ms` });
    expect(await rows(page).count()).toBeLessThan(120);
    // the end of the list scrolled to: the last row drawn, its memo edited
    await page.locator('[data-imp-body]').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const lastRow = page.locator(`[data-imp-row="${N - 1}"]`);
    await expect(lastRow).toBeVisible();
    await lastRow.locator('[data-col="desc"] button').click();
    await page.locator('[data-imp-edit]').fill('ミセ最後');
    await page.locator('[data-imp-edit]').press('Enter');
    await expect(lastRow.locator('[data-col="desc"]')).toHaveText('ミセ最後');
  });
});
