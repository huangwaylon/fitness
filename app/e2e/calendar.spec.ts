// カレンダー (docs/design.md "Island" Menu; its link a share: docs/sharing.md): the menu's カレンダー tile, beside 共有 and 設定, on a phone paired with a
// record of its own (e2e/record.ts: the relay's real code). A new calendar from the paste box (25 names, the chips,
// a 31st flagged and 作成 held), its page's link card (コピー and 共有…: navigator.share and the clipboard stubbed);
// the board marks through the record (the name kept on this phone); 編集 renames and keeps the marks, a member with marks removed asks first; a save after another phone's says so;
// 削除 asks, then the link is gone; offline says so; the 共有 page lists the link as カレンダー. WebKit taps.
// Shots at 393×659 and 375×667 (SHOTS=<dir>).
import { expect, test, type Browser, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { newRecord } from './record.ts';
import { RELAY_ORIGIN } from './relay.ts';
import { fromMenu } from './hud.ts';
import { shot } from './shots.ts';

type Rec = ReturnType<typeof newRecord>;
const VIEW = { width: 393, height: 659 };
const howOf = (name: string) => (name.startsWith('webkit') ? 'tap' : 'click') as 'tap' | 'click';

/** `who`'s phone on `rec` at the island, share and clipboard stubbed (window.__shared, __copied). */
async function phone(browser: Browser, rec: Rec, who: 'A' | 'B' | 'G', touch: boolean, viewport = VIEW): Promise<Page> {
  const context = await browser.newContext({ viewport, hasTouch: touch });
  await context.addInitScript(() => {
    localStorage.setItem('e2e.render', 'none');
    const w = window as unknown as { __shared: unknown[]; __copied: string[] };
    w.__shared = [];
    w.__copied = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: unknown) => void w.__shared.push(d) });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => void w.__copied.push(s) } });
  });
  await rec.pair(context, who);
  const page = await context.newPage();
  await page.goto('');
  await islandUp(page);
  return page;
}
/** One of the relay's actions as this phone's key sends it: the record's reply. */
const call = (page: Page, body: Record<string, unknown>): Promise<Record<string, any>> =>
  page.evaluate(async ([url, b]) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...b, key: localStorage.getItem('island.key') }) })).json(), [`${RELAY_ORIGIN}/api`, body] as const);
/** A friend's read of a link's token (`POST /share {t}`, the viewer's). */
const friendRead = (page: Page, url: string): Promise<Record<string, any>> =>
  page.evaluate(async ([u, t]) => (await fetch(u, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ t }) })).json(), [`${RELAY_ORIGIN}/share`, url.split('#')[1]] as const);

const sheet = (page: Page) => page.locator('dialog[open] [data-calendar]');
const verb = (page: Page) => page.locator('dialog[open] [data-cal-save]');
const NAMES = Array.from({ length: 25 }, (_, i) => `友だち${i + 1}`);
/** A calendar made straight on the record (January and February next year, `names`): its id and first member's. */
async function made(page: Page, names = ['うめ', 'ウェイ', 'たろう']) {
  const r = await call(page, { action: 'cal_save', title: '新年会', months: ['2027-01', '2027-02'], members: names.map((name) => ({ name })) });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.cal as { id: string; upd: string; members: { id: string; name: string }[] };
}
async function openCal(page: Page, how: 'tap' | 'click', id?: string) {
  await fromMenu(page, 'calendar', how);
  await expect(sheet(page)).toHaveAttribute('data-level', 'list');
  if (id) {
    await sheet(page).locator(`[data-cal-row="${id}"]`)[how]();
    await expect(sheet(page)).toHaveAttribute('data-level', 'cal');
  }
}

test('the tile beside 共有 and 設定; a new calendar from the paste box (a 31st flagged), its link card', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  await openCal(a, how);
  await sheet(a).locator('[data-cal-new]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'form');
  const form = sheet(a).locator('[data-cal-form="new"]');
  await form.locator('[data-cal-title]').fill('新年会');
  await form.locator('[data-cal-month="2027-01"]')[how]();
  await expect(form.locator('[data-cal-month="2027-01"]')).toHaveAttribute('aria-pressed', 'true');
  // 31 names: the 31st in coral, the count past 30, 作成 held
  await form.locator('[data-cal-paste]').fill([...NAMES, ...Array.from({ length: 6 }, (_, i) => `ほか${i}`)].join('\n'));
  await expect(form.locator('[data-cal-count]')).toHaveAttribute('data-cal-count', '31');
  await expect(form.locator('[data-cal-chip="over"]')).toHaveCount(1);
  await verb(a)[how]();
  await expect(form.locator('[data-cal-problem]')).toBeVisible();
  await expect(sheet(a)).toHaveAttribute('data-level', 'form');
  if (process.env.SHOTS) await shot(a, `calendar-form-${browserName}`);
  // 25, a twin among them in another width: flagged too; then as typed
  await form.locator('[data-cal-paste]').fill([...NAMES, '友だち１'].join('、'));
  await expect(form.locator('[data-cal-chip="dup"]')).toHaveCount(1);
  await form.locator('[data-cal-paste]').fill(NAMES.join('\n'));
  await expect(form.locator('[data-cal-chip="ok"]')).toHaveCount(25);
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  await expect(sheet(a).locator('[data-cal-link="live"]')).toBeVisible();
  await expect(sheet(a).locator('[data-cal-url]')).toContainText('umeway.github.io/#');
  await sheet(a).locator('[data-cal-copy]')[how]();
  await expect.poll(() => a.evaluate(() => (window as unknown as { __copied: string[] }).__copied[0] ?? '')).toMatch(/^https:\/\/umeway\.github\.io\/#\S{20,}$/);
  await sheet(a).locator('[data-cal-send]')[how]();
  await expect.poll(() => a.evaluate(() => (window as unknown as { __shared: { url: string }[] }).__shared.length)).toBe(1);
  // ‹ the list: the card says the months, the members and the link
  await sheet(a).locator('[data-nav-back]')[how]();
  const row = sheet(a).locator('[data-cal-row]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('1月（2027）');
  await expect(row).toContainText('メンバー 25人');
  await expect(row.locator('[data-cal-row-link="live"]')).toBeVisible();
});

test('the board: a name picked, a day tapped goes to the record (cal_mark); the name kept on this phone', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const [ume] = cal.members;
  await openCal(a, how, cal.id);
  await expect(sheet(a).locator('[data-cal-board]')).toBeVisible();
  await sheet(a).locator('[data-cal-pick]')[how]();
  await a.locator(`dialog[open] [data-cal-name="${ume.id}"]`)[how]();
  await sheet(a).locator('[data-day="2027-01-02"]')[how]();
  await expect.poll(async () => (await call(a, { action: 'cal_get', id: cal.id })).marks[ume.id]?.['2027-01']?.[1]).toBe('o');
  expect(await a.evaluate((id) => JSON.parse(localStorage.getItem(`island.calMe.${id}`) ?? 'null')?.me, cal.id)).toBe(ume.id);
  if (process.env.SHOTS) await shot(a, `calendar-board-${browserName}`);
});

test('編集: a rename keeps the marks; a member with marks removed asks first', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  const [ume, wei] = cal.members;
  expect((await call(a, { action: 'cal_mark', id: cal.id, m: ume.id, c: [['2027-01-02', 'o']] })).ok).toBe(true);
  expect((await call(a, { action: 'cal_mark', id: cal.id, m: wei.id, c: [['2027-01-03', 'x']] })).ok).toBe(true);
  await openCal(a, how, cal.id);
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-edit]')[how]();
  const form = sheet(a).locator('[data-cal-form="edit"]');
  await expect(form.locator('[data-cal-member]')).toHaveCount(3);
  await form.locator(`[data-cal-member-id="${ume.id}"] input`).fill('うめちゃん');
  await form.locator(`[data-cal-member-id="${wei.id}"] [data-cal-member-del]`)[how]();
  await verb(a)[how]();
  await expect(a.locator('dialog[open] [data-cal-remove-ask]')).toBeVisible();
  await a.locator('dialog[open] [data-cal-remove-yes]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  const now = await call(a, { action: 'cal_get', id: cal.id });
  expect(now.cal.members).toEqual([{ id: ume.id, name: 'うめちゃん' }, cal.members[2]]);
  expect(Object.keys(now.marks)).toEqual([ume.id]);
});

test('a save after another phone’s: said, and the form shows the calendar as it now is', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap'), b = await phone(browser, rec, 'B', how === 'tap');
  const cal = await made(a);
  await openCal(a, how, cal.id);
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-edit]')[how]();
  const form = sheet(a).locator('[data-cal-form="edit"]');
  await form.locator('[data-cal-month="2027-03"]')[how]();
  // B renames it meanwhile
  expect((await call(b, { action: 'cal_save', id: cal.id, upd: cal.upd, title: 'しんねんかい', months: ['2027-01', '2027-02'], members: cal.members })).ok).toBe(true);
  await verb(a)[how]();
  await expect(a.locator('[data-toast-live]').first()).toContainText('他の人が変更しました');
  await expect(form.locator('[data-cal-title]')).toHaveValue('しんねんかい');
  await expect(form.locator('[data-cal-month="2027-03"]')).toHaveAttribute('aria-pressed', 'true');
  await verb(a)[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'cal');
  expect((await call(a, { action: 'cal_get', id: cal.id })).cal.months).toEqual(['2027-01', '2027-02', '2027-03']);
});

test('削除 asks, then the list and the link are gone; the 共有 page lists the link as カレンダー', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  const cal = await made(a);
  await fromMenu(a, 'shares', how);
  const share = a.locator('dialog[open] [data-shares] [data-share-kind="calendar"]');
  await expect(share.locator('[data-share-kind-label]')).toHaveText('カレンダー');
  await expect(share.locator('[data-share-name]')).toHaveText('新年会');
  await expect(share.locator('[data-share-what]')).toHaveText('「新年会」の日程調整');
  await a.keyboard.press('Escape');
  await openCal(a, how, cal.id);
  const url = (await sheet(a).locator('[data-cal-url]').textContent())!;
  expect((await friendRead(a, url)).ok).toBe(true);
  await sheet(a).locator('[data-cal-more]')[how]();
  await a.locator('dialog[open] [data-cal-act-delete]')[how]();
  await expect(a.locator('dialog[open] [data-cal-delete-ask]')).toBeVisible();
  await a.locator('dialog[open] [data-cal-delete-yes]')[how]();
  await expect(sheet(a)).toHaveAttribute('data-level', 'list');
  await expect(sheet(a).locator('[data-cal-row]')).toHaveCount(0);
  await expect(sheet(a).locator('[data-cal-new]')).toBeVisible();
  expect(await friendRead(a, url)).toMatchObject({ ok: false, error: 'gone' });
});

test('offline: said, with もう一度; back online it reads', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  const a = await phone(browser, rec, 'A', how === 'tap');
  await made(a);
  rec.offline(true);
  await fromMenu(a, 'calendar', how);
  const err = sheet(a).locator('[data-cal-offline]');
  await expect(err).toBeVisible();
  rec.offline(false);
  await err.getByRole('button')[how]();
  await expect(sheet(a).locator('[data-cal-row]')).toHaveCount(1);
});

test('the guest makes one too; the list and a calendar at 375×667 and 393×659', async ({ browser, browserName }) => {
  const how = howOf(browserName), rec = newRecord();
  for (const viewport of [{ width: 375, height: 667 }, VIEW]) {
    const g = await phone(browser, rec, 'G', how === 'tap', viewport);
    const cal = await made(g, NAMES);
    await openCal(g, how);
    if (process.env.SHOTS) await shot(g, `calendar-list-${viewport.width}-${browserName}`);
    expect(await sheet(g).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await sheet(g).locator(`[data-cal-row="${cal.id}"]`)[how]();
    await expect(sheet(g).locator('[data-cal-link="live"]')).toBeVisible();
    if (process.env.SHOTS) await shot(g, `calendar-page-${viewport.width}-${browserName}`);
    await g.context().close();
  }
});
