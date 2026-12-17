// The tent (docs/design.md "The tent"): the campsite's door opens its inside, NH's largest room in 3D, as a screen of
// its own: the room's code and three.js come only then (the island never loads them); my villager walks where the
// floor is tapped; the doormat and ‹ しま go back out, to the island as it was.
import { PINNED_DATE, expect, test, type Page } from './fixtures.ts';
import { roomUp, tapTent, tentStill } from './rooms.ts';
import { campDoor, camTo, geo, is3d, islandURL } from './island.ts';

/** The edit tray open, and the room re-centred above it (a tap's px only holds once the camera is at rest: taking a
 *  piece from the tray, placing one change the bar, and the room re-centres under it). */
async function openEdit(p: Page) {
  await p.locator('[data-tent-edit-open]').click();
  await tentStill(p);
}

/** Where my villager stands just out of the tent (buildings.ts outOf, the page's island's: 30 in front of its door, to
 *  one side, on walkable ground). */
const OUT = (p: Page) => p.evaluate(() => (window as unknown as { __world: { exit(id: string): { at: [number, number] } } }).__world.exit('campsite').at);
/** The camera at おく, the campsite's end (world.ts CAMS as the page has them), held there and the island at rest
 *  (camTo: a camera put there before the scene's own fit was overridden by it on a loaded runner, the door off screen). */
const oku = async (page: Page) => camTo(page, (await geo(page)).CAMS.oku);

test.use({ viewport: { width: 390, height: 844 } });

type T = { stats(): { frames: number; calls: number; tris: number; dpr: number; queued: boolean }; still(): boolean; mine(): [number, number]; walking(w: string): boolean; px(x: number, z: number, y?: number): [number, number]; loading(): number };
const tent = <R,>(page: Page, fn: (t: T) => R) => page.evaluate(`(${fn.toString()})(window.__tent)`) as Promise<R>;
const Q = `?demo&date=${PINNED_DATE}`;
/** Drawn (the advisory render tier, CI's software GL): a frame takes ~0.5–2 s, so a test that loads the island, the
 *  room and the island again drawn needs more than 30 s, and its waits on the scenes more than their 5 s. */
const drawn = process.env.E2E_RENDER !== 'none';
const SLOW = drawn ? 20_000 : 5000;

/** My villager a few steps from the campsite's door, off it (back out, it stands at the door, and a tap there would be
 *  its; from home the walk up is ~6 s, over 10 under CI's software GL with three workers drawing). */
const nearDoor = (page: Page, door: readonly [number, number]) =>
  page.evaluate(([x, z]) => (window as unknown as { __world: { put(x: number, z: number): void } }).__world.put(x, z), [door[0] + 70, door[1] - 40] as const);

/** Into the tent from the island: the camera up to the campsite, my villager near its door, the door tapped. */
async function enter(page: Page) {
  await page.goto(Q);
  await page.waitForFunction(() => (window as unknown as { __world?: unknown }).__world);
  await oku(page);
  await nearDoor(page, campDoor(await geo(page)));
  await page.waitForTimeout(300);
  await tapTent(page);
  // (my villager walks up to the door first)
  await expect(page).toHaveURL(/\/tent\?/, { timeout: 2 * SLOW });
  await roomUp(page, 'tent');
  // the door's iris has opened
  await expect(page.locator('html')).not.toHaveAttribute('data-door', /./, { timeout: SLOW });
}

test('the tent opens through the door and goes back out to the island as it was', { tag: '@smoke' }, async ({ page }) => {
  test.slow(drawn, 'three scenes loaded drawn under software GL');
  const scripts: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('.js')) scripts.push((await r.text().catch(() => '')).includes('WebGLRenderer') ? 'three' : 'other');
  });
  await page.goto(Q);
  await is3d(page);
  await oku(page);
  const door = campDoor(await geo(page));
  await nearDoor(page, door);
  await page.waitForTimeout(300);
  const cam = await page.evaluate(() => (window as unknown as { __world: { cam(): number } }).__world.cam());
  await tapTent(page);
  // (my villager walks up to the door first)
  await expect(page).toHaveURL(/\/tent\?/, { timeout: 2 * SLOW });
  await roomUp(page, 'tent');
  expect(scripts).toContain('three');
  await expect(page.locator('html')).not.toHaveAttribute('data-door', /./, { timeout: SLOW });
  // the device pixel ratio is capped (the iPhone 13 profile is 3)
  expect((await tent(page, (t) => t.stats())).dpr).toBeLessThanOrEqual(2);
  // out by the doormat (the front edge's middle)
  const [x, y] = await tent(page, (t) => t.px(0, 36.5));
  await page.mouse.click(x, y);
  await expect(page).toHaveURL(islandURL());
  // (the camera where it was: the island puts its scroll back as it lays out; cam() reads the engine's camera from its
  // first frame on, before that the island's default, and drawn under software GL that first frame takes seconds)
  await is3d(page);
  await expect.poll(async () => Math.abs((await page.evaluate(() => (window as unknown as { __world: { cam(): number } }).__world.cam())) - cam), { timeout: SLOW }).toBeLessThan(2);
  // my villager just outside the tent's door
  const out = await OUT(page);
  await expect.poll(async () => {
    const [mx, mz] = await page.evaluate(() => (window as unknown as { __world: { mine(): [number, number] } }).__world.mine());
    return Math.hypot(mx - out[0], mz - out[1]);
  }, { timeout: SLOW }).toBeLessThan(2);
  expect(Math.hypot(out[0] - door[0], out[1] - door[1])).toBeLessThan(50);
  await expect(page.locator('[data-tent]')).toHaveCount(0);
});

test('a tap on the floor walks my villager there; ‹ しま goes back out; nothing is drawn while nothing moves', { tag: '@smoke' }, async ({ page }) => {
  test.slow(drawn, 'the island and the room loaded drawn under software GL');
  await enter(page);
  await page.waitForFunction(() => !(window as unknown as { __tent: { walking(w: string): boolean } }).__tent.walking('A'));
  const [x, y] = await tent(page, (t) => t.px(25, -20));
  await page.mouse.click(x, y);
  // (where the walk ends, not `walking` seen on the way: on a loaded runner the walk can be over before the first look)
  await expect.poll(async () => { const [mx, mz] = await tent(page, (t) => t.mine()); return Math.hypot(mx - 25, mz + 20); }, { timeout: SLOW }).toBeLessThan(1.5);
  await page.waitForFunction(() => !(window as unknown as { __tent: { walking(w: string): boolean } }).__tent.walking('A'), null, { timeout: SLOW });
  const [mx, mz] = await tent(page, (t) => t.mine());
  expect(Math.hypot(mx - 25, mz + 20)).toBeLessThan(1.5);
  // still: no frames (once the room is all in and at rest: on a slow GPU, CI's software GL, its models may still be
  // loading and popping in when the walk ends)
  await page.waitForFunction(() => {
    const t = (window as unknown as { __tent: T }).__tent;
    return !t.loading() && t.still() && !t.walking('A') && !t.stats().queued;
  });
  const f0 = (await tent(page, (t) => t.stats())).frames;
  await page.waitForTimeout(600); // (proving nothing runs for a while)
  // (but a 3D villager's blink: its face shut, then open, a frame each: tent/engine.ts's blinks)
  expect((await tent(page, (t) => t.stats())).frames).toBeLessThanOrEqual(f0 + 2);
  // a drag turns the camera round the room (it walks nobody); the home button brings NH's view back
  const [cx, cy] = await tent(page, (t) => t.px(-20, 10));
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __tent: { isDefault(): boolean } }).__tent.isDefault()), { timeout: SLOW }).toBe(false);
  expect(await tent(page, (t) => t.walking('A'))).toBe(false);
  await page.locator('[data-tent-reset]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __tent: { isDefault(): boolean } }).__tent.isDefault()), { timeout: SLOW }).toBe(true);
  await expect(page.locator('[data-tent-reset]')).toHaveCount(0);
  await page.getByRole('button', { name: 'しまに戻る' }).click();
  await expect(page).toHaveURL(islandURL());
});

type Piece = { id: string; item: string; x: number; z: number; f: number };
type E = { tile(x: number, z: number): [number, number]; pieces(): Piece[]; edit(): { sel: (Piece & { fresh: boolean }) | null; why: string | null; undo: number } | null; surfaces(): { wall: string | null; floor: string | null } };
const te = <R,>(page: Page, fn: (t: E) => R) => page.evaluate(`(${fn.toString()})(window.__tent)`) as Promise<R>;
const tile = (page: Page, x: number, z: number) => page.evaluate(([x, z]) => (window as unknown as { __tent: E }).__tent.tile(x, z), [x, z] as const);

test('edit: place a piece from the tray, turn it, drag it, put it away; the wallpaper; red where it can’t go; kept across a reload', async ({ page }) => {
  // (a long one: the room loaded more than once, on CI's software GL ~25 s of a 30 s budget)
  test.setTimeout(60_000);
  await enter(page);
  await page.evaluate(() => localStorage.removeItem('island-demo.tent'));
  await openEdit(page);
  await expect(page.locator('[data-tent-count]')).toHaveText('0/120');
  // the camping cot (2 × 1) as a ghost, tapped over to the back row, turned a quarter, placed
  await page.locator('[data-tent-item="f4081"]').click();
  expect((await te(page, (t) => t.edit()))?.sel).toMatchObject({ item: 'f4081', fresh: true, f: 0 });
  await tentStill(page);
  // (a 2 × 1 piece's middle on the line between tiles 1 and 2: tiles 1–2 of row 1)
  let [x, y] = await tent(page, (t) => t.px(-20, -25));
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => t.edit()?.sel)).toMatchObject({ x: 1, z: 1 });
  // ↻ turns it a quarter clockwise (seen from above: facing 0 → 3); so does a tap on it, the next quarter
  await page.locator('[data-act="turn"]').click();
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.f)).toBe(3);
  const g = await te(page, (t) => t.edit()!.sel!);
  [x, y] = await tile(page, g.x, g.z);
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.f)).toBe(2);
  // and a drag doesn't turn it (back to facing 3 with ↻ ×3)
  for (let i = 0; i < 3; i++) await page.locator('[data-act="turn"]').click();
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.f)).toBe(3);
  await page.locator('[data-act="place"]').click();
  await expect.poll(() => te(page, (t) => t.pieces())).toEqual([expect.objectContaining({ item: 'f4081', f: 3 })]);
  const placed = (await te(page, (t) => t.pieces()))[0];
  await expect(page.locator('[data-tent-count]')).toHaveText('1/120');
  await tentStill(page);
  // a finger on it drags it, a tile at a time, and ✓ puts it there
  [x, y] = await tile(page, placed.x, placed.z);
  const [x2, y2] = await tile(page, 6, 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move((x + x2) / 2, (y + y2) / 2, { steps: 4 });
  await page.mouse.move(x2, y2, { steps: 4 });
  await page.mouse.up();
  const held = (await te(page, (t) => t.edit()?.sel))!;
  expect(held.id).toBe(placed.id);
  expect(held.x).toBeGreaterThanOrEqual(5);
  await page.locator('[data-act="place"]').click();
  await expect.poll(() => te(page, (t) => t.pieces()[0].x)).toBe(held.x);
  // the doorway stays clear: a tap there leaves the stool where it was, the bar says why
  await page.locator('[data-tent-item="f4038"]').click();
  const stool = (await te(page, (t) => t.edit()!.sel!));
  await tentStill(page);
  [x, y] = await tile(page, 3, 7);
  await page.mouse.click(x, y);
  await expect(page.locator('[data-note="door"]')).toBeVisible();
  expect(await te(page, (t) => t.edit()!.sel!)).toMatchObject({ x: stool.x, z: stool.z });
  await expect(page.locator('[data-act="place"]')).not.toHaveAttribute('aria-disabled', 'true');
  // dragged there: red, the bar says why, ✓ greyed
  [x, y] = await tile(page, stool.x, stool.z);
  const [dx, dy] = await tile(page, 3, 7);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(dx, dy, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('[data-why="door"]')).toBeVisible();
  await expect(page.locator('[data-act="place"]')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('[data-act="cancel"]').click();
  // a wallpaper is on the walls at once
  await page.locator('[data-tab="wall"]').click();
  const wall = await page.locator('[data-tent-item]').nth(3).getAttribute('data-tent-item');
  await page.locator(`[data-tent-item="${wall}"]`).click();
  await expect.poll(() => te(page, (t) => t.surfaces().wall)).toBe(wall);
  await page.locator('[data-tent-done]').click();
  // kept: the room is the same after a reload
  await page.reload();
  await roomUp(page, 'tent');
  await expect.poll(() => te(page, (t) => t.pieces().map((p) => p.item))).toEqual(['f4081']);
  expect(await te(page, (t) => t.surfaces().wall)).toBe(wall);
  // put away: picked up, 🗑, gone (とりけす on the banner)
  await openEdit(page);
  const p = (await te(page, (t) => t.pieces()))[0];
  [x, y] = await tile(page, p.x, p.z);
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.id)).toBe(p.id);
  await page.locator('[data-act="remove"]').click();
  await expect.poll(() => te(page, (t) => t.pieces())).toEqual([]);
  // the banner's 取り消す (the bar's ↶ is the other)
  await expect(page.getByRole('button', { name: '取り消す' }).and(page.locator('[data-sfx="undo"]'))).toBeVisible();
  // the snackbar over the bar and the tray, never on them (Toast.svelte's floor)
  await expect.poll(async () => {
    const [b, bar] = [await page.locator('.banner[role="status"]').boundingBox(), await page.locator('[data-tent-hint]').boundingBox()];
    return !!b && !!bar && b.y + b.height <= bar.y;
  }).toBe(true);
  await expect(page.locator('[data-tent-undo]')).toHaveAttribute('aria-disabled', 'false');
});

test('みつけた: what either of us found in a balloon that NH has a model of, newest first, placeable like the rest', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('island-demo.events')) return;
    const at = Date.parse('2026-11-04T11:00:00+09:00');
    const ev = (i: number, id: string, person: 'A' | 'B') => ({ id: `seed-${i}`, type: 'find', data: { kind: 'item', id }, queuedAt: at + i, tries: 0, nextAt: 0, ackedAt: at + i, person });
    // the electric bass has no model in NH's files: it isn't offered
    localStorage.setItem('island-demo.events', JSON.stringify({ day: '2026-11-04', events: [ev(0, 'exercise-bike', 'A'), ev(1, 'electric-bass', 'B'), ev(2, 'treadmill', 'B')] }));
    localStorage.removeItem('island-demo.tent');
  });
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  await openEdit(page);
  // 家具, newest first; 見つけた (絞り込み) leaves the two finds
  await page.locator('[data-tent-sort]').click();
  await page.locator('[data-filter="src:find"]').click();
  await page.locator('dialog[open] .navbar button.nav.close').click();
  await expect(page.locator('[data-tent-item]')).toHaveCount(2); // pinned: the spec's two finds
  expect(await page.locator('[data-tent-item]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tent-item')))).toEqual(['f290', 'f287']);
  await expect(page.locator('[data-tent-item="f287"]')).toHaveAccessibleName('エクササイズバイク');
  await page.locator('[data-tent-item="f287"]').click();
  await page.locator('[data-act="place"]').click();
  await expect.poll(() => te(page, (t) => t.pieces().map((p) => p.item))).toEqual(['f287']);
});

/** Small pieces (1 × 1, the starter set's) and rugs, repeated: a room furnished up to the cap. */
const SMALL = ['f1432', 'f4039', 'f4038', 'f1558', 'f3436', 'f4053', 'f4046', 'f4050', 'f1103', 'f4129', 'f3064', 'f889', 'f1433', 'f724', 'f3467', 'f669', 'f1792', 'f4014', 'f4037', 'f915', 'f4106', 'f3275', 'f3559', 'f3562', 'f4727', 'f4726'];
const furnish = (page: Page, n: number, rugs = true) =>
  page.evaluate((codes) => (window as unknown as { __tent: { fill(c: string[]): number } }).__tent.fill(codes), [...(rugs ? ['f7325', 'f7341'] : []), ...Array.from({ length: n }, (_, i) => SMALL[i % SMALL.length])]);

test('up to 120 pieces a room: past 100 from the tray, the 121st refused', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('island-demo.tent'));
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  // the long room (8 × 16: room for them all on the floor), 105 in (2 rugs and 103 small things)
  await page.evaluate(() => (window as unknown as { __tent: { resize(n: number): boolean } }).__tent.resize(16));
  expect(await furnish(page, 103)).toBe(105);
  await openEdit(page);
  await expect(page.locator('[data-tent-count]')).toHaveText('105/120');
  // the 106th from the tray, tapped over to a free tile away from my villager (the ghost comes in front of it, and in a
  // room this full that is where it stands) and put down
  await page.locator('[data-tent-item="f4038"]').click();
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.fresh)).toBe(true);
  await tentStill(page);
  const free = await page.evaluate(() => {
    const t = (window as unknown as { __tent: { placed(): { id: string; x: number; z: number }[]; pieces(): { id: string; item: string }[]; mine(): [number, number] } }).__tent;
    const rugs = new Set(t.pieces().filter((p) => p.item === 'f7325' || p.item === 'f7341').map((p) => p.id));
    const taken = new Set(t.placed().filter((p) => !rugs.has(p.id)).map((p) => `${p.x},${p.z}`));
    const [mx, mz] = t.mine();
    for (let z = -8; z < 7; z++) for (let x = 0; x < 8; x++) if (!taken.has(`${x},${z}`) && Math.hypot(-40 + (x + 0.5) * 10 - mx, -40 + (z + 0.5) * 10 - mz) > 15) return [x, z];
    return null;
  });
  expect(free).not.toBeNull();
  const [fx, fy] = await tile(page, free![0], free![1]);
  await page.mouse.click(fx, fy);
  await expect.poll(() => te(page, (t) => t.edit()?.sel)).toMatchObject({ x: free![0], z: free![1] });
  await page.locator('[data-act="place"]').click();
  await expect(page.locator('[data-tent-count]')).toHaveText('106/120');
  // up to 120: the tray's next piece is refused, the room as it was
  expect(await furnish(page, 20, false)).toBe(120);
  await expect(page.locator('[data-tent-count]')).toHaveText('120/120');
  await page.locator('[data-tent-item="f4038"]').click();
  await expect(page.getByText('これ以上置けません（120個まで）')).toBeVisible();
  expect([await te(page, (t) => t.edit()?.sel ?? null), (await te(page, (t) => t.pieces())).length]).toEqual([null, 120]);
  // one put away, the room filled again: its 取り消す refused (no room for it back), and kept for later (it was lost)
  const p = (await te(page, (t) => t.pieces())).find((q) => q.item === 'f4038')!;
  const at = (await placedOf(page)).find((q) => q.id === p.id)!;
  const [px, py] = await tile(page, at.x, at.z);
  await page.mouse.click(px, py);
  // (what's on that tile: it, or a small thing on its top)
  await expect.poll(() => te(page, (t) => !!t.edit()?.sel?.id)).toBe(true);
  await page.locator('[data-act="remove"]').click();
  await expect(page.locator('[data-tent-count]')).toHaveText('119/120');
  expect(await furnish(page, 1, false)).toBe(120);
  const steps = await te(page, (t) => t.edit()!.undo);
  await page.locator('[data-tent-undo]').click();
  await expect(page.locator('[data-tent-count]')).toHaveText('120/120');
  expect(await te(page, (t) => t.edit()!.undo)).toBe(steps);
});

type Placed = { id: string; x: number; z: number; f: number; y: number };
const placedOf = (page: Page) => page.evaluate(() => (window as unknown as { __tent: { placed(): Placed[] } }).__tent.placed());

test('on a table: a small thing stands on its top, rides along when the table moves, and the table won’t go away under it', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('island-demo.tent'));
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  await openEdit(page);
  // the rattan low table (2 × 1) on tiles 1–2 of row 1
  await page.locator('[data-tent-item="f4054"]').click();
  await tentStill(page);
  let [x, y] = await tent(page, (t) => t.px(-20, -25));
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => t.edit()?.sel)).toMatchObject({ x: 1, z: 1 });
  await page.locator('[data-act="place"]').click();
  const table = (await te(page, (t) => t.pieces()))[0];
  // the rattan table lamp (小物) over the table's right tile: on it
  await page.locator('[data-tab="small"]').click();
  await page.locator('[data-tent-item="f4050"]').click();
  await tentStill(page);
  [x, y] = await tile(page, 2, 1);
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => (t.edit()?.sel as { on?: string } | null)?.on)).toBe(table.id);
  await page.locator('[data-act="place"]').click();
  await expect.poll(async () => (await te(page, (t) => t.pieces())).find((p) => p.item === 'f4050')).toMatchObject({ on: table.id, x: 1, z: 0 });
  const lamp = (await te(page, (t) => t.pieces())).find((p) => p.item === 'f4050')!;
  let at = (await placedOf(page)).find((p) => p.id === lamp.id)!;
  expect([at.x, at.z]).toEqual([2, 1]);
  expect(at.y).toBeGreaterThan(2);
  await tentStill(page);
  // the table dragged to tiles 5–6: the lamp goes with it (slot 1: tile 6)
  [x, y] = await tile(page, 1, 1);
  const [x2, y2] = await tile(page, 5, 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.id)).toBe(table.id);
  await page.locator('[data-act="place"]').click();
  await expect.poll(async () => (await placedOf(page)).find((p) => p.id === lamp.id)).toMatchObject({ x: 6, z: 1 });
  await tentStill(page);
  // put away with the lamp on it: no (NH's way), the bar says so
  [x, y] = await tile(page, 5, 1);
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => t.edit()?.sel?.id)).toBe(table.id);
  await page.locator('[data-act="remove"]').click();
  await expect(page.getByText('上のものを先に片付けてください')).toBeVisible();
  expect((await te(page, (t) => t.pieces())).length).toBe(2);
  // nor does the lamp block the floor: a walk goes round the table, not round a lamp
  at = (await placedOf(page)).find((p) => p.id === lamp.id)!;
  expect(at.y).toBeGreaterThan(2);
});

type Use = { seat(): { id: string; n: number; lie: boolean } | null; lights(): { room: boolean; pieces: { id: string; on: boolean }[] }; fill(codes: string[]): number };
const use = <R,>(page: Page, fn: (t: Use & E & T) => R) => page.evaluate(`(${fn.toString()})(window.__tent)`) as Promise<R>;

test('sit, lie and switch: a tap on a chair walks my villager up and sits it, on a cot it lies, on the floor it gets up; a lamp and the room’s light switch, kept', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('tent-seeded') || (localStorage.removeItem('island-demo.tent'), localStorage.setItem('tent-seeded', '1')));
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  // the log chair, the camping cot and the lantern, on free spots in the room's middle
  expect(await use(page, (t) => t.fill(['f4039', 'f4081', 'f1432']))).toBe(3);
  await page.waitForFunction(() => (window as unknown as { __tent: { loading(): number } }).__tent.loading() === 0);
  const ps = await use(page, (t) => t.pieces());
  const id = (item: string) => ps.find((p) => p.item === item)!.id;
  const tapPiece = async (item: string) => {
    const p = ps.find((q) => q.item === item)!;
    const [x, y] = await tile(page, p.x, p.z);
    await page.mouse.click(x, y);
  };
  // my villager in 3D (NH's model, VILLAGER_H 16 tall): the box its skinned meshes fill, settled into each pose (never
  // left half way through a crossfade: the user's "split" villager), never strewn about by its bones
  type B = { state: string; box: [number[], number[]] } | null;
  const body = () => page.evaluate(() => (window as unknown as { __tent: { v3(w: string): B } }).__tent.v3('A'));
  const size = (b: B) => (b ? [b.box[1][0] - b.box[0][0], b.box[1][1] - b.box[0][1], b.box[1][2] - b.box[0][2]] : [0, 0, 0]);
  const settled = async (state: string, ok: (s: number[]) => boolean) => {
    await expect.poll(async () => {
      const b = await body();
      return b?.state === state && ok(size(b)) && b.box[0].every((v) => v > -20) && b.box[1].every((v) => v < 26);
    }, { timeout: 8000 }).toBe(true);
  };
  await expect.poll(body, { timeout: 15_000 }).not.toBeNull();
  await settled('idle', ([, h]) => h > 13 && h < 19);
  await tapPiece('f4039');
  await expect.poll(() => use(page, (t) => t.seat()), { timeout: 6000 }).toMatchObject({ id: id('f4039'), lie: false });
  await settled('sit', ([, h]) => h > 9 && h < 17);
  await tapPiece('f4081');
  await expect.poll(() => use(page, (t) => t.seat()), { timeout: 6000 }).toMatchObject({ id: id('f4081'), lie: true });
  // lying: long along the cot, low over it
  await settled('lie', ([w, h, d]) => h < 10 && Math.max(w, d) > 11);
  const [fx, fy] = await tent(page, (t) => t.px(-30, 30));
  await page.mouse.click(fx, fy);
  await expect.poll(() => use(page, (t) => t.seat())).toBeNull();
  await settled('idle', ([, h]) => h > 13 && h < 19);
  // the lantern: on as it came, off with a tap; the room's light switch
  expect((await use(page, (t) => t.lights())).pieces).toEqual([{ id: id('f1432'), on: true }]);
  await tapPiece('f1432');
  await expect.poll(async () => (await use(page, (t) => t.lights())).pieces[0].on).toBe(false);
  await page.locator('[data-tent-lights]').click();
  await expect(page.locator('[data-tent-lights]')).toHaveAttribute('data-tent-lights', 'off');
  // kept
  await page.reload();
  await roomUp(page, 'tent');
  await expect.poll(() => use(page, (t) => t.lights())).toEqual({ room: false, pieces: [{ id: id('f1432'), on: false }] });
});

test('in the dark the lamps light the room: eight of them, each light faded in, never popped', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('tent-lamps') || (localStorage.removeItem('island-demo.tent'), localStorage.setItem('tent-lamps', '1')));
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  // ten lamps (NH's lantern, table lamps, floor lamps), all on as they come; noon with the room's light on: no light
  expect(await use(page, (t) => t.fill(['f1432', 'f4050', 'f742', 'f1433', 'f4014', 'f3559', 'f725', 'f1009', 'f1108', 'f1628']))).toBe(10);
  await page.waitForFunction(() => (window as unknown as { __tent: { loading(): number } }).__tent.loading() === 0);
  const lamps = () => page.evaluate(() => (window as unknown as { __tent: { stats(): { lamps: number[] } } }).__tent.stats().lamps);
  expect(await lamps()).toEqual(Array(8).fill(0));
  // the room's light off: dark; in the task the switch took effect in (no frame between) the 8 lights are wanted but
  // still dark (they fade in over the frames after: lampLights.test), then 8 lit
  const atSwitch = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[data-tent-lights]')!.click();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const s = (window as unknown as { __tent: { stats(): { lamps: number[]; lampsWanted: number } } }).__tent.stats();
    return { wanted: s.lampsWanted, lamps: s.lamps };
  });
  expect(atSwitch).toEqual({ wanted: 8, lamps: Array(8).fill(0) });
  await expect.poll(lamps).toEqual(Array(8).fill(1));
});

test('on the walls: a clock from かべかけ hangs on the back wall; a tap on the left wall takes it there; it stays', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('tent-w') || (localStorage.removeItem('island-demo.tent'), localStorage.setItem('tent-w', '1')));
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  await openEdit(page);
  await page.locator('[data-tab="walled"]').click();
  await page.locator('[data-tent-item="f4037"]').click();
  await expect.poll(() => te(page, (t) => t.edit()?.sel)).toMatchObject({ item: 'f4037', f: 0 });
  await expect(page.locator('[data-act="turn"]')).toHaveCount(0);
  await tentStill(page);
  const [x, y] = await page.evaluate(() => (window as unknown as { __tent: { wallPx(w: number, u: number, y: number): [number, number] } }).__tent.wallPx(1, 40, 22));
  await page.mouse.click(x, y);
  await expect.poll(() => te(page, (t) => t.edit()?.sel)).toMatchObject({ f: 1 });
  await page.locator('[data-act="place"]').click();
  await expect.poll(() => te(page, (t) => t.pieces())).toEqual([expect.objectContaining({ item: 'f4037', f: 1 })]);
  await page.reload();
  await roomUp(page, 'tent');
  await expect.poll(() => te(page, (t) => t.pieces())).toEqual([expect.objectContaining({ item: 'f4037', f: 1 })]);
});

test('the HHA: the first time in after a day’s decorating, ハニワくん’s letter rates the room (its points and its ハニワ); once a day; its button shows it again', async ({ page }) => {
  // (a long one: the room loaded more than once, on CI's software GL ~25 s of a 30 s budget)
  test.setTimeout(60_000);
  type H = { total: number; badge: string | null; note: { k: string; v?: string } };
  const hha = () => page.evaluate(() => (window as unknown as { __tent: { hha(): Promise<H> } }).__tent.hha());
  const out = async () => {
    await page.getByRole('button', { name: 'しまに戻る' }).click();
    await expect(page).toHaveURL(islandURL());
  };
  const letter = page.locator('[data-tent-letter]');
  // nothing decorated yet: no letter
  await enter(page);
  await page.waitForTimeout(2000);
  await expect(letter).toHaveCount(0);
  // a log room
  await page.evaluate(() => (window as unknown as { __tent: { fill(c: string[]): number } }).__tent.fill(['f4041', 'f4040', 'f4039', 'f4038', 'f4042', 'f4044', 'f4036', 'f1432', 'f9563']));
  const want = await hha();
  expect(want.badge).not.toBeNull();
  expect(want.note).toEqual({ k: 'series', v: 'log' });
  await out();
  // back in through the door: the letter
  await enter(page);
  await expect(letter).toBeVisible({ timeout: 5000 });
  await expect(letter).toHaveAttribute('data-tent-letter', String(want.total));
  await expect(letter).toHaveAttribute('data-badge', want.badge!);
  await expect(letter.locator('[data-hha-total]')).toContainText(want.total.toLocaleString('ja-JP'));
  await expect(letter.locator('[data-hha-note="series"]')).toContainText('まるた');
  await expect(letter.locator('[data-hha-part="series"]')).toBeVisible();
  await letter.locator('[data-hha-close]').click();
  await expect(letter).toHaveCount(0);
  // once a day: in again, no letter; the ハニワ button shows it
  await out();
  await enter(page);
  await page.waitForTimeout(2000);
  await expect(letter).toHaveCount(0);
  await page.locator('[data-tent-hha]').click();
  await expect(letter).toHaveAttribute('data-tent-letter', String(want.total));
});

test('a stereo: a tap opens K.K.’s song list, おまかせ plays his aircheck (else his live file), a tap again stops it', async ({ page }) => {
  const audio: string[] = [];
  page.on('request', (r) => r.url().includes('/audio/kk/') && audio.push(new URL(r.url()).pathname.replace(/^.*\/audio\//, '')));
  await page.addInitScript(() => {
    if (!localStorage.getItem('tent-hifi')) localStorage.removeItem('island-demo.tent'), localStorage.setItem('tent-hifi', '1');
    localStorage.setItem('island.sound', JSON.stringify({ music: true, sfx: true, volume: 0.8 }));
    (window as { __cues?: string[] }).__cues = [];
  });
  await page.goto('tent' + Q);
  await roomUp(page, 'tent');
  // the jukebox, on a free spot in the room's middle
  expect(await use(page, (t) => t.fill(['f791']))).toBe(1);
  await page.waitForFunction(() => (window as unknown as { __tent: { loading(): number } }).__tent.loading() === 0);
  const p = (await use(page, (t) => t.pieces()))[0];
  const [x, y] = await tile(page, p.x, p.z);
  await page.mouse.click(x, y);
  await expect(page.locator('[data-stereo-picker]')).toBeVisible();
  await page.locator('[data-song="any"]').click();
  await expect(page.locator('[data-stereo-picker]')).toHaveCount(0);
  await expect.poll(() => audio.length).toBeGreaterThan(0);
  expect(audio[0]).toMatch(/^kk\/(aircheck\/)?kk-[a-z0-9-]+\.m4a$/);
  await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate(() => (window as { __cues?: string[] }).__cues)).toContain('toggle-off');
  await expect(page.locator('[data-stereo-picker]')).toHaveCount(0);
});
