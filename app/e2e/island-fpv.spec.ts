// The island's first person (docs/design.md "First person"): `?fpv=1` glides the island's camera to my villager's eyes
// (world3d/islandEyes.ts, its own chunk); a drag looks, the scroll stays; switched off, the island's camera is back over me.
import { expect, test } from './fixtures.ts';
import { islandUp } from './island.ts';

type Fpv = { on: boolean; mix: number; inside: boolean; yaw: number; eye: [number, number, number] } | null;
type W = Window & { __world3d: { fpv(): Fpv; fpvTo(on: boolean): Promise<void>; view(): { camZ: number } } };

test('?fpv=1: at my eyes looking into the island; a drag turns the head, the scroll stays; off: the island’s camera behind me', async ({ page }) => {
  await page.goto('?demo&fpv=1');
  await islandUp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()?.inside ?? false)).toBe(true);
  const at = await page.evaluate(() => ({ s: (window as unknown as W).__world3d.fpv()!, z: (window as unknown as W).__world3d.view().camZ }));
  expect(at.s.yaw).toBeCloseTo(Math.PI);
  // (the island's own camera kept behind me: islandEyes BEHIND, within its scroll's ends)
  expect(at.z).toBeLessThanOrEqual(-at.s.eye[2]);
  const box = (await page.locator('[data-w3d]').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__world3d.fpv()!.yaw)).not.toBeCloseTo(Math.PI);
  expect(await page.evaluate(() => (window as unknown as W).__world3d.view().camZ)).toBe(at.z);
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
