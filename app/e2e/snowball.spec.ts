// Snowballs (docs/design.md "Snowballs"): winter's two shared balls. A tap kicks a small one away from my villager; touching
// one, a tap on the ground beyond pushes it along the walk and it grows on the snow; the partner's tab has it where mine
// does; a broken one is gone and back 10 minutes on. Pinned to a
// winter day (seeded spawns), the demo's two tabs as the two phones.
import { expect, test, type Page } from './fixtures.ts';
import { camTo, islandUp, loaded3d, quiet, settled, tapAt, tapWorld, w3 } from './island.ts';
import { mkdirSync } from 'node:fs';

test.use({ viewport: { width: 390, height: 844 } });

const DATE = '2027-01-10T12:00';
type Ball = { id: string; x: number; z: number; s: number; gone: boolean; rolling: boolean; shown: boolean };
type W = { put(x: number, z: number): void; mine(): [number, number]; state(): { day: string }; share(i: object): boolean };
const balls = (page: Page): Promise<Ball[]> => w3(page, (w) => w.snowballs());
const ball = async (page: Page, id: string) => (await balls(page)).find((b) => b.id === id)!;
const still = async (page: Page, id: string) => {
  await expect.poll(async () => (await ball(page, id)).rolling, { message: `${id} at rest` }).toBe(false);
  return ball(page, id);
};
const hook = <T,>(page: Page, fn: (w: W, a: unknown) => T, a?: unknown) =>
  page.evaluate(([f, a]) => new Function('w', 'a', `return (${f})(w, a)`)((window as unknown as { __world: W }).__world, a), [fn.toString(), a] as const) as Promise<T>;
const r = (s: number) => 4 + 14 * s;
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** The ways from ball `b` (`len` u) over snowy grass all along, a lane `lane` u either side too (a roll there grows),
 *  free ground at its end (world.free: walkable, clear of the scenery's taps), each its unit heading, the best first. */
async function snowyWays(page: Page, b: Ball, len: number, lane: number): Promise<[number, number][]> {
  return page.evaluate(([x, z, len, lane]) => {
    const w = (window as unknown as { __world: { ground(x: number, z: number): { surface: string }; free(x: number, z: number, away: number): boolean } }).__world;
    const out: [number, number][] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, ux = Math.sin(a), uz = Math.cos(a);
      let ok = w.free(Math.round(x + ux * len), Math.round(z + uz * len), 10);
      for (let d = 0; ok && d <= len + 20; d += 8) for (const o of [-lane, 0, lane]) if (w.ground(x + ux * d - uz * o, z + uz * d + ux * o).surface !== 'grass') ok = false;
      if (ok) out.push([ux, uz]);
    }
    // (away from the camera first: its end on screen above the ball)
    return out.sort((p, q) => q[1] - p[1]);
  }, [b.x, b.z, len, lane]);
}
/** Ball `id` kicked: my villager put behind it for a way over snowy grass, the ball tapped; its heading. */
async function kick(page: Page, id: string): Promise<{ b0: Ball; b1: Ball; u: [number, number] }> {
  const b = await ball(page, id);
  await camTo(page, b.z - 170, false);
  const [u] = await snowyWays(page, b, 60, 6);
  if (!u) throw new Error(`no way to kick ${id} at ${b.x}, ${b.z}`);
  await hook(page, (w, a) => w.put(...(a as [number, number])), [Math.round(b.x - u[0] * (r(b.s) + 14)), Math.round(b.z - u[1] * (r(b.s) + 14))]);
  await tapBall(page, id);
  await expect.poll(async () => (await ball(page, id)).rolling || (await ball(page, id)).x !== b.x, { message: `${id} kicked` }).toBe(true);
  return { b0: b, b1: await still(page, id), u };
}
const along = (a: Ball, b: Ball, u: [number, number]) => (b.x - a.x) * u[0] + (b.z - a.z) * u[1];

async function open(page: Page, q = '') {
  await page.goto(`?demo&date=${DATE}${q}`);
  await islandUp(page);
  // (its programs compiled too: under software GL their first uses held the page 1-5 s just after it came up)
  await loaded3d(page);
  await quiet(page);
}
const tapBall = (page: Page, id: string) =>
  tapAt(page, (w, id) => ((r) => (r ? [r.left + r.width / 2, r.top + r.height / 2] as const : null))(w.__world3d.box('snowball', id)), id, { clear: null, message: `snowball ${id}` });

test('two balls on a winter day; a tap kicks a small one on, and a push beyond it rolls it along the walk, growing', async ({ page }) => {
  await open(page);
  const all = await balls(page);
  expect(all.map((b) => [b.id, b.gone])).toEqual([['sb1', false], ['sb2', false]]);
  expect(Math.hypot(all[0].x - all[1].x, all[0].z - all[1].z)).toBeGreaterThanOrEqual(90);
  // kicked: my villager just in front (toward the camera), the ball rolls a tile and a half away from it
  await shot(page, 'snowball-before');
  const { b0, b1, u: k } = await kick(page, 'sb1');
  expect(along(b0, b1, k)).toBeGreaterThan(25);
  // pushed: toward open ground ahead of it, my villager behind it
  await camTo(page, b1.z - 170, false);
  const ways = await snowyWays(page, b1, 140, 10);
  if (!ways.length) throw new Error(`no snowy way from ${b1.x}, ${b1.z}`);
  const [ux, uz] = ways[0], tx = Math.round(b1.x + ux * 140), tz = Math.round(b1.z + uz * 140);
  await hook(page, (w, a) => w.put(...(a as [number, number])), [Math.round(b1.x - ux * (r(b1.s) + 12)), Math.round(b1.z - uz * (r(b1.s) + 12))]);
  await tapWorld(page, tx, tz);
  await expect.poll(async () => (await ball(page, 'sb1')).rolling, { message: 'the push under way' }).toBe(true);
  await shot(page, 'snowball-push');
  const b2 = await still(page, 'sb1');
  expect(Math.hypot(b2.x - b1.x, b2.z - b1.z)).toBeGreaterThan(60);
  expect(b2.s).toBeGreaterThan(b1.s);
  // my villager behind it, where the walk ended
  const [mx, mz] = await hook(page, (w) => w.mine());
  expect(Math.hypot(mx - b2.x, mz - b2.z)).toBeLessThan(r(b2.s) + 30);
  await shot(page, 'snowball-after');
  // and then nothing moves: the island at rest (idle stays 12 fps: a ball draws no frame of its own)
  await settled(page);
});

test('the partner\'s tab has the ball where mine leaves it', async ({ page, context }) => {
  await open(page);
  const b = await context.newPage();
  await open(b, '&as=B');
  // (the partner's arrival over on mine: its beats done, my villager where it's put)
  await quiet(page);
  await expect.poll(() => hook(page, (w) => (w as unknown as { state(): { villagers: Record<string, { walking: boolean }> } }).state().villagers.A.walking)).toBe(false);
  const { b0: before, b1: mine, u } = await kick(page, 'sb2');
  expect(along(before, mine, u)).toBeGreaterThan(20);
  // (the partner's tab at rest first: its roll played out, and my villager, put by the ball, drawn there for the first
  // time: its programs' first compile held that page's main thread 1-5 s under software GL on a loaded machine, a poll's
  // whole budget, 12-11)
  await settled(b);
  await expect.poll(async () => ((x) => [x.x, x.z])(await ball(b, 'sb2'))).toEqual([mine.x, mine.z]);
  await expect.poll(async () => (await hook(b, (w) => w.state().day)) === (await hook(page, (w) => w.state().day))).toBe(true);
});

test('a broken ball is gone, and back 10 minutes on near its spawn', async ({ page }) => {
  await page.clock.install({ time: new Date(`${DATE}:00+09:00`) });
  await page.clock.resume();
  await open(page);
  const b = await ball(page, 'sb2');
  expect(await hook(page, (w, a) => w.share({ kind: 'roll', id: 'sb2', at: a, s: 30, end: 'broke' }), [b.x, b.z])).toBe(true);
  await expect.poll(async () => (await ball(page, 'sb2')).gone).toBe(true);
  await page.clock.fastForward(9 * 60_000);
  expect((await ball(page, 'sb2')).gone).toBe(true);
  await page.clock.fastForward(2 * 60_000);
  await expect.poll(async () => (await ball(page, 'sb2')).gone).toBe(false);
  const back = await ball(page, 'sb2');
  expect(back.s).toBeCloseTo(0.2);
});

test('kicked into the corner by the home (tile 10,34), a kick from where I stand gets it out again', async ({ page }) => {
  await open(page);
  // the pocket: walls east (x > 245) and south (z > 963) of tile (10,34); the ball 30 u out from it to the north-west
  expect(await hook(page, (w) => w.share({ kind: 'roll', id: 'sb1', at: [212, 932], s: 20, end: 'ok' }))).toBe(true);
  await expect.poll(async () => ((b) => [b.x, b.z])(await ball(page, 'sb1'))).toEqual([212, 932]);
  await camTo(page, 932 - 170, false);
  const u: [number, number] = [Math.SQRT1_2, Math.SQRT1_2];
  const kickFrom = async (b: Ball) => {
    await hook(page, (w, a) => w.put(...(a as [number, number])), [Math.round(b.x - u[0] * (r(b.s) + 14)), Math.round(b.z - u[1] * (r(b.s) + 14))]);
    await tapBall(page, 'sb1');
    await expect.poll(async () => ((x) => x.rolling || x.x !== b.x || x.z !== b.z)(await ball(page, 'sb1')), { message: 'sb1 kicked' }).toBe(true);
    return still(page, 'sb1');
  };
  // in: it rolls into the corner and stops there (bounced back a little)
  const inside = await kickFrom(await ball(page, 'sb1'));
  expect(inside.x).toBeGreaterThan(222);
  expect(inside.z).toBeGreaterThan(940);
  await shot(page, 'snowball-corner');
  // out: kicked again from behind it, straight at the corner, it takes the nearest open way out
  const out = await kickFrom(inside);
  expect(out.gone).toBe(false);
  expect(Math.hypot(out.x - inside.x, out.z - inside.z)).toBeGreaterThan(15);
  await shot(page, 'snowball-corner-out');
  await settled(page);
});

test('no snowballs out of winter', async ({ page }) => {
  await page.goto('?demo&date=2027-03-10T12:00');
  await islandUp(page);
  await expect.poll(() => w3(page, (w) => w.snowballs().length)).toBe(0);
});
