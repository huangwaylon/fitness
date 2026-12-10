// The high five's star (docs/design.md "Villager taps"): every tap on the partner flies the star from my villager to
// theirs on both phones, from the very first after the island opens, for its whole flight. It's the 3D island's own
// flourish (world3d/effects.ts `zap`: a star in code, unlit, warmed with the island): before, it was a lit model
// instance of the island's things, loaded on first use (the first high five after opening had none: it came after the
// flight was over) and drawn black (no normals, its colours ignored). Two tabs of the demo, its relay between them.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { is3d, loaded3d, quiet, tapOn } from './island.ts';

const q = (who: 'A' | 'B') => `?demo&date=${PINNED_DATE}${who === 'B' ? '&as=B' : ''}`;
type Live = { x: number; y: number; z: number; s: number };
type Fx3 = { live(name: string): Live[] };

/** Each frame from now till the time `until` sets (10 s at most): when (ms since the page's epoch: the same clock for
 *  both tabs), the zap's parts drawn (scale > 0) and where the first is. (The end comes from the tap's own time: a
 *  window counted from the watch's start ended before a tap that took long to land, its flight unseen.) */
const watch = (p: Page) =>
  p.evaluate(() => new Promise<{ t: number; n: number; x: number | null }[]>((done) => {
    const w = window as unknown as { __fx3: Fx3; __watchUntil?: number };
    const fx = w.__fx3, out: { t: number; n: number; x: number | null }[] = [];
    delete w.__watchUntil;
    const f = () => {
      const z = fx.live('zap');
      out.push({ t: performance.timeOrigin + performance.now(), n: z.length, x: z[0]?.x ?? null });
      const t = out[out.length - 1].t;
      if (out.length < 3 || (w.__watchUntil === undefined ? t - out[0].t < 10_000 : t < w.__watchUntil)) requestAnimationFrame(f);
      else done(out);
    };
    requestAnimationFrame(f);
  }));
const until = (p: Page, t: number) => p.evaluate((t) => ((window as unknown as { __watchUntil: number }).__watchUntil = t), t);
/** IslandScene's FIVE_MS: a tap on the partner while their last high five is under way does nothing. */
const FIVE_MS = 2400;

test('8 high fives in a row: each flies the star from mine to the partner on both phones, the first one too, for its whole flight', { tag: '@logic', annotation: { type: 'logic', description: 'drawn: a 0.5 s flight sampled frame by frame, which a software-GL frame of 0.5–1 s can’t show' } }, async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const open = async (who: 'A' | 'B') => {
    const p = await ctx.newPage();
    await p.goto(q(who));
    await p.waitForFunction(() => (window as unknown as { __world?: { state?: unknown } }).__world?.state);
    return p;
  };
  const a = await open('A'), b = await open('B');
  // (A taps, so A's tab in front, as its phone would be: B opened last left A behind, where WebKit throttles a tab's
  // timers, and A's FIVE_MS release (a timer) came late: high five 9's tap did nothing, the macOS hunt 12-10)
  await a.bringToFront();
  // both islands in and their opening beats over (B opened last: its models still loading and parsing held its frames
  // through high five 1's flight, the star missing in 11–17 of its mid-flight frames on B, 15 flaky runs in a day)
  for (const p of [a, b]) {
    expect(await is3d(p)).toBe(true);
    await quiet(p);
  }
  const mx = () => a.evaluate(() => (window as unknown as { __world: { mine(): [number, number] } }).__world.mine()[0]);
  const px = () => a.evaluate(() => (window as unknown as { __world: { partner(): [number, number] } }).__world.partner()[0]);
  // (8, was 20 since aba445712, the user's "sometimes don't appear": the gate's slowest test at 61 s, each round FIVE_MS
  // of wall time; 8 keep the first and a run in a row on every push, and the nightly hunt's ×3 repeats are the long
  // search, fitness-5e 12-10)
  for (let i = 0; i < 8; i++) {
    const [m0, p0] = [await mx(), await px()];
    const wa = watch(a), wb = watch(b);
    // (the tap's own time, in the page as its click comes: read before the click, Playwright's checks before it lands
    // (stable over two frames) put the flight ~0.1–0.2 s later on a loaded machine, and its first mid-flight frames
    // looked starless)
    await a.evaluate(() => document.addEventListener('click', () => ((window as unknown as { __tapAt: number }).__tapAt = performance.timeOrigin + performance.now()), { capture: true, once: true }));
    await tapOn(a, 'villager', 'partner');
    const tap = await a.evaluate(() => (window as unknown as { __tapAt: number }).__tapAt);
    await Promise.all([until(a, tap + 800), until(b, tap + 800)]);
    const [ra, rb] = await Promise.all([wa, wb]);
    for (const [who, r] of [['A', ra], ['B', rb]] as const) {
      const on = r.filter((f) => f.n > 0);
      expect(on.length, `high five ${i + 1}: the star on ${who}`).toBeGreaterThan(0);
      expect(Math.max(...r.map((f) => f.n)), `high five ${i + 1}: one star on ${who}`).toBe(1);
      // in every frame of its flight (0.52 s from the tap; B's from the tap's relay time, heard a moment later): the
      // frames between 0.16 and 0.44 s after the tap, whatever it took to come or a stall meanwhile (CI's first high
      // five holds a tab's frames ~0.5 s in the compositor, no script running: not the phones')
      const mid = r.filter((f) => f.t - tap > 160 && f.t - tap < 440);
      // (the report: each frame from the tap on as ms after it, and its star (+) or none (-); the star's first and last
      // frame; the longest gap between frames: a stall reads as a gap, a star missing as -s in steady frames)
      const ms = (f: { t: number }) => Math.round(f.t - tap);
      const seen = r.filter((f) => f.t >= tap).map((f) => `${ms(f)}${f.n ? '+' : '-'}`).join(' ');
      const gap = Math.max(0, ...r.slice(1).map((f, k) => Math.round(f.t - r[k].t)));
      const span = on.length ? `star ${ms(on[0])}–${ms(on[on.length - 1])} ms` : 'no star';
      expect(mid.filter((f) => f.n === 0).length, `high five ${i + 1}: frames without the star mid-flight on ${who} (${mid.length}); ${span}, longest frame gap ${gap} ms; frames: ${seen}`).toBe(0);
      // from my villager toward the partner's (each phone's x for the same two), where its flight was seen
      const xs = on.map((f) => f.x!);
      if (on[on.length - 1].t - on[0].t > 300) expect(Math.abs(xs[xs.length - 1] - xs[0]), `high five ${i + 1}: the star flew on ${who}`).toBeGreaterThan(Math.abs(p0 - m0) * 0.4);
    }
    // (one at a time: the next once this one's over on both, by the tap's own time: a fixed pause after the watch
    // put two taps under FIVE_MS apart when the first took long to land, the second's star never flown)
    // (the pages' epoch is the wall clock, this process's too)
    await expect.poll(() => Date.now(), { intervals: [100] }).toBeGreaterThan(tap + FIVE_MS + 300);
  }
  await ctx.close();
});

// Advisory (the drawn smoke: CI's software GL isn't the phones' Metal, docs/ops/testing.md): the star is drawn sharp,
// gold and whole, mid-flight: no texture to blur (geometry in its colours), or one at least as many pixels as it covers
// on the screen at the device's pixel ratio; and on the screenshot, its gold covers a star's size round where it is.
test('the high five\'s star is drawn sharp mid-flight: no texture smaller than it shows, its gold on the screen', { tag: '@render' }, async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(q('A'));
  await loaded3d(page);
  await quiet(page);
  // the high five's star as it flies, held up between the two for long enough to see (a software-GL frame is ~0.5 s,
  // its flight 0.52 s: the logic spec above times the flight itself)
  await page.evaluate(() => {
    const W = window as unknown as { __world: { mine(): [number, number]; partner(): [number, number] }; __world3d: { fx(k: string, x: number, z: number, l: number, o: object): void } };
    const [ax, az] = W.__world.mine(), [bx, bz] = W.__world.partner();
    W.__world3d.fx('zap', (ax + bx) / 2, (az + bz) / 2, 60, { ms: 8000 });
  });
  // in the page, frame by frame (no round trip between): the star at its size, two engine frames more (drawn at that
  // size), then the frames held where they are (the canvas keeps the last one drawn) while it's measured and shot, once
  // the engine's next ask for a frame is in the held list (its pacer keeps one ask out at a time, world3d/pace.ts: the
  // frame already asked for has run, drawn, so the star read is the star on the canvas). With a round trip each (a
  // raf-polled wait, two frames, the hold, the read), drawn at mbp3's load 40 the 8 s star had ended before it was read
  // (`live('zap')[0]` undefined), or a frame ran after the read, the shot a frame on: its gold short, 176 of 230, 12-10.
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const W = window as unknown as { __fx3: Fx3; __held?: FrameRequestCallback[]; __world3d: { stats(): { frames: number } } };
    const raf = window.requestAnimationFrame.bind(window), t0 = performance.now();
    let at = -1;
    const f = () => {
      const n = W.__world3d.stats().frames;
      if (at < 0 && W.__fx3.live('zap').some((p) => p.s > 10)) at = n;
      if (at >= 0 && n >= at + 2) {
        window.requestAnimationFrame = (cb) => ((W.__held ??= []).push(cb), 0);
        const held = () => (W.__held?.length ? done() : setTimeout(held, 20));
        return held();
      }
      if (performance.now() - t0 > 20_000) return fail(new Error(at < 0 ? 'the star never at its size' : 'no frames after it'));
      raf(f);
    };
    raf(f);
  }));
  const at = await page.evaluate(() => {
    const W = window as unknown as {
      __fx3: Fx3 & { maps(n: string): ([number, number] | null)[][] };
      __world3d: { client(x: number, z: number, l?: number): [number, number]; water(x: number, z: number): [number, number] };
    };
    const p = W.__fx3.live('zap')[0], lift = p.y - W.__world3d.water(p.x, p.z)[1];
    const c = W.__world3d.client(p.x, p.z, lift), up = W.__world3d.client(p.x + p.s, p.z, lift);
    return { c, r: Math.hypot(up[0] - c[0], up[1] - c[1]), maps: W.__fx3.maps('zap').flat(), dpr: devicePixelRatio };
  });
  const png = (await page.screenshot()).toString('base64');
  const gold = await page.evaluate(async ({ png, c, r }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const k = img.width / innerWidth, box = Math.ceil((r * 1.6 + 6) * k), cx = Math.round(c[0] * k), cy = Math.round(c[1] * k);
    const cv = document.createElement('canvas');
    cv.width = cv.height = box * 2;
    const g = cv.getContext('2d')!;
    g.drawImage(img, cx - box, cy - box, box * 2, box * 2, 0, 0, box * 2, box * 2);
    const d = g.getImageData(0, 0, box * 2, box * 2).data;
    let n = 0, x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < d.length; i += 4) {
      const [R, G, B] = [d[i], d[i + 1], d[i + 2]];
      if (R > 235 && G > 200 && B < 165) {
        n++;
        const x = (i / 4) % (box * 2);
        x0 = Math.min(x0, x), x1 = Math.max(x1, x);
      }
    }
    return { n, across: n ? (x1 - x0 + 1) / k : 0, k };
  }, { png, c: at.c, r: at.r });
  console.log(`the star mid-flight: radius ${at.r.toFixed(1)} px, ${gold.n} gold device px, ${gold.across.toFixed(1)} px across; maps ${JSON.stringify(at.maps)}`);
  // a texture (none now) at least as big as the star shows at the device's pixel ratio
  for (const m of at.maps) if (m) expect(Math.min(...m), 'its texture covers its pixels').toBeGreaterThanOrEqual(at.r * 2 * at.dpr);
  // its gold there, about a star's size (as wide as its radius at least: its points)
  expect(gold.n, 'its gold on the screen').toBeGreaterThan(at.r * at.r * gold.k * gold.k * 0.15);
  expect(gold.across, 'its gold across').toBeGreaterThan(at.r);
});
