// The rest of NH's bugs (docs/design.md "Scene interactions"): a tarantula or a scorpion in the grass at night rears up
// when it's come at and charges if you keep coming, and once it settles a tap nets it; a mole cricket chirps under a
// mound and a tap digs it up; a tap on my villager now and then sends a flea hopping off it; the stink bugs on the
// flowers. Each keeps clear of every control and is a ずかん find, never ベル. `?critter=<id>` brings one on at once.
import { expect, test, type Page } from './fixtures.ts';
import { cues } from './cues.ts';
import { BUTTONS, critter, geo, isOut, loaded3d, mid, pointOn, quiet, tapAt, tapBox, type W3 as World3, openDemo } from './island.ts';
import { CATCH_LINES } from '../src/lib/world/catchLines.ts';
import { PERCH_3D, REAR_MS, type Perch } from '../src/lib/world/critters.ts';
import { hudBells } from './hud.ts';

const said = (id: keyof typeof CATCH_LINES) => CATCH_LINES[id][0].replace(/\s+/g, ' ');
test.use({ viewport: { width: 390, height: 844 } });

async function open(page: Page, q: string) {
  await openDemo(page, q, { cues: true });
  return hudBells(page).getAttribute('aria-label');
}
/** Critter `id`'s middle on screen now (client px). */
const at = async (page: Page, id: string) => mid((await critter(page, id))!.box);
const stalk = async (page: Page, id: string) => (await critter(page, id))?.stalk ?? null;
/** No control under the point (a critter must never sit on a button). */
const clear = (page: Page, p: { x: number; y: number }) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.className ?? '', p);
/** A frame-locked tap on the critter where its sprite is at the tap, once no control is over it (a villager walking
 *  by may pass in front of it for a moment): a point read a round trip before the tap had moved on (the flakes). */
const tapBug = (page: Page, id: string) => tapBox(page, 'critter', id, { clear: BUTTONS, mouse: true });
const finds = (page: Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('island-demo.events') ?? '{}').events ?? []).filter((e: { type: string }) => e.type === 'find').map((e: { data: unknown }) => e.data));

test('a tarantula at night: the first tap makes it rear up, it settles, then a tap nets it', async ({ page }) => {
  const bells = await open(page, '&date=2026-01-10T22:00&critter=tarantula');
  await expect.poll(() => isOut(page, 'tarantula')).toBe(true);
  await quiet(page);
  await tapBug(page, 'tarantula');
  await expect.poll(() => stalk(page, 'tarantula')).toBe('rear');
  await expect(page.locator('[data-fx="catch"]')).toHaveCount(0);
  await expect.poll(() => stalk(page, 'tarantula'), { timeout: REAR_MS + 1000 }).toBe('settled');
  await tapBug(page, 'tarantula');
  await expect(page.locator('[data-fx="catch"]')).toContainText(said('tarantula'));
  expect(await finds(page)).toEqual([{ kind: 'bug', id: 'tarantula' }]);
  await expect(hudBells(page)).toHaveAttribute('aria-label', bells!);
});

test('a scorpion: a second tap while it is reared up and it charges off (gone, nothing caught)', async ({ page }) => {
  await open(page, '&date=2026-07-10T22:00&critter=scorpion');
  await expect.poll(() => isOut(page, 'scorpion')).toBe(true);
  await quiet(page);
  await tapBug(page, 'scorpion');
  await expect.poll(() => stalk(page, 'scorpion')).toBe('rear');
  await tapBug(page, 'scorpion');
  await expect.poll(() => isOut(page, 'scorpion'), { timeout: 3000 }).toBe(false);
  await expect(page.locator('[data-fx="catch"]')).toHaveCount(0);
  expect(await cues(page)).toContain('scene-bug-flee');
  expect(await finds(page)).toEqual([]);
});

test('a mole cricket chirps under a mound in the grass; a tap digs it up', async ({ page }) => {
  await open(page, '&date=2026-02-10T12:00&critter=mole-cricket');
  await expect.poll(() => isOut(page, 'mole-cricket')).toBe(true);
  await quiet(page);
  await tapBug(page, 'mole-cricket');
  await expect(page.locator('[data-fx="catch"]')).toContainText(said('mole-cricket'));
  expect(await cues(page)).toEqual(expect.arrayContaining(['scene-dig', 'scene-catch']));
});

test('a tap on my villager sends a flea hopping off into the grass; a tap on it nets it', async ({ page }) => {
  await open(page, '&date=2026-07-10T12:00&flea'); // (no visiting bug: one out takes the flea's place)
  await quiet(page); // the opening beats are over
  await tapBox(page, 'villager', 'mine', { clear: null, mouse: true });
  await expect.poll(() => isOut(page, 'flea')).toBe(true);
  // the tap opens no phrase picker (that's the say button's: e2e/say.spec.ts)
  await expect(page.locator('[data-say-picker]')).toHaveCount(0);
  await page.waitForTimeout(2600); // its first hop lands in the grass
  await tapBug(page, 'flea');
  await expect(page.locator('[data-fx="catch"]')).toContainText(said('flea'));
});

// (critters.svelte.ts fromBush, from SceneTaps' bush tap: dead for weeks once, when the tap passed the bush's x for its id)
test('a shaken bush lets a bug out (?bush=bug: its 1 in 3 roll won)', async ({ page }) => {
  await open(page, '&date=2026-07-10T12:00&bush=bug');
  await quiet(page);
  const bugsOut = () => page.evaluate(() => (window as unknown as { __world3d: World3 }).__world3d.critters().filter((c) => c.water === null && !c.gone).length);
  expect(await bugsOut()).toBe(0);
  const p = (await pointOn(page, 'bush', 'plumeria-w'))!;
  await page.mouse.click(p.x, p.y);
  await expect.poll(bugsOut).toBe(1);
});

// (a bug on a trunk netted where it's drawn: the 3D perch test below; where each kind is: critters.test)
test('a stink bug on the flowers is netted, clear of every control', async ({ page }) => {
  const id = 'man-faced-stink-bug';
  await open(page, `&date=2026-05-10T21:00&critter=${id}`);
  await expect.poll(() => isOut(page, id)).toBe(true);
  await page.waitForTimeout(1800);
  await tapBug(page, id);
  await expect(page.locator('[data-fx="catch"]')).toContainText(said(id));
});

/** Whether a flower's head (its top third) is under the point. */
const onFlowerHead = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => {
    const w = (window as unknown as { __world3d: World3 }).__world3d;
    return w.scenery().filter((f) => f.kind === 'flower').some((f) => {
      const r = w.drawn('flower', f.id);
      // (it sits over the head: its box's middle up to about half a flower's height above the top)
      return !!r && x > r.left && x < r.left + r.width && y > r.top - Math.max(6, r.height * 0.5) && y < r.top + r.height * 0.35;
    });
  }, p);

// (NH's flower bugs, a ladybug's the same: one of them here; where each sits: critters.test)
test('NH’s flower bugs: a mantis sits still on a flower’s head (and is netted there)', async ({ page }) => {
  const id = 'orchid-mantis';
  await open(page, `&date=2026-05-10T12:00&critter=${id}`);
  await expect.poll(() => isOut(page, id)).toBe(true);
  // the island's models in (the flowers' too: onFlowerHead reads where they're drawn) and the mantis's: till then its
  // box is 24 px round its anchor (critterTaps bugBox), and its model's silhouette, a few px higher, came in during
  // the wait below on a loaded runner (moved 4.6 px: the flake; a fixed 900 ms wait here before)
  await loaded3d(page);
  await expect.poll(() => page.evaluate((id) => !!(window as unknown as { __world3d: World3 }).__world3d.drawn('critter', id), id)).toBe(true);
  const p = await at(page, id);
  expect(await onFlowerHead(page, p), id).toBe(true);
  // clear of every control (a wandering villager may pass in front of it for a moment)
  await expect.poll(() => clear(page, p), { timeout: 8000 }).toBe('');
  await page.waitForTimeout(1500);
  const q = await at(page, id);
  expect(Math.hypot(q.x - p.x, q.y - p.y), 'it sits still (a 1u bob)').toBeLessThan(3);
  await tapBug(page, id);
  await expect(page.locator('[data-fx="catch"]')).toContainText(said('orchid-mantis').slice(0, 6), { timeout: 4000 });
});

test('fireflies: out on a summer night, drifting', async ({ page }) => {
  await open(page, '&date=2026-07-10T21:00&critter=firefly');
  await expect.poll(async () => (await critter(page, 'firefly'))?.flight).toBe('drift');
});

test('a butterfly lands on a flower now and then (its wings slowly opening and closing)', async ({ page }) => {
  await open(page, '&date=2026-05-10T12:00&critter=common-butterfly');
  await loaded3d(page);
  await expect.poll(async () => (await critter(page, 'common-butterfly'))?.sat, { timeout: 15_000 }).toBe(true);
  // landed: its model over a flower's foot, by the world's points (the island's flowers as the page has them; DOM
  // boxes are a few px either way at the whole island's zoom)
  const m = await page.evaluate(() => {
    for (let n = 1; n < 40; n++) {
      const at = (window as unknown as W3).__world3d!.where(`bug-${n}`);
      if (at && !at.hidden) return { x: at.x, z: -at.z };
    }
    return null;
  });
  expect(m).not.toBeNull();
  const flowers = (await geo(page)).FLOWERS;
  expect(Math.min(...flowers.map((f) => Math.hypot(f.x - m!.x, f.z - m!.z)))).toBeLessThan(2);
});

test('a dragonfly darts near the water (NH: flying near water), clear of every control', async ({ page }) => {
  await open(page, '&date=2026-08-10T12:00&critter=darner-dragonfly');
  await expect.poll(async () => (await critter(page, 'darner-dragonfly'))?.place).toBe('water-air');
  await page.waitForTimeout(2500);
  const p = await at(page, 'darner-dragonfly');
  expect(p.y).toBeGreaterThan(0), expect(p.y).toBeLessThan(844);
  expect(await clear(page, p)).toBe('');
});

type W3 = { __world3d?: { loaded(): boolean; where(id: string): { x: number; y: number; z: number; hidden: boolean } | null; client(x: number, z: number, lift?: number): [number, number] } };
test('on the 3D island a bug perched on a trunk sits on its bark, in view under the canopy, and a tap where it\'s drawn nets it (by day and at night)', async ({ page }) => {
  test.setTimeout(75_000);
  // (a cicada on a hardwood trunk by day, NH's palm beetle on a palm at night: which kind perches where is critters.test's,
  // a golden stag and a cicada flying in to their trunks bug-taps.spec's)
  for (const [date, id, palm] of [['2026-07-10T12:00', 'robust-cicada', false], ['2026-07-10T22:00', 'horned-atlas', true]] as const) {
    await open(page, `&date=${date}&critter=${id}`);
    await loaded3d(page);
    await expect.poll(async () => (await critter(page, id))?.place).toBe(palm ? 'palm' : 'trunk');
    await expect.poll(async () => (await critter(page, id))?.sat, { timeout: 5000 }).toBe(true);
    // its model, and the trunk it's on: on the bark's front (out of the trunk toward the camera), under the canopy
    const m = await page.evaluate(() => {
      for (let n = 1; n < 40; n++) {
        const at = (window as unknown as W3).__world3d!.where(`bug-${n}`);
        if (at && !at.hidden) return at;
      }
      return null;
    });
    expect(m, id).not.toBeNull();
    // (the trunks and the ground as the page's island has them: the layout's on it)
    const [x, z] = [m!.x, -m!.z], lift = m!.y - (await page.evaluate(([x, z]) => (window as unknown as { __world: { height(x: number, z: number): Promise<number> } }).__world.height(x, z), [x, z]));
    const trunks = await page.evaluate((palm) => (window as unknown as { __world: { perches(palm: boolean): Perch[] } }).__world.perches(palm), palm);
    const p = trunks.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    expect(Math.abs(x - p.x), id).toBeLessThan(2);
    expect(p.z - z, `${id} out of the trunk`).toBeGreaterThan(PERCH_3D[p.kind].out * p.h * 0.9);
    expect(lift, `${id} under the canopy`).toBeLessThan(PERCH_3D[p.kind].lift * p.h * 1.2);
    // a tap where it's drawn (its model on screen, the camera's projection at the tap) nets it, before the tree takes
    // the tap; once no control is over it (my villager wandering by)
    await tapAt(page, (w, [x, z, l]) => w.__world3d.client(x, z, l), [x, z, lift] as const, { clear: BUTTONS, mouse: true, message: `${id} where it's drawn` });
    await expect(page.locator('[data-fx="catch"]')).toContainText(said(id).slice(0, 8), { timeout: 4000 });
  }
});
