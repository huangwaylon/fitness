// The shop (docs/design.md "The shop"): タヌキ商店 in 3D (the twins at the counter, today's stock shown in the room: a
// tap on a piece is its card and 買う; a tap on the twins, their balloon or the sign the list), and its counter's lists over the room: うる
// (my pocket: what I caught, from my day tallies, less what I sold) and かう (the day's stock, 全部), my かいがら; a bought
// piece in my もようがえ; the guest's pocket and かいがら its own; overselling and overspending refused. On `?demo` (no
// backend): the demo's events in localStorage, as a catch writes them. In by its door and back out: positions.spec
// (both islands).
import { SHARED_FROM } from '../src/lib/contract/owned.ts';
import { buyPrice } from '../src/lib/contract/stock.ts';
import { PINNED_DATE, expect, seedDemo, test, type DemoSeed, type Page } from './fixtures.ts';
import { roomUp } from './rooms.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = PINNED_DATE;
const Q = `?demo&date=${DATE}`;
/** The demo's events (as a catch, a sell or a buy writes them). */
const seed = (page: Page, events: DemoSeed[]) => seedDemo(page, '2026-11-04', events);
const shells = async (page: Page) => Number(await page.locator('[data-shop]').getAttribute('data-shells'));
const stock = (page: Page) => page.locator('[data-shop-stock] [data-shop-item]');
/** The first piece of the day's stock whose price is `ok`: its code and price. */
const pieceOf = async (page: Page, ok: (price: number) => boolean): Promise<[string, number]> => {
  await expect(stock(page)).toHaveCount(24);
  const all = await stock(page).evaluateAll((els) => els.map((e): [string, number] => [e.getAttribute('data-shop-item')!, Number(e.getAttribute('data-price'))]));
  return all.find(([, p]) => ok(p))!;
};
const SHOTS = process.env.SHOTS;
const tally = (counts: Record<string, number>, who: 'A' | 'B' | 'G' = 'A'): DemoSeed => ['tally', { date: '2026-11-04', counts }, who];
/** The counter's list over the room (as a tap on the twins: the 3D tests tap them), on うる or かう. */
const openList = async (page: Page, tab: 'sell' | 'buy') => {
  await page.waitForFunction(() => !!(window as unknown as { __shop?: object }).__shop);
  await page.evaluate(() => (window as unknown as { __shop: { talk(): void } }).__shop.talk());
  await page.locator(`[data-shop-tab="${tab}"]`).click();
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', tab);
};
type ShopHooks = {
  stats(): { frames: number } | undefined; loading(): number; still(): boolean;
  shown(): { item: string; at: [number, number]; y: number }[]; rest(): string[];
  piece(code: string): [number, number] | null; twin(id: 'timmy' | 'tommy'): [number, number] | null;
  mine(): [number, number] | null; walking(): boolean; standable(x: number, z: number): boolean;
  hit(cx: number, cy: number): { kind: string; id?: string } | null;
};
/** The room up: its first frame, every model in, the camera at rest. */
const roomIn = (page: Page) => page.waitForFunction(() => {
  const s = (window as unknown as { __shop?: ShopHooks }).__shop;
  return !!s && (s.stats()?.frames ?? 0) > 0 && s.loading() === 0 && s.still() && !s.walking();
}, undefined, { timeout: 30_000 });
const hooks = <T>(page: Page, f: (s: ShopHooks) => T) => page.evaluate((src) => new Function('s', `return (${src})(s)`)((window as unknown as { __shop: ShopHooks }).__shop), f.toString()) as Promise<T>;

test('a catch is in my pocket; sold, かいがら rise; a piece bought from the stock is in my もようがえ and かいがら fall', async ({ page }) => {
  await seed(page, [tally({ 'fish:whale-shark': 2, 'bug:tarantula': 1, 'shell:cowrie': 3 })]);
  await page.goto(`shop${Q}`);
  await expect(page.locator('[data-shop]')).toBeVisible();
  expect(await shells(page)).toBe(0);
  // the room's wallet says the word (its cowrie is a 貝 for sale too)
  await expect(page.locator('[data-shop-wallet]')).toHaveText('0 かいがら');
  await openList(page, 'sell');
  // (one wallet on screen: the list's title bar's while it's open)
  await expect(page.locator('[data-shop-wallet]')).toHaveCount(0);
  await expect(page.locator('[data-shop-wallet-chip]')).toHaveText('0 かいがら');
  // the pocket by its sections (むし, さかな, …, かいがら), each dearest first
  const pocket = page.locator('[data-shop-pocket] [data-shop-catch]');
  await expect(pocket).toHaveCount(3);
  await expect(page.locator('[data-shop-sec] h2')).toHaveText(['虫', '魚', '貝']);
  await expect(pocket.nth(1)).toHaveAttribute('data-shop-catch', 'fish:whale-shark');
  await expect(pocket.nth(1)).toHaveAttribute('data-n', '2');
  // + one whale shark: the offer, on the button too; + past the pocket stays at 2 (never wrapping to none)
  const shark = page.locator('[data-shop-catch="fish:whale-shark"]');
  const plus = page.locator('[data-shop-more="fish:whale-shark"]');
  await plus.click();
  await expect(page.locator('[data-shop-offer]')).toHaveAttribute('data-shop-offer', '6500');
  await expect(page.locator('[data-shop-sell]')).toHaveText('6,500かいがらで売る');
  await plus.click();
  await expect(plus).toHaveAttribute('aria-disabled', 'true');
  await plus.click({ force: true });
  await expect(shark).toHaveAttribute('data-picked', '2');
  // (one count: picked / held)
  await expect(page.locator('[data-shop-less="fish:whale-shark"] + .c')).toHaveText('2/2');
  // the row: the whole stack, again none; − one less
  await shark.click();
  await expect(shark).toHaveAttribute('data-picked', '0');
  await shark.click();
  await page.locator('[data-shop-less="fish:whale-shark"]').click();
  await expect(shark).toHaveAttribute('data-picked', '1');
  await page.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(page)).toBe(6500);
  await expect(shark).toHaveAttribute('data-n', '1');
  // the rest, a row's tap a stack
  for (const k of ['bug:tarantula', 'fish:whale-shark', 'shell:cowrie']) await page.locator(`[data-shop-catch="${k}"]`).click();
  await page.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(page)).toBe(6500 + 6500 + 4000 + 3 * 30); // a cowrie 30
  await expect(page.locator('[data-shop-empty]')).toBeVisible();
  // the banner counts what was sold, though the pocket is empty now (it was read after the sale: 「0個を…」)
  await expect(page.locator('.banner[role="status"] .txt')).toHaveText('10,590かいがらで売りました');
  // かう: the day's stock, 24 pieces (no いつもの); one at most 17,090
  await page.locator('[data-shop-tab="buy"]').click();
  await expect(stock(page)).toHaveCount(24);
  const [code, price] = await pieceOf(page, (p) => p <= 17090);
  const item = page.locator(`[data-shop-item="${code}"]`);
  await item.click();
  await expect(page.locator('[data-shop-buy]')).toHaveText(`${price.toLocaleString('ja-JP')}かいがらで買う`);
  await page.locator('[data-shop-buy]').click();
  await expect.poll(() => shells(page)).toBe(17090 - price);
  await expect(page.locator('.banner[role="status"] .txt')).toHaveText(`${await item.locator('.nm').textContent()}を買いました`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-bought-toast.png`, animations: 'disabled' });
  await expect(item).toHaveAttribute('data-owned', 'true');
  // bought once: picked again, かう only boops (and still in today's stock)
  await item.click();
  await expect(page.locator('[data-shop-buy]')).toHaveAttribute('aria-disabled', 'true');
  // the piece is in my もようがえ (かった)
  await page.goto(`tent${Q}`);
  await roomUp(page, 'tent');
  await page.locator('[data-tent-edit-open]').click();
  await page.locator('[data-tab="fresh"]').click();
  await expect(page.locator(`[data-tent-items] [data-tent-item="${code}"]`)).toBeVisible();
});

// うる's rows (shop/sell.ts): a section's 全部 its stacks only; a row's tap its whole stack; the starts 苗 apart, no 全部.
test('魚の全部 sells the fish only; 30 wood in one row tap; the starts in 苗, with no 全部', async ({ page }) => {
  // (172 かいがら: a koi sold, two tomato starts bought)
  await seed(page, [tally({ 'fish:whale-shark': 2, 'fish:sea-bass': 3, 'goods:wood': 30, 'bug:tarantula': 1, 'fish:koi': 1 }),
    ['sell', { species: 'fish:koi', n: 1, v: 200 }, 'A'], ['buy_starts', { crop: 'tomato', n: 2, v: 28 }, 'A']]);
  await page.goto(`shop${Q}`);
  const S = 172;
  await expect.poll(() => shells(page)).toBe(S);
  await openList(page, 'sell');
  await expect(page.locator('[data-shop-sec] h2')).toHaveText(['虫', '魚', '資源', '苗']);
  await expect(page.locator('[data-shop-sec="start"] [data-shop-sec-all]')).toHaveCount(0);
  await expect(page.locator('[data-shop-sec="start"] + ul [data-shop-catch]')).toHaveAttribute('data-shop-catch', 'goods:tomato-start');
  const fishAll = page.locator('[data-shop-sec-all="fish"]');
  await expect(fishAll).toHaveText('全部選ぶ（5）'); // how many it picks: 2 + 3
  await fishAll.click();
  await expect(fishAll).toHaveAttribute('aria-pressed', 'true');
  await expect(fishAll).toHaveText('選択解除'); // pressed: what a tap does now
  await expect(fishAll).toHaveAccessibleName('魚の選択を解除');
  await expect(page.locator('[data-shop-offer]')).toHaveAttribute('data-shop-offer', String(2 * 6500 + 3 * 200));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-sell-rows.png`, animations: 'disabled' });
  await page.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(page)).toBe(S + 2 * 6500 + 3 * 200);
  await expect(page.locator('[data-shop-catch^="fish:"]')).toHaveCount(0);
  await expect(page.locator('[data-shop-catch="bug:tarantula"]')).toHaveAttribute('data-n', '1');
  // 30 wood: one tap
  const wood = page.locator('[data-shop-catch="goods:wood"]');
  await wood.click();
  await expect(wood).toHaveAttribute('data-picked', '30');
  await page.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(page)).toBe(S + 2 * 6500 + 3 * 200 + 30 * 3);
  await expect(wood).toHaveCount(0);
});

test('the goal trees’ fruit sells under くだもの: 60 a goal’s, 150 the gold one, the fruit picked up before in its goal’s row', async ({ page }) => {
  await seed(page, [tally({ 'goods:goal-apple': 2, 'goods:gold-fruit': 1, 'goods:apple': 1 })]);
  await page.goto(`shop${Q}`);
  await openList(page, 'sell');
  const sec = page.locator('[data-shop-sec="fruit"] + ul');
  await expect(sec.locator('[data-shop-catch="goods:goal-apple"]')).toHaveAttribute('data-n', '3');
  await expect(sec.locator('[data-shop-catch="goods:gold-fruit"]')).toHaveAttribute('data-n', '1');
  await expect(sec.locator('[data-shop-catch="goods:apple"]')).toHaveCount(0); // one row, the old one's in it
  for (const k of ['goal-apple', 'gold-fruit']) await sec.locator(`[data-shop-catch="goods:${k}"]`).click(); // a tap: the stack
  await page.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(page)).toBe(3 * 60 + 150);
});

// (a piece found before the day leaves every stock, a buy only its buyer's: shop/stock.test; the demo stamps its seeded
// rows today)
test('a piece found or bought today stays in the day’s stock till tomorrow, the same on every phone', async ({ page }) => {
  // the day's first two pieces (contract/shop.test pins the order): the omurice bought by B, the skeleton found by the
  // guest this morning
  await seed(page, [tally({ 'fish:whale-shark': 1 }, 'B'), ['sell', { species: 'fish:whale-shark', n: 1, v: 650 }, 'B'],
    ['buy', { item: 'f12830', price: 70, d: '2026-11-04' }, 'B'], ['find', { kind: 'item', id: 'skeleton' }, 'G']]);
  await page.goto(`shop${Q}`);
  await openList(page, 'buy');
  await expect(stock(page)).toHaveCount(24);
  await expect(stock(page).nth(0)).toHaveAttribute('data-shop-item', 'f12830');
  await expect(stock(page).nth(1)).toHaveAttribute('data-shop-item', 'f1326');
  await expect(page.locator('[data-shop-sold-out]')).toHaveCount(0);
});

// (from SHARED_FROM the pieces are the island's, the user's 12-16 call: one stock for all three, a piece anyone has
// shown 持っている and never sold twice; shop/stock.test pins the rules)
test('from SHARED_FROM a piece is the island’s: B’s buy this morning stays in A’s stock, 持っている', async ({ page }) => {
  const Q2 = `?demo&date=${SHARED_FROM}T12:00`, morning = Date.parse(`${SHARED_FROM}T09:00:00+09:00`);
  await page.goto(`shop${Q2}`);
  await openList(page, 'buy');
  await expect(stock(page)).toHaveCount(24);
  const x = (await stock(page).nth(0).getAttribute('data-shop-item'))!;
  await expect(stock(page).nth(0)).toHaveAttribute('data-owned', 'false');
  // B bought it this morning: still the day's, 持っている for me too, its かう off
  await page.evaluate(() => localStorage.removeItem('island-demo.events'));
  await seedDemo(page, SHARED_FROM, [tally({ 'fish:whale-shark': 2 }, 'B'), ['sell', { species: 'fish:whale-shark', n: 2, v: 1300 }, 'B', morning], ['buy', { item: x, price: buyPrice(x)!, d: SHARED_FROM }, 'B', morning + 1]]);
  await page.reload();
  await openList(page, 'buy');
  await expect(stock(page)).toHaveCount(24);
  await expect(stock(page).nth(0)).toHaveAttribute('data-shop-item', x);
  await expect(stock(page).nth(0)).toHaveAttribute('data-owned', 'true');
  await expect(page.locator('[data-shop-all-owned]')).toHaveCount(0);
});

test('overspending is refused: a piece past my かいがら is dimmed with how many short, its かう disabled; a forged sell past the pocket counts for nothing', async ({ page }) => {
  // a sell of more koi than were caught (the record would refuse it): ignored, no かいがら
  await seed(page, [tally({ 'fish:sea-bass': 1 }), ['sell', { species: 'fish:koi', n: 5, v: 200 }, 'A'], ['sell', { species: 'fish:sea-bass', n: 1, v: 4 }, 'A']]);
  await page.goto(`shop${Q}`);
  await expect.poll(() => shells(page)).toBe(4);
  await openList(page, 'buy');
  const [dear, price] = await pieceOf(page, (p) => p > 4);
  const tile = page.locator(`[data-shop-item="${dear}"]`);
  await expect(tile.locator('[data-short]')).toHaveText(`あと${(price - 4).toLocaleString('ja-JP')}`);
  // its price shown too, as on the others (not only once tapped, on the disabled button)
  await expect(tile.locator('.price')).toHaveText(price.toLocaleString('ja-JP'));
  // only its art faded: the name stays the tile's full ink (a faded whole tile read ≈3:1, the grid looked disabled)
  await expect(tile.locator('.ic')).toHaveCSS('opacity', '0.55');
  await expect(tile).toHaveCSS('opacity', '1');
  await expect(tile.locator('.nm')).toHaveCSS('color', await tile.evaluate((e) => getComputedStyle(e).color));
  // the panel one height on both tabs (its top never jumps: 売る's few rows, an empty pocket, かう's grid)
  const top = () => page.locator('[data-shop-panel]').evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const buyTop = await top();
  await page.locator('[data-shop-tab="sell"]').click();
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', 'sell');
  await expect.poll(top).toBe(buyTop);
  await page.locator('[data-shop-tab="buy"]').click();
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', 'buy');
  const dearN = await stock(page).evaluateAll((els) => els.filter((e) => Number(e.getAttribute('data-price')) > 4).length);
  await expect(page.locator('[data-shop-stock] .tile.short')).toHaveCount(dearN);
  // the stock first, then the starts
  await expect(page.locator('[data-shop-list] > *').first()).toContainText('今日の品物');
  await expect(page.locator('[data-shop-left]')).toHaveText('毎日入れ替え・残り24点');
  await tile.click();
  await expect(page.locator('[data-shop-pick]')).toHaveText(`あと${(price - 4).toLocaleString('ja-JP')}かいがら足りません`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-buy-short.png`, animations: 'disabled' });
  await expect(page.locator('[data-shop-buy]')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('[data-shop-buy]').click({ force: true });
  expect(await shells(page)).toBe(4);
  await expect(page.locator(`[data-shop-item="${dear}"]`)).toHaveAttribute('data-owned', 'false');
});

// Nothing to sell: うる says why, with no bar (health plan C7: an empty うる was a dead end, its bar's 売る disabled
// under 500 px of nothing).
test('an empty pocket: うる says it’s empty, no 売る bar; かう has the day’s stock', async ({ page }) => {
  await seed(page, []);
  await page.goto(`shop${Q}`);
  await openList(page, 'buy');
  await expect(stock(page).first()).toBeVisible();
  await page.locator('[data-shop-tab="sell"]').click();
  await expect(page.locator('[data-shop-empty]')).toHaveText('ポケットは空です。魚や虫、貝や木材を集めると、ここで売れます');
  await expect(page.locator('[data-shop-sell], [data-shop-offer]')).toHaveCount(0);
  // (no かいがら, no field: a start's row is one, and the bar says how many short)
  await page.locator('[data-shop-tab="buy"]').click();
  await expect(page.locator('[data-shop-free]')).toHaveCount(0);
  // (no free plots: 苗 after the stock, its chip there)
  await expect(page.locator('[data-shop-list]')).toHaveAttribute('data-shop-starts-first', 'false');
  await page.locator('[data-shop-to-starts]').click();
  await expect(page.locator('[data-shop-starts]')).toBeInViewport();
  await page.locator('[data-shop-start="tomato"]').click();
  await expect(page.locator('[data-shop-starts-offer]')).toHaveText('あと14かいがら足りません');
});

// 全部売る / 全部買う (Counter.svelte; sell.ts sellAllOf, stock.ts buyAllOf): a lead row, a confirm, one group, one 取り消す.
const banner = (page: Page) => page.locator('.banner[role="status"]');
const confirmSheet = (page: Page) => page.locator('[data-shop-confirm]');
/** `v` かいがら of mine (sea bass caught and sold), for 全部買う. */
const funds = (v: number, who: 'A' | 'G' = 'A'): DemoSeed[] => [tally({ 'fish:sea-bass': 999 }, who), ['sell', { species: 'fish:sea-bass', n: 999, v }, who]];

test('全部売る: the line says what all of it comes to; its confirm counts, totals and keeps the starts; キャンセル sells nothing; then all of it at once, one 取り消す', async ({ page }) => {
  await seed(page, [tally({ 'fish:whale-shark': 2, 'goods:wood': 30, 'bug:tarantula': 1, 'fish:koi': 1 }),
    ['sell', { species: 'fish:koi', n: 1, v: 100 }, 'A'], ['buy_starts', { crop: 'tomato', n: 2, v: 28 }, 'A']]);
  await page.goto(`shop${Q}`);
  const S = 100 - 28, V = 2 * 6500 + 30 * 3 + 4000;
  await expect.poll(() => shells(page)).toBe(S);
  await openList(page, 'sell');
  const all = page.locator('[data-shop-all="sell"]');
  await expect(page.locator('[data-shop-all-row="sell"] [data-shop-all-line]')).toHaveText(`全部で33個・${V.toLocaleString('ja-JP')}かいがら`);
  await all.click();
  await expect(confirmSheet(page)).toBeVisible();
  await expect(page.locator('[data-shop-confirm-lead]')).toHaveText(`33個を${V.toLocaleString('ja-JP')}かいがらで売ります`);
  await expect(page.locator('[data-shop-confirm-after]')).toHaveAttribute('data-shop-confirm-after', String(S + V));
  await expect(page.locator('[data-shop-confirm-kept="goods:tomato-start"]')).toHaveText('トマトの苗×2は植える分として残します');
  await expect(page.locator('[data-shop-confirm-row]')).toHaveCount(3);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-sell-all.png`, animations: 'disabled' });
  await page.locator('[data-shop-confirm-cancel]').click();
  await expect(confirmSheet(page)).toHaveCount(0);
  expect(await shells(page)).toBe(S);
  await expect(page.locator('[data-shop-pocket] [data-shop-catch]')).toHaveCount(4);
  // again, and sold: all of it but the starts, one banner
  await all.click();
  await page.locator('[data-shop-confirm-go]').click();
  await expect.poll(() => shells(page)).toBe(S + V);
  await expect(banner(page).locator('.txt')).toHaveText(`33個を${V.toLocaleString('ja-JP')}かいがらで売りました`);
  await expect(page.locator('[data-shop-pocket] [data-shop-catch]')).toHaveCount(1);
  await expect(all).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[data-shop-all-row="sell"] [data-shop-all-line]')).toHaveText('売れるものはありません');
  // one 取り消す takes back the lot
  await banner(page).getByRole('button', { name: '取り消す' }).click();
  await expect.poll(() => shells(page)).toBe(S);
  await expect(page.locator('[data-shop-pocket] [data-shop-catch]')).toHaveCount(4);
});

test('全部買う off with nothing to do, the line saying how far; an empty pocket has no 全部売る', async ({ page }) => {
  await seed(page, []);
  await page.goto(`shop${Q}`);
  await openList(page, 'buy');
  const buyAll = page.locator('[data-shop-all="buy"]');
  await expect(buyAll).toHaveAttribute('aria-disabled', 'true');
  const cheapest = Math.min(...await stock(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-price')))));
  await expect(page.locator('[data-shop-all-row="buy"] [data-shop-all-line]')).toHaveText(`あと${cheapest.toLocaleString('ja-JP')}かいがら足りません`);
  await buyAll.click({ force: true });
  await expect(confirmSheet(page)).toHaveCount(0);
  // (an empty pocket: no 全部売る at all, only 「ポケットは空です」)
  await page.locator('[data-shop-tab="sell"]').click();
  await expect(page.locator('[data-shop-empty]')).toBeVisible();
  await expect(page.locator('[data-shop-all="sell"]')).toHaveCount(0);
});

test('全部買う: covered, every piece at once (one 取り消す), then 「すべて持っています」 and off; short, the most pieces my かいがら cover, cheapest first', async ({ page }) => {
  await seed(page, funds(1000));
  await page.goto(`shop${Q}`);
  await expect.poll(() => shells(page)).toBe(1000);
  await openList(page, 'buy');
  await expect(stock(page)).toHaveCount(24);
  const all = await stock(page).evaluateAll((els) => els.map((e): [string, number] => [e.getAttribute('data-shop-item')!, Number(e.getAttribute('data-price'))]));
  // (the plan: cheapest first while they fit)
  const sorted = all.map((x, i) => [...x, i] as const).sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  const want: string[] = [];
  let total = 0;
  for (const [c, p] of sorted) {
    if (total + p > 1000) break;
    want.push(c);
    total += p;
  }
  expect(want.length).toBeLessThan(24);
  await expect(page.locator('[data-shop-all-row="buy"] [data-shop-all-line]')).toHaveText(`24点中${want.length}点・${total.toLocaleString('ja-JP')}かいがら（安い順）`);
  await expect(page.locator('[data-shop-all="buy"]')).toHaveText(`${want.length}点を買う`); // short: the count
  await page.locator('[data-shop-all="buy"]').click();
  await expect(page.locator('[data-shop-confirm-lead]')).toHaveText(`かいがらが足りないので、安い順に${want.length}点（全24点中）を${total.toLocaleString('ja-JP')}かいがらで買います`);
  await expect(page.locator('[data-shop-confirm-row]')).toHaveCount(want.length);
  expect(await page.locator('[data-shop-confirm-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-shop-confirm-row')))).toEqual(want);
  // the title and the go say what it does; the prices their unit
  await expect(page.locator('dialog[open]').last().getByRole('heading')).toHaveText(`${want.length}点を買う`);
  await expect(page.locator('[data-shop-confirm-go]')).toHaveText(`${want.length}点を買う`);
  await expect(page.locator('[data-shop-confirm-row] .cv').first()).toHaveText(/^\d[\d,]* かいがら$/);
  await expect(page.locator('[data-shop-confirm-after]')).toHaveAttribute('data-shop-confirm-after', String(1000 - total));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-buy-all-part.png`, animations: 'disabled' });
  await page.locator('[data-shop-confirm-go]').click();
  await expect.poll(() => shells(page)).toBe(1000 - total);
  await expect(banner(page).locator('.txt')).toHaveText(`${want.length}点を${total.toLocaleString('ja-JP')}かいがらで買いました`);
  for (const c of want) await expect(page.locator(`[data-shop-item="${c}"]`)).toHaveAttribute('data-owned', 'true');
  await expect(stock(page).and(page.locator('[data-owned="true"]'))).toHaveCount(want.length);
  // one 取り消す: none bought
  await banner(page).getByRole('button', { name: '取り消す' }).click();
  await expect.poll(() => shells(page)).toBe(1000);
  await expect(stock(page).and(page.locator('[data-owned="true"]'))).toHaveCount(0);
});

test('全部買う with the かいがら for all of it: 24 pieces, then 「すべて持っています」 and off', async ({ page }) => {
  await seed(page, funds(200_000));
  await page.goto(`shop${Q}`);
  await expect.poll(() => shells(page)).toBe(200_000);
  await openList(page, 'buy');
  await expect(stock(page)).toHaveCount(24);
  const total = (await stock(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-price'))))).reduce((a, b) => a + b, 0);
  await expect(page.locator('[data-shop-all-row="buy"] [data-shop-all-line]')).toHaveText(`全部で24点・${total.toLocaleString('ja-JP')}かいがら`);
  await page.locator('[data-shop-all="buy"]').click();
  await expect(page.locator('[data-shop-confirm-lead]')).toHaveText(`24点を${total.toLocaleString('ja-JP')}かいがらで買います`);
  await page.locator('[data-shop-confirm-go]').click();
  await expect.poll(() => shells(page)).toBe(200_000 - total);
  await expect(stock(page).and(page.locator('[data-owned="true"]'))).toHaveCount(24);
  await expect(page.locator('[data-shop-all="buy"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[data-shop-all-row="buy"] [data-shop-all-line]')).toHaveText('すべて持っています');
});

test('全部売る keeps one of the vegetable today’s おねがい asks for (Chip’s carrot, 2026-11-16)', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('island-demo.events')) return;
    const at = Date.parse('2026-11-16T09:00:00+09:00');
    localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-11-16', events: [
      { id: 'seed-0', type: 'tally', data: { date: '2026-11-16', counts: { 'goods:carrot': 3, 'fish:koi': 1 } }, queuedAt: at, tries: 0, nextAt: 0, ackedAt: at, person: 'A' }] }));
  });
  await page.goto('shop?demo&date=2026-11-16T12:00&visitor=chip');
  await openList(page, 'sell');
  await expect(page.locator('[data-shop-all-row="sell"] [data-shop-all-line]')).toHaveText(/^全部で3個・/);
  await page.locator('[data-shop-all="sell"]').click();
  await expect(page.locator('[data-shop-confirm-kept="goods:carrot"]')).toHaveText('おねがいのニンジンを1個残します');
  await page.locator('[data-shop-confirm-go]').click();
  await expect(page.locator('[data-shop-catch="goods:carrot"]')).toHaveAttribute('data-n', '1');
  await expect(page.locator('[data-shop-catch="fish:koi"]')).toHaveCount(0);
});

test('the guest’s 全部売る and 全部買う: its own pocket and かいがら, a member’s untouched', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
  const g = await ctx.newPage();
  await seed(g, [tally({ 'fish:whale-shark': 3 }, 'A'), tally({ 'bug:tarantula': 1, 'goods:wood': 10 }, 'G')]);
  await g.goto(`shop${Q}&as=G`);
  await openList(g, 'sell');
  await expect(g.locator('[data-shop-all-row="sell"] [data-shop-all-line]')).toHaveText('全部で11個・4,030かいがら');
  await g.locator('[data-shop-all="sell"]').click();
  await g.locator('[data-shop-confirm-go]').click();
  await expect.poll(() => shells(g)).toBe(4030);
  await g.locator('[data-shop-tab="buy"]').click();
  await expect(stock(g)).toHaveCount(24);
  await g.locator('[data-shop-all="buy"]').click();
  const after = Number(await g.locator('[data-shop-confirm-after]').getAttribute('data-shop-confirm-after'));
  await g.locator('[data-shop-confirm-go]').click();
  await expect.poll(() => shells(g)).toBe(after);
  expect(after).toBeGreaterThanOrEqual(0);
  const a = await ctx.newPage();
  await a.goto(`shop${Q}`);
  await openList(a, 'sell');
  await expect(a.locator('[data-shop-catch="fish:whale-shark"]')).toHaveAttribute('data-n', '3');
  expect(await shells(a)).toBe(0);
  await ctx.close();
});

// かう's 苗 (Counter.svelte, stock.ts startsFill): rows as うる's, a row's tap a field of that crop, − / + one; the bar
// what's picked, or how many かいがら short, the price on 買う.
test('苗 in rows: a tap fills the free plots, − / + one; past my かいがら the bar says how many short and 買う is disabled', async ({ page }) => {
  // a 2 × 2 field (4 plots, none planted), a tomato start held, 86 かいがら
  await seed(page, [['decor', { sc: 'o', id: 'field-A', at: 1.79e12, k: 'field', x: 10, z: 17, f: 0, s: 'f-2x2' }, 'A'], tally({ 'fish:sea-bass': 5 }),
    ['sell', { species: 'fish:sea-bass', n: 5, v: 100 }, 'A'], ['buy_starts', { crop: 'tomato', n: 1, v: 14 }, 'A']]);
  await page.goto(`shop${Q}`);
  await expect.poll(() => shells(page)).toBe(86);
  await openList(page, 'buy');
  await expect(page.locator('[data-shop-free]')).toHaveText('空き4区画・タップでその分');
  // (plots to fill: 苗 first, no chip)
  await expect(page.locator('[data-shop-list] .sec h2').first()).toHaveText('苗');
  await expect(page.locator('[data-shop-to-starts]')).toHaveCount(0);
  const row = (c: string) => page.locator(`[data-shop-start="${c}"]`);
  const offer = page.locator('[data-shop-starts-offer]'), buyBtn = page.locator('[data-shop-buy]');
  // a tap: a field of tomatoes, 3 (4 plots, one held); wheat's a field of wheat, 4 (the tomatoes aren't wheat's)
  await row('tomato').click();
  await expect(row('tomato')).toHaveAttribute('data-picked', '3');
  await expect(offer).toHaveText('トマトの苗 ×3');
  await expect(buyBtn).toHaveText('42かいがらで買う');
  await row('wheat').click();
  await expect(row('wheat')).toHaveAttribute('data-picked', '4');
  await expect(buyBtn).toHaveText('98かいがらで買う');
  // − / + one; a tap on a full row none
  await page.locator('[data-shop-more="tomato"]').click();
  await expect(row('tomato')).toHaveAttribute('data-picked', '4');
  await page.locator('[data-shop-less="tomato"]').click();
  await expect(row('tomato')).toHaveAttribute('data-picked', '3');
  await row('tomato').click();
  await expect(row('tomato')).toHaveAttribute('data-picked', '0');
  await expect(page.locator('[data-shop-less="tomato"]')).toHaveAttribute('aria-disabled', 'true');
  // 7 wheat: 98 > 86
  for (let i = 0; i < 3; i++) await page.locator('[data-shop-more="wheat"]').click();
  await expect(offer).toHaveText('あと12かいがら足りません');
  await expect(buyBtn).toHaveAttribute('aria-disabled', 'true');
  await expect(buyBtn).toHaveText('98かいがらで買う');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-starts-rows.png`, animations: 'disabled' });
  await page.locator('[data-shop-less="wheat"]').click();
  await buyBtn.click();
  await expect.poll(() => shells(page)).toBe(86 - 84);
  await expect(page.locator('.banner[role="status"] .txt')).toHaveText('コムギの苗×6を買いました');
  // (7 held for 4 plots, but 苗 stays where it was till the tab opens again: nothing moves under the finger)
  await expect(page.locator('[data-shop-list]')).toHaveAttribute('data-shop-starts-first', 'true');
  await page.locator('[data-shop-tab="sell"]').click();
  await page.locator('[data-shop-tab="buy"]').click();
  await expect(page.locator('[data-shop-list]')).toHaveAttribute('data-shop-starts-first', 'false');
});

// (stock.ts startsFill, holdDelay: the rules; here the wiring, on the page's clock)
test('苗: another crop’s held starts never fill a row’s tap; + held down repeats, quicker, to 99 at most; leaving it stops', async ({ page }) => {
  // a 2 × 2 field, four carrot starts dug up and held
  await seed(page, [['decor', { sc: 'o', id: 'field-A', at: 1.79e12, k: 'field', x: 10, z: 17, f: 0, s: 'f-2x2' }, 'A'], tally({ 'fish:sea-bass': 5 }),
    ['sell', { species: 'fish:sea-bass', n: 5, v: 100 }, 'A'], ['buy_starts', { crop: 'carrot', n: 4, v: 56 }, 'A']]);
  await page.clock.install({ time: new Date(`${PINNED_DATE}:00+09:00`) });
  await page.goto(`shop${Q}`);
  await openList(page, 'buy');
  const row = (c: string) => page.locator(`[data-shop-start="${c}"]`), more = page.locator('[data-shop-more="tomato"]');
  // r2's repro: wheat's tap was 1 (the carrots filled the plots); a field of wheat is 4
  await row('wheat').click();
  await expect(row('wheat')).toHaveAttribute('data-picked', '4');
  await row('wheat').click();
  // + held down: nothing till 400 ms, one then, one each 80 ms after; the lift's click adds none
  await page.clock.pauseAt(new Date('2026-11-04T12:10:00+09:00'));
  const picked = async () => Number(await row('tomato').getAttribute('data-picked'));
  await more.hover();
  await page.mouse.down();
  await page.clock.runFor(399);
  expect(await picked()).toBe(0);
  await page.clock.runFor(1);
  await expect.poll(picked).toBe(1);
  await page.clock.runFor(80);
  await expect.poll(picked).toBe(2);
  await page.clock.runFor(72 + 65);
  await expect.poll(picked).toBe(4);
  await page.mouse.up();
  await page.clock.runFor(1000);
  expect(await picked()).toBe(4);
  // a tap is one
  await more.click();
  await expect.poll(picked).toBe(5);
  // the finger off it stops the repeat
  await page.mouse.down();
  await page.clock.runFor(400 + 80);
  await expect.poll(picked).toBe(7);
  await page.mouse.move(10, 10);
  await page.clock.runFor(1000);
  expect(await picked()).toBe(7);
  await page.mouse.up();
  // held long: 99, no further
  await more.hover();
  await page.mouse.down();
  await page.clock.runFor(10_000);
  await page.mouse.up();
  await expect.poll(picked).toBe(99);
  await expect(more).toHaveAttribute('aria-disabled', 'true');
});

test('the guest’s pocket and かいがら are its own', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
  const g = await ctx.newPage();
  await seed(g, [tally({ 'fish:whale-shark': 9 }, 'A'), ['sell', { species: 'fish:whale-shark', n: 9, v: 1170 }, 'A'], tally({ 'bug:tarantula': 1 }, 'G')]);
  await g.goto(`shop${Q}&as=G`);
  await expect(g.locator('[data-shop]')).toBeVisible();
  expect(await shells(g)).toBe(0); // A's 1,170 aren't the guest's
  await openList(g, 'sell');
  await expect(g.locator('[data-shop-pocket] [data-shop-catch]')).toHaveCount(1);
  await g.locator('[data-shop-catch="bug:tarantula"]').click();
  await g.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(g)).toBe(4000);
  await g.locator('[data-shop-tab="buy"]').click();
  const [code, price] = await pieceOf(g, (p) => p <= 4000);
  await g.locator(`[data-shop-item="${code}"]`).click();
  await g.locator('[data-shop-buy]').click();
  await expect.poll(() => shells(g)).toBe(4000 - price);
  // a member's phone on the same record: A's own
  const a = await ctx.newPage();
  await a.goto(`shop${Q}`);
  await expect.poll(() => shells(a)).toBe(1170);
  await openList(a, 'sell');
  await expect(a.locator('[data-shop-pocket] [data-shop-catch]')).toHaveCount(0);
  await ctx.close();
});


test('the 3D shop: the twins at the counter, the day’s stock in the room; a tap on a piece is its card, 買う buys it in place', async ({ page }) => {
  await seed(page, [tally({ 'fish:whale-shark': 99 }), ['sell', { species: 'fish:whale-shark', n: 99, v: 99 * 650 }, 'A']]);
  await page.goto(`shop${Q}`);
  await roomIn(page);
  const S = 99 * 650;
  await expect.poll(() => shells(page)).toBe(S);
  // every piece of the day's stock in the room or (no place left) in the list: most shown
  const shownList = await hooks(page, (s) => s.shown());
  const rest = await hooks(page, (s) => s.rest());
  expect(shownList.length + rest.length).toBe(24);
  expect(shownList.length).toBeGreaterThanOrEqual(18);
  expect(await hooks(page, (s) => s.twin('timmy'))).not.toBeNull();
  // a piece on the stage, on screen and clear of the controls (and of my villager and the sign before it): tapped, its
  // card (my villager turns to it, no walk)
  const vh = page.viewportSize()!.height;
  let target: { code: string; at: [number, number] } | null = null;
  for (const p of shownList) {
    const px = await page.evaluate((c) => {
      const s = (window as unknown as { __shop: ShopHooks }).__shop, at = s.piece(c);
      return at && document.elementFromPoint(at[0], at[1])?.tagName === 'CANVAS' && s.hit(at[0], at[1])?.id === `s-${c}` ? at : null;
    }, p.item);
    if (px && px[0] > 30 && px[0] < 363 && px[1] > 140 && px[1] < vh - 200) {
      target = { code: p.item, at: px };
      break;
    }
  }
  expect(target).not.toBeNull();
  const before = await hooks(page, (s) => s.mine());
  await page.mouse.click(target!.at[0], target!.at[1]);
  await expect(page.locator('[data-shop-card]')).toHaveAttribute('data-shop-card', target!.code);
  await expect(page.locator('[data-shop-say]')).toHaveAttribute('data-shop-say', 'price');
  expect(await hooks(page, (s) => s.walking())).toBe(false);
  expect(await hooks(page, (s) => s.mine())).toEqual(before);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop3d-card.png`, animations: 'disabled' });
  await expect(page.locator('[data-shop-card-buy]')).toHaveText('かう'); // the room's: world kana
  await page.locator('[data-shop-card-buy]').click();
  await expect(page.locator('[data-shop-say]')).toHaveAttribute('data-shop-say', 'thanks');
  // a world act's banner: kana, with とりけす (the counter's list stays kanji: 買いました, 取り消す)
  await expect(page.locator('.banner[role="status"] .txt')).toHaveText(/^.+を かった！$/);
  await expect(page.locator('.banner[role="status"]').getByRole('button', { name: 'とりけす' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop3d-bought.png`, animations: 'disabled' });
  await expect(page.locator('[data-shop-card] .owned-tag')).toHaveText('もっている'); // world kana, as the card's かう
  await expect(page.locator('[data-shop-card-buy]')).toHaveAttribute('aria-disabled', 'true');
  // in the list too, mine now, and the かいがら gone
  await openList(page, 'buy');
  const item = page.locator(`[data-shop-item="${target!.code}"]`);
  await expect(item).toHaveAttribute('data-owned', 'true');
  expect(await shells(page)).toBe(S - Number(await item.getAttribute('data-price')));
});

test('a tap on the twins opens the list on its last tab (an empty pocket’s かう), wherever I stand; no choice box', async ({ page }) => {
  await seed(page, [tally({ 'fish:whale-shark': 1 })]);
  await page.goto(`shop${Q}`);
  await roomIn(page);
  // walked in, short of the counter: the camera following my villager has the twins in view on a phone held upright
  const twin = await hooks(page, (s) => s.twin('timmy'));
  expect(twin).not.toBeNull();
  expect(twin![0]).toBeGreaterThan(0);
  expect(twin![0]).toBeLessThan(page.viewportSize()!.width - 20);
  await page.mouse.click(twin![0], twin![1] + 12);
  // the list at once, on うる (something to sell), titled, my かいがら on its bar
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', 'sell');
  await expect(page.locator('[data-shop-panel] h2').first()).toHaveText('タヌキ商店');
  await expect(page.locator('[data-shop-wallet-chip]')).toHaveText('0 かいがら');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop3d-twins.png`, animations: 'disabled' });
  await page.locator('[data-shop-catch="fish:whale-shark"]').click();
  await page.locator('[data-shop-sell]').click();
  await expect.poll(() => shells(page)).toBe(6500);
  await expect(page.locator('[data-shop-wallet-chip]')).toHaveText('6,500 かいがら');
  // the last tab kept: かう, closed, the twins again: かう (and the pocket empty now: かう anyway)
  await page.locator('[data-shop-tab="buy"]').click();
  await page.locator('[data-shop-panel] [data-nav-close]').click();
  await expect(page.locator('[data-shop-panel]')).toHaveCount(0);
  await roomIn(page);
  const again = (await hooks(page, (s) => s.twin('timmy')))!;
  await page.mouse.click(again[0], again[1] + 12);
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', 'buy');
  await expect(stock(page)).toHaveCount(24);
});

// The twins' hello (docs/design.md "The shop"): not at the door, once I reach the counter; a small balloon that goes by
// itself after a few seconds, a tap on it the list, never in the way of a tap on the room.
test('the twins say いらっしゃいませ once I reach the counter, not at the door; a tap on it opens the list; gone by itself', async ({ page }) => {
  await seed(page, []);
  const balloon = page.locator('.say.float');
  const toCounter = async () => {
    await roomIn(page);
    await expect(balloon).not.toHaveClass(/\bon\b/);
    const counter = await page.evaluate(() => (window as unknown as { __shop: { counter(): [number, number] } }).__shop.counter());
    await page.evaluate(([x, z]) => (window as unknown as { __shop: { walkTo(x: number, z: number): void } }).__shop.walkTo(x, z), counter);
    await expect(balloon).toHaveClass(/\bon\b/);
    await expect(balloon.locator('[data-shop-say]')).toHaveAttribute('data-shop-say', 'hello');
  };
  await page.goto(`shop${Q}`);
  await toCounter();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-hello.png`, animations: 'disabled' });
  // a small balloon, not over the screen
  const box = (await balloon.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(240);
  expect(box.height).toBeLessThan(120);
  // tapped: the list (as a tap on them; an empty pocket: かう), the balloon gone with it
  await balloon.locator('p').click();
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', 'buy');
  await expect(balloon).toHaveCount(0);
  // in again, left alone: gone by itself after a few seconds; the counter again says nothing more this visit
  await page.reload();
  await toCounter();
  await expect(balloon).not.toHaveClass(/\bon\b/, { timeout: 8000 });
  await roomIn(page);
  await expect(balloon).not.toHaveClass(/\bon\b/);
});

// The way in (docs/design.md "The shop"): the sign by the door says a tap buys and sells; a tap on it, on the counter's
// top or on the twins' bodies opens the list; the floor in front of the counter still walks.
test('the sign by the door opens the list; at the counter a tap on its top does, the floor before it walks', async ({ page }) => {
  await seed(page, []);
  await page.goto(`shop${Q}`);
  await roomIn(page);
  const sign = page.locator('[data-shop-sign]');
  await expect(sign).toHaveText('タップで かう・うる');
  const box = (await sign.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(36);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shop-sign.png`, animations: 'disabled' });
  await sign.click();
  await expect(page.locator('[data-shop-panel]')).toHaveAttribute('data-shop-panel', 'buy');
  await page.locator('[data-shop-panel] [data-nav-close]').click();
  // at the counter: its top (between the twins and me) talks, my villager stays
  const counter = await page.evaluate(() => (window as unknown as { __shop: { counter(): [number, number] } }).__shop.counter());
  await page.evaluate(([x, z]) => (window as unknown as { __shop: { walkTo(x: number, z: number): void } }).__shop.walkTo(x, z), counter);
  await roomIn(page);
  const top = (await page.evaluate(() => (window as unknown as { __shop: { px(x: number, z: number, y?: number): [number, number] } }).__shop.px(50, 30, 10)))!;
  await page.mouse.click(top[0], top[1]);
  await expect(page.locator('[data-shop-panel]')).toBeVisible();
  await page.locator('[data-shop-panel] [data-nav-close]').click();
  // the floor in front of the counter: a walk there
  const floor = (await page.evaluate(() => (window as unknown as { __shop: { px(x: number, z: number): [number, number] } }).__shop.px(40, 40)))!;
  await page.mouse.click(floor[0], floor[1]);
  // (where the walk ends, 13 from the counter, not `walking` seen on the way: it's over in a moment on the clock, and on
  // a loaded runner the click and the first poll can come after it)
  await expect.poll(async () => { const m = await hooks(page, (s) => s.mine()); return m ? Math.hypot(m[0] - 40, m[1] - 40) : null; }).toBeLessThan(3);
  await expect(page.locator('[data-shop-panel]')).toHaveCount(0);
});

test('a floor tap walks my villager round what stands, never onto the stage or behind the counter', async ({ page }) => {
  await seed(page, []);
  await page.goto(`shop${Q}`);
  await roomIn(page);
  expect(await hooks(page, (s) => [s.standable(-20, 30), s.standable(-30, -30), s.standable(60, 25), s.standable(0, 10)])).toEqual([true, false, false, false]);
  await page.evaluate(() => (window as unknown as { __shop: { walkTo(x: number, z: number): void } }).__shop.walkTo(-40, -30));
  await roomIn(page);
  const at = (await hooks(page, (s) => s.mine()))!;
  // as near as the floor goes: off the stage, on the floor in front of it
  expect(at[1]).toBeGreaterThan(3);
  expect(await page.evaluate(([x, z]) => (window as unknown as { __shop: ShopHooks }).__shop.standable(x, z), at)).toBe(true);
});

// The others in the shop (docs/design.md "The shop"): each phone draws whoever else is in here, walking where they walk
// (the rooms' presence, `tent` with `sc: 's'` and the very walk); out of the door, they're gone.
test('two phones in the shop see each other: B’s walk is drawn on A’s phone, and B gone once out of the door', async ({ page, context }) => {
  type Who = { at: [number, number]; walking: boolean } | null;
  const who = (p: Page, w: 'A' | 'B') => p.evaluate((w) => (window as unknown as { __shop: { who(w: string): Who } }).__shop.who(w), w);
  await seed(page, []);
  const other = await context.newPage();
  await page.goto(`shop${Q}`);
  await roomIn(page);
  await other.goto(`shop${Q}&as=B`);
  await roomIn(other);
  // each sees the other in here
  await expect.poll(async () => !!(await who(page, 'B')) && !!(await who(other, 'A')), { timeout: 15_000 }).toBe(true);
  // B walks to the floor before the stage: A's phone draws it walking there, then standing where it stopped
  await other.evaluate(() => (window as unknown as { __shop: { walkTo(x: number, z: number): void } }).__shop.walkTo(-40, 12));
  await expect.poll(async () => (await who(page, 'B'))?.walking, { timeout: 5_000 }).toBe(true);
  await roomIn(other);
  const end = (await hooks(other, (s) => s.mine()))!;
  await expect.poll(async () => {
    const b = await who(page, 'B');
    return !!b && !b.walking && Math.hypot(b.at[0] - end[0], b.at[1] - end[1]) < 3;
  }, { timeout: 10_000 }).toBe(true);
  if (SHOTS) {
    await page.bringToFront();
    await page.screenshot({ path: `${SHOTS}/shop-two-players.png`, animations: 'disabled' });
  }
  // out of B's door: gone from A's shop
  await other.bringToFront();
  await other.locator('.top button').first().click();
  await expect(other.locator('[data-shop]')).toHaveCount(0);
  await expect.poll(() => who(page, 'B'), { timeout: 10_000 }).toBeNull();
  await other.close();
});

test('a link straight into the shop draws the players from their KTX2s: their everyday pack, never the WebP pack', async ({ page }) => {
  const packs: string[] = [];
  page.on('request', (r) => r.url().includes('/room/player/') && packs.push(new URL(r.url()).pathname));
  await page.goto(`shop${Q}`);
  await roomIn(page);
  expect(packs.some((p) => /\/everyday\.\w+\.pak$/.test(p))).toBe(true);
  expect(packs.filter((p) => /\/webp\.\w+\.pak$/.test(p))).toEqual([]);
});

test('a short phone (375×667): framed where the walk in ends from the first frame, the twins (the counter’s tap) whole on screen, the camera still', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`shop${Q}`);
  await page.waitForFunction(() => ((window as unknown as { __shop?: ShopHooks }).__shop?.stats()?.frames ?? 0) > 0, undefined, { timeout: 30_000 });
  const first = await hooks(page, (s) => [s.twin('timmy'), s.twin('tommy')]);
  await roomIn(page);
  const now = await hooks(page, (s) => [s.twin('timmy'), s.twin('tommy')]);
  for (const at of now) {
    expect(at![0]).toBeLessThan(375 - 20);
    expect(at![0]).toBeGreaterThan(20);
  }
  expect(first[1]![0]).toBeCloseTo(now[1]![0], 0);
});
