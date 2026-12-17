// お金's entry form as it opens (money.spec, the island's sheet; money-app.spec, /money): 支出を追加 → 金額 focused, the
// sheet at its top (no scroller moved to the field), the title bar the one NavBar (the title, ✕ on its right, no ‹ at
// the top level), 追加 in the slim footer bar under the fields (ui/Sheet `verb`: one line, the verb at its end), sunk
// until an amount is typed; Return in 金額 goes on to メモ; saved, 追加しました. An edit's verb is 保存.
import { expect, type Locator, type Page } from './fixtures.ts';

/** The form's dialog (its footer bar is the dialog's, outside the form's frame). */
const formDialog = (page: Page): Locator => page.locator('dialog[open]:has([data-fin-sheet="money.form"])');

export async function formOpensAtItsTop(page: Page, press: (l: Locator) => Promise<void>) {
  await press(page.locator('[data-fin-add]'));
  const form = page.locator('[data-fin-sheet="money.form"]'), amt = form.locator('[data-fin-field="amt"]');
  await expect(amt).toBeFocused();
  expect(await form.evaluate((el) => [el.closest('dialog')!, ...el.querySelectorAll('*')].filter((n) => n.scrollTop > 0).length)).toBe(0);
  // the bar: the title, ✕ at its right end, no ‹; the verb not in it
  const bar = form.locator('.navbar');
  await expect(bar.locator('h2')).toHaveText('支出を追加');
  await expect(bar.locator('[data-nav-back]')).toHaveCount(0);
  await expect(bar.locator('[data-fin-save]')).toHaveCount(0);
  const [b, x] = await Promise.all([bar.boundingBox(), bar.locator('[data-nav-close]').boundingBox()]);
  expect(x!.x + x!.width).toBeGreaterThan(b!.x + b!.width - 12);
  // the footer bar: one slim line under the fields, the verb at its trailing edge, sunk while blank
  const foot = formDialog(page).locator('.foot.slim'), add = foot.locator('[data-fin-save]');
  await expect(add).toHaveText('追加');
  await expect(add).toBeDisabled();
  const [fb, ab, vw] = await Promise.all([foot.boundingBox(), add.boundingBox(), page.evaluate(() => innerWidth)]);
  // (48 with its padding: no safe area in the harness)
  expect(fb!.height).toBeLessThanOrEqual(52);
  expect(ab!.x + ab!.width).toBeGreaterThan(vw - 32);
  expect(ab!.y).toBeGreaterThan((await amt.boundingBox())!.y);
  // the attributes iOS reads, and Return in 金額 on to メモ
  await expect(amt).toHaveAttribute('inputmode', 'numeric');
  // (the number pad has no Return key: no enterkeyhint promised)
  await expect(amt).not.toHaveAttribute('enterkeyhint');
  await expect(amt).toHaveAttribute('autocomplete', 'off');
  await amt.pressSequentially('1200');
  await expect(add).toBeEnabled();
  await amt.press('Enter');
  await expect(form.locator('[data-fin-field="desc"]')).toBeFocused();
  await expect(form).toHaveCount(1);
  await press(add);
  await expect(form).toHaveCount(0);
  await expect(page.locator('.banner[role="status"]')).toContainText('追加しました');
}

/** An entry's edit: the footer bar's verb 保存, enabled at once. */
export async function editSaysSave(page: Page, press: (l: Locator) => Promise<void>, row: Locator) {
  await press(row.locator('[data-fin-edit]'));
  const save = formDialog(page).locator('.foot.slim [data-fin-save]');
  await expect(save).toHaveText('保存');
  await expect(save).toBeEnabled();
  await press(save);
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
}
