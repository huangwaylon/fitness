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
