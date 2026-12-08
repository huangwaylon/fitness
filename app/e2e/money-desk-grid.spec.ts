// お金の管理's table, spreadsheet style (docs/finance.md "The desktop", "Spreadsheet keys"): the arrows and typing over a
// cell (Enter down, a read-only cell left alone), Delete emptying a memo, a range copied as TSV and pasted elsewhere,
// a Sheets block with a bad cell (the preview flags it; fixed, it goes), the new-row line making an entry, ⌘D, one
// value into a column (⌘Enter), ⌘Z undoing a paste as one batch, a range's Delete previewed. The clipboard:
// the copy read off the browser's own `copy` event, a paste dispatched as a `paste` event (no clipboard permission).
// On a record of its own (e2e/record.ts); the rules: desk/grid.test.ts, gridPlan.test.ts. Shots under SHOTS=<dir>.
import { expect, test, type Page } from './fixtures.ts';
import { CATS, cell, DESK, editor, openDesk, SEEDED, shot, table, toast, UNDO } from './moneyDesk.ts';

test.use(DESK);

const META = process.platform === 'darwin' ? 'Meta' : 'Control';
const at = (page: Page, r: number, col: string) => table(page).locator(`[data-r="${r}"] [data-col="${col}"]`);
const idAt = async (page: Page, r: number) => (await table(page).locator(`[data-r="${r}"]`).getAttribute('data-id'))!;
const preview = (page: Page) => page.locator('[data-desk-grid-preview]');
const yes = (page: Page) => page.locator('[data-desk-grid-yes]');
const live = (page: Page) => page.locator('[data-grid-live]');

/** A paste into the focused cell, as the browser fires one (a DataTransfer holding `text`). */
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

/** Every `events` request's groups (one batch: one request, one group). */
function batches(page: Page): string[][] {
  const out: string[][] = [];
  page.on('request', (r) => {
    const body = r.postData() ?? '';
    if (!body.includes('"events"')) return;
    try {
      const b = JSON.parse(body) as { action?: string; events?: { group?: string }[] };
      if (b.action === 'events' && b.events) out.push(b.events.map((e) => e.group ?? ''));
    } catch { /* not JSON */ }
  });
  return out;
}

test('the arrows and typing: a key replaces the value, Enter saves and goes down, Delete empties a memo, a read-only cell stays', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const [id0, id1] = [await idAt(page, 0), await idAt(page, 1)];
  await at(page, 0, 'd').click();
  await page.keyboard.press('ArrowRight');
  await expect(at(page, 0, 'desc')).toBeFocused();
  await page.keyboard.type('Lunch');
  await expect(editor(page)).toHaveValue('Lunch');
  await page.keyboard.press('Enter');
  await expect(at(page, 1, 'desc')).toBeFocused();
  await expect(cell(page, id0, 'desc')).toHaveText('Lunch');
  // Delete: the memo emptied (never the row)
  await page.keyboard.press('Delete');
  await expect(cell(page, id1, 'desc')).toHaveText('');
  // the amount typed over (full-width digits as a Japanese keyboard's IME-off types them: ASCII here), Shift+Enter up
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(at(page, 1, 'amt')).toBeFocused();
  await page.keyboard.type('777');
  await page.keyboard.press('Shift+Enter');
  await expect(at(page, 0, 'amt')).toBeFocused();
  await expect(cell(page, id1, 'amt')).toHaveText('¥777');
  await expect.poll(() => rec.sent.map((s) => [s.data.id, s.data.desc, s.data.amt, s.ok])).toEqual([
    [id0, 'Lunch', expect.any(Number), true], [id1, '', expect.any(Number), true], [id1, '', 777, true]
  ]);
  // End: 残高, read only: typing there opens nothing; Delete on an amount empties nothing
  await page.keyboard.press('End');
  await expect(at(page, 0, 'bal')).toBeFocused();
  await page.keyboard.press('5');
  await expect(editor(page)).toHaveCount(0);
  await expect(live(page)).toHaveText('Balance is read-only');
  await page.keyboard.press(`${META}+ArrowLeft`);
  await expect(at(page, 0, 'd')).toBeFocused();
  await page.keyboard.press(`${META}+ArrowDown`);
  await expect(table(page).locator('[data-desk-new] [data-col="d"]')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Backspace');
  await expect(live(page)).toHaveText('Only memos and categories can be cleared');
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  expect(rec.sent.length).toBe(3);
  // the shortcuts' help: "?" from a cell, its ✕ focused; Esc, the cell again. From the ? button: back on the button
  const help = page.locator('[data-desk-shortcuts]');
  await page.keyboard.press('?');
  await expect(help).toContainText('⌘D');
  await expect(help.locator('.x')).toBeFocused();
  await shot(page, 'desk-grid-help');
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(at(page, SEEDED - 1, 'amt')).toBeFocused();
  await page.locator('[data-desk-help]').click();
  await expect(help.locator('.x')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(page.locator('[data-desk-help]')).toBeFocused();
});

test('Delete over a range of rows: previewed first (消去), nothing sent till 消去する, then ONE batch', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const got = batches(page);
  const [id0, id1] = [await idAt(page, 0), await idAt(page, 1)];
  await at(page, 0, 'desc').click();
  await at(page, 1, 'cat').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(preview(page)).toHaveAttribute('data-kind', 'clear');
  await expect(preview(page)).toHaveAttribute('data-count', '2');
  // (a question: no ✕; its title the question with its object)
  await expect(page.locator('dialog[open] .nav.close')).toHaveCount(0);
  await expect(page.locator('dialog[open]')).toHaveAttribute('aria-label', 'Clear: 2 rows?');
  expect(rec.sent).toEqual([]);
  await expect(yes(page)).toHaveText('Clear');
  await yes(page).click();
  for (const id of [id0, id1]) {
    await expect(cell(page, id, 'desc')).toHaveText('');
    await expect(cell(page, id, 'cat')).toHaveText('');
  }
  await expect.poll(() => got.length).toBe(1);
  expect(got[0]).toHaveLength(2);
});

test('a range copied as TSV and pasted elsewhere: previewed, ONE batch; ⌘Z puts the whole paste back', async ({ page, context }) => {
  await context.addInitScript(() => {
    addEventListener('copy', (e) => void ((window as unknown as { copied: string }).copied = e.clipboardData!.getData('text/plain')));
  });
  const rec = await openDesk(page, context, { edit: true });
  const groups = batches(page);
  // rows 0–1, カテゴリー and 支払った人: a drag
  await at(page, 0, 'cat').hover();
  await page.mouse.down();
  await at(page, 1, 'payer').hover();
  await page.mouse.up();
  await expect(page.locator('[data-desk-range]')).toHaveText('2×2');
  await expect(table(page).locator('[aria-selected="true"][data-col]')).toHaveCount(4);
  await shot(page, 'desk-grid-range');
  const [id0, id1, id4, id5] = await Promise.all([0, 1, 4, 5].map((r) => idAt(page, r)));
  const want = await Promise.all([0, 1].map(async (r) => [await at(page, r, 'cat').textContent(), await at(page, r, 'payer').textContent()].join('\t')));
  await page.keyboard.press(`${META}+c`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe(want.join('\n'));
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  const before = await Promise.all([4, 5].map(async (r) => [await at(page, r, 'cat').textContent(), await at(page, r, 'payer').textContent()]));

  // pasted at row 4's category
  await at(page, 4, 'cat').click();
  await paste(page, copied);
  await expect(preview(page)).toHaveAttribute('data-kind', 'paste');
  await expect(preview(page)).toHaveAttribute('data-issues', '0');
  const n = Number(await preview(page).getAttribute('data-count'));
  expect(n).toBeGreaterThan(0);
  await shot(page, 'desk-grid-paste');
  await yes(page).click();
  for (const [i, id] of [[0, id4], [1, id5]] as const) {
    const [c, p] = want[i].split('\t');
    await expect(cell(page, id, 'cat')).toHaveText(c);
    await expect(cell(page, id, 'payer')).toHaveText(p);
  }
  await expect.poll(() => rec.sent.filter((s) => s.ok).length).toBe(n);
  expect(groups.at(-1)!.length).toBe(n);
  expect(new Set(groups.at(-1)).size).toBe(1);
  // (the desk's reply in: the batch on the ⌘Z stack only once the page has read the record's answer, after the record has it)
  await expect(toast(page)).toHaveText(`Paste (${n})`);
  // ⌘Z: both rows back, as one batch
  await page.locator('body').press(UNDO);
  await expect(toast(page)).toContainText('Undone: Paste');
  for (const [i, id] of [[0, id4], [1, id5]] as const) {
    await expect(cell(page, id, 'cat')).toHaveText(before[i][0]!);
    await expect(cell(page, id, 'payer')).toHaveText(before[i][1]!);
  }
  await expect.poll(() => groups.length).toBe(2);
  expect(new Set(groups[1]).size).toBe(1);
  expect([id0, id1]).not.toContain(id4);
});

test('a Sheets block with a bad cell: the preview names it and why, nothing sent; fixed in the preview, it goes as one batch', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const groups = batches(page);
  const [id2, id3] = [await idAt(page, 2), await idAt(page, 3)];
  await at(page, 2, 'cat').click();
  // (Google Sheets' copy: TSV, a title row, the yen sign, commas, full-width digits, a name nobody has)
  await paste(page, 'カテゴリー\t支払った人\t分担\t金額\r\nRent\tうめ\t30%\t¥1,200\r\nDining\tたろう\t５０％\t"９００"\r\n');
  await expect(preview(page)).toHaveAttribute('data-issues', '1');
  const fix = page.locator(`[data-grid-fix="${id3}|payer"]`);
  await expect(fix).toHaveValue('たろう');
  await expect(fix).toHaveAttribute('aria-invalid', 'true');
  await expect(preview(page)).toContainText('Paid by: ウェイ or うめ');
  await expect(yes(page)).toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'desk-grid-bad');
  await yes(page).dispatchEvent('click');
  expect(rec.sent).toEqual([]);
  await fix.fill('ウェイ');
  await expect(preview(page)).toHaveAttribute('data-issues', '0');
  await expect(preview(page)).toHaveAttribute('data-count', '2');
  const delta = Number(await preview(page).getAttribute('data-delta'));
  const bal0 = Number(await page.locator('[data-desk-balance]').getAttribute('data-desk-balance'));
  await yes(page).click();
  await expect(cell(page, id2, 'amt')).toHaveText('¥1,200');
  await expect(cell(page, id3, 'amt')).toHaveText('¥900');
  await expect(cell(page, id2, 'ps')).toHaveText('30 : 70');
  await expect.poll(() => rec.sent.filter((s) => s.ok).map((s) => [s.data.id, s.data.cat, s.data.payer, s.data.amt])).toEqual([[id2, 'Rent', 'B', 1200], [id3, 'Dining', 'A', 900]]);
  await expect.poll(() => page.locator('[data-desk-balance]').getAttribute('data-desk-balance')).toBe(String(bal0 + delta));
  expect(groups).toHaveLength(1);
});

test('a refund (an expense of negative yen): its amount edited in place and pasted, kept negative, as the record takes it', async ({ page, context }) => {
  const refund = { id: 'e2e-refund', k: 'x', d: '2026-11-29', amt: -1200, payer: 'A', ps: 7000, desc: '返品', cat: 'Groceries' } as const;
  const rec = await openDesk(page, context, { edit: true, rows: SEEDED + 1, more: (r) => void r.event('A', 'fin_e', { ...refund }) });
  const amt = cell(page, refund.id, 'amt');
  await expect(amt).toHaveText('-¥1,200');
  // the editor opens on its signed value; a new one typed with a sign (the full-width minus too)
  await amt.dblclick();
  await expect(editor(page)).toHaveValue('-1200');
  await editor(page).fill('−９００');
  await editor(page).press('Enter');
  await expect(amt).toHaveText('-¥900');
  await expect(page.locator('[data-desk-cell-error]')).toHaveCount(0);
  // another cell of it edited: the amount kept
  await cell(page, refund.id, 'cat').click();
  await page.keyboard.type('Rent');
  await page.keyboard.press('Enter');
  await expect(cell(page, refund.id, 'cat')).toHaveText('Rent');
  // a paste of a signed amount: previewed, sent, kept negative
  await amt.click();
  await paste(page, '-450');
  await expect(preview(page)).toHaveAttribute('data-issues', '0');
  await expect(preview(page)).toHaveAttribute('data-count', '1');
  await yes(page).click();
  await expect(amt).toHaveText('-¥450');
  await expect.poll(() => rec.sent.filter((s) => s.data.id === refund.id).map((s) => [s.data.amt, s.data.cat, s.ok])).toEqual([[-900, 'Groceries', true], [-900, 'Rent', true], [-450, 'Rent', true]]);
});

test('the new-row line: typing makes a draft, kept till it has an amount; Enter sends it as a new 支出 with the defaults; Esc drops one', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const line = table(page).locator('[data-desk-new]');
  await line.locator('[data-col="desc"]').click();
  await page.keyboard.type('Snack');
  await page.keyboard.press('Enter');
  await expect(live(page)).toHaveText('Enter an amount to add it');
  await expect(line).toHaveClass(/drafting/);
  expect(rec.sent).toEqual([]);
  // Tab across to the amount (category, payer, share), the payer's default share shown
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(line.locator('[data-col="amt"]')).toBeFocused();
  await expect(line.locator('[data-col="payer"]')).toHaveText('ウェイ');
  await expect(line.locator('[data-col="ps"]')).toHaveText('50 : 50');
  // the first category, as the 追加 dialog and the phone open (entryDraft's newDraft), never 未分類
  await expect(line.locator('[data-col="cat"]')).toHaveText(CATS[0]);
  await page.keyboard.type('450');
  await page.keyboard.press('Enter');
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 1));
  await expect.poll(() => rec.sent.map((s) => ({ ...s.data, id: typeof s.data.id, ok: s.ok }))).toEqual([
    { id: 'string', k: 'x', d: '2026-11-04', amt: 450, payer: 'A', ps: 5000, desc: 'Snack', cat: CATS[0], ok: true }
  ]);
  await expect(line).not.toHaveClass(/drafting/);
  await expect(line.locator('[data-col="amt"]')).toBeFocused();
  // a draft dropped with Esc
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('70');
  await page.keyboard.press('Enter');
  await expect(line.locator('[data-col="ps"]')).toHaveText('70 : 30');
  await page.keyboard.press('Escape');
  await expect(line).not.toHaveClass(/drafting/);
  await expect(line.locator('[data-col="ps"]')).toHaveText('50 : 50');
  // a paste on the line makes no rows
  await paste(page, 'a\tb\nc\td');
  await expect(live(page)).toHaveText('Can’t paste into the new row (type into it instead)');
  await expect(preview(page)).toHaveCount(0);
  expect(rec.sent).toHaveLength(1);
});

test('⌘D fills the top row down the range, ⌘Enter writes one value into the column: each previewed, one batch, undoable', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const groups = batches(page);
  const ids = await Promise.all([0, 1, 2, 3].map((r) => idAt(page, r)));
  const top = await at(page, 0, 'cat').textContent();
  await at(page, 0, 'cat').click();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press(`${META}+d`);
  await expect(preview(page)).toHaveAttribute('data-kind', 'fill');
  await expect(preview(page)).toHaveAttribute('data-delta', '0');
  await yes(page).click();
  for (const id of ids) await expect(cell(page, id, 'cat')).toHaveText(top!);

  // memos of rows 0–2: typed once, ⌘Enter
  await at(page, 0, 'desc').click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.type('Same');
  await page.keyboard.press(`${META}+Enter`);
  await expect(preview(page)).toHaveAttribute('data-kind', 'multi');
  await expect(preview(page)).toHaveAttribute('data-count', '3');
  await yes(page).click();
  for (const id of ids.slice(0, 3)) await expect(cell(page, id, 'desc')).toHaveText('Same');
  await expect(cell(page, ids[3], 'desc')).not.toHaveText('Same');
  await expect.poll(() => groups.length).toBe(2);
  expect(groups.map((g) => new Set(g).size)).toEqual([1, 1]);
  expect(groups[1]).toHaveLength(3);
  await expect(toast(page)).toHaveText('Fill range (3)');
  await page.locator('body').press(UNDO);
  await expect(toast(page)).toContainText('Undone: Fill range');
  await expect(cell(page, ids[0], 'desc')).not.toHaveText('Same');
  expect(rec.sent.every((s) => s.ok)).toBe(true);
});

test('an IME\'s Return and Esc (Safari: isComposing false, keyCode 229) neither save nor drop the cell; a plain Return saves', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const id0 = await idAt(page, 0);
  await at(page, 0, 'desc').click();
  await page.keyboard.type('Kaimono');
  await expect(editor(page)).toHaveValue('Kaimono');
  // (the keys Safari sends just after a candidate is picked or a composition is cancelled)
  for (const key of ['Enter', 'Escape'])
    await editor(page).evaluate((el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, keyCode: 229, bubbles: true, cancelable: true })), key);
  await expect(editor(page)).toHaveValue('Kaimono');
  expect(rec.sent).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(cell(page, id0, 'desc')).toHaveText('Kaimono');
  await expect.poll(() => rec.sent.map((s) => [s.data.id, s.data.desc])).toEqual([[id0, 'Kaimono']]);
});

const bar = (page: Page) => page.locator('[data-desk-bar] input');
const ref = (page: Page) => page.locator('[data-desk-ref]');

test('the formula bar: the name box names the cell or range, the bar shows the cell as a copy writes it, Enter saves from it; Sum over amounts', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  const [id0, id1] = await Promise.all([0, 1].map((r) => idAt(page, r)));
  await at(page, 0, 'amt').click();
  await expect(ref(page)).toHaveText('F1');
  const yen0 = (await at(page, 0, 'amt').textContent())!.replace(/[¥,]/g, '');
  await expect(bar(page)).toHaveValue(yen0);
  await at(page, 0, 'payer').click();
  await expect(bar(page)).toHaveValue((await at(page, 0, 'payer').textContent())!);
  // a read-only cell: the bar shows it, read only
  await at(page, 0, 'bal').click();
  await expect(bar(page)).toHaveAttribute('readonly', '');
  // a range: E1:F2, and the amounts' Sum beside R×C
  await at(page, 0, 'amt').click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(ref(page)).toHaveText('E1:F2');
  await expect(page.locator('[data-desk-range]')).toHaveText('2×2');
  const yen1 = Number((await at(page, 1, 'amt').textContent())!.replace(/[¥,]/g, ''));
  await expect(page.locator('[data-desk-sum]')).toHaveAttribute('data-desk-sum', String(Number(yen0) + yen1));
  await at(page, 0, 'desc').click();
  await expect(page.locator('[data-desk-sum]')).toHaveCount(0);

  // edited from the bar: the cell shows the draft as text (one editor, the bar's), Enter saves and moves down
  await at(page, 1, 'desc').click();
  await bar(page).click();
  await bar(page).fill('Bar memo');
  await expect(editor(page)).toHaveCount(1);
  await expect(at(page, 1, 'desc')).toHaveText('Bar memo');
  await bar(page).press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect(ref(page)).toHaveText('B3');
  await expect(cell(page, id1, 'desc')).toHaveText('Bar memo');
  await expect.poll(() => rec.sent.map((s) => [s.data.id, s.data.desc])).toEqual([[id1, 'Bar memo']]);

  // kana through an IME: its Return (keyCode 229) picks the candidate, a plain Return saves
  await at(page, 0, 'desc').click();
  await bar(page).click();
  await bar(page).fill('');
  await page.keyboard.insertText('かいもの');
  await bar(page).evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true })));
  await expect(bar(page)).toHaveValue('かいもの');
  await expect(editor(page)).toHaveCount(1);
  await bar(page).press('Enter');
  await expect(cell(page, id0, 'desc')).toHaveText('かいもの');

  // a toolbar button pressed while the bar has a draft: dropped, never sent under it (WebKit focuses no clicked button)
  const sent = rec.sent.length;
  await at(page, 0, 'desc').click();
  await bar(page).click();
  await bar(page).fill('Not this');
  await page.locator('[data-desk-settle]').click();
  await expect(page.locator('[data-desk-form="s"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cell(page, id0, 'desc')).toHaveText('かいもの');
  expect(rec.sent.length).toBe(sent);
});

test('the fill handle: dragged down from the cursor, the range grows and the fill down (⌘D) is previewed', async ({ page, context }) => {
  await openDesk(page, context, { edit: true });
  await at(page, 0, 'cat').click();
  const handle = table(page).locator('[data-desk-fill]');
  await expect(handle).toHaveCount(1);
  const box = (await handle.boundingBox())!;
  const to = (await at(page, 3, 'cat').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
  await expect(page.locator('[data-desk-range]')).toHaveText('4×1');
  await expect(ref(page)).toHaveText('C1:C4');
  await page.mouse.up();
  await expect(preview(page)).toHaveAttribute('data-kind', 'fill');
  // (only the rows below the block written: row 0 never)
  const cats = await Promise.all([0, 1, 2, 3].map((r) => at(page, r, 'cat').textContent()));
  await expect(preview(page)).toHaveAttribute('data-count', String(cats.slice(1).filter((c) => c !== cats[0]).length));
  await shot(page, 'desk-grid-fill');
});

test('a refused value in the bar stays till Esc (a click elsewhere moves nothing); a row’s History; rows ticked hide the cursor', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true });
  // the cursor cell has the keys from the start
  await expect(at(page, 0, 'd')).toBeFocused();
  await at(page, 0, 'amt').click();
  await bar(page).click();
  await bar(page).fill('abc');
  await bar(page).press('Enter');
  await expect(page.locator('[data-desk-cell-error]')).toHaveText('Amount: ¥1 to ¥100,000,000');
  await at(page, 2, 'desc').click();
  await expect(ref(page)).toHaveText('F1');
  await expect(bar(page)).toBeFocused();
  await expect(page.locator('[data-desk-cell-error]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(at(page, 0, 'amt')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(at(page, 1, 'amt')).toBeFocused();
  await at(page, 2, 'desc').click();
  await expect(ref(page)).toHaveText('B3');
  expect(rec.sent).toEqual([]);

  // a settlement: a tag in its memo (no Type column)
  await expect(table(page).locator('[data-sort="k"]')).toHaveCount(0);
  await expect(table(page).locator('[data-id="e2e-settle"] [data-col="desc"]')).toContainText('Settlement');

  // History from a row: the cursor on its memo first, the focus back there when the drawer closes
  await at(page, 3, 'amt').hover();
  await table(page).locator('[data-r="3"] [data-desk-history]').click();
  await expect(page.locator('[data-desk-drawer-close]')).toBeFocused();
  await expect(ref(page)).toHaveText('B4');
  await page.locator('[data-desk-drawer-close]').click();
  await expect(at(page, 3, 'desc')).toBeFocused();

  // a row ticked: no cell cursor, the bar empty; unticked, back
  await table(page).locator('[data-r="1"] [data-desk-check]').click();
  await expect(table(page).locator('.cur')).toHaveCount(0);
  await expect(bar(page)).toHaveValue('');
  await expect(ref(page)).toHaveText('');
  await table(page).locator('[data-r="1"] [data-desk-check]').click();
  await expect(table(page).locator('.cur')).toHaveCount(1);
  await expect(ref(page)).toHaveText('B4');
});

test('an exact split edited unchanged writes nothing; the export pasted is refused; ⌥Enter opens History; ⌘⇧S sorts by the column', async ({ page, context }) => {
  const rec = await openDesk(page, context, { edit: true,
    rows: SEEDED + 1,
    more: (r) => void r.event('A', 'fin_e', { id: 'e2e-third', k: 'x', d: '2026-11-30', amt: 3000, payer: 'A', ps: 3333, desc: '三等分', cat: 'Dining' })
  });
  const ps = cell(page, 'e2e-third', 'ps');
  await expect(ps).toHaveText('33.33 : 66.67');
  await ps.click();
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('33.33');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveCount(0);
  await expect(ps).toHaveText('33.33 : 66.67');

  // the export's TSV (Export → Copy for a spreadsheet) pasted into the grid: refused, nothing previewed
  await ps.click();
  await paste(page, 'Date\tMemo\tCategory\tPaid by\tShare A (%)\tShare B (%)\tAmount\tType\tStatus\tBalance (A side)\tID\n2026-11-30\t三等分\tDining\tウェイ\t33.33\t66.67\t3000\tExpense\t\t0\te2e-third');
  await expect(live(page)).toHaveText('That’s an export: its columns aren’t the grid’s, so it can’t be pasted here');
  await expect(preview(page)).toHaveCount(0);

  // ⌥Enter: the cursor row's History (the cursor on its memo, as a row's clock button does)
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('[data-desk-drawer-close]')).toBeFocused();
  await page.locator('[data-desk-drawer-close]').click();
  await expect(cell(page, 'e2e-third', 'desc')).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(ps).toBeFocused();

  // ⌘⇧S: sorted by the cursor's column, again the other way
  const head = table(page).locator('[role="columnheader"]:has([data-sort="ps"])');
  await page.keyboard.press(`${META}+Shift+s`);
  await expect(head).toHaveAttribute('aria-sort', 'ascending');
  await page.keyboard.press(`${META}+Shift+s`);
  await expect(head).toHaveAttribute('aria-sort', 'descending');
  await page.keyboard.press('?');
  await expect(page.locator('[data-desk-shortcuts]')).toContainText('⌥Enter');
  await expect(page.locator('[data-desk-shortcuts]')).toContainText('Fill down · drag the corner to repeat the block down');
  expect(rec.sent).toEqual([]);
});
