// ボット → ジム's gym per day (gym v2; /tmp gym-nagoya.md "v2 decisions"): the day editor's ジム (戸越銀座 · 名古屋), the
// bulk bar's 戸越銀座にする / 名古屋にする over 選択's days, 名古屋 filling a day with no rule to 終日 (an unset weekend too; a
// saved オフ kept) and one 取り消す putting back both, the calendar's 📍 on 名古屋 days, ふだんに戻す keeping the gym, back to
// 戸越銀座, a stale day (409), いま空いている枠's booking page per gym, and an old page's away act applied as each day's gym.
// The Worker is e2e/gymbot.ts's stand-in at the bot's clock 12/14 (the record's pinned 11/4 + 40 days). No network.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { fromMenu } from './hud.ts';
import { islandUp } from './island.ts';
import { newRecord } from './record.ts';
import { ACT, fakeGym, routeGym, type FakeGym } from './gymbot.ts';
import { GYMS } from '../src/lib/gym/contract.ts';

const DAY_MS = 86_400_000;
/** 11/4 12:00 (the pin) + 40 days: 12/14（月） 12:00; a trip's 12/19–12/27 within the 25 days shown. */
const DEC14 = 40;

async function phone(page: Page, context: BrowserContext, arrange: (gym: FakeGym) => void = () => {}) {
  const rec = newRecord();
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await rec.pair(context, 'A');
  const now = () => rec.now() + DEC14 * DAY_MS;
  const gym = fakeGym(now);
  arrange(gym);
  await routeGym(page, gym, now);
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'bots');
  const sheet = page.locator('dialog[open] [data-bots]');
  await expect(sheet.locator('[data-gym-day]').first()).toBeVisible();
  const cell = (d: string) => sheet.locator(`[data-gym-day="${d}"]`);
  const editor = page.locator('dialog[open] [data-gym-editor]');
  return { gym, sheet, cell, editor };
}
/** The days from `a` to `b`, both included. */
const span = (a: string, b: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${a}T12:00:00+09:00`); t <= Date.parse(`${b}T12:00:00+09:00`); t += DAY_MS) out.push(new Date(t + 9 * 3_600_000).toISOString().slice(0, 10));
  return out;
};
const pinned = (sheet: ReturnType<Page['locator']>) => sheet.locator('[data-gym-day][data-gym="chikusa"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-gym-day')!));
const fill = (cell: ReturnType<Page['locator']>) => cell.getAttribute('data-fill');
const navBack = (page: Page) => page.locator('dialog[open] .navbar button.nav.close').last().click();

test('the day editor’s ジム: 名古屋 on a day with no rule makes it 終日 too; one 取り消す puts both back', async ({ page, context }) => {
  const { gym, sheet, cell, editor } = await phone(page, context);
  const d = '2026-12-22'; // a Tuesday past the 4 default days: no rule
  await cell(d).click();
  await expect(editor.locator('[data-gym-at="togoshi"]')).toHaveAttribute('aria-pressed', 'true');
  await editor.locator('[data-gym-at="chikusa"]').click();
  await expect.poll(() => gym.acts.at(-1)).toEqual({ a: 'gym', d, gym: 'chikusa', fill: true, base: 'v0' });
  await expect(cell(d)).toHaveAttribute('data-gym', 'chikusa');
  await expect(cell(d).locator('[data-gym-tag]')).toBeVisible();
  await expect.poll(() => fill(cell(d))).toBe('any');
  const toast = page.locator('.banner');
  await expect(toast).toContainText('名古屋');
  await toast.getByRole('button', { name: '取り消す' }).click();
  await expect.poll(() => fill(cell(d))).toBe('none');
  await expect(cell(d)).not.toHaveAttribute('data-gym', 'chikusa');
  expect(await pinned(sheet)).toEqual([]);
});

test('a trip: 選択 12/19–12/27 → 名古屋にする: all 📍, the unset ones (weekends too) 終日, a saved オフ kept; one 取り消す', async ({ page, context }) => {
  const off = '2026-12-23';
  const { gym, sheet, cell } = await phone(page, context, (g) => g.lineTap(off, 'skip'));
  const trip = span('2026-12-19', '2026-12-27');
  await cell(trip[0]).click({ delay: 600 }); // a long press starts 選択 with the day
  for (const d of trip.slice(1)) await cell(d).click();
  await page.locator('dialog[open] [data-gym-bulk-gym="chikusa"]').click();
  await expect.poll(() => gym.acts.at(-1)).toMatchObject({ a: 'gym', gym: 'chikusa', fill: true });
  expect((gym.acts.at(-1) as { days: { d: string }[] }).days.map((x) => x.d)).toEqual(trip);
  await expect.poll(() => pinned(sheet)).toEqual(trip);
  for (const d of trip) await expect.poll(() => fill(cell(d)), { message: d }).toBe(d === off ? 'off' : 'any');
  await page.locator('.banner').getByRole('button', { name: '取り消す' }).click();
  await expect.poll(() => pinned(sheet)).toEqual([]);
  for (const d of trip) await expect.poll(() => fill(cell(d)), { message: d }).toBe(d === off ? 'off' : d === '2026-12-19' || d === '2026-12-20' || d === '2026-12-26' || d === '2026-12-27' ? 'off' : 'none');
});

test('ふだんに戻す keeps the gym (ジムはそのまま); 戸越銀座 brings the day home and keeps its rule', async ({ page, context }) => {
  const d = '2026-12-22';
  const { gym, cell, editor } = await phone(page, context, (g) => (g.lineTap(d, ['12:00', '13:00']), g.otherGym(d, 'chikusa')));
  await cell(d).click();
  await expect(editor.locator('[data-gym-at="chikusa"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(editor.locator('[data-gym-keep]')).toBeVisible();
  await editor.locator('[data-gym-reset]').click();
  await expect.poll(() => gym.acts.at(-1)?.a).toBe('reset');
  await expect(cell(d)).toHaveAttribute('data-gym', 'chikusa'); // the gym kept
  await expect.poll(() => fill(cell(d))).toBe('none');
  await editor.locator('[data-gym-at="togoshi"]').click();
  await expect.poll(() => gym.acts.at(-1)).toMatchObject({ a: 'gym', d, gym: 'togoshi' });
  await expect(cell(d)).not.toHaveAttribute('data-gym', 'chikusa');
  await expect(editor.locator('[data-gym-keep]')).toHaveCount(0);
  // 戸越銀座 never fills: the day (reset, no rule) stays unset
  expect(gym.acts.at(-1)).not.toHaveProperty('fill');
  await expect.poll(() => fill(cell(d))).toBe('none');
});

test('V2-04: 取り消す after the other member set the filled day (seen by a poll) is a 409, never a clear of their window', async ({ page, context }) => {
  const d = '2026-12-22';
  const { gym, cell, editor } = await phone(page, context);
  await cell(d).click();
  await editor.locator('[data-gym-at="chikusa"]').click();
  await expect.poll(() => fill(cell(d))).toBe('any'); // filled: 終日
  await navBack(page);
  gym.lineTap(d, ['10:00', '12:00']); // B's window, after A's change
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // A's page reads it
  await expect.poll(() => fill(cell(d))).toBe('range');
  const sent = gym.acts.length;
  await page.locator('.banner').getByRole('button', { name: '取り消す' }).click();
  // the undo's first act goes with the base A's change left: stale, nothing undone, B's window kept
  await expect.poll(() => gym.acts.length).toBeGreaterThan(sent);
  expect(gym.acts[sent]).toMatchObject({ a: 'gym', gym: 'togoshi', days: [{ d, base: 'v1' }] });
  await expect(page.locator('.banner')).toContainText('取り消せませんでした');
  expect(gym.acts.length).toBe(sent + 1);
  await expect.poll(() => fill(cell(d))).toBe('range');
  await expect(cell(d)).toHaveAttribute('data-gym', 'chikusa');
});
test('a day’s gym changed by the other member meanwhile: 409 stale shows theirs', async ({ page, context }) => {
  const d = '2026-12-22';
  const { gym, cell, editor } = await phone(page, context);
  await cell(d).click();
  gym.otherGym(d, 'chikusa'); // their app, after this page read it
  await editor.locator('[data-gym-kind="off"]').click();
  await expect(page.locator('dialog[open] [data-gym-note]').first()).toBeVisible();
  await expect(cell(d)).toHaveAttribute('data-gym', 'chikusa');
  await expect(editor.locator('[data-gym-at="chikusa"]')).toHaveAttribute('aria-pressed', 'true');
});

test('いま空いている枠: a 名古屋 day’s lesson books at 千種店’s page, a 戸越銀座 day’s at 戸越’s', async ({ page, context }) => {
  const { sheet } = await phone(page, context, (g) => g.otherGym('2026-12-19', 'chikusa'));
  await sheet.locator('[data-gym-menu]').click();
  await page.locator('dialog[open] [data-action="check"]').click();
  const open = sheet.locator('[data-gym-open]');
  await expect(open.locator('[data-gym-open-slot][data-gym="chikusa"]')).toHaveCount(1);
  await expect(open.locator('[data-gym-open-slot][data-gym="togoshi"]')).toHaveCount(1);
  await expect(open.locator('[data-gym-book][data-gym="chikusa"]')).toHaveAttribute('href', GYMS.chikusa.book);
  await expect(open.locator('[data-gym-book][data-gym="togoshi"]')).toHaveAttribute('href', GYMS.togoshi.book);
});

test('an old page’s away act (v1, one release): its days 名古屋 from today to its end, then cleared', async ({ page, context }) => {
  const { gym, sheet } = await phone(page, context);
  // (as an old page would send it: through the same route)
  const send = (body: unknown) => page.evaluate(async ([url, b]) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status, [ACT, body] as const);
  expect(await send({ a: 'away', gym: 'chikusa', from: '2026-12-10', to: '2026-12-16', kind: 'any', base: gym.config().awayBase })).toBe(200);
  expect(gym.config().rows.filter((r) => r.gym === 'chikusa').map((r) => r.day)).toEqual(span('2026-12-14', '2026-12-16'));
  expect(await send({ a: 'away', clear: true, base: 'stale0' })).toBe(409); // its base: the days' gyms
  expect(await send({ a: 'away', clear: true, base: gym.config().awayBase })).toBe(200);
  expect(gym.config().rows.filter((r) => r.gym === 'chikusa')).toEqual([]);
  await navBack(page).catch(() => {});
  expect(await pinned(sheet)).toEqual([]);
});
