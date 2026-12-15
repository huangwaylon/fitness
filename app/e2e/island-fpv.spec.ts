// The island's first person (docs/design.md "First person"): `?fpv=1` glides the island's camera to my villager's eyes
// (world3d/islandEyes.ts, its own chunk); a drag looks, the scroll stays; switched off, the island's camera is back over me.
import { expect, test, type Page } from './fixtures.ts';
import { campDoor, geo, islandUp } from './island.ts';
import { roomUp } from './rooms.ts';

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
  // (its chunk named for its module in no request: the island's own chunks only)
  const before = asked.length;
  await page.evaluate(() => (window as unknown as W).__world3d.fpvTo(true));
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.on ?? false)).toBe(true);
  expect(asked.length).toBeGreaterThan(before);
});

type WW = W & { __world: { mine(): [number, number]; partner(): [number, number] } };
type Hooks = { fpvAim(x: number, z: number, y?: number): void; pick(cx: number, cy: number): { kind: string; id: string } | null; box(kind: string, id?: string): { left: number; top: number; width: number; height: number } | null };

test('at my eyes a tap goes to what it’s on: the partner’s villager by its body, open ground walks there; no edge face', async ({ page }) => {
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
  // middle, nothing to pick; a tap walks me there (the eyes follow)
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
  await page.mouse.click(c[0], c[1]);
  await expect.poll(() => page.evaluate(([x, z]) => Math.hypot((window as unknown as WW).__world.mine()[0] - x, (window as unknown as WW).__world.mine()[1] - z), before)).toBeGreaterThan(60);
});

test('the say picker’s row switches it (kept on this phone); in by the tent’s door at my eyes, the tent at them too; back out, at my eyes at once; off', async ({ page }) => {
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
  await page.evaluate(([x, z]) => (window as unknown as { __world: { put(x: number, z: number): void } }).__world.put(x, z), [door[0], door[1] - 120] as const);
  // (the eyes at my villager's new spot, then turned to the door: the door's what's under the click)
  await expect.poll(() => page.evaluate((z) => Math.abs(-(window as unknown as W).__world3d.fpv()!.eye[2] - z) < 25, door[1] - 120)).toBe(true);
  await page.evaluate(([x, z]) => (window as unknown as { __world3d: Hooks }).__world3d.fpvAim(x, z, 30), door);
  const doorAt = () => page.evaluate(() => {
    const h = (window as unknown as { __world3d: Hooks }).__world3d, b = h.box('building', 'campsite');
    const at = b && ([b.left + b.width / 2, b.top + b.height * 0.7] as const);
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
  // (at my eyes from the mount: no glide from the island's camera)
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.mix ?? 0)).toBe(1);
  await page.locator('[data-say-open]').click();
  await expect(row).toHaveAttribute('aria-checked', 'true');
  await row.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()!.mix)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('island.fpv2'))).toBe('0');
});

type Free = { free(x: number, z: number): boolean; put(x: number, z: number): void };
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
