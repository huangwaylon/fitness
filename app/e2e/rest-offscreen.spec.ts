// What's off screen asks for no frames at rest (docs/design.md "Frame rate"): the campfire's flames (Island3D's
// emitters) and a critter (critters' pace.seen) keep the island's steady 30 only while in view or near it. Scrolled
// away, neither asks (stats().why: `~scene` an emitter's, `~fx` the flourishes' and the critters'); scrolled back, they
// ask again and nothing froze: the flames rise, the critter moves on. The logic tier (the pacing; nothing drawn).
import { expect, test, type Page } from './fixtures.ts';
import { islandUp, loaded3d, oku, w3, type W3 } from './island.ts';

test.use({ viewport: { width: 393, height: 852 } });

type Go = W3 & { go(z: number, k?: number, x?: number): void };
/** The camera to world z at zoom `k` (across to x), held there till it's still. */
async function view(page: Page, z: number, k: number, x?: number) {
  await page.evaluate(([z, k, x]) => (window as unknown as { __world3d: Go }).__world3d.go(z, k, x ?? undefined), [z, k, x ?? null] as const);
  await expect.poll(() => w3(page, (w) => w.camStill()), { message: 'the camera still' }).toBe(true);
}
/** What asked for the last frame (engine.ts: `~name` an ambience's). */
const why = (page: Page) => w3(page, (w) => w.stats().why);
const flames = (page: Page) => page.evaluate(() => (window as unknown as { __fx3: { live(name: string): unknown[] } }).__fx3.live('flame').length);

test('at night the campfire gives off flames only in view: scrolled away it asks for no frames; back, they rise again', async ({ page }) => {
  // (everyone awake: a sleeper's zzz is ambience of its own)
  await page.goto('?demo&date=2026-11-04T22:00&awake&render=none');
  await islandUp(page);
  await loaded3d(page);
  const home = await oku(page);
  await view(page, home, 1);
  await expect.poll(() => flames(page), { message: 'the flames by the tent' }).toBeGreaterThan(0);
  expect(await why(page)).toContain('~scene');
  // (the island's far side zoomed in, the campfire behind the view's top: in portrait it shows over the horizon from
  // most of the island; its light's flicker, lights.ts FIRE_SEEN, is its own)
  // (zoomed in first: how far across the view goes is the zoom's)
  await view(page, 850, 3.2);
  await view(page, 850, 3.2, 0);
  const fire = await w3(page, (w) => w.box('campfire', 'campfire'));
  expect(!fire || fire.left > 393 || fire.left + fire.width < 0, `the campfire off screen: ${JSON.stringify(fire)}`).toBe(true);
  await expect.poll(async () => ((n, y) => (n === 0 && !y.includes('~scene') && !y.includes('~fx')) || `${n} flames; ${y.join(' ')}`)(await flames(page), await why(page)), {
    message: 'no flames, nothing of the scene’s or the flourishes’ asking',
  }).toBe(true);
  await view(page, home, 1);
  await expect.poll(() => flames(page), { message: 'the flames again' }).toBeGreaterThan(0);
  expect(await why(page)).toContain('~scene');
});

test('a butterfly asks for frames only in view, and flies on when it comes back (never frozen where it was)', async ({ page }) => {
  await page.goto('?demo&date=2026-05-10T12:00&critter=common-butterfly&render=none');
  await islandUp(page);
  await loaded3d(page);
  const bug = () => w3(page, (w) => {
    for (let n = 1; n < 40; n++) {
      const at = w.where(`bug-${n}`);
      if (at && !at.hidden) return { x: at.x, z: -at.z };
    }
    return null;
  });
  await expect.poll(bug, { timeout: 30_000, message: 'the butterfly out' }).not.toBeNull();
  const camZ = Math.max(0, (await bug())!.z - 250), over = () => view(page, camZ, 1);
  await over();
  await expect.poll(() => why(page), { message: 'in view: it asks' }).toContain('~fx');
  // the island's far end zoomed in, away from it
  await view(page, 1250, 3.2);
  await view(page, 1250, 3.2, 0);
  await expect.poll(async () => !(await why(page)).includes('~fx') || (await why(page)).join(' '), { message: 'away: it asks for nothing' }).toBe(true);
  // back (away till nothing asked: the game moved it on meanwhile, nothing drawn)
  await over();
  await expect.poll(bug, { message: 'back in view' }).not.toBeNull();
  await expect.poll(() => why(page), { message: 'back: it asks again' }).toContain('~fx');
  const back = (await bug())!;
  await expect.poll(async () => ((b) => Math.hypot(b.x - back.x, b.z - back.z))((await bug())!), { timeout: 15_000, message: 'it flies on' }).toBeGreaterThan(2);
});
