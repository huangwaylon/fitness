// お金の管理's 取り込み (docs/finance.md "The desk's import"; desk/ImportPanel.svelte): at 1440×900 on the e2e record
// (e2e/record.ts: the relay's real code) seeded with made-up money (moneyDesk.ts). A made-up statement dropped as its
// Shift_JIS file: converted, its format told, its account picked; a table that isn't a statement refused, the
// formats read named; at 1024 a look-alike in view, no sideways scroll; the default split kept on this computer;
// 1,000 statement lines drawn a window at a time. The bank import's flow: money-desk-bank.spec.ts; staging in
// detail: lib/finance/import/stage.test.ts.
import { expect, test, type Page } from './fixtures.ts';
import { DESK, openDesk, seeded, shot, sjis, sonyCsv } from './moneyDesk.ts';

const bank = (d: string, shop: string, out: string | number, bal: number, inn: string | number = '') => [d, shop, 'JPY', String(inn), String(out), String(bal)].join('\t');
const LINES = [bank('2026年10月1日', 'ミドリ商店', 1500, 98500), bank('2026年10月2日', 'ATM', 10000, 88500), bank('2026年10月3日', 'サクラ食堂', 1200, 87300),
  bank('2026年10月4日', 'アオバ薬局', 800, 86500), bank('2026年10月5日', '給与', '', 286500, 200000)];
const STATEMENT = ['入出金明細', ...LINES].join('\n');

async function pasteIn(page: Page, text: string) {
  await page.locator('[data-imp-paste]').fill(text);
  await page.locator('[data-imp-load]').click();
  await expect(page.locator('[data-imp-acct]')).toHaveValue('sony');
}

test.describe('the desk: 取り込み', () => {
  test.use(DESK);

  test('a Shift_JIS statement dropped: converted, its format told and its account picked; a table that isn\'t one refused, naming the formats read', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    // (a table of another kind first: an older app's export)
    await page.locator('[data-imp-file]').setInputFiles({ name: 'okane.csv', mimeType: 'text/csv', buffer: sjis('日付,メモ,金額\r\n2026-10-10,パン,1200\r\n') });
    await expect(page.locator('[data-imp-error]')).toHaveText('Can’t read this file: not a statement this app reads (Sony Bank 普通預金 (FutsuRireki.csv))');
    const csv = sjis(sonyCsv([['2026-10-05', 'Visaデビット 12 345678 ミドリ商店', -1500, 98_500], ['2026-10-06', '振込 ﾍﾝｷﾝ', 500, 99_000]]));
    await page.locator('[data-imp-drop]').evaluate((el, bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'FutsuRireki.csv', { type: 'text/csv' }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [...csv]);
    await expect(page.locator('[data-imp-enc]')).toHaveAttribute('data-imp-enc', 'converted from Shift_JIS');
    await expect(page.locator('[data-imp-source]')).toHaveAttribute('data-imp-fmt', 'sony-futsu');
    await expect(page.locator('[data-imp-acct]')).toHaveValue('sony');
    await expect(page.locator('[data-imp-line]')).toHaveCount(2);
    // the memo shown clean (the shop; NFKC: the half-width kana full), as printed in its title
    await expect(page.locator('[data-imp-line]').nth(0).locator('[data-col="desc"]')).toHaveText('ミドリ商店');
    await expect(page.locator('[data-imp-line]').nth(0).locator('[data-col="desc"]')).toHaveAttribute('title', 'Visaデビット 12 345678 ミドリ商店');
    await expect(page.locator('[data-imp-line]').nth(1).locator('[data-col="desc"]')).toHaveText('振込 ヘンキン');
    await expect(page.locator('[data-imp-line]').nth(0).locator('[data-col="amt"]')).toHaveText('-¥1,500');
    await expect(page.locator('[data-imp-line]').nth(1).locator('[data-col="amt"]')).toHaveText('+¥500');
  });
});

test.describe('the desk: 取り込み at 1024', () => {
  test.use({ ...DESK, viewport: { width: 1024, height: 768 } });

  test('a bank statement at 1024: a look-alike of a phone\'s entry offered (unticked), Show and Accept in view; no sideways scroll; the other\'s yen whole', async ({ page, context }) => {
    await openDesk(page, context);
    await page.locator('[data-tab="import"]').click();
    // (the seed's e2e-20: ¥700 on 2026-10-01)
    expect([seeded(20).d, seeded(20).amt]).toEqual(['2026-10-01', 700]);
    await pasteIn(page, ['入出金明細', ...LINES.slice(0, 2), bank('2026年10月3日', 'コンビニ カエデ', 700, 87800), bank('2026年10月4日', 'サクラ食堂', 1200, 86600)].join('\n'));
    const like = page.locator('[data-imp-line]').nth(2);
    await expect(like).toHaveAttribute('data-inc', 'false');
    await expect(like).toHaveAttribute('data-offer', 'link');
    await expect(like.locator('[data-imp-why]')).toContainText('Looks like 2026-10-01');
    await expect(like.locator('[data-imp-accept]')).toBeInViewport();
    await expect(like.locator('[data-imp-own="e2e-20"]')).toBeInViewport();
    for (const i of [0, 1, 3]) await page.locator('[data-imp-line]').nth(i).locator('[data-col="d"]').click();
    const grid = page.locator('[data-imp-grid]');
    expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // (the other's yen whole beside the presets: 80 : 20 of ¥1,500)
    const first = page.locator('[data-imp-line]').first();
    await expect(first.locator('[data-imp-other]')).toHaveText('うめ ¥300');
    expect(await first.locator('[data-imp-other]').evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right)).toBe(true);
    // (the presets as the desk writes a split, payer : other; the Note column wide enough to read its reason, all of it in
    // its title; Make a rule only on the row under the mouse or the cursor's)
    await expect(first.locator('[data-imp-preset]')).toHaveText(['80 : 20', '100 : 0', '50 : 50']);
    expect(await like.locator('[data-imp-why]').evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(200);
    await expect(like.locator('[data-imp-why]')).toHaveAttribute('title', /^Looks like 2026-10-01/);
    const rule = first.locator('[data-imp-make-rule]');
    await page.locator('[data-imp-summary]').hover();
    await expect(rule).toHaveCSS('opacity', '0');
    await first.locator('[data-col="amt"]').hover();
    await expect(rule).toHaveCSS('opacity', '1');
    await shot(page, 'desk-import-1024');
    await like.locator('[data-imp-own="e2e-20"]').click();
    await expect(page.locator('[data-desk-drawer="e2e-20"]')).toBeVisible();
  });
});

test.describe('the desk: 取り込み, the split kept', () => {
  test.use(DESK);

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
