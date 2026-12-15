// The island's first person (docs/design.md "First person"): `?fpv=1` glides the island's camera to my villager's eyes
// (world3d/islandEyes.ts, its own chunk); a drag looks, the scroll stays; switched off, the island's camera is back over me.
import { expect, test, type Page } from './fixtures.ts';
import { campDoor, geo, islandUp } from './island.ts';
import { roomUp } from './rooms.ts';
import { fromMenu } from './hud.ts';

type Fpv = { on: boolean; mix: number; inside: boolean; yaw: number; pitch: number; eye: [number, number, number] } | null;
type W = Window & { __world3d: { fpv(): Fpv; fpvTo(on: boolean): Promise<void>; view(): { camZ: number }; limits(): { min: number; max: number } } };

test('?fpv=1: at my eyes looking into the island; a drag turns the head, the scroll stays; off: the island’s camera behind me', async ({ page }) => {
  await page.goto('?demo&fpv=1');
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  // (the island's own camera kept BEHIND me, islandEyes.ts, or at its scroll's end: my villager may be walking)
  const behind = () => page.evaluate(() => {
    const w = (window as unknown as W).__world3d, eyeZ = -w.fpv()!.eye[2], l = w.limits();
    return Math.abs(w.view().camZ - Math.max(l.min, Math.min(l.max, eyeZ - 120))) < 2;
  });
  await expect.poll(behind).toBe(true);
  expect(await page.evaluate(() => (window as unknown as W).__world3d.fpv()!.yaw)).toBeCloseTo(Math.PI);
  const box = (await page.locator('[data-w3d]').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()!.yaw)).not.toBeCloseTo(Math.PI);
  // (a drag never scrolls: the island's camera still where my villager puts it)
  await expect.poll(behind).toBe(true);
  await page.evaluate(() => (window as unknown as W).__world3d.fpvTo(false));
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()!.mix)).toBe(0);
});

test('without ?fpv: the island as ever, the first person’s chunk not loaded (an old phone’s island.fpv on: off, reset once)', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.addInitScript(() => localStorage.getItem('island.fpv2') ?? localStorage.setItem('island.fpv', '1'));
  await page.goto('?demo');
  await islandUp(page);
  expect(await page.evaluate(() => (window as unknown as W).__world3d.fpv())).toBeNull();
  await expect(page.locator('[data-stick]')).toHaveCount(0);
  // (its chunk named for its module in no request: the island's own chunks only)
  const before = asked.length;
  await page.evaluate(() => (window as unknown as W).__world3d.fpvTo(true));
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.on ?? false)).toBe(true);
  expect(asked.length).toBeGreaterThan(before);
});

type WW = W & { __world: { mine(): [number, number]; partner(): [number, number] } };
type St = { __world: { state(): { villagers: Record<string, { walking: boolean }> } } };
type Hooks = { fpvAim(x: number, z: number, y?: number): void; pick(cx: number, cy: number): { kind: string; id: string } | null; box(kind: string, id?: string): { left: number; top: number; width: number; height: number } | null };

test('at my eyes a tap goes to what it’s on: the partner’s villager by its body; open ground never walks (the stick does: its knob nods); no edge face', async ({ page }) => {
  await page.goto('?demo&fpv=1');
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  // looking at the partner's villager: its body's middle picks it (mine is no target: its area would be the screen)
  await page.evaluate(() => {
    const [x, z] = (window as unknown as WW).__world.partner();
    (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z, 40);
  });
  await expect.poll(() => page.evaluate(() => {
    const b = (window as unknown as { __world3d: Hooks }).__world3d.box('villager', 'partner');
    return b ? (window as unknown as { __world3d: Hooks }).__world3d.pick(b.left + b.width / 2, b.top + b.height * 0.6) : null;
  })).toMatchObject({ kind: 'villager', id: 'partner' });
  await expect(page.locator('[data-partner-edge]')).toHaveCount(0);
  // open ground (the island's own free(): walkable, no water, clear of things) 120 u off, looked at: under the screen's
  // middle, nothing to pick; a tap there walks nobody, the resting stick's knob nods once
  type Free = { free(x: number, z: number): boolean };
  const before = await page.evaluate(() => (window as unknown as WW).__world.mine());
  const spot = await page.evaluate(([mx, mz]) => {
    const w = (window as unknown as { __world: Free }).__world, [px, pz] = (window as unknown as WW).__world.partner();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, x = mx + Math.sin(a) * 120, z = mz + Math.cos(a) * 120;
      if (w.free(x, z) && Math.hypot(x - px, z - pz) > 80) return [x, z];
    }
    return null;
  }, before);
  expect(spot).not.toBeNull();
  const box = (await page.locator('[data-w3d]').boundingBox())!, c = [box.x + box.width / 2, box.y + box.height / 2] as const;
  // (looked at, again each look while the eyes still settle: the ground under the screen's middle is the spot)
  await expect.poll(() => page.evaluate(([cx, cy, x, z]) => {
    const h = (window as unknown as { __world3d: Hooks & { ground(cx: number, cy: number): { x: number; z: number } | null } }).__world3d;
    const g = h.ground(cx, cy);
    if (g && Math.hypot(g.x - x, g.z - z) < 25) return true;
    h.fpvAim(x, z, 0);
    return false;
  }, [c[0], c[1], spot![0], spot![1]] as const)).toBe(true);
  expect(await page.evaluate(([x, y]) => (window as unknown as { __world3d: Hooks }).__world3d.pick(x, y), c)).toBeNull();
  await expect(page.locator('[data-stick]')).toHaveCount(1);
  await page.mouse.click(c[0], c[1]);
  await expect(page.locator('[data-stick].nudge')).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as St).__world.state().villagers.A.walking)).toBe(false);
});

test('the say picker’s row switches it (kept on this phone); in by the tent’s door at my eyes, the tent at them too; back out, at my eyes at once looking out of it; off', async ({ page }) => {
  type Geo = Awaited<ReturnType<typeof geo>>;
  type Tent = { __tent: { fpv(): { on: boolean } | null } };
  await page.goto('?demo');
  await islandUp(page);
  await page.locator('[data-say-open]').click();
  const row = page.locator('[data-say-fpv]');
  await expect(row).toHaveAttribute('aria-checked', 'false');
  await row.click();
  await expect(page.locator('[data-say-picker]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('island.fpv2'))).toBe('1');
  // my villager by the campsite's door, the eyes on it: a tap on the door goes in (the eyes' pick)
  const g: Geo = await geo(page), door = campDoor(g);
  await page.evaluate(([x, z]) => (window as unknown as { __world: { put(x: number, z: number): void } }).__world.put(x, z), [door[0], door[1] - 45] as const);
  // (the eyes at my villager's new spot, within reach of the door, then turned to it: the door's what's under the click)
  await expect.poll(() => page.evaluate((z) => Math.abs(-(window as unknown as W).__world3d.fpv()!.eye[2] - z) < 25, door[1] - 45)).toBe(true);
  await page.evaluate(([x, z]) => (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z, 30), door);
  const doorAt = () => page.evaluate(() => {
    // (its box's part on screen, the middle of that: from a step off its body is most of the view)
    const h = (window as unknown as { __world3d: Hooks }).__world3d, b = h.box('building', 'campsite');
    const t = b && Math.max(b.top, 0), bt = b && Math.min(b.top + b.height, innerHeight);
    const at = b && ([Math.max(0, Math.min(innerWidth, b.left + b.width / 2)), (t! + bt!) / 2] as const);
    return at && h.pick(at[0], at[1])?.id === 'campsite' ? at : null;
  });
  await expect.poll(doorAt).not.toBeNull();
  const at = (await doorAt())!;
  await page.mouse.click(at[0], at[1]);
  await expect(page).toHaveURL(/\/tent\?/, { timeout: 30_000 });
  await roomUp(page, 'tent');
  await expect.poll(() => page.evaluate(() => (window as unknown as Tent).__tent.fpv()?.on ?? false)).toBe(true);
  await page.getByRole('button', { name: 'しまに戻る' }).click();
  await islandUp(page);
  // (at my eyes from the mount: no glide from the island's camera; looking out of the door, my villager's way, not
  // into the island)
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.mix ?? 0)).toBe(1);
  expect(await page.evaluate(() => Math.cos((window as unknown as W).__world3d.fpv()!.yaw - Math.PI))).toBeLessThan(0.5);
  await page.locator('[data-say-open]').click();
  await expect(row).toHaveAttribute('aria-checked', 'true');
  await row.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()!.mix)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('island.fpv2'))).toBe('0');
});

type Free = { free(x: number, z: number): boolean; put(x: number, z: number): void };
/** At my eyes with the stick's chunk in (made once the eyes are on: a touch before it is the island's). */
async function eyesUp(page: Page) {
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  await expect(page.locator('[data-stick]')).toHaveCount(1);
}
/** My villager put `d` u (feet to its middle) from (x, z) on open ground, the eyes settled there and turned to it at `y`
 *  (the head eased there): a tap at the screen's middle gets `want` (by the tap areas, `pick`; by the scene's own chain
 *  before them, `claim`: a visitor, K.K.). */
async function lookFrom(page: Page, x: number, z: number, d: number, y: number, want: { kind: string; id: string }, hook: 'pick' | 'claim' = 'pick') {
  const box = (await page.locator('[data-w3d]').boundingBox())!, c = [box.x + box.width / 2, box.y + box.height / 2] as const;
  const at = await page.evaluate(([x, z, d]) => {
    const w = (window as unknown as { __world: Free }).__world;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
      if (w.free(px, pz)) return (w.put(px, pz), [px, pz]);
    }
    return null;
  }, [x, z, d] as const);
  expect(at, `open ground ${d} u from ${want.kind}`).not.toBeNull();
  await expect.poll(() => page.evaluate(([px, pz]) => {
    const e = (window as unknown as W).__world3d.fpv()!.eye;
    return Math.hypot(e[0] - px, -e[2] - pz) < 20;
  }, at!)).toBe(true);
  await page.evaluate(([x, z, y]) => (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z, y), [x, z, y] as const);
  await expect.poll(() => page.evaluate(([cx, cy, hook]) => (window as unknown as { __world3d: Record<string, (x: number, y: number) => unknown> }).__world3d[hook](cx, cy), [...c, hook] as const), { message: `a tap on ${want.kind} ${want.id}` }).toMatchObject(want);
}

test('at my eyes a thing within reach is what a tap on it gets: a tree, the partner, a flower, a tile off', async ({ page }) => {
  await page.goto('?demo&fpv=1');
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  const g = await geo(page), tree = g.SCENERY.find((s) => s.kind === 'oak')!;
  await lookFrom(page, tree.x, tree.z, 32, 40, { kind: 'tree', id: tree.id });
  const [px, pz] = await page.evaluate(() => (window as unknown as WW).__world.partner());
  await lookFrom(page, px, pz, 30, 40, { kind: 'villager', id: 'partner' });
  // (a flower with open ground a tile from its clump's edge: free() keeps clear of the flowers' own areas)
  const fl = (await page.evaluate((fls) => {
    const w = (window as unknown as { __world: Free }).__world;
    return fls.find((f) => Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2).some((a) => w.free(f.x + Math.sin(a) * 36, f.z + Math.cos(a) * 36)));
  }, g.FLOWERS))!;
  await lookFrom(page, fl.x, fl.z, 36, 8, { kind: 'flower', id: fl.id }); // (its head, not its foot: the area's edge)
});

test('at my eyes a visitor a tile off, and K.K. on his stool, are what a tap on them gets (the scene’s own chain)', async ({ page }) => {
  type Feet = { __world: { feet(id: string): [number, number] } };
  await page.goto('?demo&fpv=1&visitor=reese');
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  const v = await page.evaluate(() => (window as unknown as Feet).__world.feet('visitor'));
  await lookFrom(page, v[0], v[1], 30, 40, { kind: 'visitor', id: 'reese' }, 'claim');
  // (his show, Saturday night; no open ground a tile from his stool's middle: a tile and a half)
  await page.goto('?demo&fpv=1&date=2026-11-07T19:00&visitor=none&kk=show');
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  const k = await page.evaluate(() => (window as unknown as Feet).__world.feet('kk'));
  await lookFrom(page, k[0], k[1], 45, 40, { kind: 'kk', id: '' }, 'claim');
});

/** A finger's pointer events at client points (two at once by their ids: the stick and a look), on what's under it. */
const finger = (page: import('@playwright/test').Page, kind: 'pointerdown' | 'pointermove' | 'pointerup', id: number, x: number, y: number) =>
  page.evaluate(([kind, id, x, y]) => {
    const at = kind === 'pointerdown' ? (document.elementFromPoint(x as number, y as number) ?? document.body) : window;
    at.dispatchEvent(new PointerEvent(kind as string, { pointerId: id as number, pointerType: 'touch', isPrimary: id === 1, clientX: x as number, clientY: y as number, button: 0, bubbles: true, cancelable: true }));
  }, [kind, id, x, y] as const);
type Mine = { __world: { mine(): [number, number]; ground(x: number, z: number): { surface: string } } };
const mineAt = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as Mine).__world.mine());

test('the stick: a push at the lower left walks me the way my eyes look; a drag elsewhere only looks; into the sea, it stops at the shore', async ({ page }) => {
  await page.goto('?demo&fpv=1');
  await islandUp(page);
  await eyesUp(page);
  const box = (await page.locator('[data-w3d]').boundingBox())!;
  const stick = [box.x + 80, box.y + box.height - 160] as const;
  // a drag on the right: the head turns, no step
  const before = await mineAt(page);
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.4, { steps: 6 });
  await page.mouse.up();
  expect(Math.hypot(...(await mineAt(page)).map((v, i) => v - before[i]) as [number, number])).toBeLessThan(2);
  // the stick pushed up, held: walking where the eyes look
  const s = await page.evaluate(() => (window as unknown as W).__world3d.fpv()!);
  const fwd = [Math.sin(s.yaw), -Math.cos(s.yaw)] as const;
  await page.mouse.move(stick[0], stick[1]);
  await page.mouse.down();
  await page.mouse.move(stick[0], stick[1] - 60, { steps: 4 });
  await expect.poll(async () => {
    const m = await mineAt(page);
    return (m[0] - before[0]) * fwd[0] + (m[1] - before[1]) * fwd[1];
  }).toBeGreaterThan(60);
  await page.mouse.up();
  // facing the sea (out from the island's front: −z), pushed: it stops on land
  await page.evaluate(() => {
    const [x, z] = (window as unknown as Mine).__world.mine();
    (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z - 400, 40);
  });
  await page.mouse.move(stick[0], stick[1]);
  await page.mouse.down();
  await page.mouse.move(stick[0], stick[1] - 60, { steps: 4 });
  // (till it stands: pushed on, still)
  let was = await mineAt(page);
  await expect.poll(async () => {
    const m = await mineAt(page), still = Math.hypot(m[0] - was[0], m[1] - was[1]) < 0.5;
    was = m;
    return still;
  }, { intervals: [500] }).toBe(true);
  await page.mouse.up();
  expect(await page.evaluate(([x, z]) => (window as unknown as Mine).__world.ground(x, z).surface, was)).not.toBe('sea');
});

test('at my eyes: a still tap in the stick’s zone is a tap (the ground’s: the knob nods); a tree out of reach is 「とどかない」, no walk; a sheet lets the stick go', async ({ page }) => {
  await page.goto('?demo&fpv=1&visitor=reese');
  await islandUp(page);
  await eyesUp(page);
  const box = (await page.locator('[data-w3d]').boundingBox())!, zone = [box.x + 80, box.y + box.height - 160] as const;
  // (looking down at the ground at my feet: the zone's on open ground)
  await page.evaluate(() => {
    const [x, z] = (window as unknown as Mine).__world.mine();
    (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z + 60, -60);
  });
  // (a press and a lift at once: the stick takes the touch, its click goes on as a tap)
  await page.mouse.click(zone[0], zone[1]);
  await expect(page.locator('[data-stick].nudge')).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as St).__world.state().villagers.A.walking)).toBe(false);
  // an oak four tiles off (it stands still): under the finger, out of reach
  const oak = (await geo(page)).SCENERY.find((q) => q.kind === 'oak')!;
  const at = await page.evaluate(([x, z]) => {
    const w = (window as unknown as { __world: Free }).__world;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, px = x + Math.sin(a) * 120, pz = z + Math.cos(a) * 120;
      if (w.free(px, pz)) return (w.put(px, pz), [px, pz]);
    }
    return null;
  }, [oak.x, oak.z] as const);
  expect(at).not.toBeNull();
  await expect.poll(() => page.evaluate(([px, pz]) => {
    const e = (window as unknown as W).__world3d.fpv()!.eye;
    return Math.hypot(e[0] - px, -e[2] - pz) < 20;
  }, at!)).toBe(true);
  const c = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await expect.poll(() => page.evaluate(([x, z, cx, cy]) => {
    const h = (window as unknown as { __world3d: Hooks }).__world3d;
    if (h.pick(cx, cy)?.kind === 'tree') return true;
    h.fpvAim(x, z, 50);
    return false;
  }, [oak.x, oak.z, c[0], c[1]] as const)).toBe(true);
  const before = await mineAt(page);
  // (what's drawn under the finger is that far on the ground, the rule's own measure: nothing drawn, the logic tier, by
  // the tree's tap area)
  const far = await page.evaluate(([cx, cy]) => {
    const s = (window as unknown as { __world3d: { surfaceAt(x: number, y: number): { x: number; z: number } | 'sky' | null } }).__world3d.surfaceAt(cx, cy), m = (window as unknown as Mine).__world.mine();
    return s && s !== 'sky' ? Math.hypot(s.x - m[0], s.z - m[1]) : null;
  }, c);
  if (far !== null) expect(far, 'the tree under the finger, on the ground').toBeGreaterThan(60);
  await page.mouse.click(c[0], c[1]);
  await expect(page.locator('[data-reach-miss]')).toHaveCount(1);
  expect(Math.hypot(...(await mineAt(page)).map((q, i) => q - before[i]) as [number, number])).toBeLessThan(2);
  // walking by the stick, a sheet over the island: stopped and hidden; the thumb still down walks no more after it
  await finger(page, 'pointerdown', 3, zone[0], zone[1]);
  for (let i = 1; i <= 6; i++) await finger(page, 'pointermove', 3, zone[0], zone[1] - 10 * i);
  await expect(page.locator('[data-stick]')).toHaveAttribute('data-state', /walk|run/);
  await fromMenu(page, 'settings');
  await expect(page.locator('[data-stick]')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as St).__world.state().villagers.A.walking)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const still = await mineAt(page);
  await finger(page, 'pointermove', 3, zone[0], zone[1] - 70);
  expect(Math.hypot(...(await mineAt(page)).map((q, i) => q - still[i]) as [number, number])).toBeLessThan(2);
  await finger(page, 'pointerup', 3, zone[0], zone[1] - 70);
  await expect(page.locator('[data-stick]')).toBeVisible();
});

test('the stick and a look at once (two fingers: never a pinch); the tent’s door pushed into: in', async ({ page }) => {
  await page.goto('?demo&fpv=1');
  await islandUp(page);
  await eyesUp(page);
  const box = (await page.locator('[data-w3d]').boundingBox())!;
  const st = [box.x + 80, box.y + box.height - 160] as const, lk = [box.x + box.width * 0.75, box.y + box.height * 0.4] as const;
  const before = await mineAt(page), yaw0 = await page.evaluate(() => (window as unknown as W).__world3d.fpv()!.yaw);
  await finger(page, 'pointerdown', 1, st[0], st[1]);
  await finger(page, 'pointerdown', 2, lk[0], lk[1]);
  for (let i = 1; i <= 6; i++) {
    await finger(page, 'pointermove', 1, st[0], st[1] - 10 * i);
    await finger(page, 'pointermove', 2, lk[0] - 15 * i, lk[1]);
  }
  await expect.poll(async () => Math.hypot(...(await mineAt(page)).map((v, i) => v - before[i]) as [number, number])).toBeGreaterThan(40);
  expect(await page.evaluate(() => (window as unknown as W).__world3d.fpv()!.yaw)).not.toBeCloseTo(yaw0);
  await finger(page, 'pointerup', 2, lk[0] - 90, lk[1]);
  await finger(page, 'pointerup', 1, st[0], st[1] - 60);
  // at the campsite's door (the decor in front of it blocks a straight walk from further off: a stick steers round it),
  // pushed into it: in
  const g = await geo(page), door = campDoor(g);
  await page.evaluate(([x, z]) => (window as unknown as { __world: { put(x: number, z: number): void } }).__world.put(x, z), door);
  // (the eyes there, on my villager's head over its feet, before they're turned: else the aim's from where they were)
  await expect.poll(() => page.evaluate(([x, z]) => {
    const e = (window as unknown as W).__world3d.fpv()!.eye;
    return Math.hypot(e[0] - x, -e[2] - z) < 20;
  }, door)).toBe(true);
  // (turned to it, again each look while the eyes still settle: the push goes straight in, not along its front)
  await expect.poll(() => page.evaluate(([x, z]) => {
    const s = (window as unknown as W).__world3d.fpv()!, want = Math.atan2(x - s.eye[0], -(z + 30) - s.eye[2]);
    if (Math.abs(Math.atan2(Math.sin(s.yaw - want), Math.cos(s.yaw - want))) < 0.05) return true;
    (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z + 30, 40);
    return false;
  }, door)).toBe(true);
  await page.mouse.move(st[0], st[1]);
  await page.mouse.down();
  await page.mouse.move(st[0], st[1] - 60, { steps: 4 });
  await expect(page).toHaveURL(/\/tent\?/, { timeout: 30_000 });
  await page.mouse.up();
});
