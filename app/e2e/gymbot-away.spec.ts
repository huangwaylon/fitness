// ボット → ジム's away gym (名古屋・千種店 Aブース, 12/19–12/27; /tmp gym-nagoya.md): the ジム row home and away, its editor
// (ジムの切り替え: the kind, 開始 / 終了 selects with the bot's bounds), set, changed and cleared (戸越銀座に戻す, 取り消す), the
// calendar's 名古屋 tag on the period's days, いま空いている枠's booking page per gym, a stale period (409), and the period
// gone once its last day ends (Tokyo's 24:00). The Worker is e2e/gymbot.ts's stand-in at the bot's clock moved to the
// days in question (the record's pinned 11/4 + `ahead`). No network.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { fromMenu } from './hud.ts';
import { islandUp } from './island.ts';
import { newRecord } from './record.ts';
import { fakeGym, routeGym, type FakeGym } from './gymbot.ts';
import { GYMS, type Away } from '../src/lib/gym/contract.ts';

const DAY_MS = 86_400_000;
/** 11/4 12:00 (the pin) + 40 days: 12/14（月） 12:00, the away period's 12/19–12/27 within the 25 days shown. */
const DEC14 = 40;
const PERIOD: Away = { gym: 'chikusa', from: '2026-12-19', to: '2026-12-27', kind: 'any' };

async function phone(page: Page, context: BrowserContext, arrange: (gym: FakeGym) => void = () => {}, ahead = DEC14) {
  const rec = newRecord();
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await rec.pair(context, 'A');
  const now = () => rec.now() + ahead * DAY_MS;
  const gym = fakeGym(now);
  arrange(gym);
  await routeGym(page, gym, now);
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'bots');
  const sheet = page.locator('dialog[open] [data-bots]');
  await expect(sheet.locator('[data-gym-day]').first()).toBeVisible();
  const card = sheet.locator('[data-gym-away]');
  const editor = page.locator('dialog[open] [data-gym-away-editor]');
  const cell = (d: string) => sheet.locator(`[data-gym-day="${d}"]`);
  return { gym, sheet, card, editor, cell };
}
/** The days from `a` to `b`, both included. */
const span = (a: string, b: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${a}T12:00:00+09:00`); t <= Date.parse(`${b}T12:00:00+09:00`); t += DAY_MS) out.push(new Date(t + 9 * 3_600_000).toISOString().slice(0, 10));
  return out;
};
const pick = async (sel: ReturnType<Page['locator']>, value: string) => {
  await sel.selectOption(value);
  await sel.dispatchEvent('change');
};
async function tagged(sheet: ReturnType<Page['locator']>): Promise<string[]> {
  return sheet.locator('[data-gym-day][data-gym="chikusa"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-gym-day')!));
}

test('home: 戸越銀座 on every day, no 名古屋 tag; the editor sets 12/19–12/27 ウェイト at 千種店, the days tagged', async ({ page, context }) => {
  const { gym, sheet, card, editor, cell } = await phone(page, context);
  await expect(card).toHaveAttribute('data-state', 'home');
  await expect(card).toContainText(GYMS.togoshi.label);
  expect(await tagged(sheet)).toEqual([]);
  await card.locator('[data-gym-away-edit]').click();
  await expect(page.locator('dialog[open] .navbar').last()).toContainText('ジムの切り替え');
  await expect(editor.locator('[data-gym-away-gym="chikusa"]')).toBeVisible();
  for (const end of ['from', 'to']) await expect(editor.locator(`select[data-gym-away-${end}] option:checked`)).toHaveText('選んでください'); // U-01: no days yet, 保存 off
  await expect(page.locator('dialog[open] [data-gym-away-save]')).toBeDisabled();
  await expect(editor.locator('[data-gym-away-kind="any"]')).toHaveAttribute('aria-pressed', 'true'); // どちらでも first
  await editor.locator('[data-gym-away-kind="weight"]').click();
  await expect(editor.locator('[data-gym-away-kind="weight"]')).toHaveAttribute('aria-pressed', 'true');
  await pick(editor.locator('select[data-gym-away-from]'), '2026-12-19');
  await pick(editor.locator('select[data-gym-away-to]'), '2026-12-27');
  await page.locator('dialog[open] [data-gym-away-save]').click();
  await expect.poll(() => gym.acts.at(-1)).toEqual({ a: 'away', gym: 'chikusa', from: '2026-12-19', to: '2026-12-27', kind: 'weight', base: 'a0' });
  await expect(card).toHaveAttribute('data-state', 'away');
  await expect(card.locator('[data-gym-away-line]')).toContainText('12/19（土）〜12/27（日）');
  expect(await tagged(sheet)).toEqual(span('2026-12-19', '2026-12-27'));
  await expect(cell('2026-12-19').locator('[data-gym-tag]')).toHaveText('名古屋');
  await expect(cell('2026-12-18')).not.toHaveAttribute('data-gym', 'chikusa');
  await expect(cell('2026-12-28')).not.toHaveAttribute('data-gym', 'chikusa');
});

test('the bot’s bounds in the editor: 終了 past the 25 days shown, before 開始 or over 14 nights can’t be picked', async ({ page, context }) => {
  const { card, editor } = await phone(page, context);
  await card.locator('[data-gym-away-edit]').click();
  const to = editor.locator('select[data-gym-away-to]');
  await pick(editor.locator('select[data-gym-away-from]'), '2026-12-19');
  // today 12/14: the last day shown is 1/7 (today + 24); 14 nights from 12/19 is 1/2
  const usable = (sel: ReturnType<Page['locator']>, d: string) => sel.locator(`option[value="${d}"]:not([disabled])`).count();
  expect(await usable(to, '2027-01-02')).toBe(1);
  expect(await usable(to, '2027-01-03')).toBe(0); // 15 nights
  expect(await usable(to, '2026-12-18')).toBe(0); // before 開始
  expect(await usable(editor.locator('select[data-gym-away-from]'), '2027-01-08')).toBe(0); // past the days shown
});

test('changed: the editor opens on the period; a new range and kind replace it, the tags move', async ({ page, context }) => {
  const { gym, sheet, card, editor } = await phone(page, context, (g) => g.setAway(PERIOD));
  await expect(card).toHaveAttribute('data-state', 'away');
  await card.locator('[data-gym-away-edit]').click();
  await expect(editor.locator('select[data-gym-away-from]')).toHaveValue('2026-12-19');
  await expect(editor.locator('select[data-gym-away-to]')).toHaveValue('2026-12-27');
  await editor.locator('[data-gym-away-kind="pilates"]').click();
  await pick(editor.locator('select[data-gym-away-from]'), '2026-12-20');
  await pick(editor.locator('select[data-gym-away-to]'), '2026-12-25');
  await page.locator('dialog[open] [data-gym-away-save]').click();
  await expect.poll(() => gym.acts.at(-1)).toEqual({ a: 'away', gym: 'chikusa', from: '2026-12-20', to: '2026-12-25', kind: 'pilates', base: 'a1' });
  await expect.poll(() => tagged(sheet)).toEqual(span('2026-12-20', '2026-12-25'));
});

test('an active period edited on 12/22: its 開始 stays 12/19 (a past start is kept), only the kind changes', async ({ page, context }) => {
  const { gym, sheet, card, editor } = await phone(page, context, (g) => g.setAway(PERIOD), DEC14 + 8);
  await card.locator('[data-gym-away-edit]').click();
  await expect(editor.locator('select[data-gym-away-from]')).toHaveValue('2026-12-19');
  await editor.locator('[data-gym-away-kind="weight"]').click();
  await page.locator('dialog[open] [data-gym-away-save]').click();
  await expect.poll(() => gym.acts.at(-1)).toEqual({ a: 'away', ...PERIOD, kind: 'weight', base: 'a1' });
  await expect.poll(() => tagged(sheet)).toEqual(span('2026-12-22', '2026-12-27')); // the days shown from today
});

test('戸越銀座に戻す: at once, every day home again; 取り消す puts the period back', async ({ page, context }) => {
  const { gym, sheet, card } = await phone(page, context, (g) => g.setAway(PERIOD));
  await card.locator('[data-gym-away-clear]').click();
  await expect.poll(() => gym.acts.at(-1)).toEqual({ a: 'away', clear: true, base: 'a1' });
  await expect(card).toHaveAttribute('data-state', 'home');
  expect(await tagged(sheet)).toEqual([]);
  const toast = page.locator('.banner');
  await toast.getByRole('button', { name: '取り消す' }).click();
  await expect.poll(() => gym.acts.at(-1)).toEqual({ a: 'away', ...PERIOD, base: 'a2' });
  await expect(card).toHaveAttribute('data-state', 'away');
  await expect.poll(() => tagged(sheet)).toEqual(span('2026-12-19', '2026-12-27'));
});

test('a period changed by the other member meanwhile: 409 stale shows it as it is now', async ({ page, context }) => {
  const { gym, sheet, card, editor } = await phone(page, context, (g) => g.setAway(PERIOD));
  await card.locator('[data-gym-away-edit]').click();
  gym.setAway({ ...PERIOD, from: '2026-12-21', to: '2026-12-23' }); // their app, after this page read it
  await pick(editor.locator('select[data-gym-away-to]'), '2026-12-26');
  await page.locator('dialog[open] [data-gym-away-save]').click();
  await expect(page.locator('dialog[open] [data-gym-note]').first()).toBeVisible();
  await expect.poll(() => tagged(sheet)).toEqual(span('2026-12-21', '2026-12-23'));
  // (保存 closes the editor at once, as a sheet's verb: the note is the page's; opened again, it's theirs)
  await card.locator('[data-gym-away-edit]').click();
  await expect(editor.locator('select[data-gym-away-from]')).toHaveValue('2026-12-21');
  await expect(editor.locator('select[data-gym-away-to]')).toHaveValue('2026-12-23');
});

test('いま空いている枠: a 千種 lesson on an away day books at 千種店’s page, a home day’s at 戸越’s', async ({ page, context }) => {
  const { sheet } = await phone(page, context, (g) => g.setAway(PERIOD));
  await sheet.locator('[data-gym-menu]').click();
  await page.locator('dialog[open] [data-action="check"]').click();
  const open = sheet.locator('[data-gym-open]');
  await expect(open.locator('[data-gym-open-slot][data-gym="chikusa"]')).toHaveCount(1); // 12/19 12:15〜12:45
  await expect(open.locator('[data-gym-open-slot][data-gym="togoshi"]')).toHaveCount(1); // 12/15, before the period
  await expect(open.locator('[data-gym-book][data-gym="chikusa"]')).toHaveAttribute('href', GYMS.chikusa.book);
  await expect(open.locator('[data-gym-book][data-gym="togoshi"]')).toHaveAttribute('href', GYMS.togoshi.book);
});

// The period's last day is 12/27: through Tokyo's 23:59 it's away, from 12/28 00:00 it's gone (the Worker drops it).
for (const [when, ahead, away] of [['12/27 23:59', 53 + (11 * 60 + 59) / 1440, true], ['12/28 00:00', 53.5, false]] as const)
  test(`the period at ${when} (Tokyo): ${away ? 'still away, 12/27 tagged' : 'over: home, no tag'}`, async ({ page, context }) => {
    const { sheet, card } = await phone(page, context, (g) => g.setAway(PERIOD), ahead);
    await expect(card).toHaveAttribute('data-state', away ? 'away' : 'home');
    expect(await tagged(sheet)).toEqual(away ? ['2026-12-27'] : []);
  });
