// Sitting and lying out on the island (docs/design.md "Decor: sitting"), as in the tent: a tap on a bench walks my
// villager up to it, a step in front, and there it sits on the piece's own seat (the 3D villager's 'sit'); the partner's
// tab sees it seated too (the walk is all the relay carries: standing still on the seat's spot is on it); a bench takes
// two, one villager a seat; a tap on the ground gets up and walks there, on both tabs; two taking one seat at the same
// moment, the earlier sit keeps it (sitting.ts yieldsSeat). The hammock is lain in. A tap on
// another of the island's things (the pump) still answers where it stands: nobody walks.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { geo, islandUp, openNear, pauseNow, piece, quiet, tapOn, type W3 } from './island.ts';

test.use({ viewport: { width: 390, height: 844 } });
const DATE = PINNED_DATE;

type W = { go(z: number): void; at(x: number, z: number): [number, number]; mine(): [number, number]; seated(id: string): string | null; idle(): boolean };
const world = <R,>(page: Page, fn: (w: W) => R) => page.evaluate(`(${fn.toString()})(window.__world)`) as Promise<R>;
const seated = (page: Page, id: 'mine' | 'partner') => page.evaluate((id) => (window as unknown as { __world: W }).__world.seated(id), id);
/** The 3D villager's state (villager3d: 'sit', 'lie', 'walk', 'idle'), null before its model is in. */
const v3 = (page: Page, slot: string) => page.evaluate((s) => (window as unknown as { __villagers3?: { state(s: string): string | null } }).__villagers3?.state(s) ?? null, slot);

async function open(page: Page, q = '') {
  await page.goto(`?demo&date=${DATE}${q}`);
  await islandUp(page);
  await page.waitForFunction(() => (window as unknown as { __world?: unknown }).__world);
  await quiet(page);
  await expect.poll(() => v3(page, 'mine'), { timeout: 30_000 }).not.toBeNull();
}
/** The camera in front of a decor spot (world.ts DECOR_SLOTS as the page has it), at rest. */
/** A tap on a seat's tap area where nothing stands in front of it (a villager sitting on it covers much of it): the
 *  first such point in a fine grid over its box. */
async function tapSeat(page: Page, id: string) {
  const find = () => page.evaluate((id) => {
    const w = (window as unknown as { __world3d: W3 }).__world3d, r = w.box('sit', id);
    if (!r) return null;
    for (let fy = 0.1; fy < 1; fy += 0.1)
      for (let fx = 0.05; fx < 1; fx += 0.075) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy, p = w.pick(x, y);
        if (p && [p, ...p.also].some((t) => t.kind === 'sit' && t.id === id)) return [x, y];
      }
    return null;
  }, id);
  let pt: number[] | null = null;
  await expect.poll(async () => (pt = await find()), { message: `a point of ${id} clear of the villagers` }).not.toBeNull();
  await page.mouse.click(pt![0], pt![1]);
}
async function toSpot(page: Page, id: string) {
  const d = (await geo(page)).DECOR_SLOTS.find((s) => s.id === id)!;
  await page.evaluate((z) => (window as unknown as { __world: W }).__world.go(z), d.z - 110);
  await expect.poll(() => world(page, (w) => w.idle()), { timeout: 5000 }).toBe(true);
  return d;
}

test('a bench: walked up to and sat on, the partner\'s tab sees it; two to a bench; a ground tap gets up, on both', async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.clock.install();
  const a = await ctx.newPage(), b = await ctx.newPage();
  await open(a);
  await open(b, '&as=B');
  for (const p of [a, b]) await toSpot(p, 'bench-mae');
  // A taps the bench: off it walks (no sitting on the way), then on a seat of it, sitting in 3D
  // (the clock held from the tap till the walk is seen, stepped a frame at a time: the walk is under 1 s on the clock,
  // and on the 12-16 hunt's loaded VM one poll's evaluate took 3.2 s. tapSeat, not tapOn: tapOn's frame lock waits for
  // a frame, and the held clock runs none; held, no frame comes between tapSeat's read and its click either)
  await pauseNow(a, ctx.clock);
  await tapSeat(a, 'bench-mae');
  await expect.poll(async () => { const s = await v3(a, 'mine'); if (s !== 'walk') await ctx.clock.runFor(16); return s; }, { timeout: 3000 }).toBe('walk');
  await ctx.clock.resume();
  await expect.poll(() => seated(a, 'mine'), { timeout: 8000 }).toMatch(/^seatMae[LR]$/);
  const mine = (await seated(a, 'mine'))!;
  await expect.poll(() => v3(a, 'mine'), { timeout: 5000 }).toBe('sit');
  // the partner's tab: A's villager on the same seat, sitting
  await expect.poll(() => seated(b, 'partner'), { timeout: 8000 }).toBe(mine);
  await expect.poll(() => v3(b, 'partner'), { timeout: 5000 }).toBe('sit');
  // B taps the same bench: the other seat (one villager a seat, a bench two); both tabs have it
  await tapSeat(b, 'bench-mae');
  const other = mine === 'seatMaeL' ? 'seatMaeR' : 'seatMaeL';
  await expect.poll(() => seated(b, 'mine'), { timeout: 8000 }).toBe(other);
  await expect.poll(() => seated(a, 'partner'), { timeout: 8000 }).toBe(other);
  expect(await seated(a, 'mine')).toBe(mine);
  // a tap on the ground: A gets up and walks there; off the seat on B's tab too
  // (on the lawn behind it: the beach in front has the day's finds, a tap there picks one up)
  const [tx, tz] = await openNear(a, 150, (await geo(a)).DECOR_SLOTS.find((s) => s.id === 'bench-mae')!.z + 90, 45, true);
  const [x, y] = await a.evaluate(([tx, tz]) => (window as unknown as { __world: W }).__world.at(tx, tz), [tx, tz]);
  await a.mouse.click(x, y);
  await expect.poll(() => seated(a, 'mine'), { timeout: 3000 }).toBeNull();
  await expect.poll(async () => { const [mx, mz] = await world(a, (w) => w.mine()); return Math.hypot(mx - tx, mz - tz); }, { timeout: 8000 }).toBeLessThan(10);
  await expect.poll(() => v3(a, 'mine'), { timeout: 5000 }).toBe('idle');
  await expect.poll(() => seated(b, 'partner'), { timeout: 8000 }).toBeNull();
  await ctx.close();
});

test('two taking one seat at the same moment (each before it heard the other): the earlier sit keeps it, on both tabs', async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // each tab's walks held back (the demo's relay is a BroadcastChannel) till both have sat: the two phones' race
  await ctx.addInitScript(() => {
    const w = window as unknown as { __holdWalks?: boolean; __releaseWalks?: () => void };
    const post = BroadcastChannel.prototype.postMessage, held: [BroadcastChannel, unknown][] = [];
    BroadcastChannel.prototype.postMessage = function (this: BroadcastChannel, m: unknown) {
      const x = m as { k?: string; m?: { kind?: string } } | null;
      if (w.__holdWalks && x?.k === 'm' && x.m?.kind === 'walk') return void held.push([this, m]);
      return post.call(this, m);
    };
    w.__releaseWalks = () => {
      w.__holdWalks = false;
      for (const [bc, m] of held.splice(0)) post.call(bc, m);
    };
  });
  const a = await ctx.newPage(), b = await ctx.newPage();
  await open(a);
  await open(b, '&as=B');
  for (const p of [a, b]) await toSpot(p, 'hammock');
  for (const p of [a, b]) await p.evaluate(() => ((window as unknown as { __holdWalks: boolean }).__holdWalks = true));
  await Promise.all([tapOn(a, 'sit', 'hammock'), tapOn(b, 'sit', 'hammock')]);
  // each in the hammock on its own tab, the other not heard yet
  for (const p of [a, b]) await expect.poll(() => seated(p, 'mine'), { timeout: 10_000 }).toBe('seat-hammock');
  for (const p of [a, b]) await p.evaluate(() => (window as unknown as { __releaseWalks(): void }).__releaseWalks());
  // heard: exactly one gets up (one villager a seat), and both tabs agree which
  const who = async () => [await seated(a, 'mine'), await seated(a, 'partner'), await seated(b, 'mine'), await seated(b, 'partner')];
  await expect.poll(async () => {
    const [am, ap, bm, bp] = await who();
    return am === bp && ap === bm && [am, bm].filter((x) => x === 'seat-hammock').length === 1;
  }, { timeout: 10_000, message: 'one of the two in the hammock, the same on both tabs' }).toBe(true);
  // and it stays so (nobody hops back on, the winner isn't stood up)
  const settled = await who();
  await a.waitForTimeout(1500);
  expect(await who()).toEqual(settled);
  await ctx.close();
});

test('the hammock is lain in', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  await toSpot(page, 'hammock');
  await tapOn(page, 'sit', 'hammock');
  await expect.poll(() => seated(page, 'mine'), { timeout: 10_000 }).toBe('seat-hammock');
  await expect.poll(() => v3(page, 'mine'), { timeout: 5000 }).toBe('lie');
});

test('another of the island\'s things (the pump) still answers where it stands: nobody walks', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  await toSpot(page, 'pump');
  const before = await world(page, (w) => w.mine());
  expect((await piece(page, 'pump'))?.sit).toBeNull();
  await tapOn(page, 'fixture', 'pump');
  await page.waitForTimeout(800); // (proving it stays)
  const after = await world(page, (w) => w.mine());
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(2);
  expect(await seated(page, 'mine')).toBeNull();
});
