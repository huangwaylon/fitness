// The island in 3D (docs/decisions.md "The island in 3D"): the island is its canvas, a tap on open
// lawn walks my villager, one finger scrolls along the island only (z, never x), two pinch the zoom, and /world3d (the
// POC's address) opens it.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { openRewards } from './hud.ts';
import { fxSince, islandUp, islandURL, lawnTap, loaded3d, pageNow, quiet, tapAt, tapOn, type W3 as W3Probe } from './island.ts';
import { BACK_TREES, tieredOps } from '../src/lib/components/world3d/tiered.cases.ts';

type W3 = {
  xRoom(k?: number): number;
  zoomRange(): { min: number; def: number; max: number };
  ground(cx: number, cy: number): { x: number; z: number } | null;
  stats(): { frames: number; calls: number; tris: number; dpr: number; loading: number; fps: number };
  loaded(): boolean;
  view(): { camZ: number; zoom: number; pitch: number; camX: number };
  limits(): { min: number; max: number };
  client(x: number, z: number, lift?: number): [number, number];
  go(z: number, k?: number, x?: number): void;
  ktx2(): { kept: number; made: number; fail: number; webp: number; off: boolean; target: string | null };
};
const w3 = <R,>(page: Page, fn: (w: W3) => R) => page.evaluate(`(${fn.toString()})(window.__world3d)`) as Promise<R>;
const ready = (page: Page) => loaded3d(page);
const Q = `demo&date=${PINNED_DATE}`;

test('the island draws in 3D and a tap on the lawn walks my villager', { tag: '@render' }, async ({ page }) => {
  test.setTimeout(60_000);
  const scripts: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('.js')) scripts.push((await r.text().catch(() => '')).includes('WebGLRenderer') ? 'three' : 'other');
  });
  await page.goto(`?${Q}`);
  // (the 3D island's chunk and its first models: under CI's software GL beside other drawn tests, more than 5 s)
  await expect(page.locator('canvas[data-w3d]')).toBeVisible({ timeout: 30_000 });
  await ready(page);
  expect(scripts).toContain('three');
  await expect(page.locator('.if-scene[data-3d]')).toBeVisible();
  // (drawn the frame after its first placing is in: till then the launch holds it all back, hold.ts launchHeld)
  // (the launch's hold, drawn under software GL beside other drawn tests: past the 5 s default, as the canvas above)
  await expect.poll(() => w3(page, (w) => w.stats().calls), { timeout: 30_000 }).toBeGreaterThan(10);
  const s = await w3(page, (w) => w.stats());
  expect(s.dpr).toBeLessThanOrEqual(2);
  // the models' textures (the homes', the villagers' and the players' too) from their KTX2, transcoded in the worker
  // under the CSP (world3d/ktx2.ts), none from a WebP
  const k = await w3(page, (w) => w.ktx2());
  expect(k.made + k.kept).toBeGreaterThan(20);
  expect([k.fail, k.webp, k.off]).toEqual([0, 0, false]);

  // a tap on open lawn between the villagers' homes and the stream (near world 200, 300) walks mine there
  // (once the island's opening is over, its own state: drawn on a loaded machine, the page's main thread was held ~10 s
  // after its first models came in, and a tap before then had its walk's 10 s poll spent inside that stall, the walk
  // done just after: "~98 u", 7 of 15 at mbp3's load 44, 12-10)
  await quiet(page);
  const { at: [lx, lz], x, y } = await lawnTap(page, 200, 300);
  await expect.poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.matches('.stage'), [x, y])).toBe(true);
  await page.mouse.click(x, y);
  await expect.poll(async () => {
    const [ax, az] = await page.evaluate(() => (window as unknown as { __world: { mine(): [number, number] } }).__world.mine());
    return Math.hypot(ax - lx, az - lz);
  }, { timeout: 10_000 }).toBeLessThan(14);
});

/** A touch gesture in the page (gestures.ts reads pointer events): each frame the fingers' points, ~16 ms apart, in one
 *  evaluate (CI's software GL takes about a second for each CDP touch event: a drag of them ran a test out). `up`: the
 *  fingers lift after the last frame (at once: a fling if they were moving; `still`: after a rest, no fling); else they
 *  stay down for `lift()`. */
const touches = (page: Page, frames: [number, number][][], up = true, still = false) => page.evaluate(async ({ frames, up, still }) => {
  const W = window as unknown as { __touch?: { el: Element; ids: number[]; at: [number, number][] } };
  const ev = (type: string, el: Element | Window, id: number, [x, y]: [number, number]) =>
    el.dispatchEvent(new PointerEvent(type, { pointerId: 10 + id, pointerType: 'touch', isPrimary: id === 0, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true }));
  const el = document.elementFromPoint(...frames[0][0])!;
  const ids = frames[0].map((_, i) => i);
  for (const i of ids) ev('pointerdown', el, i, frames[0][i]);
  for (const f of frames.slice(1)) {
    await new Promise((r) => setTimeout(r, 16));
    for (const i of ids) ev('pointermove', el, i, f[i]);
  }
  W.__touch = { el, ids, at: frames[frames.length - 1] };
  if (up && still) await new Promise((r) => setTimeout(r, 120));
  if (up) for (const i of ids) ev('pointerup', el, i, frames[frames.length - 1][i]);
}, { frames, up, still });
const lift = (page: Page) => page.evaluate(() => {
  const t = (window as unknown as { __touch: { el: Element; ids: number[]; at: [number, number][] } }).__touch;
  for (const i of t.ids) t.el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 10 + i, pointerType: 'touch', clientX: t.at[i][0], clientY: t.at[i][1], bubbles: true, cancelable: true }));
});
const line = (n: number, f: (i: number) => [number, number][]) => Array.from({ length: n + 1 }, (_, i) => f(i));
/** The camera at rest (its own: a villager wandering by doesn't keep it waiting). */
const idle = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as { __world3d: { camStill(): boolean } }).__world3d.camStill()), { timeout: 20_000 }).toBe(true);

test('the 3D camera: at the default zoom one finger scrolls along the island only, two pinch the zoom, nothing else moves it', { tag: '@smoke' }, async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`?${Q}`);
  await ready(page);
  const { min, max } = await w3(page, (w) => w.limits());
  expect(max).toBeGreaterThan(min + 200);
  expect((await w3(page, (w) => w.view())).camZ).toBeCloseTo(min, 0);
  // a diagonal drag: down the screen (into the island) and sideways; the camera's x never moves (the island stays centred)
  const [cx0] = await w3(page, (w) => w.client(195, 400));
  await touches(page, line(6, (i) => [[120 + i * 20, 420 + i * 28]]));
  await idle(page);
  const after = await w3(page, (w) => w.view());
  expect(after.camZ).toBeGreaterThan(min + 60);
  expect(after.zoom).toBeCloseTo(1, 3);
  const [cx1] = await w3(page, (w) => w.client(195, 400));
  expect(Math.abs(cx1 - cx0)).toBeLessThan(0.5);
  // a pinch apart zooms in, and stays a pinch (no scroll) though its fingers drift down together
  const z1 = after.camZ;
  await touches(page, line(5, (i) => [[150 - i * 12, 400 + i * 4], [240 + i * 12, 420 + i * 4]]), true, true);
  await idle(page);
  const pinched = await w3(page, (w) => w.view());
  expect(pinched.zoom).toBeGreaterThan(1.2);
  expect(Math.abs(pinched.camZ - z1)).toBeLessThan(80);
  // still: nothing moves it
  await page.waitForTimeout(600); // (proving the camera stays put)
  expect((await w3(page, (w) => w.view())).camZ).toBeCloseTo(pinched.camZ, 1);
});

test('the 3D camera zoomed in: one finger pans sideways too, held over the island; out past the default it rests, centred, springing back only past the whole land', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`?${Q}`);
  await ready(page);
  const drag = async (x0: number, dx: number, n: number) => {
    await touches(page, line(n, (i) => [[x0 + i * dx, 500]]), true, true);
    await idle(page);
  };
  // zoomed in, a sideways drag pans x (with the finger: the view moves right as it goes left), as far as the room lets it
  await w3(page, (w) => w.go(300, 1.5));
  expect(await w3(page, (w) => w.xRoom())).toBeGreaterThan(5);
  await drag(300, -30, 4);
  const panned = await w3(page, (w) => ({ ...w.view(), room: w.xRoom() }));
  expect(panned.camX).toBeGreaterThan(195 + 5);
  expect(panned.camX).toBeLessThanOrEqual(195 + panned.room + 0.01);
  // far past the edge: held at the island plus its sea margin
  await drag(380, -90, 4);
  const edge = await w3(page, (w) => ({ ...w.view(), room: w.xRoom() }));
  expect(edge.camX).toBeCloseTo(195 + edge.room, 1);

  // the widest: the whole land (450 u, the demo's) and a little sea (the user, 2026-11-25)
  const range = await w3(page, (w) => w.zoomRange());
  expect(range.min).toBeCloseTo(420 / (450 + 48), 4);
  expect([range.def, range.max]).toEqual([1, 3.2]);
  // a pinch together far past the widest: it gives (under it while held), x centred; let go, it springs back to the
  // widest, centred
  await touches(page, line(5, (i) => [[60 + i * 24, 420], [330 - i * 24, 440]]), false);
  const held = await w3(page, (w) => w.view());
  expect(held.zoom).toBeLessThan(range.min);
  expect(held.zoom).toBeGreaterThan(range.min / 1.1);
  expect(held.camX).toBeCloseTo(195, 3);
  await lift(page);
  await idle(page);
  const back = await w3(page, (w) => w.view());
  expect(back.zoom).toBeCloseTo(range.min, 4);
  expect(back.camX).toBeCloseTo(195, 4);
  // a little apart from there: it rests where it's let go (the camera still: no spring back under way), between the
  // widest and the default
  await touches(page, line(4, (i) => [[140 - i, 430], [260 + i, 430]]), true, true);
  await idle(page);
  const rest = await w3(page, (w) => w.view());
  expect(rest.zoom).toBeGreaterThan(range.min + 0.02);
  expect(rest.zoom).toBeLessThan(1);
  // and there (as at the default) a sideways drag moves nothing sideways
  await drag(300, -30, 4);
  expect((await w3(page, (w) => w.view())).camX).toBeCloseTo(195, 4);

  // fully in (the user: "increase the maximum zoom level"): 3.2, about 1.8× closer than the old 1.8; the pitch lower
  // still, more room sideways but the view still over the island, and a tap's ground point where it is
  const at15 = await w3(page, (w) => (w.go(400, 1.5), { ...w.view(), room: w.xRoom() }));
  const close = await w3(page, (w) => (w.go(400, 10), { ...w.view(), room: w.xRoom() }));
  expect(close.zoom).toBeCloseTo(3.2, 4);
  expect(close.pitch).toBeLessThan(at15.pitch);
  expect(close.room).toBeGreaterThan(at15.room);
  const mid = await w3(page, (w) => w.ground(196, 420));
  expect(mid && Number.isFinite(mid.x) && Number.isFinite(mid.z)).toBe(true);
  await w3(page, (w) => w.go(400, 3.2, 1000));
  const side = await w3(page, (w) => ({ ...w.view(), room: w.xRoom() }));
  expect(side.camX).toBeCloseTo(195 + side.room, 1);
});

test('the 3D camera zoomed in scrolls to the very back of a tiered island: its last row’s trees in view, tops and all', async ({ page }) => {
  // (the record's shape, tiers up to the highest at its back, cedars on its last two rows: tiered.cases.ts)
  await page.addInitScript((ops) => localStorage.setItem('island-demo.layout', ops), JSON.stringify(tieredOps()));
  await page.goto(`?${Q}`);
  await ready(page);
  // a wide pinch apart: fully in
  await touches(page, line(6, (i) => [[175 - i * 22, 430], [215 + i * 22, 430]]), true, true);
  await idle(page);
  expect((await w3(page, (w) => w.view())).zoom).toBeGreaterThan(2.8);
  // one finger flung down the screen, again and again, till the far end holds it
  let z = -1;
  for (let n = 0; n < 12; n++) {
    await touches(page, line(4, (i) => [[200, 200 + i * 120]]));
    await idle(page);
    const v = await w3(page, (w) => w.view());
    if (Math.abs(v.camZ - z) < 0.5) break;
    z = v.camZ;
  }
  const end = await w3(page, (w) => ({ ...w.view(), lim: w.limits() }));
  expect(end.camZ).toBeCloseTo(end.lim.max, 0);
  // the last row's cedars: drawn, their feet on screen, their tops under the HUD
  const hud = await page.evaluate(() => document.querySelector('.ribbon-wrap')!.getBoundingClientRect().bottom);
  const trees = await page.evaluate((pre) => {
    const w = window as unknown as { __world3d: W3 & { where(id: string): { hidden: boolean } | null }; __layout: { ids(k: string): string[]; pos(id: string): [number, number] } };
    return w.__layout.ids('cedar').filter((id) => id.startsWith(pre) && id.endsWith('-77')).map((id) => {
      const [x, z] = w.__layout.pos(id);
      return { id, x, feet: w.__world3d.client(x, z, 0)[1], top: w.__world3d.client(x, z, 120)[1], hidden: w.__world3d.where(id)?.hidden ?? true };
    });
  }, BACK_TREES);
  expect(trees.length).toBe(7);
  const onScreen = trees.filter((t) => t.x > end.camX - 60 && t.x < end.camX + 60);
  expect(onScreen.length).toBeGreaterThan(0);
  for (const t of onScreen) {
    expect(t.hidden, t.id).toBe(false);
    expect(t.feet, t.id).toBeLessThan(852);
    expect(t.top, t.id).toBeGreaterThan(hud);
  }
});

test('the 3D camera backs off with the terrain: the pivot’s row as wide on the upper tier as below it', async ({ page }) => {
  await page.goto(`?${Q}`);
  await ready(page);
  // (zoomed fully in, where the 40 u tier is ~10 % of the camera's distance; the pivot PIVOT_DROP below the middle)
  const across = (z: number) => page.evaluate((z) => {
    const w = (window as unknown as { __world3d: W3 }).__world3d;
    w.go(z, 3.2, 195);
    const r = document.querySelector('canvas[data-w3d]')!.getBoundingClientRect(), y = r.top + r.height * 0.66;
    const a = w.ground(r.left + 2, y), b = w.ground(r.right - 2, y);
    return a && b ? Math.hypot(b.x - a.x, b.z - a.z) : NaN;
  }, z);
  // (the demo's upper tier is short, z 1470…1650, its blurred lift 34 of 43 at its middle: within ~2 %; ~10 % unlifted)
  const low = await across(300), high = await across(1570);
  expect(Math.abs(high / low - 1)).toBeLessThan(0.03);
});

test('/world3d, the POC\'s address, opens the island', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`world3d/?${Q}`);
  await expect(page).toHaveURL(islandURL('demo'));
  await ready(page);
});

/** The room's texture files a page asked for: the WebP fallbacks' index and packs, KTX2 packs, a home's loose WebP. */
function texAsks(page: Page) {
  const asked: string[] = [];
  page.on('request', (r) => {
    const m = /\/room\/(tex\/(?:webp[.-][^/]+|[^/]+\.ktx2p)|homes\/[^/]+\.webp)/.exec(r.url());
    if (m) asked.push(m[1].replace(/\?.*/, ''));
  });
  return {
    index: () => asked.filter((a) => /^tex\/webp\.[0-9a-f]{8}\.json$/.test(a)).length,
    packs: () => new Set(asked.filter((a) => /^tex\/webp-[a-z0-9]+-\d+\.[0-9a-f]{8}\.pak$/.test(a))).size,
    ktx2: () => asked.filter((a) => a.endsWith('.ktx2p')).length,
    loose: () => asked.filter((a) => a.startsWith('homes/'))
  };
}

test('no KTX2 (?ktx2=0): the island\'s models and homes draw their WebPs, from the WebP fallbacks\' packs (the models carry none: scripts/glb-webp.ts)', { tag: '@render' }, async ({ page }) => {
  const asks = texAsks(page), errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`?${Q}&ktx2=0`);
  await ready(page);
  const k = await w3(page, (w) => w.ktx2());
  expect(k.target).toBeNull();
  expect(k.made + k.kept).toBe(0);
  // (each a fallback, perf.boot's txWebp; none a KTX2 failure)
  expect(k.webp).toBeGreaterThan(20);
  expect([k.fail, k.off]).toEqual([0, false]);
  // the index once, a few ~1 MB packs (the island's models, its villagers', its homes'), no KTX2, no loose WebP
  expect(asks.index()).toBe(1);
  expect(asks.packs()).toBeGreaterThan(2);
  expect(asks.ktx2()).toBe(0);
  expect(asks.loose()).toEqual([]);
  expect(errors.filter((e) => /GLTFLoader|texture/i.test(e))).toEqual([]);
});

test('a KTX2 that can\'t be had (its pack not found): its WebP drawn from the fallbacks\' packs, each counted (perf.boot txFail, txWebp)', { tag: '@render' }, async ({ page }) => {
  await page.route('**/room/tex/*.ktx2p*', (r) => r.fulfill({ status: 404, body: '' }));
  const asks = texAsks(page), errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`?${Q}`);
  await ready(page);
  const k = await w3(page, (w) => w.ktx2());
  expect(k.target).not.toBeNull();
  expect(k.fail).toBeGreaterThan(20);
  expect(k.webp).toBeGreaterThanOrEqual(k.fail);
  expect(asks.index()).toBe(1);
  expect(asks.packs()).toBeGreaterThan(2);
  expect(asks.loose()).toEqual([]);
  expect(errors.filter((e) => /GLTFLoader|texture/i.test(e))).toEqual([]);
});

test('a model the network never answers (lie-fi) holds back neither the island nor loaded: drawn without it, given up after ANSWER_MS', { tag: '@render' }, async ({ page }) => {
  // (the palms' file asked for, never answered: an uncached room file on a connection that answers nothing)
  let asked = 0;
  await page.route(/\/room\/world3d\/palm\.glb/, () => void asked++);
  await page.goto(`?${Q}`);
  await expect(page.locator('canvas[data-w3d]')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => (window as unknown as { __world3d?: unknown }).__world3d);
  // the launch's hold let go once the models stall (hold.ts launchHeld), then loaded once that fetch is given up
  await expect.poll(() => w3(page, (w) => w.stats().calls), { timeout: 15_000 }).toBeGreaterThan(10);
  await ready(page);
  expect(asked).toBe(1);
});

test('no WebGL: a line instead of the island, and the rest of the app works (the panel, ごほうび)', async ({ page }) => {
  // (WebGL off: every canvas's webgl / webgl2 context null, as on a device without it)
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
      return /webgl/.test(id) ? null : (get as (...a: unknown[]) => RenderingContext | null).call(this, id, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto(`?${Q}`);
  await expect(page.locator('[data-no3d]')).toHaveText(/この端末では しまを 表示できません/, { timeout: 15_000 });
  await expect(page.locator('canvas[data-w3d]')).toHaveCount(0);
  await expect(islandUp(page)).rejects.toThrow(/failed to mount/);
  await openRewards(page);
  await expect(page.locator('dialog[open] .panel-body')).toBeVisible();
  await expect(page.locator('dialog[open]').getByText('おやつ').first()).toBeVisible();
});

test('a WebGL context refused once (WebKit under load): the island mounts a second later, no message', async ({ page }) => {
  // (the island's canvas: its first webgl / webgl2 context null, the rest as they are)
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    let refused = false;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
      if (/webgl/.test(id) && this.hasAttribute('data-w3d') && !refused) return (refused = true), null;
      return (get as (...a: unknown[]) => RenderingContext | null).call(this, id, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto(`?${Q}`);
  await islandUp(page);
  expect(await page.evaluate(() => document.querySelector('canvas[data-w3d]') !== null)).toBe(true);
  await expect(page.locator('[data-no3d]')).toHaveCount(0);
});

test('the board\'s focus: the camera frames a thing, the finger does nothing meanwhile, and restore() goes back exactly', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`?${Q}`);
  await ready(page);
  const before = await w3(page, (w) => w.view());
  await page.evaluate(() => (window as unknown as { __world3d: { focus(x: number, z: number, l: number): Promise<void> } }).__world3d.focus(150, 60, 20));
  const on = await w3(page, (w) => w.view());
  expect(on.zoom).toBeGreaterThan(2);
  // a drag while focused: nothing moves
  await page.mouse.move(200, 400);
  await page.mouse.down();
  await page.mouse.move(200, 600, { steps: 8 });
  await page.mouse.up();
  expect((await w3(page, (w) => w.view())).camZ).toBeCloseTo(on.camZ, 3);
  await page.evaluate(() => (window as unknown as { __world3d: { restore(): Promise<void> } }).__world3d.restore());
  const after = await w3(page, (w) => w.view());
  expect(after.camZ).toBe(before.camZ);
  expect(after.zoom).toBe(before.zoom);
  expect(after.pitch).toBe(before.pitch);
});

test("the launch's programs linked ahead: a second launch makes the first's set before its models land, and they take them (progCache.ts)", { tag: '@render' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => (m.type() === 'warning' || m.type() === 'error') && /THREE|shader|program/i.test(m.text()) && errors.push(m.text()));
  type Boot = { progPre?: number; progHit?: number; prog?: number } | null;
  const boot = () => page.evaluate(() => (window as unknown as { __world3d: { boot(): Boot } }).__world3d.boot());
  const kept = () => page.evaluate(() => new Promise<number>((ok) => {
    const o = indexedDB.open('island-progs', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('progs');
    o.onsuccess = () => {
      const r = o.result.transaction('progs').objectStore('progs').get('last');
      r.onsuccess = () => (ok((r.result as { progs?: unknown[] } | undefined)?.progs?.length ?? 0), o.result.close());
      r.onerror = () => (ok(0), o.result.close());
    };
    o.onerror = () => ok(0);
  }));
  await page.goto(`?${Q}`);
  await ready(page);
  // (the cache is the parallel compile's: without KHR_parallel_shader_compile, CI's software GL, nothing is linked
  // ahead or kept, by design (engine.ts `progsKept`); the phones' WebKit/Metal has it)
  const parallel = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2')?.getExtension('KHR_parallel_shader_compile'));
  test.skip(!parallel, 'no KHR_parallel_shader_compile (software GL): the program cache is off by design');
  await expect.poll(boot, { timeout: 30_000 }).not.toBeNull();
  expect((await boot())?.progPre).toBe(0);
  // (kept a moment after the island stood whole)
  await expect.poll(kept, { timeout: 15_000 }).toBeGreaterThan(5);
  await page.reload();
  await ready(page);
  await expect.poll(boot, { timeout: 30_000 }).not.toBeNull();
  const b = (await boot())!;
  expect(b.progPre).toBeGreaterThan(0);
  expect(b.progHit).toBeGreaterThan(0);
  // (the launch's hold, drawn under software GL beside other drawn tests: past the 5 s default)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __world3d: { stats(): { calls: number } } }).__world3d.stats().calls), { timeout: 30_000 }).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

test('nothing drawn strays off the island: no NaN or far-flung vertex (the falling leaves\' lines), no material warnings', { tag: '@render' }, async ({ page }) => {
  test.setTimeout(60_000);
  const warns: string[] = [];
  page.on('console', (m) => (m.type() === 'warning' || m.type() === 'error') && /THREE/.test(m.text()) && warns.push(m.text()));
  // the autumn's falling leaves round the camera (NH's leaf models: quantized, so a baked matrix overflowed them)
  await page.goto(`?${Q}`);
  await ready(page);
  const strays = () => page.evaluate(() => (window as unknown as { __world3d: { strays(): unknown[] } }).__world3d.strays());
  // (the launch's hold, drawn under software GL beside other drawn tests: past the 5 s default)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __world3d: { stats(): { calls: number } } }).__world3d.stats().calls), { timeout: 30_000 }).toBeGreaterThan(10);
  for (let i = 0; i < 12; i++) {
    expect(await strays()).toEqual([]);
    await page.waitForTimeout(300); // (sampling the flourishes as they come and go)
  }
  expect(warns).toEqual([]);
});

test('at night the glows add light without touching the canvas\'s alpha (a lamp\'s halo over the sky was a black box)', { tag: '@render' }, async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`?demo&date=2026-11-04T22:00`);
  await ready(page);
  // at the front at the closest zoom, the far lamps' halos behind the campsite's trees
  await page.evaluate(() => {
    const w = (window as unknown as { __world3d: { go(z: number, k?: number): void; limits(): { min: number } } }).__world3d;
    w.go(w.limits().min, 99);
  });
  // (the launch's hold, drawn under software GL beside other drawn tests: past the 5 s default)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __world3d: { stats(): { calls: number } } }).__world3d.stats().calls), { timeout: 30_000 }).toBeGreaterThan(10);
  expect(await page.evaluate(() => (window as unknown as { __world3d: { alphaBlends(): string[] } }).__world3d.alphaBlends())).toEqual([]);
});

/** The island's 2D art showing over the 3D canvas now (not the sky's nor the UI's: a villager's reaction glyphs are
 *  the 3D island's too, R4 step 8): `[tag class <parent>]`. */
const domArt = (page: Page) => page.evaluate(() => {
  const st = document.querySelector('.stage')!;
  const vis = (e0: Element) => {
    for (let e: Element | null = e0; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.02) return false;
    }
    return true;
  };
  const out: string[] = [];
  for (const e of st.querySelectorAll('img, svg, .official')) { // (the island has no DOM art left, R4 step 8: nothing of its own may show)
    if (e.closest('.band, .sky, [data-ui]') || (e.tagName.toLowerCase() !== 'svg' && e.parentElement?.closest('svg'))) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || !vis(e)) continue;
    out.push(`${e.tagName.toLowerCase()} ${e.getAttribute('class') ?? ''} <${e.parentElement?.getAttribute('class') ?? ''}>`);
  }
  return out;
});

test('the 3D island draws what the 2D sprites did: no 2D art shows over it (a scroll, a high five), and the first high five\'s sparkles are ready', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`?${Q}&awake`);
  await ready(page);
  // the flourishes' models are loaded and on the GPU before any is asked for
  await expect.poll(() => page.evaluate(() => (window as unknown as { __world3d: { fxWarmed(): boolean } }).__world3d.fxWarmed()), { timeout: 20_000 }).toBe(true);
  for (let i = 0; i < 6; i++) {
    await page.evaluate((i) => (window as unknown as { __world3d: { pan(dy: number): void } }).__world3d.pan(i < 3 ? -90 : 90), i);
    await page.waitForTimeout(150); // (sampling as the island scrolls)
    expect(await domArt(page)).toEqual([]);
  }
  // a high five: the zap between us and the sparkles over our heads are NH's models in the canvas, at once
  const fx0 = await w3(page, (w) => (w as unknown as { stats(): { fx: number } }).stats().fx);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __world: { idle(): boolean } }).__world.idle()), { timeout: 20_000 }).toBe(true);
  await tapOn(page, 'villager', 'partner');
  await expect.poll(() => w3(page, (w) => (w as unknown as { stats(): { fx: number } }).stats().fx), { timeout: 5000 }).toBeGreaterThan(fx0);
  for (let i = 0; i < 6; i++) {
    expect(await domArt(page)).toEqual([]);
    await page.waitForTimeout(120); // (sampling through the high five's 0.5 s zap and its marks)
  }
});

test('a goal tree\'s glints (all four met) are the 3D island\'s: one star every .65 s on its canopy, in turn, none drawn in 2D over the canvas', async ({ page }) => {
  await page.goto(`?demo&date=2026-11-04T23:00`);
  await ready(page);
  await expect.poll(() => page.evaluate(() => ['A', 'B'].some((t) => (window as unknown as { __world3d: W3Probe }).__world3d.goal(t)?.glints))).toBe(true);
  // the glinting tree's foot (world x, z: under its trunk's tap area)
  const foot = await page.evaluate(() => {
    const w = (window as unknown as { __world3d: W3Probe & { ground(x: number, y: number): { x: number; z: number } | null } }).__world3d;
    const t = ['A', 'B'].find((t) => w.goal(t)?.glints)!, b = w.box('trunk', t)!;
    return w.ground(b.left + b.width / 2, b.top + b.height - 2);
  });
  expect(foot).not.toBeNull();
  const t0 = await pageNow(page);
  // (its glints: fx3d's log, by the canopy's spot: a watered flower's glint is elsewhere)
  const mine = () => page.evaluate(([t0, fx, fz]) => (window as unknown as { __world3d: W3Probe }).__world3d.fxLog().filter((f) => f.kind === 'glint' && f.at >= t0 && Math.abs(f.x - fx) < 60 && Math.abs(f.z - fz) < 10).map((f) => Math.round(f.x)), [t0, foot!.x, foot!.z] as const);
  await expect.poll(async () => new Set(await mine()).size, { timeout: 5000 }).toBeGreaterThanOrEqual(3);
});

test('one source for screen ↔ world: at the default, zoomed in panned sideways and scrolled far, the tap areas sit on the 3D models, a ground tap walks where the camera says, and its ring is drawn once', { tag: '@smoke' }, async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`?${Q}`);
  await ready(page);
  type Wd = { mine(): [number, number] };
  type W3x = W3 & { where(id: string): { x: number; y: number; z: number } | null; xRoom(): number; ground(cx: number, cy: number): { x: number; z: number } | null };
  const states: [string, (w: W3x) => void][] = [
    ['default', (w) => w.go(w.limits().min)],
    ['zoomed in, panned right', (w) => w.go(260, 1.6, 999)],
    ['zoomed in, panned left', (w) => w.go(420, 1.5, -999)],
    ['scrolled far', (w) => w.go(w.limits().max)]
  ];
  for (const [name, go] of states) {
    await page.evaluate(`(${go.toString()})(window.__world3d)`);
    await idle(page);
    // the rock and my villager: the 3D model's middle on screen falls in its tap area, wherever it's on screen
    // (polled: the tap areas follow the camera in its next frame)
    const off = () => page.evaluate(() => {
      const w = (window as unknown as { __world3d: W3x & Pick<W3Probe, 'box'>; __world: Wd }).__world3d, W = (window as unknown as { __world: Wd }).__world;
      const out: string[] = [];
      const inBox = (name: string, b: { left: number; top: number; width: number; height: number } | null | undefined, p: [number, number]) => {
        if (!b || p[0] < 0 || p[0] > innerWidth || p[1] < 60 || p[1] > innerHeight - 60) return;
        const r = { left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height };
        if (p[0] < r.left - 4 || p[0] > r.right + 4 || p[1] < r.top - 4 || p[1] > r.bottom + 4) out.push(`${name} at ${p.map(Math.round)} not in ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
      };
      const rock = w.where('rock');
      if (rock) inBox('rock', w.box('care', 'rock'), w.client(rock.x, -rock.z, 8));
      const [mx, mz] = W.mine();
      inBox('mine', w.box('villager', 'mine'), w.client(mx, mz, 30));
      return out;
    });
    await expect.poll(off, { message: name }).toEqual([]);
    // (the island at rest: no moment of the opening's under way, which would take my villager its own way)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __world: { idle(): boolean } }).__world.idle()), { timeout: 20_000 }).toBe(true);
    // a tap on open lawn ahead: my villager sets off to the very ground the camera has under the finger. The first that
    // walks (a flower, a find or a weed there takes the tap instead), each picked in the tap's own held frame (tapAt): open
    // ground a tap walks to (`__world.free`: never a building's footprint or by its door, nor water) with nothing's tap
    // area over it then. (Points read once beforehand: at the far stop the first, (150, 1501), lies 2 u off the
    // campsite's footprint, and a tap there knocks at the tent: no ring, my villager off to its door. Here the next tap
    // came within a second and turned it; on the 12-17 macOS hunt's VM 5.5 s later, after it had gone in, the island
    // gone for the next read.)
    const tried: { x: number; z: number }[] = [];
    let g: { x: number; z: number } | null = null;
    for (let i = 0; i < 8 && !g; i++) {
      const fx0 = await w3(page, (w) => (w as unknown as { stats(): { fxShown: number } }).stats().fxShown), t0 = await pageNow(page);
      const t = await tapAt(page, (w, tried) => {
        const W3 = w.__world3d, z0 = W3.view().camZ;
        // (off the middle's path, a tap on which is no walk; behind the pivot too: zoomed in at the far end, the land's
        // last rows are just ahead of it)
        for (const dz of [60, 110, 160, 30, 210, -40, -90]) for (const x of [150, 240, 120, 270, 90, 300]) {
          const [cx, cy] = W3.client(x, z0 + dz);
          if (cx < 30 || cx > innerWidth - 30 || cy < 160 || cy > innerHeight - 120) continue;
          const g = W3.ground(cx, cy);
          if (g && w.__world.free(g.x, g.z, 0) && document.elementFromPoint(cx, cy)?.matches('.stage') && !W3.pick(cx, cy) && !tried.some((p: { x: number; z: number }) => Math.hypot(p.x - g.x, p.z - g.z) < 5)) return [cx, cy] as const;
        }
        return null;
      }, tried, { mouse: true, message: `${name}: open lawn in view (tried ${JSON.stringify(tried)})` });
      tried.push(t.ground!);
      if (await expect.poll(() => fxSince(page, 'ring', t0, null), { timeout: 1500 }).toBeGreaterThan(0).then(() => true, () => false)) {
        // (its 3D ring: polled, its model's part comes in a moment after the tap; counted as it comes, the ambient ones
        // coming and going meanwhile)
        await expect.poll(() => w3(page, (w) => (w as unknown as { stats(): { fxShown: number } }).stats().fxShown), { timeout: 3000 }).toBeGreaterThan(fx0);
        g = t.ground;
      }
    }
    if (!g) throw new Error(`${name}: no lawn tap walked: ${JSON.stringify(tried)} ${JSON.stringify(await page.evaluate(() => [(window as unknown as { __world: Wd }).__world.mine(), document.querySelector(".scene")?.getAttribute("data-covered"), document.querySelector("[role=dialog]")?.getAttribute("aria-label")]))}`);
    // and my villager heads for the ground under the finger (the nav may snap it a little)
    await expect.poll(async () => {
      const [x, z] = await page.evaluate(() => (window as unknown as { __world: Wd }).__world.mine());
      return Math.hypot(x - g!.x, z - g!.z);
    }, { timeout: 8000, message: `${name}: walked to the tap` }).toBeLessThan(30);
  }
});

test('the still things nearest the camera and out of view aren\'t drawn (things.ts cull): all at the front, the front\'s left out at the back, all again back at the front', async ({ page }) => {
  await page.goto(`?${Q}`);
  await ready(page);
  type G = { n: number; meshes: { count: number }[] };
  const drawn = () => page.evaluate(() => (window as unknown as { __world3d: { groups(): G[] } }).__world3d.groups().reduce((s, g) => [s[0] + (g.meshes[0]?.count ?? g.n), s[1] + g.n], [0, 0]));
  const { min, max } = await w3(page, (w) => w.limits());
  const at = async (z: number) => {
    await page.evaluate((z) => (window as unknown as { __world3d: { go(z: number): void } }).__world3d.go(z), z);
    // (a frame for the camera: it culls)
    const f = await w3(page, (w) => w.stats().frames);
    await expect.poll(() => w3(page, (w) => w.stats().frames)).toBeGreaterThan(f + 1);
    return drawn();
  };
  const [front, all] = await at(min);
  expect(front).toBe(all);
  const [back, all2] = await at(max);
  expect(back).toBeLessThan(all2 * 0.9);
  // (the critters come and go meanwhile: the totals of the moment)
  const [again, all3] = await at(min);
  expect(again).toBe(all3);
});
