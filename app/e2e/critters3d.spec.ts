// The critters on the 3D island never pop (the user: "they'll suddenly flash in and flash out. They should fade in,
// and fade out, and swim away fast with a wiggle if escaping. They should also nudge the ball when being baited";
// docs/design.md "Fishing"): a fish's shadow and a bug fade in where they come (an opacity ramp and a slight scale-up,
// world3d/things.ts) and out where they go; they move smoothly (no jump between frames, glide.ts); my cast's fish turns
// to the float and each nibble is its nose touching it; scared, it darts off fast and fades as it goes. The game's state
// says where each model is (__world3d.where: its spot, its fade, its scale), sampled every frame in the page.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { castIn, float, is3d, w3 } from './island.ts';
import { FPS } from '../src/lib/ui-state/frameRate.ts';

test.use({ viewport: { width: 393, height: 852 } });

type Sample = { t: number; x: number; z: number; fade: number; scale: number; hidden: boolean; line?: boolean } | null;
type Fx3 = { log(): { kind: string; t: number; size?: number }[] };

/** The id of the first model `prefix`N there is (polled). */
async function modelId(page: Page, prefix: string): Promise<string> {
  const find = () => w3(page, new Function('w', `for (let n = 0; n < 400; n++) if (w.where('${prefix}' + n)) return '${prefix}' + n; return null;`) as (w: unknown) => string | null);
  await expect.poll(find, { timeout: 30_000, message: `a model ${prefix}N` }).not.toBeNull();
  return (await find())!;
}

/** `id`'s spot, fade and scale every frame drawn for `ms` (in the page: a sample from the test would skip frames). */
const sample = (page: Page, id: string, ms: number) => page.evaluate(([id, ms]) => new Promise<Sample[]>((ok) => {
  const w = (window as unknown as { __world3d: { where(id: string): { x: number; z: number; fade: number; scale: number; hidden: boolean } | null; stats(): { frames: number } } }).__world3d;
  const out: Sample[] = [], t0 = performance.now();
  let drawn = -1;
  const frame = () => {
    const p = w.where(id), n = w.stats().frames;
    if (n !== drawn) out.push(p && { t: performance.now() - t0, x: p.x, z: p.z, fade: p.fade, scale: p.scale, hidden: p.hidden, line: !!(window as unknown as { __fish: { line(): { under: boolean } | null } }).__fish.line()?.under });
    drawn = n;
    if (performance.now() - t0 < ms) requestAnimationFrame(frame);
    else ok(out);
  };
  frame();
}), [id, ms] as const);

/** The first model `prefix`N's spot, fade and scale every frame from the frame it comes for `ms` after, sampled in the
 *  page from its start (called before the page opens; the returned function waits for the samples). Not from after
 *  is3d's loaded(): the island's models can be in before it (the KTX2 textures read back), a fish ~0.77 faded in by
 *  then on a busy runner; a poll from the test found it late too. */
async function sampleFirst(page: Page, prefix: string, ms: number): Promise<() => Promise<Sample[]>> {
  await page.addInitScript(([prefix, ms]) => {
    type W = { where(id: string): { x: number; z: number; fade: number; scale: number; hidden: boolean } | null; stats(): { frames: number; at: number } };
    const g = window as unknown as { __world3d?: W; __first?: { out: unknown[]; done: boolean; error?: string } };
    const box = (g.__first = { out: [] as unknown[], done: false } as { out: unknown[]; done: boolean; error?: string });
    const start = performance.now();
    let id: string | null = null, t0 = 0, drawn = -1;
    const frame = () => {
      const w = g.__world3d;
      if (!id) {
        for (let n = 0; w && n < 400 && !id; n++) if (w.where(prefix + n)) id = prefix + n;
        if (!id) return performance.now() - start > 60_000 ? ((box.error = `no model ${prefix}N`), (box.done = true)) : void requestAnimationFrame(frame);
        t0 = w!.stats().at;
      }
      // (the engine's frame time, not this callback's: a busy runner's ticks put them a tick apart, a speed off by it)
      const p = w!.where(id), st = w!.stats(), n = st.frames;
      if (n !== drawn) box.out.push(p && { t: st.at - t0, x: p.x, z: p.z, fade: p.fade, scale: p.scale, hidden: p.hidden });
      drawn = n;
      if (st.at - t0 < ms) requestAnimationFrame(frame);
      else box.done = true;
    };
    requestAnimationFrame(frame);
  }, [prefix, ms] as const);
  return async () => {
    await page.waitForFunction(() => (window as unknown as { __first?: { done: boolean } }).__first?.done, null, { timeout: 90_000 });
    const box = await page.evaluate(() => (window as unknown as { __first: { out: Sample[]; error?: string } }).__first);
    if (box.error) throw new Error(box.error);
    return box.out;
  };
}

/** The biggest move between two frames drawn (u), as speed in u per 60th of a second (a slow frame of a busy runner
 *  moves it further: speed, not a jump). The game draws at most 30 a second (ui-state/frameRate.ts, its due(): ~27 ms
 *  apart at the least) and the samplers keep only frames it drew (its frame count moved): a 30th's move seen a
 *  60th after the last (the page's rAF and the engine's in either order) is still one frame's, not twice the speed. */
const maxStep = (s: Sample[]) => {
  let m = 0;
  // (one faded out to nothing has no spot)
  const on = (p: Sample): p is NonNullable<Sample> => !!p && p.fade > 0;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1], b = s[i];
    if (on(a) && on(b)) m = Math.max(m, (Math.hypot(b.x - a.x, b.z - a.z) * (1000 / 60)) / Math.max(1000 / FPS, b.t - a.t));
  }
  return m;
};

/** How long its fade took to come in whole (ms), from its first frame shown: a pop is one frame; things.ts's fade-in
 *  takes FADE_IN_MS (600). (Its first frame shown may come late, half faded in already, under a busy runner: the
 *  time it then still takes, not where it starts, says it faded.) */
const fadeInMs = (shown: NonNullable<Sample>[]) => (shown.find((p) => p.fade >= 0.99)?.t ?? Infinity) - shown[0].t;

/** A ramp: from under `lo` to over `hi` (or back), through at least `n` frames between. */
const ramps = (fades: number[], n = 3) => fades.filter((f) => f > 0.05 && f < 0.95).length >= n;

test('a fish shadow fades in where it comes and swims smoothly: never a jump between frames', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: frame-by-frame smoothness, and drawn under software GL the ambience runs at 2 frames a second' } }, async ({ page }) => {
  const first = await sampleFirst(page, 'fish-sea-', 4000);
  await page.goto(`?demo&visitor=none&critter=fish&date=${PINNED_DATE}`);
  expect(await is3d(page)).toBe(true);
  const s = await first();
  const shown = s.filter((p): p is NonNullable<Sample> => !!p && !p.hidden);
  // faded in: from (nearly) nothing, through the frames of a ramp, to whole; a slight scale-up with it
  expect(shown[0].fade).toBeLessThan(0.75);
  expect(fadeInMs(shown)).toBeGreaterThan(150);
  expect(ramps(shown.map((p) => p.fade))).toBe(true);
  expect(shown.at(-1)!.fade).toBe(1);
  // (the scale-up in step with the fade, things.ts 85% at nothing: under 0.75 faded in is under 0.97 scaled; 0.95 asked
  // for under 0.67, so a first frame a loaded runner showed 0.69 in, within the fade's own allowance, failed it)
  expect(shown[0].scale).toBeLessThan(0.97);
  expect(shown.at(-1)!.scale).toBeCloseTo(1, 2);
  // it swims (moved), and smoothly: no frame jumps it more than a few units (its head swinging round as it turns about
  // its middle)
  expect(Math.hypot(shown.at(-1)!.x - shown[0].x, shown.at(-1)!.z - shown[0].z)).toBeGreaterThan(2);
  expect(maxStep(s)).toBeLessThan(8);
});

// A fish's model stands by its nose, its middle in its water: the water's height is its middle's. A sea fish off the
// back beach beside the clifftop, facing the cliff (its nose over the clifftop's stream tier, 40.7 up), was drawn in
// the sky till its first swim, then dropped to the sea in one frame (the user's world, 2026-11-16). The hook's dice
// seeded `c32` (critters.svelte.ts `&dice=`): its fish comes at one spot off the back beach by the left-hand cliff,
// facing it, and holds it (ambient life off's `swim=still`).
test("a sea fish facing the cliff stays in the sea: every frame from its first under the sea's surface", { tag: '@logic' }, async ({ page }) => {
  await page.addInitScript(() => {
    type W = { where(id: string): { x: number; y: number; z: number } | null; water(x: number, z: number): [number, number]; stats(): { frames: number; at: number }; go(z: number, k: number, x: number): void; client(x: number, z: number): [number, number]; view(): { camZ: number } };
    const g = window as unknown as { __world3d?: W; __ys: [number, number][]; __step(): boolean };
    g.__ys = [];
    let drawn = -1, t0 = 0, moved = false;
    // every frame drawn from its first for 3 s (past its first swims; the engine's frame time): its height, and the
    // water's at its nose (where its model stands); true once done (stepped by the test's waitForFunction, every rAF)
    g.__step = () => {
      const w = g.__world3d, p = w?.where('fish-sea-1'), st = w?.stats();
      // (the camera on the back beach's left end from the first frame: the hook's fish comes in view)
      if (w && st && st.frames > 0 && !moved) {
        moved = true;
        let best: [number, number] | null = null;
        for (let z = 900; z <= 1700; z += 20) {
          w.go(z, 1.8, -60);
          const d = Math.abs(w.client(-60, 1560)[1] - innerHeight * 0.55);
          if (!best || d < best[1]) best = [w.view().camZ, d];
        }
        w.go(best![0], 1.8, -60);
      }
      if (p && st && (p.x || p.z) && st.frames !== drawn) {
        g.__ys.push([p.y, w!.water(p.x, -p.z)[0]]);
        t0 ||= st.at;
        drawn = st.frames;
      }
      return !!t0 && st!.at - t0 >= 3000;
    };
  });
  await page.goto(`?demo&visitor=none&critter=fish&coast=back&dice=c32&date=${PINNED_DATE}`);
  await page.waitForFunction(() => (window as unknown as { __step(): boolean }).__step(), null, { polling: 'raf', timeout: 30_000 });
  expect(await is3d(page)).toBe(true);
  const ys = await page.evaluate(() => (window as unknown as { __ys: [number, number][] }).__ys);
  const sea = await page.evaluate(() => (window as unknown as { __world3d: { water(x: number, z: number): [number, number] } }).__world3d.water(0, 2000)[0]);
  // (the case: its nose over the clifftop's water)
  expect(ys[0][1], 'its nose over the clifftop').toBeGreaterThan(sea + 20);
  // every frame in the sea: under its surface, 2.5 under it or over the seabed
  for (const [y] of ys) {
    expect(y).toBeLessThanOrEqual(sea);
    expect(y).toBeGreaterThan(sea - 2.6);
  }
});

// The same in fresh water: a river's and a pond's fish in theirs, at the water's height at its middle every frame, its
// nose over a bank or not (it jumped ~3.5 u as its nose crossed one).
for (const water of ['river', 'pond'] as const)
  test(`a ${water} fish at its water's height, read at its middle, every frame`, { tag: '@logic' }, async ({ page }) => {
    await page.addInitScript(() => {
      type W = { where(id: string): { x: number; y: number; z: number } | null; water(x: number, z: number): [number, number]; stats(): { frames: number; at: number } };
      const g = window as unknown as { __world3d?: W; __fish?: { fish(): { id: string; x: number; z: number }[] }; __ys: [number, number][]; __step(): boolean };
      g.__ys = [];
      let drawn = -1, t0 = 0;
      g.__step = () => {
        const w = g.__world3d, f = g.__fish?.fish()[0], p = f && w?.where(f.id), st = w?.stats();
        // (its height, and the water's at its middle)
        if (f && p && st && (p.x || p.z) && st.frames !== drawn) {
          g.__ys.push([p.y, w!.water(f.x, f.z)[0]]);
          t0 ||= st.at;
          drawn = st.frames;
        }
        return !!t0 && st!.at - t0 >= 4000;
      };
    });
    await page.goto(`?demo&visitor=none&critter=${water}&date=${PINNED_DATE}`);
    await page.waitForFunction(() => (window as unknown as { __step(): boolean }).__step(), null, { polling: 'raf', timeout: 30_000 });
    expect(await is3d(page)).toBe(true);
    const ys = await page.evaluate(() => (window as unknown as { __ys: [number, number][] }).__ys);
    expect(ys.length).toBeGreaterThan(5);
    for (const [y, top] of ys) {
      expect(y).toBeLessThanOrEqual(top + 0.01);
      expect(y).toBeGreaterThan(top - 2.6);
    }
  });

/** The fishing flow up to my float waiting on the water, the fish swimming up to it (fishing3d.spec's start). */
async function castAtFish(page: Page): Promise<string> {
  // (till a shadow notices the float: the one shadow wanders, and on a loaded runner it had swum out of NOTICE_U before
  // the float landed, so it waited 15 s for a bite that never came, 1 in 3 in the macOS hunt, 12-10. What these tests
  // watch begins at the notice, so a cast nothing noticed is cast again, from a fresh island)
  for (let i = 0; ; i++) {
    await page.goto(`?demo&visitor=none&critter=fish&date=${PINNED_DATE}`);
    expect(await is3d(page)).toBe(true);
    const id = await modelId(page, 'fish-sea-');
    // my villager on the beach by the shadow (NH casts from where it stands), and a tap by it
    await castIn(page, 'sea');
    await expect.poll(() => float(page), { timeout: 5000 }).toBe('wait');
    const noticed = () => page.evaluate(() => !!(window as unknown as { __fish: { line(): { fish: string | null } | null } }).__fish.line()?.fish);
    if (await expect.poll(noticed, { timeout: 8000 }).toBe(true).then(() => true, () => i === 2)) return id;
  }
}

test('baited: the fish turns to the float, and each nibble is its nose touching it (backed off between)', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: a nibble (the nose at the float for ~250 ms) sampled frame by frame, which a software-GL frame of 0.5–1 s can’t show' } }, async ({ page }) => {
  test.setTimeout(120_000);
  // (a fish may bite without a nibble, as in NH: then once more)
  for (let i = 0; ; i++) if ((await baited(page)) || i === 3) break;
});

/** One cast's nibbles checked; false when the fish bit with none. */
async function baited(page: Page): Promise<boolean> {
  const id = await castAtFish(page);
  // every frame till the bite: the nose (the model's spot: the shadow's head) to the float, and the nibbles' times
  const s = await page.evaluate((id) => new Promise<{ t: number; d: number }[]>((ok) => {
    const w = (window as unknown as { __world3d: { where(id: string): { x: number; z: number; hidden: boolean } | null; stats(): { frames: number } } }).__world3d;
    const out: { t: number; d: number }[] = [];
    let drawn = -1;
    const frame = () => {
      const f = w.where(id), b = w.where('bobber'), n = w.stats().frames, fresh = n !== drawn;
      drawn = n;
      if (fresh && f && b && !f.hidden && !b.hidden) out.push({ t: performance.now(), d: Math.hypot(f.x - b.x, f.z - b.z) });
      const l = (window as unknown as { __fish: { line(): { under: boolean } | null } }).__fish.line();
      if (!l || l.under) ok(out);
      else requestAnimationFrame(frame);
    };
    frame();
  }), id);
  const nibbles = await page.evaluate(() => (window as unknown as { __fx3: Fx3 }).__fx3.log().filter((e) => e.kind === 'ripple' && e.size === 0.7).map((e) => e.t));
  if (!nibbles.length) return false;
  // each nibble: the nose at the float (within a unit) in the ~200 ms round its dip
  for (const n of nibbles) {
    const near = s.filter((p) => p.t >= n - 30 && p.t <= n + 250).map((p) => p.d);
    expect(Math.min(...near), `the nibble at ${Math.round(n)}`).toBeLessThan(1);
  }
  // and between them backed off a little (not glued to it), never far (it stays with the float)
  const settled = s.filter((p) => p.t > nibbles[0] + 450 && nibbles.every((n) => p.t < n - 30 || p.t > n + 450)).map((p) => p.d);
  if (settled.length) {
    expect(Math.max(...settled)).toBeGreaterThan(1.5);
    expect(Math.max(...settled)).toBeLessThan(6);
  }
  expect(maxStep(s.map((p) => ({ t: p.t, x: p.d, z: 0, fade: 1, scale: 1, hidden: false })))).toBeLessThan(4);
  return true;
}

test('a missed bite: the fish darts away fast with a wiggle, fading as it goes', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: frame-by-frame smoothness, and drawn under software GL the ambience runs at 2 frames a second' } }, async ({ page }) => {
  test.setTimeout(90_000); // (castAtFish: up to three casts)
  const id = await castAtFish(page);
  await expect.poll(() => float(page), { timeout: 15_000 }).toBe('bite');
  // no tap: once the bite's window is over it's scared off (the float back up, waiting: NH): every frame from the bite on
  const all = await sample(page, id, 3400);
  const from = all.findIndex((p) => !!p && !p.line);
  expect(from).toBeGreaterThan(0);
  const s = all.slice(from), seen = s.filter((p): p is NonNullable<Sample> => !!p);
  // it fades out over frames (not gone in one), and is gone at the end
  expect(seen[0].fade).toBeGreaterThan(0.6);
  expect(ramps(seen.map((p) => p.fade))).toBe(true);
  expect(s.at(-1) === null || s.at(-1)!.fade === 0).toBe(true);
  // fast: over 30u a second while it's seen (a dawdle's 40u takes 2.5–6 s), smoothly
  const left = seen.filter((p) => p.fade > 0), [a, b] = [left[0], left.at(-1)!];
  expect((Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t)) * 1000).toBeGreaterThan(30);
  // (it turns tail and bolts: its head swings round over its body's length as it darts, ~90u in its first quarter
  // second, slowing; a jump would be all of that in one frame)
  expect(maxStep(s)).toBeLessThan(25);
});

test('a bug fades in where it comes, moves smoothly, and fades out where it goes (never popped)', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: frame-by-frame smoothness, and drawn under software GL the ambience runs at 2 frames a second' } }, async ({ page }) => {
  const first = await sampleFirst(page, 'bug-', 2500);
  await page.goto('?demo&visitor=none&critter=common-butterfly&date=2026-05-04T11:00');
  expect(await is3d(page)).toBe(true);
  const s = await first();
  const id = await modelId(page, 'bug-');
  const shown = s.filter((p): p is NonNullable<Sample> => !!p && !p.hidden);
  expect(shown[0].fade).toBeLessThan(0.75);
  expect(fadeInMs(shown)).toBeGreaterThan(150);
  expect(ramps(shown.map((p) => p.fade))).toBe(true);
  expect(shown.at(-1)!.fade).toBe(1);
  expect(shown[0].scale).toBeLessThan(0.97); // (in step with its fade, as the fish's)
  expect(maxStep(s)).toBeLessThan(12);
  // netted (a tap on it where it's drawn): gone from the island, its model fades out where it was
  const [bx, by] = await w3(page, new Function('w', `return w.modelAt('${id}');`) as (w: unknown) => number[]);
  await page.mouse.click(bx, by);
  const out = await sample(page, id, 2500);
  const going = out.filter((p): p is NonNullable<Sample> => !!p);
  expect(going.length).toBeGreaterThan(2);
  expect(ramps(going.map((p) => p.fade))).toBe(true);
  expect(out.at(-1) === null || out.at(-1)!.fade === 0).toBe(true);
});
