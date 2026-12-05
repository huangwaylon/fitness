// お金の管理's 取り込み (docs/finance.md "The desk's import"; desk/ImportPanel.svelte): at 1440×900 on the e2e record
// (e2e/record.ts: the relay's real code) seeded with made-up money (moneyDesk.ts). A bank statement pasted: nothing
// included by default, rows toggled by click, Space, ↑/↓ and Shift-click, the split presets (keys 1-3 include), the
// commit (entries and left-out marks, one undoable batch: History's Import n), the same statement again 0 new, ⌘Z and
// its rows new again, an overlapping one only its new rows, excluded-before kept across a reload and included later;
// rules pre-setting rows; an お金 export's CSV dropped; a Shift_JIS bank CSV chosen; the Bank marker and filter in
// Entries; at 1024 a look-alike's marker in view, no sideways scroll. Synthetic shops and amounts only. The parsing,
// staging and ids in detail: desk/importFormats.test.ts, importStage.test.ts.
import { expect, test, type Page } from './fixtures.ts';
import { DESK, editMode, openDesk, row, SEEDED, seeded, shot, table, UNDO } from './moneyDesk.ts';

const bank = (d: string, shop: string, out: string | number, bal: number, inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
const LINES = [bank('2026年10月1日', 'ミドリ商店', 1500, 98500), bank('2026年10月2日', 'ATM', 10000, 88500), bank('2026年10月3日', 'サクラ食堂', 1200, 87300),
  bank('2026年10月4日', 'アオバ薬局', 800, 86500), bank('2026年10月5日', '給与', '', 286500, 200000)];
const STATEMENT = ['入出金明細', ...LINES].join('\n');
/** Next month's export: its first two rows last month's, then two new. */
const NEXT = ['入出金明細', ...LINES.slice(3), bank('2026年11月1日', 'ミドリ商店', 700, 285800), bank('2026年11月2日', 'カエデ書店', 2000, 283800)].join('\n');
/** 「取引日,摘要,お支払金額,お預り金額,残高 / 2026/10/05,ミドリ商店,"1,500",,98500 / 2026/10/06,ﾍﾝｷﾝ,,500,99000」 in Shift_JIS. */
const SJIS_CSV = 'juaI+JP6LJNFl3YsgqiOeJWli+CKeiyCqJdhguiL4Ip6LI5jjYINCjIwMjYvMTAvMDUsg36DaIOKj6STWCwiMSw1MDAiLCw5ODUwMA0KMjAyNi8xMC8wNizN3bfdLCw1MDAsOTkwMDANCg==';

const rows = (page: Page, group?: string) => page.locator(`[data-imp-row]${group ? `[data-group="${group}"]` : ''}`);
const imp = (page: Page, i: number) => page.locator(`[data-imp-row="${i}"]`);
const show = (page: Page, view: string) => page.locator(`[data-imp-show="${view}"]`).click();
async function pasteIn(page: Page, text: string) {
  await page.locator('[data-imp-paste]').fill(text);
  await page.locator('[data-imp-load]').click();
}
async function again(page: Page, text: string) {
  await page.locator('[data-imp-reset]').click();
  await pasteIn(page, text);
}
async function commit(page: Page) {
  await page.locator('[data-imp-commit]').click();
  await page.locator('[data-imp-yes]').click();
}

test.describe('the desk: 取り込み', () => {
  test.use(DESK);

  // (the left-out marks, fin_x, are retired: the import is rebuilt around bank lines, fin_b, next)
  test.fixme('a bank statement: none included, toggled by click / Space / ↑↓ / Shift-click, split presets, one batch; again 0 new; ⌘Z and they are new again', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    await pasteIn(page, STATEMENT);
    await expect(page.locator('[data-imp-format]')).toHaveValue('bank');
    // four new rows, none included, each 80 : 20 paid by the viewer; the salary money in, apart
    await expect(rows(page, 'new')).toHaveCount(4);
    await expect(page.locator('[data-imp-row][data-inc="true"]')).toHaveCount(0);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('New 4');
    await expect(page.locator('[data-imp-show="credit"]')).toHaveText('Money in 1');
    await expect(page.locator('[data-imp-show="todo"], [data-imp-show="out"], [data-imp-rest]')).toHaveCount(0);
    await expect(page.locator('[data-imp-commit]')).toHaveText('Import 0');
    // (a row left out: its split a quiet dash)
    await expect(imp(page, 0).locator('[data-col="ps"]')).toHaveText('—');
    await expect(imp(page, 0).locator('[data-col="payer"] select')).toHaveValue('A');

    // a click anywhere on a row includes it (at 80 : 20), again excludes it; its preset 100 : 0
    await imp(page, 0).locator('[data-col="desc"]').click();
    await expect(imp(page, 0)).toHaveAttribute('data-inc', 'true');
    await expect(imp(page, 0).locator('[data-imp-preset="8000"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(imp(page, 0).locator('[data-imp-other]')).toHaveText('うめ ¥300');
    await imp(page, 0).locator('[data-col="amt"]').click();
    await expect(imp(page, 0)).toHaveAttribute('data-inc', 'false');
    await imp(page, 0).locator('[data-imp-inc]').click();
    await expect(imp(page, 0)).toHaveAttribute('data-inc', 'true');
    await imp(page, 0).locator('[data-imp-preset="10000"]').click();
    await expect(imp(page, 0).locator('[data-imp-other]')).toHaveText('うめ ¥0');
    await expect(imp(page, 0)).toHaveAttribute('data-inc', 'true');
    // ↓ and Space: the next row; key 3 includes it at 50 : 50
    await page.keyboard.press('ArrowDown');
    await expect(imp(page, 1)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'true');
    await page.keyboard.press('Space');
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'false');
    await page.keyboard.press('3');
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'true');
    await expect(imp(page, 1).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'false');
    // Shift-click: a range (rows 2 and 3), then 50 : 50 for every included
    await imp(page, 2).locator('[data-col="d"]').click();
    await imp(page, 3).locator('[data-col="d"]').click({ modifiers: ['Shift'] });
    await expect(page.locator('[data-imp-row][data-inc="true"]')).toHaveCount(3);
    await page.locator('[data-imp-bulk-preset="5000"]').click();
    await expect(imp(page, 0).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await imp(page, 0).locator('[data-imp-preset="8000"]').click();
    // the filters
    await show(page, 'in');
    await expect(rows(page)).toHaveCount(3);
    await show(page, 'new');
    await expect(rows(page)).toHaveCount(4);
    // Include all shown, Clear
    await page.locator('[data-imp-include-all]').click();
    await expect(page.locator('[data-imp-row][data-inc="true"]')).toHaveCount(4);
    await page.locator('[data-imp-clear]').click();
    await expect(page.locator('[data-imp-row][data-inc="true"]')).toHaveCount(0);
    for (const i of [0, 2, 3]) await imp(page, i).locator('[data-col="desc"]').click();
    await imp(page, 0).locator('[data-imp-preset="8000"]').click();
    // the footer: 1,500 at 80 : 20, 1,200 and 800 at 50 : 50 (the presets kept through Clear)
    await expect(page.locator('[data-imp-n]')).toHaveAttribute('data-imp-n', '3');
    await expect(page.locator('[data-imp-ok-yen]')).toHaveAttribute('data-imp-ok-yen', '3500');
    await expect(page.locator('[data-imp-mine]')).toHaveAttribute('data-imp-mine', String(1200 + 600 + 400));
    await expect(page.locator('[data-imp-theirs]')).toHaveAttribute('data-imp-theirs', String(300 + 600 + 400));
    await expect(page.locator('[data-imp-recon]')).toHaveAttribute('data-balanced', 'true');
    await expect(page.locator('[data-imp-mismatch]')).toHaveCount(0);
    await expect(page.locator('[data-imp-recon] .stats')).toHaveAttribute('title', /¥13,500 = including ¥3,500 \(3\) \+ left out ¥10,000 \(1\)/);
    await shot(page, 'desk-import');

    // the preview: 3 entries, the ATM remembered as excluded; one batch
    await page.locator('[data-imp-commit]').click();
    await expect(page.locator('[data-imp-preview]')).toHaveAttribute('data-count', '3');
    await expect(page.locator('[data-imp-preview]')).toHaveAttribute('data-marks', '1');
    await expect(page.locator('[data-imp-preview] .bigp')).toHaveText('Import 3 · 1 other remembered as not shared (Excluded before)');
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.filter((s) => s.ok).map((s) => [s.type, s.data.desc ?? s.data.amt, s.data.ps])).toEqual([
      ['fin_e', 'ミドリ商店', 8000], ['fin_x', 10000, undefined], ['fin_e', 'サクラ食堂', 5000], ['fin_e', 'アオバ薬局', 5000]
    ]);
    await expect(rows(page)).toHaveCount(0);
    await page.locator('[data-tab="log"]').click();
    const first = page.locator('[data-desk-log] [data-log-group]').first();
    await expect(first).toHaveAttribute('data-log-group', 'import');
    await expect(first).toContainText('Import 3 · 1 excluded');

    // the same statement again: every row imported or excluded before, 0 new
    await page.locator('[data-tab="imp"]').click();
    await again(page, STATEMENT);
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('[data-imp-show="new"]')).toHaveText('New 0');
    await expect(page.locator('[data-imp-show="dup"]')).toHaveText('Imported 3');
    await expect(page.locator('[data-imp-show="before"]')).toHaveText('Excluded before 1');
    await expect(page.locator('[data-imp-commit]')).toBeDisabled();
    await show(page, 'dup');
    const dup = rows(page, 'dup').first();
    await expect(dup.locator('[data-imp-why] .txt')).toHaveText('Imported');
    await expect(dup.locator('[data-imp-inc]')).toBeDisabled();
    // Show: the entry's History
    await dup.locator('[data-imp-own]').click();
    await expect(page.locator(`[data-desk-drawer="${await dup.locator('[data-imp-own]').getAttribute('data-imp-own')}"]`)).toHaveAttribute('data-desk-drawer-type', 'fin_e');
    await page.locator('[data-desk-drawer-close]').click();

    // in Entries: the bank's rows marked, and filtered
    await page.locator('[data-tab="rec"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 3));
    await expect(table(page).locator('[data-desk-bank-tag]')).toHaveCount(3);
    await page.locator('[data-f="bank"]').check();
    await expect(table(page)).toHaveAttribute('data-rows', '3');
    await page.locator('[data-f="bank"]').uncheck();

    // ⌘Z: the import undone (its entries deleted, its mark cleared)
    await page.locator('body').press(UNDO);
    await expect.poll(() => rec.sent.filter((s) => s.ok && s.data.del !== undefined).map((s) => s.type).sort()).toEqual(['fin_e', 'fin_e', 'fin_e', 'fin_x']);
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));

    // the statement again: its rows to review again, none included; one included writes over its deleted entry
    await page.locator('[data-tab="imp"]').click();
    await again(page, STATEMENT);
    await expect(rows(page, 'new')).toHaveCount(4);
    await expect(page.locator('[data-imp-row][data-inc="true"]')).toHaveCount(0);
    await expect(page.locator('[data-imp-show="dup"], [data-imp-show="before"]')).toHaveCount(0);
    await expect(imp(page, 0).locator('[data-imp-why] .txt')).toHaveText('Imported before, deleted since');
    await imp(page, 0).locator('[data-col="desc"]').click();
    const n = rec.sent.length;
    await commit(page);
    await expect.poll(() => rec.sent.slice(n).filter((s) => s.ok).map((s) => [s.type, s.data.desc ?? s.data.amt, s.data.del !== undefined])).toEqual([
      ['fin_e', 'ミドリ商店', false], ['fin_x', 10000, false], ['fin_x', 1200, false], ['fin_x', 800, false]
    ]);
    await page.locator('[data-tab="rec"]').click();
    await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 1));
  });

  test.fixme('next month\'s overlapping export: only its new rows; excluded before kept across a reload, included later (its mark cleared)', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    await pasteIn(page, STATEMENT);
    await imp(page, 0).locator('[data-col="desc"]').click();
    // the rest left out: all remembered as excluded
    await page.locator('[data-imp-commit]').click();
    await expect(page.locator('[data-imp-preview]')).toHaveAttribute('data-marks', '3');
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.filter((s) => s.ok).map((s) => s.type)).toEqual(['fin_e', 'fin_x', 'fin_x', 'fin_x']);

    // a reload: the marks are the record's, not the page's
    await page.reload();
    // (the URL keeps the tab: Import again)
    await expect(page.locator('[data-imp-paste]')).toBeVisible();
    await pasteIn(page, NEXT);
    // the pharmacy (excluded before) and the salary (money in) apart; two new rows
    await expect(rows(page, 'new')).toHaveCount(2);
    await expect(page.locator('[data-imp-show="before"]')).toHaveText('Excluded before 1');
    await show(page, 'before');
    await expect(rows(page, 'before').locator('[data-imp-why] .txt')).toHaveText('Excluded before');
    await rows(page, 'before').locator('[data-col="desc"]').click();
    await expect(rows(page, 'before')).toHaveAttribute('data-inc', 'true');
    await show(page, 'new');
    await imp(page, 2).locator('[data-col="desc"]').click();
    await page.locator('[data-imp-commit]').click();
    await expect(page.locator('[data-imp-preview]')).toHaveAttribute('data-marks', '1');
    await page.locator('[data-imp-yes]').click();
    await expect.poll(() => rec.sent.filter((s) => s.ok).slice(4).map((s) => [s.type, s.data.desc ?? null, s.data.del !== undefined])).toEqual([
      ['fin_e', 'アオバ薬局', false], ['fin_x', null, true], ['fin_e', 'ミドリ商店', false], ['fin_x', null, false]
    ]);
    // (the one left out remembered: nothing to ask next time)
    await again(page, NEXT);
    await expect(rows(page, 'new')).toHaveCount(0);
    await expect(page.locator('[data-imp-show="dup"]')).toHaveText('Imported 2');
    await expect(page.locator('[data-imp-show="before"]')).toHaveText('Excluded before 1');
  });

  test('rules pre-set rows (included at their split and category, or excluded), overridable; saved on the config', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    await pasteIn(page, STATEMENT);
    await page.locator('[data-imp-rules] summary').click();
    await page.locator('[data-imp-rule-add]').click();
    await page.locator('[data-rule="0"] [data-rule-p]').fill('みどり');
    await page.locator('[data-rule="0"] [data-rule-cat]').fill('Groceries');
    await page.locator('[data-rule="0"] [data-rule-cat]').press('Tab');
    await page.locator('[data-imp-rule-add]').click();
    await page.locator('[data-rule="1"] [data-rule-p]').fill('ATM');
    await page.locator('[data-rule="1"] [data-rule-m]').selectOption('skip');
    await expect(imp(page, 0)).toHaveAttribute('data-inc', 'true');
    await expect(imp(page, 0).locator('[data-col="cat"]')).toHaveText('Groceries');
    await expect(imp(page, 0).locator('[data-imp-why]')).toHaveText('Rule “みどり”');
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'false');
    await expect(imp(page, 1).locator('[data-imp-why]')).toHaveText('Rule “ATM”: skip');
    await imp(page, 1).locator('[data-col="desc"]').click();
    await expect(imp(page, 1)).toHaveAttribute('data-inc', 'true');
    // the unsaved rules survive the record changing under them (a cell edited on Entries: a new config object read)
    await page.locator('[data-tab="rec"]').click();
    await editMode(page);
    await table(page).locator('[data-r="0"] [data-col="desc"]').dblclick();
    await page.locator('[data-desk-edit]').fill('Edited');
    await page.locator('[data-desk-edit]').press('Enter');
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok).length).toBe(1);
    await page.locator('[data-tab="imp"]').click();
    await expect(page.locator('[data-rule]')).toHaveCount(2);
    await page.locator('[data-imp-rules-save]').click();
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_c' && s.ok).map((s) => s.data.rules)).toEqual([[{ p: 'みどり', m: 'share', cat: 'Groceries' }, { p: 'ATM', m: 'skip' }]]);
    // a custom split typed to the hundredth (33.33 %): kept exact
    await imp(page, 0).locator('[data-imp-custom]').click();
    await page.locator('[data-imp-edit]').fill('33.33');
    await page.locator('[data-imp-edit]').press('Enter');
    await expect(imp(page, 0).locator('[data-imp-custom]')).toHaveText('33.33:66.67');
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok && s.data.d === '2026-10-01').map((s) => [s.data.ps, s.data.cat])).toEqual([[3333, 'Groceries']]);
  });

  test('an お金 export\'s CSV dropped: its payers and shares, the file\'s ids (one already in the record), a deleted row excluded', async ({ page, context }) => {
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
    await expect(rows(page, 'new')).toHaveCount(3);
    await expect(imp(page, 2)).toHaveAttribute('data-inc', 'false');
    await expect(imp(page, 2).locator('[data-imp-why]')).toHaveText('Deleted in the file');
    await expect(page.locator('[data-imp-show="dup"]')).toHaveText('Imported 1');
    for (const i of [0, 1]) await imp(page, i).locator('[data-col="desc"]').click();
    await expect(page.locator('[data-imp-commit]')).toHaveText('Import 2');
    await commit(page);
    await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.ok).map((s) => [s.data.id, s.data.payer, s.data.ps, s.data.amt])).toEqual([['ex-1', 'B', 8000, 1200], ['ex-2', 'A', 5000, 2000]]);
    await page.locator('[data-tab="rec"]').click();
    await expect(row(page, 'ex-1')).toBeVisible();
  });

  test('a Shift_JIS bank CSV chosen: converted, its columns mapped, money in never includable', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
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

  test('a look-alike typed on a phone (the same yen 2 days off): its marker and Show in the Memo cell, in view; no sideways scroll', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    // (the seed's e2e-20: ¥700 on 2026-10-01)
    expect([seeded(20).d, seeded(20).amt]).toEqual(['2026-10-01', 700]);
    await pasteIn(page, ['入出金明細', ...LINES.slice(0, 2), bank('2026年10月3日', 'コンビニ カエデ', 700, 87800), ...LINES.slice(2)].join('\n'));
    const like = imp(page, 2);
    await expect(like).toHaveAttribute('data-inc', 'false');
    await expect(like.locator('[data-col="desc"] [data-imp-like-mark]')).toBeInViewport();
    await expect(like.locator('[data-col="desc"] [data-imp-like="e2e-20"]')).toBeInViewport();
    for (const i of [0, 1, 3]) await imp(page, i).locator('[data-col="desc"]').click();
    const grid = page.locator('[data-imp-grid]');
    expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // (the other's yen whole beside the presets)
    await expect(imp(page, 0).locator('[data-imp-other]')).toHaveText('うめ ¥300');
    for (const i of [0, 1]) expect(await imp(page, i).locator('[data-imp-other]').evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right)).toBe(true);
    await shot(page, 'desk-import-1024');
    await like.locator('[data-imp-like]').click();
    await expect(page.locator('[data-desk-drawer="e2e-20"]')).toBeVisible();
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

  test('the import\'s default split kept on this computer (50 : 50 for the next file); the config\'s default share untouched', async ({ page, context }) => {
    const rec = await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    await pasteIn(page, STATEMENT);
    await page.locator('[data-imp-split="5000"]').click();
    await imp(page, 0).locator('[data-col="desc"]').click();
    await expect(imp(page, 0).locator('[data-imp-preset="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await page.locator('[data-tab="imp"]').click();
    await pasteIn(page, STATEMENT);
    await expect(page.locator('[data-imp-split="5000"]')).toHaveAttribute('aria-pressed', 'true');
    await imp(page, 0).locator('[data-col="desc"]').click();
    await expect(imp(page, 0).locator('[data-imp-other]')).toHaveText('うめ ¥750');
    expect(rec.sent.filter((s) => s.type === 'fin_c')).toEqual([]);
  });
});

test.describe('the desk: 取り込み, a big file', () => {
  test.use(DESK);

  // A busy statement (1,000 made-up rows: 3,000 timed out on CI's chromium-x3, three copies at once, 7760f6090; 1,000 is still ~10× the window): the staging list draws a window (as the table), so loading it,
  // toggling rows and switching the filter stay quick; the last row reached by the keyboard, edited in place.
  test('1,000 rows pasted: a window of rows drawn, every row reachable, a cell edited at the end', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="imp"]').click();
    const N = 1000;
    const lines = ['入出金明細', ...Array.from({ length: N }, (_, i) => bank(`2026年${1 + (i % 12)}月${1 + (i % 28)}日`, `ミセ${i}`, 100 + (i % 900), 9_000_000 - i * 37))];
    await page.locator('[data-imp-paste]').fill(lines.join('\n'));
    const t0 = Date.now();
    await page.locator('[data-imp-load]').click();
    await expect(page.locator('[data-imp-show="new"]')).toHaveText(`New ${N}`);
    const loaded = Date.now() - t0;
    const grid = page.locator('[data-imp-grid]');
    await expect(grid).toHaveAttribute('data-rows', String(N));
    // a row toggled, all shown included, the filter switched
    const t1 = Date.now();
    await rows(page).first().locator('[data-col="desc"]').click();
    await expect(page.locator('[data-imp-commit]')).toHaveText('Import 1');
    await page.locator('[data-imp-include-all]').click();
    await expect(page.locator('[data-imp-commit]')).toHaveText(`Import ${N}`);
    const ticked = Date.now() - t1;
    const t2 = Date.now();
    await show(page, 'in');
    await expect(page.locator('[data-imp-show="in"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(grid).toHaveAttribute('data-rows', String(N));
    await show(page, 'new');
    await expect(grid).toHaveAttribute('data-rows', String(N));
    const filtered = Date.now() - t2;
    test.info().annotations.push({ type: 'perf', description: `load ${loaded} ms, tick ${ticked} ms, filter ×2 ${filtered} ms` });
    expect(await rows(page).count()).toBeLessThan(120);
    // the end of the list by the keyboard (End): the last row drawn and focused, its memo edited (Enter)
    await rows(page).first().focus();
    await page.keyboard.press('End');
    const lastRow = page.locator(`[data-imp-row="${N - 1}"]`);
    await expect(lastRow).toBeFocused();
    await page.keyboard.press('Enter');
    await page.locator('[data-imp-edit]').fill('ミセ最後');
    await page.locator('[data-imp-edit]').press('Enter');
    await expect(lastRow.locator('[data-col="desc"]')).toHaveText('ミセ最後');
    await expect(lastRow).toHaveAttribute('data-inc', 'true');
  });
});
