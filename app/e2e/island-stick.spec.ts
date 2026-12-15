// The island's stick (docs/design.md "The stick"): the say picker's 「スティックで あるく」, off by default, kept on this
// phone; on, a push at the lower left walks my villager up the screen (into the island) with the camera following while
// it's held; other drags pan, taps walk as ever; the sea and a building stop it, a door pushed into goes in.
import { expect, test, type Page } from './fixtures.ts';
import { campDoor, geo, islandUp, openNear } from './island.ts';
import { fromMenu } from './hud.ts';

test.use({ viewport: { width: 390, height: 844 } });

type W = Window & {
  __world: { mine(): [number, number]; put(x: number, z: number): void; ground(x: number, z: number): { surface: string }; state(): { villagers: Record<string, { walking: boolean }> } };
  __world3d: { view(): { camZ: number }; go(z: number, k?: number): void };
};
const mineAt = (page: Page) => page.evaluate(() => (window as unknown as W).__world.mine());
const camZ = (page: Page) => page.evaluate(() => (window as unknown as W).__world3d.view().camZ);
/** My villager put at (x, z) and the camera over it, the stick's chunk in. */
async function standAt(page: Page, x: number, z: number) {
  await page.evaluate(([x, z]) => {
    const w = window as unknown as W;
    w.__world.put(x, z);
    w.__world3d.go(z - 150);
  }, [x, z] as const);
  await expect(page.locator('[data-stick]')).toHaveCount(1);
}
/** The stick's spot (client px): the lower left, over open ground. */
const zone = async (page: Page) => {
  const b = (await page.locator('.stage').boundingBox())!;
  return [b.x + 80, b.y + Math.min(b.height, 844) - 200] as const;
};
/** A finger's pointer events at client points (a touch, by its id), on what's under it. */
const finger = (page: Page, kind: 'pointerdown' | 'pointermove' | 'pointerup', id: number, x: number, y: number) =>
  page.evaluate(([kind, id, x, y]) => {
    const at = kind === 'pointerdown' ? (document.elementFromPoint(x as number, y as number) ?? document.body) : window;
    at.dispatchEvent(new PointerEvent(kind as string, { pointerId: id as number, pointerType: 'touch', isPrimary: true, clientX: x as number, clientY: y as number, button: 0, bubbles: true, cancelable: true }));
  }, [kind, id, x, y] as const);
/** The stick pushed `dy` px (up: negative) from `at`, held while `then` runs, then let go. */
async function push(page: Page, at: readonly [number, number], dy: number, then: () => Promise<void>) {
  await page.mouse.move(at[0], at[1]);
  await page.mouse.down();
  await page.mouse.move(at[0], at[1] + dy, { steps: 4 });
  await then();
  await page.mouse.up();
}

test('off by default: no stick, nothing of it loaded; the settings card turns it on (kept on this phone) and off', async ({ page }) => {
  // (the stick's chunk known by its own code: the files are named by their hashes)
  const sticks: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('.js') && (await r.text().catch(() => '')).includes('stick-floor')) sticks.push(r.url());
  });
  await page.goto('?demo');
  await islandUp(page);
  await expect(page.locator('[data-stick]')).toHaveCount(0);
  expect(sticks).toEqual([]);
  await page.locator('[data-say-open]').click();
  const row = page.locator('[data-say-stick]');
  await expect(row).toHaveAttribute('aria-checked', 'false');
  await row.click();
  await expect(page.locator('[data-say-stack]')).toHaveCount(0);
  await expect(page.locator('[data-stick]')).toHaveCount(1);
  // (its own chunk, asked for only now)
  await expect.poll(() => sticks.length).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('island.stick'))).toBe('1');
  await page.reload();
  await islandUp(page);
  await expect(page.locator('[data-stick]')).toHaveCount(1);
  await page.locator('[data-say-open]').click();
  await expect(row).toHaveAttribute('aria-checked', 'true');
  await row.click();
  await expect(page.locator('[data-stick]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('island.stick'))).toBe('0');
});

test('pushed up, my villager walks into the island and the camera keeps with it; let go, both stop; a drag elsewhere pans, a tap still walks', async ({ page }) => {
  await page.goto('?demo&stick=1');
  await islandUp(page);
  const g = await geo(page);
  const [x, z] = await openNear(page, g.CENTRE_STAGE[0], g.CENTRE_STAGE[1] - 200, 60);
  await standAt(page, x, z);
  const at = await zone(page), m0 = await mineAt(page), c0 = await camZ(page);
  await push(page, at, -60, async () => {
    await expect.poll(async () => (await mineAt(page))[1] - m0[1]).toBeGreaterThan(40);
    await expect(page.locator('[data-stick]')).toHaveAttribute('data-state', /walk|run/);
  });
  const m1 = await mineAt(page), c1 = await camZ(page);
  // (straight up the screen: into the island, hardly sideways; the camera as far behind as it was)
  expect(Math.abs(m1[0] - m0[0])).toBeLessThan(Math.abs(m1[1] - m0[1]) / 4);
  expect(Math.abs(c1 - c0 - (m1[1] - m0[1])), `camera ${c0.toFixed(0)} → ${c1.toFixed(0)}, mine ${m0[1].toFixed(0)} → ${m1[1].toFixed(0)}`).toBeLessThan(25);
  await expect(page.locator('[data-stick]')).toHaveAttribute('data-state', 'idle');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world.state().villagers.A.walking)).toBe(false);
  const m2 = await mineAt(page);
  // a tap on open ground on screen: walked there, as ever
  const spot = await openNear(page, m2[0] + 40, m2[1] + 80, 45, true);
  const [sx, sy] = await page.evaluate(([x, z]) => (window as unknown as { __world: { at(x: number, z: number): [number, number] } }).__world.at(x, z), spot);
  await page.mouse.click(sx, sy);
  await expect.poll(async () => Math.hypot(...(await mineAt(page)).map((v, i) => v - spot[i]) as [number, number])).toBeLessThan(30);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world.state().villagers.A.walking)).toBe(false);
  // a drag on the right: the camera pans, my villager stays
  const m3 = await mineAt(page), c3 = await camZ(page), b = (await page.locator('.stage').boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.5 + 120, { steps: 6 });
  await page.mouse.up();
  expect(await camZ(page)).not.toBeCloseTo(c3, 0);
  expect(Math.hypot(...(await mineAt(page)).map((v, i) => v - m3[i]) as [number, number])).toBeLessThan(2);
  // zoomed in (room sideways), pushed right: the camera keeps with my villager sideways too
  const m4 = await mineAt(page);
  await page.evaluate(([x, z]) => (window as unknown as { __world3d: { go(z: number, k?: number, x?: number): void } }).__world3d.go(z - 120, 1.6, x), m4);
  const camX = () => page.evaluate(() => (window as unknown as { __world3d: { view(): { camX: number } } }).__world3d.view().camX);
  const x0 = (await camX()) - m4[0];
  await push(page, at, 0, async () => {
    await page.mouse.move(at[0] + 60, at[1], { steps: 4 });
    await expect.poll(async () => (await mineAt(page))[0] - m4[0]).toBeGreaterThan(30);
  });
  const m5 = await mineAt(page);
  expect(Math.abs((await camX()) - m5[0] - x0), 'the camera\'s x offset from my villager kept').toBeLessThan(15);
});

test('the sea stops it at the shore; pushed square into the tent’s door it goes in; a sheet lets it go, the thumb dead till lifted', async ({ page }) => {
  await page.goto('?demo&stick=1');
  await islandUp(page);
  const g = await geo(page);
  // (down the screen: toward the beach and the sea, my villager on the open ground at the island's front)
  const [x, z] = await openNear(page, g.CENTRE_STAGE[0], g.SHORE_Z + 120, 30);
  await standAt(page, x, z);
  const at = await zone(page);
  await push(page, at, 60, async () => {
    let was = await mineAt(page);
    await expect.poll(async () => {
      const m = await mineAt(page), still = Math.hypot(m[0] - was[0], m[1] - was[1]) < 0.5;
      was = m;
      return still;
    }, { intervals: [500] }).toBe(true);
    expect((await page.evaluate(([x, z]) => (window as unknown as W).__world.ground(x, z).surface, was))).not.toBe('sea');
  });
  // a sheet over the island while walking: stopped, the stick hidden; the thumb still down walks no more
  await standAt(page, x, z + 200);
  await finger(page, 'pointerdown', 3, at[0], at[1]);
  for (let i = 1; i <= 6; i++) await finger(page, 'pointermove', 3, at[0], at[1] - 10 * i);
  await expect(page.locator('[data-stick]')).toHaveAttribute('data-state', /walk|run/);
  await fromMenu(page, 'settings');
  await expect(page.locator('[data-stick]')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world.state().villagers.A.walking)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const still = await mineAt(page);
  await finger(page, 'pointermove', 3, at[0], at[1] - 70);
  expect(Math.hypot(...(await mineAt(page)).map((v, i) => v - still[i]) as [number, number])).toBeLessThan(2);
  await finger(page, 'pointerup', 3, at[0], at[1] - 70);
  await expect(page.locator('[data-stick]')).toBeVisible();
  // the say picker opened while walking: let go too, the thumb dead till it lifts
  await finger(page, 'pointerdown', 4, at[0], at[1]);
  for (let i = 1; i <= 6; i++) await finger(page, 'pointermove', 4, at[0], at[1] - 10 * i);
  await expect(page.locator('[data-stick]')).toHaveAttribute('data-state', /walk|run/);
  await expect(page.locator('[data-say-open]')).toBeVisible();
  await page.locator('[data-say-open]').click();
  await expect(page.locator('[data-say-stack]')).toBeVisible();
  await expect(page.locator('[data-stick]')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world.state().villagers.A.walking)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-say-stack]')).toHaveCount(0);
  const held = await mineAt(page);
  await finger(page, 'pointermove', 4, at[0], at[1] - 70);
  expect(Math.hypot(...(await mineAt(page)).map((v, i) => v - held[i]) as [number, number])).toBeLessThan(2);
  await finger(page, 'pointerup', 4, at[0], at[1] - 70);
  // at the campsite's door, pushed up (into it): in
  const door = campDoor(g);
  await standAt(page, door[0], door[1]);
  await push(page, at, -60, async () => {
    await expect(page).toHaveURL(/\/tent\?/, { timeout: 30_000 });
  });
});
