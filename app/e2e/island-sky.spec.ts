// The sky in first person is a skybox's (docs/design.md "First person"; island/skyDirs.ts, SkyEyes.svelte): the sun,
// moon, stars and clouds in world directions, so a turn moves them across the screen and a half turn takes the sun off
// it; third person's sky as ever, the eyes' layer not even loaded. Logic tier: DOM boxes only.
import { expect, test, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';

test.use({ viewport: { width: 390, height: 844 } });

type W = Window & { __world3d: { fpv(): { inside: boolean; yaw: number; pitch: number; eye: [number, number, number] } | null; fpvTo(on: boolean): Promise<void>; fpvAim(x: number, z: number, y?: number): void; stats(): { frames: number } } };
type Item = { x: number; y: number; shown: boolean };

const inside = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);

/** The head turned to compass `heading` (degrees: 0 north, into the island; 90 east), `el` degrees up, and settled. */
async function face(page: Page, heading: number, el = 0) {
  await page.evaluate(([h, el]) => {
    const w = (window as unknown as W).__world3d, [ex, ey, ez] = w.fpv()!.eye, d = 2000, r = Math.PI / 180;
    w.fpvAim(ex + Math.sin(h * r) * d, -ez + Math.cos(h * r) * d, ey + Math.tan(el * r) * d);
  }, [heading, el] as const);
  // (the head eased there: its yaw π − heading, then the island's frame that placed the sky for it)
  await expect.poll(() => page.evaluate((h) => {
    const yaw = (window as unknown as W).__world3d.fpv()!.yaw, want = Math.PI - (h * Math.PI) / 180;
    return Math.abs(Math.atan2(Math.sin(yaw - want), Math.cos(yaw - want)));
  }, heading)).toBeLessThan(1e-3);
  const f0 = await page.evaluate(() => (window as unknown as W).__world3d.stats().frames);
  await page.waitForFunction((f0) => (window as unknown as W).__world3d.stats().frames >= f0 + 2, f0);
}
/** The eyes' sky items of a kind: each one's middle (scene px) and whether it's drawn. */
const items = (page: Page, kind: string) => page.evaluate((kind) => [...document.querySelectorAll<HTMLElement | SVGElement>(`[data-sky-eyes] [data-sky="${kind}"]`)].map((e) => {
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: getComputedStyle(e).visibility !== 'hidden' };
}), kind) as Promise<Item[]>;
const onScreen = (i: Item) => i.shown && i.x > 0 && i.x < 390;

test('third person: the sky as ever, no skybox layer and its chunk not loaded; at my eyes the sun stays in the south, a tap on it its', async ({ page }) => {
  // (the scripts loaded, by what's in them: the skybox's layer is the one drawing its stars, data-sky="star")
  const scripts: Promise<string>[] = [];
  page.on('response', (r) => void (r.url().endsWith('.js') && scripts.push(r.text().catch(() => ''))));
  const skybox = async () => (await Promise.all(scripts)).some((js) => js.includes('data-sky="star"'));
  await page.goto('?demo&date=2026-11-04T12:00');
  await islandUp(page);
  await expect(page.locator('.sky.lights .orb.sun')).toHaveCount(1);
  await expect(page.locator('[data-sky-eyes]')).toHaveCount(0);
  expect(await skybox()).toBe(false);
  expect(await page.locator('.sky .band').evaluateAll((b) => b.map((e) => e.getAttribute('style')))).toEqual([null, null]);

  await page.evaluate(() => (window as unknown as W).__world3d.fpvTo(true));
  await inside(page);
  await expect(page.locator('[data-sky-eyes="lights"] [data-sky="sun"]')).toHaveCount(1);
  expect(await skybox()).toBe(true);
  // (third person's sun and clouds out of the way at the eyes)
  await expect(page.locator('.sky.lights .band')).toHaveCSS('opacity', '0');
  // facing south, level: the sun in the middle across, over the horizon
  await face(page, 180);
  const [south] = await items(page, 'sun');
  expect(onScreen(south)).toBe(true);
  expect(Math.abs(south.x - 195)).toBeLessThan(2);
  const horizon = Number(await page.locator('.if-scene').getAttribute('data-horizon'));
  expect(south.y).toBeLessThan(horizon - 20);
  // a tap on it is a tap on the sun (SceneTaps: the skybox's sun at the eyes, third person's faded out)
  await page.mouse.click(south.x, south.y);
  await expect(page.locator('[data-fx="sun"]')).toHaveCount(1);
  // a little to the right: the sun slides left
  await face(page, 190);
  const [right] = await items(page, 'sun');
  expect(onScreen(right)).toBe(true);
  expect(right.x).toBeLessThan(south.x - 40);
  // a half turn (north, into the island) and a quarter: off screen; back south: where it was
  await face(page, 0);
  expect(onScreen((await items(page, 'sun'))[0])).toBe(false);
  await face(page, 90);
  expect(onScreen((await items(page, 'sun'))[0])).toBe(false);
  await face(page, 180);
  const [back] = await items(page, 'sun');
  expect(onScreen(back)).toBe(true);
  expect(Math.abs(back.x - south.x)).toBeLessThan(2);
  // a look up brings it down the screen
  await face(page, 180, 6);
  expect((await items(page, 'sun'))[0].y).toBeGreaterThan(south.y + 30);
  // the clouds: a strip all round (some drawn whichever way), the same in view a third of a turn on (they drift: a few px)
  await face(page, 30);
  const c30 = (await items(page, 'cloud')).filter((c) => c.shown);
  expect(c30.length).toBeGreaterThan(0);
  await face(page, 150);
  const c150 = (await items(page, 'cloud')).filter((c) => c.shown);
  const near = (a: Item[], b: Item[]) => a.filter((c) => c.x > 40 && c.x < 350).every((c) => b.some((d) => Math.abs(d.x - c.x) < 12 && Math.abs(d.y - c.y) < 2));
  expect(near(c30, c150) && near(c150, c30)).toBe(true);
  // off again: third person's sky back as it was, the eyes' layer gone
  await page.evaluate(() => (window as unknown as W).__world3d.fpvTo(false));
  await expect(page.locator('[data-sky-eyes]')).toHaveCount(0);
  expect(await page.locator('.sky .band').evaluateAll((b) => b.map((e) => e.getAttribute('style') ?? ''))).toEqual(['', '']);
});

test('at night at my eyes the stars and the moon keep their directions: a turn moves them the other way', async ({ page }) => {
  await page.goto('?demo&fpv=1&date=2026-11-04T22:00');
  await islandUp(page);
  await inside(page);
  await face(page, 150, 8);
  const moon = (await items(page, 'moon'))[0];
  expect(onScreen(moon)).toBe(true);
  const before = await items(page, 'star');
  expect(before.filter(onScreen).length).toBeGreaterThan(1);
  await face(page, 154, 8);
  const after = await items(page, 'star');
  // (each star on screen both times moved left, by about f·tan 4° (~42 px at the 70° lens))
  let moved = 0;
  before.forEach((b, i) => {
    if (!onScreen(b) || !onScreen(after[i])) return;
    moved++;
    expect(b.x - after[i].x).toBeGreaterThan(30);
    expect(b.x - after[i].x).toBeLessThan(55);
  });
  expect(moved).toBeGreaterThan(0);
  expect((await items(page, 'moon'))[0].x).toBeLessThan(moon.x - 30);
  // facing away from the moon: it's gone, some stars still in view (their pattern repeats around the sky)
  await face(page, 330, 8);
  expect(onScreen((await items(page, 'moon'))[0])).toBe(false);
  expect((await items(page, 'star')).filter(onScreen).length).toBeGreaterThan(0);
});

test('a fireworks night at my eyes: a burst keeps the direction it opened in; a turn moves it, a half turn hides it', async ({ page }) => {
  await page.goto('?demo&fpv=1&date=2026-11-04T21:00&fireworks');
  await islandUp(page);
  await inside(page);
  await face(page, 180, 8);
  // the next burst to open (a fresh one: it lives 2.7 s), its spot on screen
  await page.evaluate(() => new Promise<void>((done) => {
    const box = document.querySelector('.if-scene .fireworks')!;
    new MutationObserver((l, mo) => {
      const b = l.flatMap((m) => [...m.addedNodes]).find((n): n is HTMLElement => n instanceof HTMLElement && n.matches('[data-firework]'));
      if (b) (mo.disconnect(), ((window as unknown as { __burst: HTMLElement }).__burst = b), done());
    }).observe(box, { childList: true });
  }));
  const burst = () => page.evaluate(() => {
    const b = (window as unknown as { __burst: HTMLElement }).__burst, r = b.getBoundingClientRect();
    return { x: r.left, y: r.top, live: b.isConnected, shown: getComputedStyle(b).visibility !== 'hidden', moved: !!b.style.translate };
  });
  const at0 = await burst();
  expect(at0.live && at0.shown).toBe(true);
  // a little to the right: it slides left by about f·tan 4° (~42 px at the 70° lens), as the moon does
  await face(page, 184, 8);
  const at1 = await burst();
  expect(at1.live && at1.moved).toBe(true);
  expect(at0.x - at1.x).toBeGreaterThan(30);
  expect(at0.x - at1.x).toBeLessThan(55);
  expect(Math.abs(at1.y - at0.y)).toBeLessThan(6);
  // behind me: hidden (or already gone: still not in view)
  await face(page, 4, 8);
  const at2 = await burst();
  expect(at2.live ? at2.shown : false).toBe(false);
});
