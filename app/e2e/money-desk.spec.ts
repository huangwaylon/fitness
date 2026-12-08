// お金の管理, the desk view of /money/ on a wide screen (docs/finance.md "The desktop"): the table. A cell edited in place
// (Enter saves, Tab saves and moves on, Esc drops, a refused value keeps its editor), the filters and the sort in the
// URL (a reload opens the same view), the keys ("/", Esc, the arrows, ⌘A), the words and the one yen sign, the
// export's menu and its files (the rows in view; quotes, commas and would-be formulas kept as text), 精算's prefill,
// and the guest told 「メンバー専用」 with nothing of the money asked for. The rules themselves: desk/*.test.ts.
// Shots under SHOTS=<dir>.
import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures.ts';
import { balance, CATS, cell, DESK, editor, openDesk, row, SEEDED, seeded, shot, table, toast } from './moneyDesk.ts';
import { KEY_OF } from './relay.ts';

test.use(DESK);

test('a cell edited in place: Enter saves it to the record, Tab saves and moves right, Esc drops an edit, the totals follow', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  await shot(page, 'desk-table');
  // one count of rows, the table's (the status line never a second one beside it)
  await expect(page.locator('[data-desk-totals]')).toContainText(`${SEEDED} rows`);
  await expect(page.locator('footer.status')).not.toContainText('rows');
  const before = Number(await page.locator('[data-total-spend]').getAttribute('data-total-spend'));

  await cell(page, 'e2e-35', 'amt').dblclick();
  await editor(page).fill('4500');
  await editor(page).press('Enter');
  await expect(cell(page, 'e2e-35', 'amt')).toHaveText('¥4,500');
  await expect.poll(() => rec.sent.filter((s) => s.type === 'fin_e' && s.data.id === 'e2e-35').map((s) => [s.data.amt, s.ok])).toEqual([[4500, true]]);
  await expect(page.locator('[data-total-spend]')).toHaveAttribute('data-total-spend', String(before - seeded(35).amt + 4500));

  // Tab: the memo saved, the cursor on the category (as Sheets); Enter opens its picker (Settings' categories, 未分類
  // first), ↓ moves (past the last, back to the first), Enter takes the marked one
  await cell(page, 'e2e-35', 'desc').dblclick();
  await editor(page).fill('  夕飯  ');
  await editor(page).press('Tab');
  await expect(cell(page, 'e2e-35', 'cat')).toBeFocused();
  await page.keyboard.press('Enter');
  const picker = cell(page, 'e2e-35', 'cat').locator('input[role="combobox"][data-desk-edit]');
  await expect(picker).toBeFocused();
  await expect(picker).toHaveAttribute('aria-expanded', 'true');
  const options = page.locator('[data-cat-list]:visible [role="option"]');
  await expect(options).toHaveText(['Uncategorized', ...CATS]);
  await expect(page.locator('[data-cat-list]:visible [aria-selected="true"]')).toHaveText('Other');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-cat-list]:visible [aria-selected="true"]')).toHaveText('Uncategorized');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-35').map((s) => [s.data.desc, s.data.cat, s.ok]).slice(1)).toEqual([['夕飯', 'Other', true], ['夕飯', '', true]]);
  // typed: the list filtered as it's typed, Enter the first; a category Settings lacks refused, said at the cell, Esc
  // drops it (nothing sent)
  await cell(page, 'e2e-35', 'cat').click();
  await page.keyboard.type('din');
  await expect(options).toHaveText(['Dining']);
  await page.keyboard.press('Enter');
  await expect(cell(page, 'e2e-35', 'cat')).toHaveText('Dining');
  const sentN = rec.sent.length;
  await cell(page, 'e2e-35', 'cat').click();
  await page.keyboard.type('Shopping');
  await expect(options).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-desk-cell-error]')).toHaveText('Not a category in Settings: Shopping');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(cell(page, 'e2e-35', 'cat')).toHaveText('Dining');
  expect(rec.sent.slice(sentN)).toEqual([]);

  // the payer's select; a full-width share (a Japanese keyboard's) read as its digits
  await cell(page, 'e2e-35', 'payer').dblclick();
  await editor(page).selectOption('B');
  await editor(page).press('Enter');
  await expect(cell(page, 'e2e-35', 'payer')).toHaveText('うめ');
  await cell(page, 'e2e-35', 'ps').dblclick();
  await editor(page).fill('２５');
  await editor(page).press('Enter');
  await expect(cell(page, 'e2e-35', 'ps')).toHaveText('25 : 75');
  await expect.poll(() => rec.sent.filter((s) => s.data.id === 'e2e-35').map((s) => [s.data.payer, s.data.ps, s.ok]).slice(4)).toEqual([['B', 7000, true], ['B', 2500, true]]); // (payer : other: 25 the new payer's own)

  // Esc: nothing sent
  const n = rec.sent.length;
  await cell(page, 'e2e-35', 'desc').dblclick();
  await editor(page).fill('なし');
  await editor(page).press('Escape');
  await expect(cell(page, 'e2e-35', 'desc')).toHaveText('夕飯');
  await expect(cell(page, 'e2e-35', 'desc')).toBeFocused();
  expect(rec.sent.length).toBe(n);
});

test('a refused cell value keeps its editor: the text as typed, aria-invalid, the reason at the cell; Esc reverts', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const amt = cell(page, 'e2e-35', 'amt');
  const was = await amt.textContent();
  await amt.dblclick();
  const input = editor(page);
  for (const bad of ['abc', '0', '100000001']) {
    await input.fill(bad);
    await input.press('Enter');
    await expect(input).toHaveValue(bad);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-desk-cell-error]')).toHaveText('Amount: ¥1 to ¥100,000,000');
  }
  await expect(toast(page)).toHaveCount(0);
  await shot(page, 'desk-bad-edit');
  // edited, the reason goes; Esc puts the cell back
  await input.fill('12');
  await expect(page.locator('[data-desk-cell-error]')).toHaveCount(0);
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
  await input.press('Escape');
  await expect(amt).toHaveText(was!);
  // a share over 100, a date emptied: their own reasons
  await cell(page, 'e2e-35', 'ps').dblclick();
  await editor(page).fill('101');
  await editor(page).press('Enter');
  await expect(page.locator('[data-desk-cell-error]')).toHaveText('Split: the payer’s share, 0 to 100');
  await editor(page).press('Escape');
  await cell(page, 'e2e-35', 'd').dblclick();
  await editor(page).fill('');
  await editor(page).press('Enter');
  await expect(editor(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[data-desk-cell-error]')).toHaveText('Date as YYYY-MM-DD');
  await editor(page).press('Escape');
  await expect(editor(page)).toHaveCount(0);
  // a settlement's share isn't a cell to edit
  await cell(page, 'e2e-settle', 'ps').dblclick();
  await expect(editor(page)).toHaveCount(0);
  expect(rec.sent).toEqual([]);
});

test('the filters and the sort: each narrows the table, all kept in the URL; a reload opens the same view', async ({ page, context }) => {
  await openDesk(page, context, { query: '?payer=B&kind=x&from=2026-10&sort=amt.asc', rows: 8 });
  // B's expenses from October: entries 12…35, every third; cheapest first
  const want = [12, 15, 18, 21, 24, 27, 30, 33].map(seeded).sort((a, b) => a.amt - b.amt);
  await expect.poll(() => table(page).locator('[data-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-id')))).toEqual(want.map((x) => x.id));
  await expect(page.locator('[data-f="payer"]')).toHaveValue('B');
  await expect(page.locator('[data-sort="amt"]').locator('..')).toHaveAttribute('aria-sort', 'ascending');
  // the totals row: the view's spend
  await expect(page.locator('[data-total-spend]')).toHaveAttribute('data-total-spend', String(want.reduce((s, x) => s + x.amt, 0)));

  await page.locator('[data-f-clear]').click();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  await expect.poll(() => new URL(page.url()).search).toBe('?sort=amt.asc');
  // 未分類: the settlement alone; a month range; the deleted shown too
  await page.locator('[data-f="cat"]').selectOption({ label: 'Uncategorized' });
  await expect(table(page)).toHaveAttribute('data-rows', '1');
  await expect(row(page, 'e2e-settle')).toBeVisible();
  await page.locator('[data-f="cat"]').selectOption({ label: 'All categories' });
  await page.locator('[data-f="from"]').selectOption('2026-10');
  await page.locator('[data-f="to"]').selectOption('2026-10');
  await expect(table(page)).toHaveAttribute('data-rows', '13'); // 12 entries and the settlement
  // (the Status column only while the deleted are shown)
  await expect(table(page).locator('[data-sort="del"]')).toHaveCount(0);
  await page.locator('[data-f="del"]').check();
  await expect(table(page)).toHaveAttribute('data-rows', '14');
  await expect(row(page, 'e2e-gone')).toHaveClass(/gone/);
  await expect(row(page, 'e2e-gone').locator('[data-col="del"]')).toHaveText('Deleted');
  // the search: half-width katakana finds カフェ (Oct: entries 17 and the hidden none)
  await page.locator('[data-f="q"]').fill('ｶﾌｪ');
  await expect(table(page)).toHaveAttribute('data-rows', '1');
  await expect(row(page, 'e2e-17')).toBeVisible();
  // a column's title sorts by it, again the other way
  await page.locator('[data-sort="desc"]').click();
  await expect(page.locator('[data-sort="desc"]').locator('..')).toHaveAttribute('aria-sort', 'ascending');
  await page.locator('[data-sort="desc"]').click();
  await expect(page.locator('[data-sort="desc"]').locator('..')).toHaveAttribute('aria-sort', 'descending');
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ from: '2026-10', to: '2026-10', q: 'ｶﾌｪ', del: '1', sort: 'desc.desc' });

  await page.reload();
  await expect(table(page)).toHaveAttribute('data-rows', '1');
  await expect(page.locator('[data-f="q"]')).toHaveValue('ｶﾌｪ');
  await expect(page.locator('[data-f="del"]')).toBeChecked();
  await expect(page.locator('[data-f="to"]')).toHaveValue('2026-10');
});

test('the keys: "/" searches, Esc clears then leaves it; the arrows and Enter edit; ⌘A selects the view, Esc lets go', async ({ page, context }) => {
  await openDesk(page, context, { edit: true });
  await page.locator('body').press('/');
  await expect(page.locator('[data-f="q"]')).toBeFocused();
  await page.keyboard.type('映画');
  await expect(table(page)).toHaveAttribute('data-rows', String([7, 15, 23, 31].length));
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-f="q"]')).toHaveValue('');
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-f="q"]')).not.toBeFocused();

  // a cell clicked, ↓ and → move the cursor, Enter edits there
  const top = table(page).locator('[data-r="0"]'), next = table(page).locator('[data-r="1"]');
  await top.locator('[data-col="d"]').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(next.locator('[data-col="desc"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(next.locator('[data-col="desc"] [data-desk-edit]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(next.locator('[data-col="desc"]')).toBeFocused();

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  await expect(page.locator('[data-desk-bulk]')).toHaveAttribute('data-desk-bulk', String(SEEDED));
  await expect(page.locator('[data-desk-all]')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-desk-bulk]')).toHaveCount(0);
});

test('書き出す’s menu closes on Esc, a click outside and when a dialog opens; 支出を追加 says why it can’t save, centred', async ({ page, context }) => {
  await openDesk(page, context);
  const menu = page.locator('details.menu:has([data-desk-export])');
  await page.locator('[data-desk-export]').click();
  await expect(menu).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveAttribute('open', '');
  await expect(page.locator('[data-desk-export]')).toBeFocused();
  await page.locator('[data-desk-export]').click();
  await page.locator('[data-desk-table]').click({ position: { x: 600, y: 200 } });
  await expect(menu).not.toHaveAttribute('open', '');
  // この端末's the same; its 忘れる asks in the glossary's words (キー, この端末), the island's sign-in said to stay
  const key = page.locator('details.menu:has([data-desk-key])');
  await expect(page.locator('[data-desk-key]')).toHaveText('Key on this computer');
  await page.locator('[data-desk-key]').click();
  await expect(key).toHaveAttribute('open', '');
  const asked: string[] = [];
  page.once('dialog', (d) => (asked.push(d.message()), void d.dismiss()));
  await page.locator('[data-desk-forget]').click();
  await expect.poll(() => asked).toEqual([expect.stringMatching(/^This removes the Money key.*The island in this browser stays signed in\.$/)]);
  await expect(table(page)).toBeVisible();
  await expect(key).toHaveAttribute('open', ''); // (refused: nothing went, the menu still open)
  await page.keyboard.press('Escape');
  await expect(key).not.toHaveAttribute('open', '');
  await page.locator('[data-desk-export]').click();
  await page.locator('[data-desk-add]').click();
  await expect(menu).not.toHaveAttribute('open', '');
  // 保存 with nothing typed: the amount's reason at its field, focused; a date emptied: its own
  const form = page.locator('[data-desk-form="x"]');
  await expect(form).toBeVisible();
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-f-error="amt"]')).toHaveText('Enter an amount, like 1250.');
  await expect(page.locator('[data-f-amt]')).toBeFocused();
  // past ¥100,000,000: the bound, not the example
  await page.locator('[data-f-amt]').fill('200000000');
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-f-error="amt"]')).toHaveText('Enter an amount up to ¥100,000,000.');
  await page.locator('[data-f-amt]').fill('1200');
  await expect(page.locator('[data-f-error="amt"]')).toHaveCount(0);
  await page.locator('[data-f-date]').fill('');
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-f-error="date"]')).toBeVisible();
  // the payer changed keeps what's typed (only the share follows the payer's default)
  await page.locator('[data-f-date]').fill('2026-10-02');
  await page.locator('[data-f-desc]').fill('Kept');
  await page.locator('[data-f-payer]').selectOption('B');
  await expect(page.locator('[data-f-payer]')).toHaveValue('B');
  await expect(page.locator('[data-f-amt]')).toHaveValue('1200');
  await expect(page.locator('[data-f-desc]')).toHaveValue('Kept');
  await expect(page.locator('[data-f-date]')).toHaveValue('2026-10-02');
  await page.locator('[data-f-payer]').selectOption('A');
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
  await openDesk(page, context);
  await expect(page.locator('[data-sort="desc"]')).toHaveText('Memo');
  await expect(cell(page, 'e2e-35', 'amt')).toHaveText(/^¥[\d,]+$/);
  await expect(page.locator('[data-desk-totals] .bal')).toHaveText(/^[+−]?¥[\d,]+$/);
  await page.locator('[data-tab="recurring"]').click();
  await expect(page.locator('[data-recur-new]')).toHaveText('+ Add a recurring cost');
  await expect(page.locator('[data-desk-recur]')).toContainText('✓ recorded');
  await page.locator('[data-tab="settings"]').click();
  await expect(page.locator('[data-desk-config] h2')).toHaveText(['Categories', /^Default split/, 'Frequent memos', /^Accent/, /^Import rules/]);
});

test('export: the CSV, the copy for Sheets and the XLSX hold the rows in view, quotes, commas and formulas kept as text', async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as unknown as { tsv: string }).tsv = t) } });
  });
  await openDesk(page, context, { rows: SEEDED + 1, more: (rec) => void rec.event('A', 'fin_e', { id: 'e2e-odd', k: 'x', d: '2026-11-03', amt: 1200, payer: 'A', ps: 5000, desc: '＝1+1, "ok"', cat: 'Other' }) });
  await page.locator('[data-f="q"]').fill('"ok"');
  await expect(table(page)).toHaveAttribute('data-rows', '1');
  const head = 'Date,Memo,Category,Paid by,Share A (%),Share B (%),Amount,Type,Status,Balance (A side),ID,Bank line';
  await page.locator('[data-desk-export]').click();
  await expect(page.locator('[data-export="csv"]')).toHaveText('CSV (1 row)');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export="csv"]').click()]);
  expect(csv.suggestedFilename()).toBe('okane-2026-11-04.csv');
  const lines = readFileSync((await csv.path())!, 'utf8').split('\r\n');
  expect(lines).toEqual([`﻿${head}`, expect.stringMatching(/^2026-11-03,"'＝1\+1, ""ok""",Other,ウェイ,50,50,1200,Expense,,-?\d+,e2e-odd,$/), '']);

  await page.locator('[data-desk-export]').click();
  await page.locator('[data-export="tsv"]').click();
  await expect(toast(page)).toContainText('Copied 1 row');
  const tsv = await page.evaluate(() => (window as unknown as { tsv: string }).tsv);
  expect(tsv.split('\n')).toEqual([head.replaceAll(',', '\t'), expect.stringMatching(/^2026-11-03\t'＝1\+1, "ok"\tOther\tウェイ\t50\t50\t1200\tExpense\t\t-?\d+\te2e-odd\t$/)]);

  // a month range names the file; the settlements only
  await page.locator('[data-f="q"]').fill('');
  await page.locator('[data-f="kind"]').selectOption('s');
  await page.locator('[data-f="from"]').selectOption('2026-10');
  await expect(table(page)).toHaveAttribute('data-rows', '1');
  await page.locator('[data-desk-export]').click();
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export="xlsx"]').click()]);
  expect(xlsx.suggestedFilename()).toBe('okane-2026-10_2026-11.xlsx');
  const bytes = readFileSync((await xlsx.path())!);
  expect(bytes.subarray(0, 4).toString('hex')).toBe('504b0304');
  expect(bytes.readUInt32LE(bytes.length - 22)).toBe(0x06054b50);
  expect(bytes.readUInt16LE(bytes.length - 12)).toBe(6); // the five parts and the sheet
  const sheet = bytes.toString('utf8');
  expect(sheet).toContain('<t xml:space="preserve">e2e-settle</t>');
  expect(sheet).toContain('<row r="2">');
  expect(sheet).not.toContain('<row r="3">');
});

test('the guest: 「メンバー専用」, the money never asked for, no table to type into or paste over', async ({ page, context }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    const body = r.postData() ?? '';
    if (/"kinds"\s*:\s*"fin"|"finlog"|"fin_/.test(body)) asked.push(body);
  });
  const rec = await openDesk(page, context, { who: 'G' });
  await expect(page.locator('[data-desk-guest]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Members only' })).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Rent\t1200');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.keyboard.type('abc');
  expect(asked).toEqual([]);
  expect(rec.sent).toEqual([]);
  await shot(page, 'desk-guest');
  // a member's code pairs this browser: the guest's key replaced only on a confirm
  await page.getByRole('checkbox', { name: /This session only/ }).uncheck();
  const said: string[] = [];
  page.once('dialog', (d) => (said.push(d.message()), void d.accept()));
  await page.locator('[data-pair-code]').fill(rec.paircode('B'));
  await page.locator('[data-desk-pair]').getByRole('button', { name: 'Connect' }).click();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  await expect(page.locator('[data-desk]')).toHaveAttribute('data-me', 'B');
  expect(said).toEqual([expect.stringContaining('the guest\'s key')]);
  expect(await page.evaluate(() => [localStorage.getItem('island.key'), localStorage.getItem('island.me')])).toEqual([KEY_OF.B, '"B"']);
});

test('精算: prefilled with who owes whom and how much, one save brings the balance to 0', async ({ page, context }) => {
  const rec = await openDesk(page, context);
  const net = await balance(page);
  expect(net).toBeGreaterThan(0); // うめ owes ウェイ
  await expect(page.locator('[data-desk-balance]')).toHaveText(`うめ owes ウェイ ¥${net.toLocaleString('en-US')}`);
  await page.locator('[data-desk-settle]').click();
  await expect(page.locator('[data-f-amt]')).toHaveValue(String(net));
  await expect(page.locator('[data-f-to]')).toHaveText('ウェイ'); // (From うめ → To ウェイ)
  await expect(page.locator('[data-f-payer]')).toHaveValue('B');
  await shot(page, 'desk-settle');
  await page.locator('[data-f-save]').click();
  await expect(page.locator('[data-desk-balance]')).toHaveAttribute('data-desk-balance', '0');
  // the dialog gone, the focus back on the desk's buttons (精算 now disabled: 追加), never <body>
  await expect(page.locator('[data-desk-add]')).toBeFocused();
  await page.locator('[data-desk-add]').click();
  await expect(page.locator('[data-f-amt]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-f-amt]')).toHaveCount(0);
  await expect(page.locator('[data-desk-add]')).toBeFocused();
  await expect(page.locator('[data-desk-balance]')).toHaveText('All settled up');
  await expect(page.locator('[data-desk-settle]')).toBeDisabled();
  await expect.poll(() => rec.sent.filter((s) => s.data.k === 's').map((s) => [s.data.amt, s.data.payer, s.data.ps, s.ok])).toEqual([[net, 'B', 0, true]]);
});

test('the column lines run straight down with an always-shown scrollbar: head, rows and totals share each edge', async ({ page, context }) => {
  await openDesk(page, context);
  await expect(page.locator('[data-desk="ready"]')).toBeVisible();
  // a classic (space-taking) scrollbar, as Brave / Chrome show with a mouse or "always show scrollbars": the browser's
  // setting gives every scroller the same width (the head's and foot's reserved gutter too), so it's set on all three;
  // headless Chrome now draws overlay scrollbars by default (12-07: only .body given 15px broke this test, not the grid)
  await page.addStyleTag({ content: ':is(.head, .body, .foot)::-webkit-scrollbar { width: 15px; } .body::-webkit-scrollbar-thumb { background: #999; }' });
  const edges = (sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().right)));
  const head = await edges('.head .row:not(.letters) > *');
  const body = await edges('.body .row[aria-rowindex="2"] > *');
  const letters = await edges('.head .letters > *');
  expect(head.length).toBeGreaterThan(5);
  expect(body).toEqual(head);
  expect(letters).toEqual(head);
  expect((await edges('.foot > *')).at(-1)).toBe(head.at(-1));
});

test('Add expense: ✕ and Add, no Cancel; anything typed, Esc and ✕ ask first (Keep editing keeps it)', async ({ page, context }) => {
  await openDesk(page, context);
  await page.locator('[data-desk-add]').click();
  const dlg = page.locator('dialog[open]:has([data-desk-form="x"])');
  await expect(dlg.locator('[data-f-cancel]')).toHaveCount(0);
  await expect(dlg.locator('[data-nav-close]')).toBeVisible();
  // untouched: Esc closes at once
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await page.locator('[data-desk-add]').click();
  await page.locator('[data-f-amt]').fill('1200');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-discard-ask]')).toBeVisible();
  await page.locator('[data-discard-keep]').click();
  await expect(page.locator('[data-f-amt]')).toHaveValue('1200');
  await dlg.locator('[data-nav-close]').first().click();
  await page.locator('[data-discard-yes]').click();
  await expect(page.locator('[data-desk-form]')).toHaveCount(0);
});

test('Settings changed and not saved: another tab asks first (Keep editing stays, Discard goes)', async ({ page, context }) => {
  await openDesk(page, context);
  await page.locator('[data-tab="settings"]').click();
  await page.locator('[data-cfg-cat]').fill('ペット');
  await page.locator('[data-cfg-cat]').press('Enter');
  await page.locator('[data-tab="history"]').click();
  await expect(page.locator('dialog[open]')).toHaveAttribute('aria-label', 'Discard your Settings changes?');
  await page.locator('[data-desk-leave-no]').click();
  await expect(page.locator('[data-tab="settings"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-desk-config]')).toContainText('ペット');
  await page.locator('[data-tab="history"]').click();
  await page.locator('[data-desk-leave-yes]').click();
  await expect(page.locator('[data-tab="history"]')).toHaveAttribute('aria-pressed', 'true');
  // back: the record's settings, nothing kept of the draft
  await page.locator('[data-tab="settings"]').click();
  await expect(page.locator('[data-desk-config]')).not.toContainText('ペット');
  await page.locator('[data-tab="entries"]').click();
  await expect(page.locator('[data-tab="entries"]')).toHaveAttribute('aria-pressed', 'true');
});
