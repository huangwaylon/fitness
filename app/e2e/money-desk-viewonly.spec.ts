// お金の管理's Entries grid, view only by default (docs/finance.md "The desktop"; desk/EntryTable.svelte `editable`,
// DeskApp's Edit): a key, a double-click, Delete, a paste or ⌘D change nothing and say "View only — press Edit to make
// changes" once; the cursor, ranges and ⌘C still work; Edit (or ⌘E) opens the grid to changes, Done editing (⌘E, 10
// minutes idle) closes it, an open cell saved as leaving it; a reload starts in view only; Import, Add expense and ⌘Z
// of an import work in view only. On a record of its own (e2e/record.ts).
import { expect, test, type Page } from './fixtures.ts';
import { cell, DESK, editMode, editor, openDesk, SEEDED, shot, table, UNDO } from './moneyDesk.ts';

test.use(DESK);

const META = process.platform === 'darwin' ? 'Meta' : 'Control';
const at = (page: Page, r: number, col: string) => table(page).locator(`[data-r="${r}"] [data-col="${col}"]`);
const idAt = async (page: Page, r: number) => (await table(page).locator(`[data-r="${r}"]`).getAttribute('data-id'))!;
const hint = (page: Page) => page.locator('[data-desk-locked]');
const button = (page: Page) => page.locator('[data-desk-editmode]');
const HINT = 'View only — press Edit to make changes';

async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

test('view only by default: typing, a double-click, Delete, a paste and ⌘D change nothing and say so; the cursor, a range and ⌘C still work', async ({ page, context }) => {
  const rec = await openDesk(page, context);
  await expect(table(page)).toHaveAttribute('data-editable', 'false');
  await expect(button(page)).toHaveText('Edit');
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-desk-mode]')).toHaveText('View only');
  // no new-row line, no ticks, no fill handle; the formula bar read only
  await expect(page.locator('[data-desk-new], [data-desk-check], [data-desk-all], [data-desk-fill]')).toHaveCount(0);
  await expect(page.locator('[data-desk-bar] .fx')).toHaveAttribute('readonly', '');
  const id0 = await idAt(page, 0);
  const desc = (await cell(page, id0, 'desc').textContent())!;

  await at(page, 0, 'desc').click();
  await expect(at(page, 0, 'desc')).toBeFocused();
  await page.keyboard.type('x');
  await expect(editor(page)).toHaveCount(0);
  await expect(hint(page)).toHaveText(HINT);
  await shot(page, 'desk-view-only-hint');
  await at(page, 0, 'amt').dblclick();
  await expect(editor(page)).toHaveCount(0);
  for (const key of ['Enter', 'F2', 'Delete', 'Space', `${META}+d`]) await page.keyboard.press(key);
  await paste(page, 'Lunch\t¥500');
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('[data-desk-grid-preview]')).not.toBeVisible();
  await expect(cell(page, id0, 'desc')).toHaveText(desc);
  await expect(hint(page)).toHaveCount(1);
  // the formula bar: a key there writes nothing
  await page.locator('[data-desk-bar] .fx').click();
  await page.keyboard.type('y');
  await expect(page.locator('[data-desk-bar] .fx')).not.toHaveValue(/y$/);

  // the cursor moves, a range sums, ⌘C copies; End stops on the last row (no new-row line)
  await at(page, 0, 'amt').click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('[data-desk-sum]')).toBeVisible();
  await page.evaluate(() => addEventListener('copy', (e) => void ((window as unknown as { copied: string }).copied = e.clipboardData!.getData('text/plain'))));
  await page.keyboard.press(`${META}+c`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toMatch(/^\d+\n\d+$/);
  await page.keyboard.press(`${META}+ArrowDown`);
  await expect(at(page, SEEDED - 1, 'amt')).toBeFocused();
  // the row's History still opens
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('[data-desk-drawer-close]')).toBeVisible();
  await page.locator('[data-desk-drawer-close]').click();
  expect(rec.sent).toEqual([]);
  await shot(page, 'desk-view-only');
});

test('Edit opens the grid to changes, Done editing closes it (an open cell saved); ⌘E toggles; a reload starts in view only', async ({ page, context }) => {
  const rec = await openDesk(page, context);
  const id0 = await idAt(page, 0);
  await editMode(page);
  await expect(button(page)).toHaveText('Done editing');
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-desk-mode]')).toHaveText('Editing');
  await expect(page.locator('[data-desk-new]')).toHaveCount(1);
  await at(page, 0, 'desc').click();
  await page.keyboard.type('Lunch');
  await page.keyboard.press('Enter');
  await expect(cell(page, id0, 'desc')).toHaveText('Lunch');
  await shot(page, 'desk-editing');
  // an open cell, then Done editing: saved as leaving the cell saves it
  await at(page, 0, 'desc').click();
  await page.keyboard.type('Dinner');
  await button(page).click();
  await expect(table(page)).toHaveAttribute('data-editable', 'false');
  await expect(button(page)).toHaveText('Edit');
  await expect(cell(page, id0, 'desc')).toHaveText('Dinner');
  await expect(page.locator('[data-desk-new]')).toHaveCount(0);
  await expect.poll(() => rec.sent.map((s) => s.data.desc)).toEqual(['Lunch', 'Dinner']);

  // ⌘E: on from the grid, typing works; ⌘E again from inside an open editor: off, the edit saved
  await at(page, 1, 'desc').click();
  await page.keyboard.press(`${META}+e`);
  await expect(table(page)).toHaveAttribute('data-editable', 'true');
  await page.keyboard.type('Bread');
  await expect(editor(page)).toHaveValue('Bread');
  await page.keyboard.press(`${META}+e`);
  await expect(table(page)).toHaveAttribute('data-editable', 'false');
  await expect(editor(page)).toHaveCount(0);
  await expect(cell(page, await idAt(page, 1), 'desc')).toHaveText('Bread');
  // ⌘Z in view only: a grid change waits for Edit
  await page.keyboard.press(UNDO);
  await expect(hint(page)).toHaveText(HINT);
  await expect(cell(page, await idAt(page, 1), 'desc')).toHaveText('Bread');
  // the shortcuts list ⌘E and mark the keys that need Edit
  await page.locator('[data-desk-help]').click();
  await expect(page.locator('[data-desk-shortcuts]')).toContainText('⌘EEdit on / off');
  await expect(page.locator('[data-desk-shortcuts]')).toContainText('⌘V ✎');
  await page.keyboard.press('Escape');

  // on, then a reload: view only again
  await page.keyboard.press(`${META}+e`);
  await expect(table(page)).toHaveAttribute('data-editable', 'true');
  await page.reload();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED));
  await expect(table(page)).toHaveAttribute('data-editable', 'false');
});

test('10 minutes with no key or press in Edit: back to view only (the tab hidden that long too)', async ({ page, context }) => {
  await openDesk(page, context, { edit: true });
  // (the device clock moved on 11 minutes, the window's return checked: not waited for)
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 11 * 60_000;
    window.dispatchEvent(new Event('focus'));
  });
  await expect(table(page)).toHaveAttribute('data-editable', 'false');
});

test('view only still imports, adds through the dialog, and ⌘Z undoes the import', async ({ page, context }) => {
  const rec = await openDesk(page, context);
  // Add expense
  await page.locator('[data-desk-add]').click();
  await page.locator('[data-f-amt]').fill('1200');
  await page.locator('[data-f-desc]').fill('Dialog');
  await page.locator('[data-f-save]').click();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 1));
  // Import: one row included, imported
  await page.locator('[data-tab="import"]').click();
  await page.locator('[data-imp-paste]').fill(['入出金明細', ['2026年10月1日', 'ミドリ商店', 'JPY', '', '1500', '98500'].join('\t')].join('\n'));
  await page.locator('[data-imp-load]').click();
  await page.locator('[data-imp-line]').first().locator('[data-col="d"]').click();
  await page.locator('[data-imp-commit]').click();
  await page.locator('[data-imp-yes]').click();
  await page.locator('[data-tab="entries"]').click();
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 2));
  await expect(table(page)).toHaveAttribute('data-editable', 'false');
  // ⌘Z: the import undone in view only
  await at(page, 0, 'd').click();
  await page.keyboard.press(UNDO);
  await expect(table(page)).toHaveAttribute('data-rows', String(SEEDED + 1));
  await expect(hint(page)).toHaveCount(0);
  // (the import's entry and its bank line, one group; ⌘Z: the entry deleted, the line back to pending)
  await expect.poll(() => rec.sent.filter((s) => s.ok).map((s) => [s.type, s.data.desc ?? null])).toEqual([['fin_e', 'Dialog'], ['fin_e', 'ミドリ商店'], ['fin_b', null], ['fin_e', 'ミドリ商店'], ['fin_b', null]]);
});
