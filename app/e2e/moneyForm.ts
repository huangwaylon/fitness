// お金's entry form as it opens (money.spec, the island's sheet; money-app.spec, /money): 支出を追加 → 金額 focused, the
// sheet at its top (no scroller moved to the field), 追加 in the title bar right of the centred title (✕ on its left,
// no footer), sunk until an amount is typed; Return in 金額 goes on to メモ; saved, 追加しました. An edit's verb is 保存.
import { expect, type Locator, type Page } from './fixtures.ts';

export async function formOpensAtItsTop(page: Page, press: (l: Locator) => Promise<void>) {
  await press(page.locator('[data-fin-add]'));
  const form = page.locator('[data-fin-sheet="money.form"]'), amt = form.locator('[data-fin-field="amt"]');
  await expect(amt).toBeFocused();
  expect(await form.evaluate((el) => [el.closest('dialog')!, ...el.querySelectorAll('*')].filter((n) => n.scrollTop > 0).length)).toBe(0);
  // the bar: ✕ · title · 追加, nothing under the fields
  const bar = form.locator('.fsheet__header');
  const add = bar.locator('[data-fin-save]');
  await expect(add).toHaveText('追加');
  await expect(add).toBeDisabled();
  expect(await bar.evaluate((el) => [...el.children].map((c) => (c as HTMLElement).dataset.finSheetClose !== undefined ? 'close' : c.tagName === 'H2' ? 'title' : c.querySelector('[data-fin-save]') ? 'save' : '?'))).toEqual(['close', 'title', 'save']);
  await expect(form.locator('.fsheet__footer')).toHaveCount(0);
  // (in one frame: the sheet may still be sliding up) the bar over 金額, its verb's hit a full 44px
  const [above, hit] = await add.evaluate((el, a) => [el.getBoundingClientRect().bottom < a!.getBoundingClientRect().top,
    (({ width, height }) => Math.min(parseFloat(width), parseFloat(height)))(getComputedStyle(el, '::before'))] as const, await amt.elementHandle());
  expect(above).toBe(true);
  expect(hit).toBeGreaterThanOrEqual(44);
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

/** An entry's edit: the bar's verb 保存, enabled at once. */
export async function editSaysSave(page: Page, press: (l: Locator) => Promise<void>, row: Locator) {
  await press(row.locator('[data-fin-edit]'));
  const save = page.locator('[data-fin-sheet="money.form"] .fsheet__header [data-fin-save]');
  await expect(save).toHaveText('保存');
  await expect(save).toBeEnabled();
  await press(save);
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
}
