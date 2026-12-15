// The island's first person (docs/design.md "First person"): `?fpv=1` glides the island's camera to my villager's eyes
// (world3d/islandEyes.ts, its own chunk); a drag looks, the scroll stays; switched off, the island's camera is back over me.
import { expect, test } from './fixtures.ts';
import { islandUp } from './island.ts';

type Fpv = { on: boolean; mix: number; inside: boolean; yaw: number; eye: [number, number, number] } | null;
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

test('without ?fpv: the island as ever, the first person’s chunk not loaded', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('?demo');
  await islandUp(page);
  expect(await page.evaluate(() => (window as unknown as W).__world3d.fpv())).toBeNull();
  // (its chunk named for its module in no request: the island's own chunks only)
  const before = asked.length;
  await page.evaluate(() => (window as unknown as W).__world3d.fpvTo(true));
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.on ?? false)).toBe(true);
  expect(asked.length).toBeGreaterThan(before);
});
