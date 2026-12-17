// りょこう's packing list (docs/travel.md "Packing list (relay)", components/travel/PackList.svelte) on the unified kit:
// a kit trip's 持ち物 (NZ) in the trips' sheet, over the demo's record: my ticks and counts, who has packed it, 編集
// (a row's or a category's actions: 名前を変更 · 上へ · 下へ · 削除; 「＋ 追加」 under each category; a new
// category; 削除 with とりけす, a category's asked first), リセット inside 編集 (mine only, asked first, とりけす), the
// guest's as a member's, two tabs in step (the demo's tabs share the record's rows through localStorage, as phones share
// the record), and a trip that's over: frozen (when.ts readOnly: its final list as everyone left it, no ticks, no 編集, nothing sent:
// NZ after its dates, Okinawa and Seattle now). SHOTS=<dir>: screenshots of the list.
import { expect, test, type BrowserContext, type Page } from './fixtures.ts';
import { BASE } from './island.ts';
import { shot } from './shots.ts';
import { noOverlaps, settle } from './overlap.ts';
import { openTrip } from './trips.ts';
import { nz } from '../src/lib/travel/trips/nz.ts';
import { okinawa } from '../src/lib/travel/trips/okinawa.ts';

test.use({ viewport: { width: 393, height: 852 } });
/** Before the trip (Feb 11), and after it. */
const BEFORE = '2027-01-20T12:00', AFTER = '2027-03-01T12:00';
/** The guide's items and the demo's one of うめ's (_demob001, in 書類). */
const TOTAL = nz.packing.cats.reduce((n, c) => n + c.items.length, 0) + 1;

async function open(ctx: BrowserContext, as: 'A' | 'B' | 'G' = 'A', date = BEFORE, trip = 'nz') {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?demo&date=${date}${as === 'A' ? '' : `&as=${as}`}`);
  await openTrip(page, trip, 'pack');
  await expect(page.locator('[data-pack-item]').first()).toBeVisible();
  return page;
}
/** A reload: the island again, the trip's 持ち物. */
async function reopen(page: Page) {
  await page.reload();
  await openTrip(page, 'nz', 'pack');
}
const item = (p: Page, id: string) => p.locator(`[data-pack-item="${id}"]`);
const tick = (p: Page, id: string) => item(p, id).getByRole('checkbox');
const mine = (p: Page) => p.locator('[data-pack-mine]');
/** A person's name on an item's 「… ✓」 (there only once they've packed it). */
const chip = (p: Page, id: string, who: 'A' | 'B' | 'G') => item(p, id).locator(`[data-chip="${who}"]`);
const cat = (p: Page, id: string) => p.locator(`[data-pack-cat="${id}"]`);
const edit = (p: Page) => p.locator('[data-pack-edit]').click();
const banner = (p: Page) => p.getByRole('button', { name: '取り消す' });
/** A row's (or a category's) actions, then one of them. */
async function act(p: Page, id: string, action: 'rename' | 'up' | 'down' | 'del') {
  await p.locator(`[data-pack-acts="${id}"]`).click();
  await p.locator(`dialog[open] [data-action="${action}"]`).click();
}
/** The form sheet's field: typed, then 保存 (the return key). */
async function type(p: Page, text: string) {
  const f = p.locator('dialog[open] [data-pack-field]');
  await f.fill(text);
  await f.press('Enter');
  await expect(f).toHaveCount(0);
}

test('my ticks: the circle, my counts, and who has packed it', async ({ context }) => {
  const a = await open(context);
  // the demo: A packed the passports; うめ the passports, the NZeTA and her sunscreen
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '1');
  await expect(mine(a)).toHaveAttribute('data-pack-total', String(TOTAL));
  await expect(tick(a, 'nz-0-0')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(a, 'nz-0-1', 'B')).toBeVisible();
  await expect(chip(a, 'nz-0-1', 'A')).toHaveCount(0);
  // nobody yet: no names
  await expect(item(a, 'nz-0-2').locator('.by')).toHaveCount(0);
  await expect(tick(a, 'nz-0-0')).toHaveAccessibleName(/ウェイ、うめが準備済み/);
  // the names on one line, right of the text
  const line = (await item(a, 'nz-0-0').locator('.by').boundingBox())!;
  expect(line.height).toBeLessThan(22);
  // nothing cut or in the way (the names' chips were cut by 2 px); the row's tick is the whole row's hit on purpose
  await settle(a);
  await noOverlaps(a, { only: ['clip', 'covered', 'hit'], allow: [{ check: 'covered', sel: '[data-pack-item] .tx, [data-pack-item] .by', other: '.tick-wrap', why: 'a tap anywhere on the row ticks it' }] });
  await shot(a, 'pack-A-day');

  await tick(a, 'nz-0-1').click();
  await expect(tick(a, 'nz-0-1')).toHaveAttribute('aria-checked', 'true');
  await expect(chip(a, 'nz-0-1', 'A')).toBeVisible();
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '2');
  await expect(cat(a, 'nz-0').locator('[data-pack-cat-mine]')).toHaveAttribute('data-pack-cat-mine', '2');
  await tick(a, 'nz-0-1').click();
  await expect(tick(a, 'nz-0-1')).toHaveAttribute('aria-checked', 'false');
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '1');
  // after a reload, as left
  await reopen(a);
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '1');
});

test('編集: no buttons on the rows; ＋ 追加, 名前を変更, 削除 with とりけす, a category asks first, 下へ, a new category', async ({ context }) => {
  const a = await open(context);
  await edit(a);
  await expect(a.locator('[data-pack-editbar]')).toContainText('並べ替え');
  // a row is one tap target: no per-row buttons, and no ticks while editing
  await expect(item(a, 'nz-0-0').locator('button')).toHaveCount(1);
  await expect(a.getByRole('checkbox')).toHaveCount(0);

  await cat(a, 'nz-2').locator('[data-pack-add]').click();
  await type(a, 'ビーチサンダル');
  const added = cat(a, 'nz-2').locator('[data-pack-item]').last();
  await expect(added).toContainText('ビーチサンダル');
  await expect(mine(a)).toHaveAttribute('data-pack-total', String(TOTAL + 1));

  // its actions: the caption names it; 名前を変更 opens the form with its name
  await added.locator('[data-pack-acts]').click();
  await expect(a.locator('dialog[open] dialog[open] .navbar h2')).toHaveText('ビーチサンダル');
  await shot(a, 'pack-A-actions');
  await a.locator('dialog[open] [data-action="rename"]').click();
  await expect(a.locator('dialog[open] [data-pack-field]')).toHaveValue('ビーチサンダル');
  await type(a, 'ジャンダル');
  await expect(added).toContainText('ジャンダル');

  // 削除: gone at once, とりけす brings it back (the banner one line: 「「…」を削除しました」)
  await act(a, 'nz-0-2', 'del');
  await expect(item(a, 'nz-0-2')).toHaveCount(0);
  await expect(a.getByText(/^「.*」を削除しました$/)).toBeVisible();
  // the snackbar stands over the trip's tabs, never on them (Toast.svelte's floor)
  await expect.poll(async () => {
    const [b, tabs] = [await a.locator('.banner[role="status"]').boundingBox(), await a.locator('dialog[open] .tabbar').last().boundingBox()];
    return !!b && !!tabs && b.y + b.height <= tabs.y;
  }).toBe(true);
  await banner(a).click();
  await expect(item(a, 'nz-0-2')).toHaveCount(1);

  // a category: asked first; キャンセル keeps it, 削除 takes it with its items (bulk: asked, so no とりけす)
  await act(a, 'nz-1', 'del');
  await expect(a.locator('dialog[open] dialog[open] .navbar h2')).toContainText('「服装」を削除しますか？');
  await a.locator('dialog[open] [data-confirm-no]').click();
  await expect(cat(a, 'nz-1')).toHaveCount(1);
  await act(a, 'nz-1', 'del');
  await a.locator('dialog[open] [data-confirm-yes]').click();
  await expect(cat(a, 'nz-1')).toHaveCount(0);
  await expect(mine(a)).toHaveAttribute('data-pack-total', String(TOTAL + 1 - nz.packing.cats[1].items.length));
  await expect(a.getByRole('button', { name: '取り消す' })).toHaveCount(0);

  // 下へ moves a category below the next; 上へ on the first can't (it boops)
  await act(a, 'nz-0', 'down');
  await expect(a.locator('[data-pack-cat]').nth(1)).toHaveAttribute('data-pack-cat', 'nz-0');
  const first = await a.locator('[data-pack-cat]').first().getAttribute('data-pack-cat');
  await a.locator(`[data-pack-acts="${first}"]`).click();
  await expect(a.locator('dialog[open] [data-action="up"]')).toHaveAttribute('aria-disabled', 'true');
  await a.keyboard.press('Escape');

  // a new category, then an item in it
  await a.locator('[data-pack-addcat]').click();
  await type(a, 'おやつ');
  const last = a.locator('[data-pack-cat]').last();
  await expect(last).toContainText('おやつ');
  await last.locator('[data-pack-add]').click();
  await type(a, 'ちんすこう');
  await expect(last.locator('[data-pack-item]')).toContainText('ちんすこう');
  // 完了: the ticks again
  await edit(a);
  await expect(tick(a, 'nz-0-0')).toBeVisible();
});

test('リセット (inside 編集): only my ticks, asked first (bulk: no とりけす as well)', async ({ context }) => {
  const a = await open(context);
  await tick(a, 'nz-1-0').click();
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '2');
  await edit(a);
  await a.locator('[data-pack-reset]').click();
  await expect(a.locator('dialog[open] dialog[open] .navbar h2')).toContainText('自分のチェックを');
  // キャンセル keeps them
  await a.locator('dialog[open] [data-confirm-no]').click();
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '2');
  await a.locator('[data-pack-reset]').click();
  await a.locator('dialog[open] [data-confirm-yes]').click();
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '0');
  await expect(a.getByRole('button', { name: '取り消す' })).toHaveCount(0);
  await expect(a.locator('[data-pack-reset]')).toHaveCount(0);
  await edit(a);
  await expect(tick(a, 'nz-0-0')).toHaveAttribute('aria-checked', 'false');
  // うめ's stay; sent at once, kept after a reload
  await expect(chip(a, 'nz-0-0', 'B')).toBeVisible();
  await reopen(a);
  await expect(mine(a)).toHaveAttribute('data-pack-mine', '0');
});

test('the guest ticks, adds and changes anything, as a member (2026-11-24)', async ({ context }) => {
  const g = await open(context, 'G');
  await expect(mine(g)).toHaveAttribute('data-pack-mine', '0');
  await tick(g, 'nz-0-3').click();
  await expect(chip(g, 'nz-0-3', 'G')).toBeVisible();
  await edit(g);
  // a seed item and category, and うめ's item: each with its actions
  for (const id of ['nz-0-0', '_demob001', 'nz-0']) await expect(g.locator(`[data-pack-acts="${id}"]`)).not.toHaveAttribute('aria-disabled', 'true');
  // its own: added, renamed, removed
  await cat(g, 'nz-0').locator('[data-pack-add]').click();
  await type(g, 'おみやげリスト');
  const own = cat(g, 'nz-0').locator('[data-pack-item]').last();
  await expect(own).toContainText('おみやげリスト');
  const id = await own.getAttribute('data-pack-item');
  await act(g, id!, 'rename');
  await type(g, 'おみやげ');
  await expect(own).toContainText('おみやげ');
  await shot(g, 'pack-G-edit');
  await act(g, id!, 'del');
  await expect(cat(g, 'nz-0').getByText('おみやげ')).toHaveCount(0);
});

/** The packing ops this page has sent (the demo keeps its taps under `island-demo.*`, store/demo/backend.ts). */
const sends = (p: Page) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('island-demo.')).map((k) => localStorage.getItem(k) ?? '').join('').match(/"pack(_chk|_reset)?"/g)?.length ?? 0);

test('a trip that’s over is frozen as everyone left it (each one’s ticks, what was added), no Tick, no 編集; a tap sends nothing', async ({ context }) => {
  const a = await open(context, 'A', AFTER);
  const list = a.locator('[data-pack]');
  await expect(list).toHaveAttribute('data-pack-frozen', 'true');
  await expect(a.locator('[data-pack-past]')).toHaveText('終わった旅');
  await expect(list).toHaveAttribute('data-pack-total', String(TOTAL));
  // the demo's record: うめ's sunscreen (added, ticked), her and A's ticks, each by their name
  await expect(item(a, '_demob001')).toContainText('日焼け止め');
  await expect(chip(a, '_demob001', 'B')).toBeVisible();
  await expect(chip(a, 'nz-0-0', 'A')).toBeVisible();
  await expect(chip(a, 'nz-0-0', 'B')).toBeVisible();
  await expect(chip(a, 'nz-0-1', 'A')).toHaveCount(0);
  await expect(list.locator('button, input, [role="checkbox"], [role="progressbar"]')).toHaveCount(0);
  const before = await sends(a);
  await item(a, 'nz-0-1').click();
  await item(a, '_demob001').click();
  expect(await sends(a)).toBe(before);
  await shot(a, 'pack-A-past');
});

test('Okinawa’s list (over): its six categories and 35 items, each category its NH item, nothing to tick or edit', async ({ context }) => {
  const a = await open(context, 'A', BEFORE, 'okinawa');
  const list = a.locator('[data-pack="okinawa"]');
  await expect(list).toHaveAttribute('data-pack-frozen', 'true');
  await expect(list.locator('[data-pack-cat]')).toHaveCount(okinawa.packing.cats.length);
  await expect(list.locator('[data-pack-item]')).toHaveCount(okinawa.packing.cats.reduce((n, c) => n + c.items.length, 0));
  await expect(list.locator('[data-pack-cat] .ci img')).toHaveCount(okinawa.packing.cats.length);
  await expect(list.locator('button, input, [role="checkbox"]')).toHaveCount(0);
});

test('two tabs: a tick and an item on one are on the other at once', async ({ context }) => {
  const a = await open(context, 'A');
  const b = await open(context, 'B');
  await a.bringToFront();
  await tick(a, 'nz-0-2').click();
  await expect(chip(b, 'nz-0-2', 'A')).toBeVisible();
  await expect(tick(b, 'nz-0-2')).toHaveAttribute('aria-checked', 'false');
  await b.bringToFront();
  await edit(b);
  await cat(b, 'nz-3').locator('[data-pack-add]').click();
  await type(b, 'うちわ');
  await expect(cat(a, 'nz-3')).toContainText('うちわ');
});
