// The snowball throw (docs/design.md "Snowballs"): in winter a still hold on another character throws a snowball at
// them (world/snowThrow.ts, island/snowThrow.svelte.ts); a quick tap keeps its meaning, a scroll from them throws
// nothing, a hold on a ball does nothing, the partner's tab sees it and its villager starts, out of winter nothing.
// The hold is a finger's own PointerEvents (touch, as e2e/balloon.ts: a page can't hold a real touch), the taps real.
// Pinned to a winter day (seeded), the demo's two tabs as the two phones.
import { expect, test, type Page } from './fixtures.ts';
import { camTo, islandUp, loaded3d, pointOn, quiet, settled, tapOn, tapWorld, villager, w3, watchComings } from './island.ts';
import { mkdirSync } from 'node:fs';

test.use({ viewport: { width: 390, height: 844 } });

const DATE = '2027-01-10T12:00';
type Row = { from: string; to: string; mine: boolean; plan: number; flying: boolean; hit: boolean };
type W = { put(x: number, z: number, id?: string): void; mine(): [number, number]; partner(): [number, number]; free(x: number, z: number, away?: number): boolean; ground(x: number, z: number): { surface: string } };
const throws = (page: Page): Promise<Row[]> => w3(page, (w) => (w as unknown as { throws(): Row[] }).throws());
const hook = <T,>(page: Page, fn: (w: W, a: unknown) => T, a?: unknown) =>
  page.evaluate(([f, a]) => new Function('w', 'a', `return (${f})(w, a)`)((window as unknown as { __world: W }).__world, a), [fn.toString(), a] as const) as Promise<T>;
const SHOTS = process.env.SHOTS_DIR;

async function open(page: Page, q = '') {
  await page.goto(`?demo&date=${DATE}${q}`);
  await islandUp(page);
  // (its programs compiled too: under software GL their first uses held the page ~2-5 s just after it came up, a
  // partner tab's poll spent inside that stall on a loaded machine)
  await loaded3d(page);
  await quiet(page);
}

/** My villager put on open snowy ground `gap` u in front of the partner's (toward the camera: the partner above mine
 *  on screen; `side`: beside it, a throw across the screen), nothing between, the camera on them; where mine stands. */
async function pair(page: Page, gap = 110, side = false): Promise<[number, number]> {
  const at = await hook(page, (w, gap) => {
    const [g, side] = gap as [number, boolean], [px, pz] = w.partner();
    const clear = (x: number, z: number) => w.free(x, z, 30) && w.ground(x, z).surface === 'grass';
    const ways = side ? [[-g, 30], [-g, 0], [g, 30], [g, 0], [-g * 0.8, 60], [g * 0.8, 60]] : [0, 30, -30, 60, -60, 90, -90].flatMap((dx) => [g, g - 20, g + 20, g - 40].map((dz) => [dx, dz]));
    for (const [dx, dz] of ways) {
      const x = Math.round(px + dx), z = Math.round(pz - dz);
      if (!clear(x, z)) continue;
      let open = true;
      for (let k = 0.15; open && k < 0.85; k += 0.1) if (!w.free(x + (px - x) * k, z + (pz - z) * k, 12)) open = false;
      if (open) return [x, z] as [number, number];
    }
    return null;
  }, [gap, side]);
  if (!at) throw new Error('no open ground in front of the partner');
  await hook(page, (w, a) => w.put(...(a as [number, number])), at);
  await camTo(page, at[1] - 120, false);
  return at;
}

/** A finger held at client (x, y) for `ms` (moved `drift` px down 60 ms in, then held there), lifted: after HOLD_MS, so
 *  a throw it made is in throws() once it resolves (none: none). */
const hold = (page: Page, x: number, y: number, ms = 520, drift = 0) =>
  page.evaluate(([x, y, ms, drift]) => new Promise<void>((done) => {
    const el = document.elementFromPoint(x, y)!;
    const fire = (type: string, py: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: x, clientY: py, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true }));
    fire('pointerdown', y);
    if (drift) for (let i = 1; i <= 4; i++) setTimeout(() => fire('pointermove', y + (drift * i) / 4), 40 + i * 10);
    setTimeout(() => (fire('pointerup', y + drift), done()), ms);
  }), [x, y, ms, drift] as const);
const partnerPt = async (page: Page) => (await pointOn(page, 'villager', 'partner'))!;

test('a hold on the partner throws a snowball; it flies, lands, they start; the island at rest after', async ({ page }) => {
  await open(page);
  await pair(page, 130, true);
  const came = await watchComings(page, { surprise: { actor: 'partner', is: 'act:surprise' }, twitch: { actor: 'partner', is: 'act:twitch' }, zap: { fx: 'zap' }, walking: { actor: 'mine', is: 'walking' } });
  const p = await partnerPt(page);
  const going = hold(page, p.x, p.y);
  await expect.poll(async () => (await throws(page)).length, { message: 'thrown' }).toBe(1);
  await going;
  const [t] = await throws(page);
  expect(t).toMatchObject({ from: 'mine', to: 'partner', mine: true });
  expect(t.plan).toBeGreaterThan(80);
  await expect.poll(async () => (await throws(page))[0].hit, { message: 'landed' }).toBe(true);
  // (the partner's person away here: their villager dozes, and twitches)
  await expect.poll(async () => (await came('surprise')) + (await came('twitch')), { message: 'the partner starts' }).toBeGreaterThan(0);
  expect(await came('zap'), 'no high-five').toBe(0);
  expect(await came('walking'), 'nobody walked').toBe(0);
  // another hold throws again (held till one goes: one each SNOW_GAP_MS)
  await expect.poll(async () => {
    const q = await partnerPt(page);
    await hold(page, q.x, q.y);
    return (await throws(page)).length;
  }, { message: 'a second throw' }).toBe(2);
  await expect.poll(async () => (await throws(page))[1].hit).toBe(true);
  // and then nothing moves: the island at rest (a flight's frames are its own)
  await settled(page);
});

test('any distance: a hold on the partner from far across the island throws, and it lands', async ({ page }) => {
  await open(page);
  // (my villager put on open ground 450 u or more from the partner's, off the screen; the camera on the partner)
  const far = await hook(page, (w) => {
    const [px, pz] = w.partner();
    let best: [number, number] | null = null, bd = 0;
    for (let x = -100; x <= 900; x += 40)
      for (let z = -200; z <= 1400; z += 40) {
        const d = Math.hypot(x - px, z - pz);
        if (d > bd && w.free(x, z, 30) && w.ground(x, z).surface === 'grass') (best = [x, z]), (bd = d);
      }
    return best && bd >= 450 ? best : null;
  });
  if (!far) throw new Error('no open ground far from the partner');
  await hook(page, (w, a) => w.put(...(a as [number, number])), far);
  const [, pz] = await hook(page, (w) => w.partner());
  await camTo(page, pz - 120, false);
  const p = await partnerPt(page);
  await hold(page, p.x, p.y);
  await expect.poll(async () => (await throws(page)).length, { message: 'thrown' }).toBe(1);
  expect((await throws(page))[0].plan).toBeGreaterThanOrEqual(450);
  await expect.poll(async () => (await throws(page))[0].hit, { message: 'landed' }).toBe(true);
});

test('a scroll from the partner throws nothing; a quick tap is still a high-five; a ground tap still walks', async ({ page }) => {
  await open(page);
  const [mx, mz] = await pair(page);
  const p = await partnerPt(page);
  await hold(page, p.x, p.y, 520, 30);
  expect(await throws(page)).toEqual([]);
  const came = await watchComings(page, { zap: { fx: 'zap' } });
  await tapOn(page, 'villager', 'partner');
  await expect.poll(() => came('zap'), { message: 'a high-five' }).toBeGreaterThan(0);
  expect(await throws(page)).toEqual([]);
  const [gx, gz] = await hook(page, (w, a) => {
    const [x, z] = a as [number, number];
    for (const [dx, dz] of [[70, -30], [-70, -30], [70, 30], [-70, 30], [0, -70], [100, 0], [-100, 0]]) if (w.free(x + dx, z + dz, 40) && w.ground(x + dx, z + dz).surface === 'grass') return [x + dx, z + dz];
    return [x, z - 60];
  }, [mx, mz]);
  await tapWorld(page, gx, gz);
  await expect.poll(async () => (await villager(page, 'mine'))?.walking, { message: 'walked' }).toBe(true);
  expect(await throws(page)).toEqual([]);
});

test('a hold on a snowball does nothing, a hold on empty ground does nothing', async ({ page }) => {
  await open(page);
  const b = (await w3(page, (w) => w.snowballs()))[0] as { x: number; z: number };
  await camTo(page, b.z - 170, false);
  const box = await page.evaluate(() => (window as unknown as { __world3d: { box(k: string, id: string): { left: number; top: number; width: number; height: number } | null } }).__world3d.box('snowball', 'sb1'));
  expect(box).not.toBeNull();
  const [mx0, mz0] = await hook(page, (w) => w.mine());
  await hold(page, box!.left + box!.width / 2, box!.top + box!.height / 2);
  expect(await throws(page)).toEqual([]);
  expect(((await w3(page, (w) => w.snowballs()))[0] as { rolling: boolean }).rolling).toBe(false);
  expect(await hook(page, (w) => w.mine())).toEqual([mx0, mz0]);
  // empty ground: a press past TAP_MS is nothing, as ever (no walk)
  const g = await page.evaluate(([x, z]) => (window as unknown as { __world: { at(x: number, z: number): [number, number] } }).__world.at(x, z), [mx0 + 70, mz0 - 20] as const);
  await hold(page, g[0], g[1], 600);
  expect(await throws(page)).toEqual([]);
  expect(await hook(page, (w) => w.mine())).toEqual([mx0, mz0]);
});

test('the partner\'s tab sees the throw and its own villager starts', async ({ page, context }) => {
  await open(page);
  const b = await context.newPage();
  await open(b, '&as=B');
  await quiet(page);
  // (the partner's arrival over on mine: its walk done, then mine put in front of it)
  await expect.poll(async () => (await villager(page, 'partner'))?.walking).toBe(false);
  await pair(page);
  const came = await watchComings(b, { surprise: { actor: 'mine', is: 'act:surprise' }, puff: { fx: 'puff' } });
  const p = await partnerPt(page);
  await page.bringToFront();
  await hold(page, p.x, p.y);
  // (the partner's tab to the front at once: its look at its villager is a timer, slow in the background)
  await b.bringToFront();
  await expect.poll(async () => (await throws(page)).length, { message: 'thrown' }).toBe(1);
  await expect.poll(async () => (await throws(b)).length, { message: 'heard on the partner\'s tab' }).toBe(1);
  expect((await throws(b))[0]).toMatchObject({ from: 'partner', to: 'mine', mine: false });
  await expect.poll(() => came('puff'), { message: 'it lands on my villager there' }).toBeGreaterThan(0);
  await expect.poll(() => came('surprise'), { message: 'my villager starts there' }).toBeGreaterThan(0);
});

test('VoiceOver: the phrase picker\'s ❄ chip throws at the nearest in reach', async ({ page }) => {
  await open(page);
  await pair(page);
  await page.locator('.say-dock button').click();
  const chip = page.locator('[data-say-snow]');
  await expect(chip).toHaveText('❄ ゆきだま');
  await expect(chip).toHaveAccessibleName(/ゆきだま（.+に なげる）/);
  await chip.click();
  await expect(page.locator('[data-say-picker]')).toHaveCount(0);
  await expect.poll(async () => (await throws(page))[0]?.to).toBe('partner');
});

test('out of winter: a hold on the partner throws nothing, and the picker has no chip', async ({ page }) => {
  await page.goto('?demo&date=2027-03-10T12:00');
  await islandUp(page);
  await quiet(page);
  await pair(page);
  const p = await partnerPt(page);
  await hold(page, p.x, p.y);
  expect(await throws(page)).toEqual([]);
  await page.locator('.say-dock button').click();
  await expect(page.locator('[data-say-picker]')).toBeVisible();
  await expect(page.locator('[data-say-snow]')).toHaveCount(0);
});

test('the ball in flight is drawn whole from the hand (no critter fade-in) over its shadow; screenshots with SHOTS_DIR', async ({ page }) => {
  // (the clock paused through the flight: the ball stays in the air while it's read)
  await page.clock.install({ time: new Date(`${DATE}:00+09:00`) });
  await page.clock.resume();
  await open(page);
  await pair(page, 130, true);
  const p = await partnerPt(page);
  await page.clock.pauseAt(new Date(`${DATE}:00+09:00`).getTime() + 3_600_000);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  void hold(page, p.x, p.y, 600);
  for (const [i, ms] of [[0, 600], [1, 120], [2, 120]] as const) {
    await page.clock.runFor(ms);
    if (i === 1) {
      // (its model the dung beetle's ball, a critter's: those fade in over 600 ms, longer than a whole flight)
      await expect.poll(() => w3(page, (w) => w.where('snowthrow-mine>0')?.fade ?? null), { message: 'the ball drawn' }).toBe(1);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/snowthrow-flight-${test.info().project.name}-${i}.png` });
  }
  await page.clock.resume();
});
