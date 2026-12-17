// The first-person view (docs/design.md "First person"): in the tent and the museum the eye button takes the camera
// to my villager's eyes (the walls all standing), a drag turns the head (nobody walks), a tap on the floor walks there
// (from the eyes' own camera), the button again puts the room's camera back; the choice is kept on this phone, so
// leaving and coming back in finds it as it was. A drag mid-walk turns the camera alone: the walk goes on to its spot,
// the head stays where the finger left it. A pinch at the eyes widens or narrows the lens (kept on this phone too).
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { roomUp } from './rooms.ts';
import { islandURL, pauseNow } from './island.ts';
import { fingers, liftFingers, spreading } from './balloon.ts';

test.use({ viewport: { width: 390, height: 844 } });
const Q = `?demo&date=${PINNED_DATE}`;

type Fpv = { on: boolean; inside: boolean; busy: boolean; yaw: number; pitch: number; fov: number; camFov: number; eye: [number, number, number] };
type R = { stats(): { frames: number }; fpv(): Fpv | null; mine(): [number, number]; walking(w: string): boolean; px(x: number, z: number, y?: number): [number, number] };
const ROOMS = [
  { name: 'the tent', path: 'tent', hook: '__tent', walls: null },
  { name: 'the museum', path: 'museum', hook: '__museum', walls: () => '__museum.walls()' }
] as const;

for (const room of ROOMS) {
  const r = <T,>(page: Page, fn: (h: R) => T) => page.evaluate(`(${fn.toString()})(window.${room.hook})`) as Promise<T>;
  const open = async (page: Page) => {
    await page.goto(room.path + Q);
    await page.waitForFunction((h) => ((window as unknown as Record<string, R | undefined>)[h]?.stats()?.frames ?? 0) > 0, room.hook);
  };
  /** At rest: the camera's glide and the head's easing done, and my villager not walking (the museum's exhibits may
   *  move on: a wing seen through its opening). */
  const rest = (page: Page) => expect.poll(() => r(page, (h) => !h.fpv()?.busy && !h.walking('A')), { timeout: 15_000 }).toBe(true);
  /** A tap's walk: my villager ends within 3 of `goal` (12 or more off before it), the room at rest. (Where it ends, not
   *  `walking` seen on the way: a walk of 18 at PACE 45 is 0.4 s, and the hunt's loaded VM answered the click and the
   *  first poll after it was over, 12-16.) */
  const walksTo = async (page: Page, goal: [number, number]) => {
    await expect.poll(async () => {
      const [x, z] = await r(page, (h) => h.mine());
      return Math.hypot(x - goal[0], z - goal[1]);
    }).toBeLessThan(3);
    await rest(page);
  };

  test(`${room.name}: the eye button, a look round, a tap to walk, back to the room's camera; kept across a visit`, async ({ page }) => {
    test.setTimeout(60_000);
    await open(page);
    const eyeBtn = page.locator('[data-fpv]');
    await expect(eyeBtn).toHaveAttribute('data-fpv', 'off');
    await rest(page);
    // on: the camera glides to my villager's eyes
    await eyeBtn.click();
    await expect(eyeBtn).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => r(page, (h) => h.fpv()?.inside)).toBe(true);
    // (inside, every wall stands: none cut away)
    if (room.walls) expect(await page.evaluate(room.walls())).not.toContain('1');
    const at = await r(page, (h) => h.mine());
    const f0 = (await r(page, (h) => h.fpv()))!;
    // the eye at my villager's head: over its feet, a villager's eye height up
    expect(Math.hypot(f0.eye[0] - at[0], f0.eye[2] - at[1])).toBeLessThan(6);
    expect(f0.eye[1]).toBeGreaterThan(8);
    expect(f0.eye[1]).toBeLessThan(16);
    // a drag turns the head (right: it turns left, the world following the finger); it walks nobody
    const box = (await page.locator('canvas').first().boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(cx + 15 * i, cy + (30 * i) / 8);
      // (never a walk, at any point of it)
      expect(await r(page, (h) => h.walking('A'))).toBe(false);
    }
    await page.mouse.up();
    await rest(page);
    const f1 = (await r(page, (h) => h.fpv()))!;
    expect(Math.atan2(Math.sin(f1.yaw - f0.yaw), Math.cos(f1.yaw - f0.yaw))).toBeGreaterThan(0.3);
    expect(f1.pitch).toBeGreaterThan(f0.pitch);
    expect(await r(page, (h) => h.mine())).toEqual(at);
    // a tap on the floor ahead walks there (the floor from the eyes' own camera)
    await page.evaluate(`window.${room.hook}.look(0, -200)`);
    await rest(page);
    const f2 = (await r(page, (h) => h.fpv()))!;
    const goal: [number, number] = [f2.eye[0] + Math.sin(f2.yaw) * 18, f2.eye[2] + Math.cos(f2.yaw) * 18];
    const [tx, ty] = await page.evaluate(([h, x, z]) => (window as unknown as Record<string, R>)[h].px(x, z), [room.hook, ...goal] as const);
    await page.mouse.click(tx, ty);
    await walksTo(page, goal);
    // standing at its eyes, its head settled: the idle never moves the eye, so nothing draws (the tent: a blink's
    // frames; the museum: at most its exhibits' 30 a second, under the e2e's 60 cap)
    await page.waitForTimeout(1500);
    const n0 = (await r(page, (h) => h.stats())).frames;
    await page.waitForTimeout(1000);
    expect((await r(page, (h) => h.stats())).frames - n0).toBeLessThanOrEqual(room.path === 'tent' ? 3 : 33);
    // off: the room's camera again
    await eyeBtn.click();
    await expect(eyeBtn).toHaveAttribute('data-fpv', 'off');
    await expect.poll(() => r(page, (h) => h.fpv()?.on)).toBe(false);
    await rest(page);
    expect((await r(page, (h) => h.fpv()))!.inside).toBe(false);
    // kept on this phone: on, out and back in, it's at the eyes from the first frame; off, it's off
    await eyeBtn.click();
    await page.getByRole('button', { name: 'しまに戻る' }).click();
    await expect(page).toHaveURL(islandURL());
    await open(page);
    await expect(page.locator('[data-fpv]')).toHaveAttribute('data-fpv', 'on');
    expect((await r(page, (h) => h.fpv()))!.inside).toBe(true);
    await page.locator('[data-fpv]').click();
    await open(page);
    await expect(page.locator('[data-fpv]')).toHaveAttribute('data-fpv', 'off');
    expect((await r(page, (h) => h.fpv()))!.on).toBe(false);
  });

  test(`${room.name}: a pinch at the eyes widens the lens (70° to 130°) and narrows it (to 50°), never walks or turns; kept across a visit`, async ({ page }) => {
    await page.goto(room.path + Q + '&fpv=1');
    await page.waitForFunction((h) => ((window as unknown as Record<string, R | undefined>)[h]?.stats()?.frames ?? 0) > 0, room.hook);
    await expect.poll(() => r(page, (h) => h.fpv()?.inside)).toBe(true);
    await rest(page);
    const f0 = (await r(page, (h) => h.fpv()))!, at = await r(page, (h) => h.mine());
    expect([f0.fov, f0.camFov]).toEqual([70, 70]);
    const box = (await page.locator('canvas').first().boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    /** Two fingers pinching in (`d` < 0) or out, lifted, the camera settled. (Synthetic touch pointers: Playwright has
     *  no two-finger touch; the canvas's pointer capture, which refuses a pointer the browser never saw, stood in for
     *  meanwhile.) */
    const pinch = async (d: number, y = cy) => {
      await page.evaluate(() => {
        const P = Element.prototype as Element & { realCapture?: Element['setPointerCapture'] };
        P.realCapture = P.setPointerCapture;
        P.setPointerCapture = () => {};
      });
      await fingers(page, spreading(cx, y, d, 8, d < 0 ? -8 : 0));
      expect(await r(page, (h) => h.walking('A'))).toBe(false);
      await liftFingers(page);
      await page.evaluate(() => {
        const P = Element.prototype as Element & { realCapture?: Element['setPointerCapture'] };
        P.setPointerCapture = P.realCapture!;
      });
      await rest(page);
      return (await r(page, (h) => h.fpv()))!;
    };
    // a little in: a little wider (the fingers' spread ~0.74: the lens's tangent over it), the camera's with it
    const f1 = await pinch(-2);
    expect(f1.fov).toBeGreaterThan(80);
    expect(f1.fov).toBeLessThan(95);
    expect(f1.camFov).toBeCloseTo(f1.fov, 1);
    // (a pinch neither walks nor turns the head, and nothing was tapped)
    expect(await r(page, (h) => h.mine())).toEqual(at);
    expect([f1.yaw, f1.pitch]).toEqual([f0.yaw, f0.pitch]);
    // all the way in: no wider than 130°
    const f2 = await pinch(-8);
    expect([f2.fov, f2.camFov]).toEqual([130, 130]);
    // the walls still all stand, a tap still walks, a drag still turns the head
    if (room.walls) expect(await page.evaluate(room.walls())).not.toContain('1');
    await page.evaluate(`window.${room.hook}.look(0, -200)`);
    await rest(page);
    const f3 = (await r(page, (h) => h.fpv()))!;
    const goal: [number, number] = [f3.eye[0] + Math.sin(f3.yaw) * 18, f3.eye[2] + Math.cos(f3.yaw) * 18];
    const [tx, ty] = await page.evaluate(([h, x, z]) => (window as unknown as Record<string, R>)[h].px(x, z), [room.hook, ...goal] as const);
    await page.mouse.click(tx, ty);
    await walksTo(page, goal);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 150, cy, { steps: 5 });
    await page.mouse.up();
    await rest(page);
    // (by the wider lens's share: 130° a canvas width)
    const f4 = (await r(page, (h) => h.fpv()))!, want = f3.yaw + (150 * (130 * Math.PI)) / 180 / box.width;
    expect(Math.abs(Math.atan2(Math.sin(f4.yaw - want), Math.cos(f4.yaw - want)))).toBeLessThan(0.01);
    // kept on this phone: out to the island and back in, the same lens from the first frame
    await page.getByRole('button', { name: 'しまに戻る' }).click();
    await expect(page).toHaveURL(islandURL());
    await page.goto(room.path + Q + '&fpv=1');
    await page.waitForFunction((h) => ((window as unknown as Record<string, R | undefined>)[h]?.stats()?.frames ?? 0) > 0, room.hook);
    expect(await r(page, (h) => [h.fpv()!.inside, h.fpv()!.fov, h.fpv()!.camFov])).toEqual([true, 130, 130]);
    // fingers apart: narrower (the spread ~2.8: 130° → ~75°), then past the head's own 70° to the narrowest, 50° (low
    // on the canvas: the curator's greeting, a balloon, stands mid-screen at 130°)
    await rest(page);
    const f5 = await pinch(10, cy + 200);
    expect(f5.fov).toBeGreaterThan(70);
    expect(f5.fov).toBeLessThan(82);
    const f6 = await pinch(10, cy + 200);
    expect([f6.fov, f6.camFov]).toEqual([50, 50]);
  });

  test(`${room.name}: a drag mid-walk turns the camera alone (the walk goes on to its spot); the walk never turns it`, { tag: '@logic', annotation: { type: 'logic', description: 'drawn: a wait sized for the game at full speed (an animation, a spawn, a sync within its seconds); software GL slows the game itself' } }, async ({ page }) => {
    test.setTimeout(60_000);
    // (the page's clock held from the tap through the drag: the walk is 18 at PACE 45, 0.4 s on the clock, and the
    // 12-16 hunt's loaded VM answered the click and the first poll after it was over; held, it's under way however
    // long the runner takes)
    await page.clock.install();
    await page.goto(room.path + Q + '&fpv=1');
    await page.waitForFunction((h) => ((window as unknown as Record<string, R | undefined>)[h]?.stats()?.frames ?? 0) > 0, room.hook);
    await expect.poll(() => r(page, (h) => h.fpv()?.inside)).toBe(true);
    await page.evaluate(`window.${room.hook}.look(0, -200)`);
    await rest(page);
    const f0 = (await r(page, (h) => h.fpv()))!;
    const goal: [number, number] = [f0.eye[0] + Math.sin(f0.yaw) * 18, f0.eye[2] + Math.cos(f0.yaw) * 18];
    const [tx, ty] = await page.evaluate(([h, x, z]) => (window as unknown as Record<string, R>)[h].px(x, z), [room.hook, ...goal] as const);
    const box = (await page.locator('canvas').first().boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await pauseNow(page);
    await page.mouse.click(tx, ty);
    await expect.poll(() => r(page, (h) => h.walking('A'))).toBe(true);
    // on the way: a drag right turns the head left by the drag's share of the lens (70° a canvas width)
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 150, cy, { steps: 5 });
    await page.mouse.up();
    expect(await r(page, (h) => h.walking('A'))).toBe(true);
    await page.clock.resume();
    await rest(page);
    const [mx, mz] = await r(page, (h) => h.mine());
    expect(Math.hypot(mx - goal[0], mz - goal[1])).toBeLessThan(3);
    const f1 = (await r(page, (h) => h.fpv()))!, want = f0.yaw + (150 * (70 * Math.PI)) / 180 / box.width;
    // (the walk went on ahead, the head stayed where the finger left it; the pitch too)
    const off = { yaw: Math.abs(Math.atan2(Math.sin(f1.yaw - want), Math.cos(f1.yaw - want))) < 0.01, pitch: Math.abs(f1.pitch - f0.pitch) < 1e-6 };
    expect(off, JSON.stringify({ f0, f1, want, end: [mx, mz], goal })).toEqual({ yaw: true, pitch: true });
  });
}

test('the tent: もようがえ arranges with the room’s camera, and the eyes come back after', async ({ page }) => {
  await page.goto('tent' + Q + '&fpv=1');
  await roomUp(page, 'tent');
  const t = () => page.evaluate(() => (window as unknown as { __tent: R }).__tent.fpv());
  await expect.poll(async () => (await t())?.inside).toBe(true);
  await page.locator('[data-tent-edit-open]').click();
  await expect.poll(async () => (await t())?.on).toBe(false);
  await expect(page.locator('[data-fpv]')).toHaveCount(0);
  await page.locator('[data-tent-done]').click();
  await expect.poll(async () => (await t())?.inside).toBe(true);
});

test('the museum: seated on a bench, the eye at the seated head, a look round keeps it seated, a tap on the floor gets up, the next walks', async ({ page }) => {
  test.setTimeout(60_000);
  type H = R & { put(x: number, z: number): void; still(): boolean; seat(): { id: string; n: number } | null; benchPx(id: string, n: number): [number, number]; look(dx: number, dy: number): void; spot(name: string): Promise<[number, number]>; hit(cx: number, cy: number): { kind: string; x: number; z: number } | null };
  const m = <T,>(fn: (h: H) => T) => page.evaluate(`(${fn.toString()})(window.__museum)`) as Promise<T>;
  await page.goto('museum' + Q);
  await roomUp(page, 'museum');
  await m((h) => h.spot('room:fish').then(([x, z]) => h.put(x, z)));
  await expect.poll(() => m((h) => h.still()), { timeout: 10_000 }).toBe(true);
  const [bx, by] = await m((h) => h.benchPx('dmbench1', 0));
  await page.mouse.click(bx, by);
  await expect.poll(() => m((h) => h.seat()), { timeout: 10_000 }).not.toBeNull();
  // the eyes: at its head where it sits, over its seat (not at its step in front, where it stood), a villager's
  // seated eye height up (NH's short legs: about as high as standing)
  await page.locator('[data-fpv]').click();
  await expect.poll(() => m((h) => h.fpv()?.inside), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => m((h) => !h.fpv()?.busy), { timeout: 10_000 }).toBe(true);
  const f0 = (await m((h) => h.fpv()))!;
  const seat = (await m((h) => h.seat()))!;
  // (the bench's seat: museum/seats.ts, its named spot)
  const at = await page.evaluate((n) => (window as unknown as { __museum: H }).__museum.spot(`bench:dmbench1:${n}`), seat.n);
  expect(Math.abs(f0.eye[0] - at[0])).toBeLessThan(3);
  expect(Math.abs(f0.eye[2] - at[1])).toBeLessThan(5);
  expect(f0.eye[1]).toBeGreaterThan(10);
  expect(f0.eye[1]).toBeLessThan(17);
  // facing the great tank (−z)
  expect(Math.cos(f0.yaw)).toBeLessThan(-0.9);
  // a look round: the head turns, still seated, the eye where it was
  await m((h) => h.look(-150, 0));
  await expect.poll(() => m((h) => !h.fpv()?.busy), { timeout: 10_000 }).toBe(true);
  const f1 = (await m((h) => h.fpv()))!;
  expect(Math.abs(Math.atan2(Math.sin(f1.yaw - f0.yaw), Math.cos(f1.yaw - f0.yaw)))).toBeGreaterThan(0.3);
  expect(await m((h) => h.seat())).not.toBeNull();
  expect(Math.hypot(f1.eye[0] - f0.eye[0], f1.eye[2] - f0.eye[2])).toBeLessThan(1.5);
  // a tap on the floor ahead (toward the tank, from the eyes' own camera): up at the seat's step, the next walks there
  await m((h) => h.look(150, -120));
  await expect.poll(() => m((h) => !h.fpv()?.busy), { timeout: 10_000 }).toBe(true);
  const f2 = (await m((h) => h.fpv()))!;
  const goal: [number, number] = [f2.eye[0] + Math.sin(f2.yaw) * 14, f2.eye[2] + Math.cos(f2.yaw) * 14];
  const [tx, ty] = await page.evaluate(([x, z]) => (window as unknown as { __museum: R }).__museum.px(x, z), goal);
  await page.mouse.click(tx, ty);
  await expect.poll(() => m((h) => h.seat())).toBeNull();
  expect(await m((h) => h.walking('A'))).toBe(false);
  // (the eye rises and steps out to where it stands, ~12 u toward the tank, over most of a second: the first tap's goal,
  // read on its way there, was tapped from another camera, the hunt's WebKit missing it, and from the standing eye it
  // lies under the view, at the tank's foot. The room still (`fpv().busy` alone was read before the first frame of it),
  // a quarter turn along the tank's front, the next tap on the floor ahead as the room says it is there, a few steps off)
  await expect.poll(() => m((h) => h.still()), { timeout: 10_000 }).toBe(true);
  await m((h) => h.look(500, 0));
  await expect.poll(() => m((h) => h.still()), { timeout: 10_000 }).toBe(true);
  const ahead = await m((h) => {
    const me = h.mine();
    for (let k = 0.85; k > 0.4; k -= 0.05) {
      const t = h.hit(innerWidth / 2, innerHeight * k);
      if (t?.kind === 'floor' && Math.hypot(t.x - me[0], t.z - me[1]) > 6) return { x: t.x, z: t.z, cx: innerWidth / 2, cy: innerHeight * k };
    }
    return null;
  });
  expect(ahead, 'open floor ahead').not.toBeNull();
  const next: [number, number] = [ahead!.x, ahead!.z];
  await page.mouse.click(ahead!.cx, ahead!.cy);
  await expect.poll(async () => {
    const [x, z] = await m((h) => h.mine());
    return !(await m((h) => h.walking('A'))) && Math.hypot(x - next[0], z - next[1]) < 4;
  }, { timeout: 10_000 }).toBe(true);
  expect((await m((h) => h.fpv()))!.inside).toBe(true);
});
