// The island's frame rate at rest (docs/design.md "Frame rate"): a steady 30 a second while anything moves, untouched
// past REST_MS (no 12 fps tier: the user, 12-15); none under a sheet or hidden. Frames counted in the page (the
// engine's own), a 2 s window each.
import { expect, test, type Page } from './fixtures.ts';
import { fromMenu } from './hud.ts';
import { islandUp } from './island.ts';

// (the island's ambient life as on a phone: something moves at rest)
test.use({ ambient: 'on', ownClock: true });

type W = Window & { __world3d: { stats(): { frames: number; why: string[] } } };
const frames = (page: Page) => page.evaluate(() => (window as unknown as W).__world3d.stats().frames);
/** The engine's frames a second over 2 s of the page's clock, stepped (rAF and timers with it: no real wait). */
async function rate(page: Page): Promise<number> {
  const f0 = await frames(page);
  await page.clock.runFor(2000);
  return ((await frames(page)) - f0) / 2;
}

test('at rest the island draws a steady 30 while anything moves; under a sheet and hidden, none', async ({ page }) => {
  // (the page's clock ours, run as it would till the island's up, then paused and stepped)
  await page.clock.install({ time: new Date('2026-12-16T03:00:00Z') });
  // (nothing drawn: the pacing alone, as every runner has it; a software renderer's ambience is its own few a second)
  await page.goto('?demo&render=none');
  await islandUp(page);
  await page.clock.pauseAt(new Date('2026-12-16T03:05:00Z'));
  // (untouched past REST_MS: the ambience still moving, the villagers')
  await page.clock.runFor(2500);
  expect(await page.evaluate(() => (window as unknown as W).__world3d.stats().why.length)).toBeGreaterThan(0);
  expect(await rate(page)).toBeGreaterThan(26);
  await fromMenu(page, 'settings');
  expect(await rate(page)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await rate(page)).toBe(0);
});

// The aurora's curtains and the fog's banks (Weather.svelte): held and stepped in the island's frames (clouds.ts
// holdMover), not free CSS animations at the display's rate; still moving, so the island keeps its 30 for them.
for (const [what, q, sel] of [
  ['an aurora night', 'date=2027-01-12T21:00&weather=aurora', '.aurora i'],
  ['a fog morning', 'date=2026-11-05T07:20&weather=fog', '.fog .bank']
] as const)
  test(`${what}: its loops held in the island's frames, moving at its 30`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-16T03:00:00Z') });
    await page.goto(`?demo&render=none&${q}`);
    await islandUp(page);
    await expect(page.locator(sel).first()).toBeAttached();
    await page.clock.pauseAt(new Date('2026-12-16T03:05:00Z'));
    await page.clock.runFor(2500);
    /** Its loops: how many, how many run free, and their time now. */
    const loops = () => page.evaluate((s) => {
      const a = [...document.querySelectorAll(s)].flatMap((e) => e.getAnimations());
      return { n: a.length, free: a.filter((x) => x.playState === 'running').length, t: a.map((x) => Number(x.currentTime)) };
    }, sel);
    const before = await loops();
    expect(before.n).toBe(sel === '.aurora i' ? 3 : 2);
    expect(before.free).toBe(0);
    expect(await rate(page)).toBeGreaterThan(26);
    // (moved with the island's frames: 2 s on)
    const after = await loops();
    expect(after.t.every((t, i) => t - before.t[i] >= 1900)).toBe(true);
  });
