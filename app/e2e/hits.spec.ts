// Tap targets (docs/design.md "Taps"): every tappable thing on the island answers a tap on its visible middle and on its
// base, not just its top (the user: "only tapping the top of the trees works; the base of the tree is unresponsive",
// "the tap boxes of items seem very small and typically skewed towards the top"). Each kind is tapped at both points
// and answers there; nothing walks.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { cues } from './cues.ts';
import { camTo, careOut, findCount, findsOut, islandUp, quiet, settled, tapAt, type Aim, type W3 } from './island.ts';
import type { BoxKind } from '../src/lib/components/island/probe.ts';

test.use({ viewport: { width: 393, height: 852 } });

const world = <T,>(page: Page, fn: string, ...a: number[]) =>
  page.evaluate(([f, a]) => ((window as unknown as { __world: Record<string, (...x: number[]) => unknown> }).__world[f as string](...(a as number[]))) as T, [fn, a] as const);

async function open(page: Page, q = '') {
  await page.addInitScript(() => ((window as { __cues?: string[] }).__cues = []));
  await page.goto(`?demo&date=${PINNED_DATE}${q}`);
  await islandUp(page);
  await page.waitForFunction(() => (window as unknown as { __world?: unknown }).__world);
  await quiet(page); // the opening beats are over
}
/** A drawn box's middle, its base (a few px up from its foot) and size. */
const spans = (d: { left: number; top: number; width: number; height: number }) => {
  const b = d.top + d.height;
  return { x: d.left + d.width / 2, mid: d.top + d.height / 2, base: b - Math.min(6, d.height * 0.12), w: d.width, h: d.height };
};
/** What a scenery thing draws (`__world3d.drawn(kind, id)`, not its tap area). */
const drawnOf = async (page: Page, kind: BoxKind, id: string) =>
  spans((await page.evaluate(([k, id]) => (window as unknown as { __world3d: W3 }).__world3d.drawn(k, id), [kind, id] as const))!);

test('trees answer at their leaves and their base: a goal tree’s popup, an oak’s rustle', async ({ page }) => {
  await open(page);
  const home = await world<[number, number]>(page, 'mine');
  // the goal tree (its tap area, the canopy's and the trunk's: the tree's height): up its canopy, then just above the
  // foot of its trunk
  const g = await page.evaluate(() => (window as unknown as { __world3d: W3 }).__world3d.box('goal', 'A')!), gx = g.left + g.width / 2;
  for (const y of [g.top + g.height * 0.3, g.top + g.height - Math.min(6, g.height * 0.12)]) {
    await page.mouse.click(gx, y);
    await expect(page.locator('.detail')).toBeVisible();
    await page.waitForTimeout(1300); // not a quick run
    await page.mouse.click(gx, y);
    await expect(page.locator('.detail')).toHaveCount(0);
    await page.waitForTimeout(1300);
  }
  // an oak of the scenery, up the lawn: the leaves' middle and the trunk's foot each rustle it
  await world(page, 'go', 380);
  await page.waitForTimeout(500);
  const leaves = await drawnOf(page, 'tree', 'oak-m1');
  const trunk = await drawnOf(page, 'trunk', 'oak-m1');
  for (const [x, y] of [[leaves.x, leaves.mid - leaves.h * 0.15], [trunk.x, trunk.base]]) {
    await cues(page, { drain: true });
    await page.mouse.click(x, y);
    await expect.poll(() => page.evaluate(() => (window as { __cues?: string[] }).__cues!.includes('tree-shake'))).toBe(true);
    await page.waitForTimeout(1300);
  }
  expect(await world<[number, number]>(page, 'mine')).toEqual(home); // no walk
});

test('a bush, a flower, the rock and a weed answer at their middle and their base', async ({ page }) => {
  await open(page, '&rock=clonk'); // (no bug out from under the rock, to be netted by the next tap)
  // (held there and at rest, and each tap frame-locked below: the boxes were read once, the camera a fixed 500 ms after
  // its go, and the base tapped 700 ms and a round trip after the middle's, unlocked: the base is the box's last 6 px,
  // and a camera still coming to rest or the bush's own jiggle from the middle's tap had it off the bush, "bush
  // mid-bush-1 at its base", flaky in 2 runs of 2 commits, 12-10)
  await camTo(page, 380);
  const home = await world<[number, number]>(page, 'mine');
  /** The first care thing of `kind` (rock, weed) drawn on screen clear of the HUD and the screen's foot, nothing else's
   *  tap area at its foot (a villager on an outing, a flower): its uid. */
  const onScreen = (kind: string) =>
    page.evaluate((kind) => {
      const w = (window as unknown as { __world3d: W3 }).__world3d;
      return w.care().find((c) => {
        const [x, y] = c.foot;
        return c.kind === kind && c.shown && y >= 200 && y <= innerHeight - 80 && x >= 30 && x <= innerWidth - 30 && !w.pick(x, y);
      })?.uid ?? null;
    }, kind);
  /** The first scenery `kind` drawn on screen so (`drawn`), a tap at its middle and its base its own (`pick`). */
  const shown = (kind: 'bush' | 'flower') =>
    page.evaluate((kind) => {
      const w = (window as unknown as { __world3d: W3 }).__world3d;
      return w.scenery().filter((p) => p.kind === kind).map((p) => p.id).find((id) => {
        const r = w.drawn(kind, id);
        if (!r || r.top < 200 || r.top + r.height > innerHeight - 80 || r.left < 30 || r.left + r.width > innerWidth - 30) return false;
        const own = (y: number) => { const p = w.pick(r.left + r.width / 2, y); return !p || [p, ...p.also].some((t) => t.kind === kind && t.id === id); };
        return own(r.top + r.height / 2) && own(r.top + r.height - Math.min(6, r.height * 0.12));
      }) ?? null;
    }, kind);
  /** Thing (`kind`, `id`)'s middle or `base` (a few px up from its foot) as drawn at the tap (a care thing's art by its
   *  uid, a scenery thing's `drawn`), once a tap there is its own (the scene's chain claims a care thing, the tap areas
   *  pick the scenery): tapAt's aim. */
  const point: Aim<readonly [string, string, boolean]> = (w, [kind, id, base]) => {
    const W = w.__world3d, care = kind === 'rock' || kind === 'weed';
    const r = care ? W.care().find((c: { uid: string }) => c.uid === id)?.box : W.drawn(kind, id);
    if (!r?.width) return null;
    const x = r.left + r.width / 2, y = base ? r.top + r.height - Math.min(6, r.height * 0.12) : r.top + r.height / 2;
    const c = W.claim(x, y), p = c ? null : W.pick(x, y);
    const own = care ? c?.kind === 'care' && c.id === id : !c && (!p || [p, ...p.also].some((t: { kind: string; id: string }) => t.kind === kind && t.id === id));
    return own ? [x, y] : null;
  };
  const at = async (kind: string, id: string, cue: string, what: string) => {
    for (const base of [false, true]) {
      await cues(page, { drain: true });
      await tapAt(page, point, [kind, id, base] as const, { clear: null, mouse: true, message: `${what}'s ${base ? 'base' : 'middle'}, its own` });
      await expect.poll(() => page.evaluate((c) => (window as { __cues?: string[] }).__cues!.includes(c), cue), { message: `${what} at ${base ? 'its base' : 'its middle'}` }).toBe(true);
      await settled(page); // (its answer played out: a bush's jiggle, the drops)
    }
  };
  for (const [kind, cue] of [['bush', 'scene-bush'], ['flower', 'scene-water']] as const) {
    const id = await shown(kind);
    expect(id, kind).not.toBeNull();
    await at(kind, id!, cue, `${kind} ${id}`);
  }
  const rock = await onScreen('rock');
  expect(rock, 'the rock').not.toBeNull();
  await at('rock', rock!, 'scene-clonk', 'the rock');
  // a weed: pulled from a tap at its base
  const weeds = async () => (await careOut(page, 'weed')).length;
  const n = await weeds();
  const s = await onScreen('weed');
  if (s) {
    await tapAt(page, point, ['weed', s, true] as const, { clear: null, mouse: true, message: 'the weed’s base, its own' });
    await expect.poll(weeds).toBe(n - 1);
  }
  expect(await world<[number, number]>(page, 'mine')).toEqual(home);
});

test('a shell is a thumb’s size: a tap just beside its drawn edge picks it up', async ({ page }) => {
  await open(page);
  const shells = () => findCount(page, 'shell');
  await expect.poll(shells).toBeGreaterThan(0);
  const n = await shells();
  const b = spans((await findsOut(page, 'shell'))[0].box);
  await page.mouse.click(b.x, b.mid + Math.max(b.h / 2, 18)); // below its middle, at the edge of a 44px target
  await expect.poll(shells).toBe(n - 1);
});

test('?hit draws every tap target over the island', async ({ page }) => {
  await open(page, '&hit');
  await expect(page.locator('[data-hit-overlay] i').first()).toBeAttached();
  for (const kind of ['tree', 'bush', 'flower', 'rock', 'shell']) await expect(page.locator(`[data-hit-overlay] [data-hit-kind="${kind}"]`).first()).toBeAttached();
  // each at least 44px
  const small = await page.locator('[data-hit-overlay] i.own').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width < 43.5 || e.getBoundingClientRect().height < 43.5).length);
  expect(small).toBe(0);
});
