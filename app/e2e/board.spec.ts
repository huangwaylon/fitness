// The island's bulletin board (docs/board.md): a tap walks my villager up to it and opens it (the camera dollies to
// its face); a note written there is on the board, on every phone at once (the demo's tabs share
// the record's rows through localStorage, as phones share the record), with a 「！」 over the board for the others; an
// author edits their own, and anyone (the guest too) takes down anyone's. Also: a member's and the guest's removals, a
// note after a reload and from the record's snapshot, 「‹ しま」 under the HUD and the face under both. The face is a
// canvas: read through `window.__board.drawn()` (its texts) and `__board.face3()` (the 3D face's box: on the cork, in
// front of NH's notes). The keyboard: e2e/keyboard.ts stubs `visualViewport` as iOS changes it (336 px: an iPhone 15's
// keyboard and its bar) and checks the field and its controls lie in the visible part, the face above them;
// `SHOTS=<dir>` writes `board-keyboard.png`.
import { expect, test, type BrowserContext, type Page, PINNED_DATE } from './fixtures.ts';
import { boardUnseen, islandUp, settled, tapBoard, w3 } from './island.ts';
import { RELAY_ORIGIN } from './relay.ts';
import { KEYBOARD_PX, aboveKeyboard, fakeKeyboard, keyboard } from './keyboard.ts';
import { hudMenu } from './hud.ts';

test.use({ viewport: { width: 393, height: 852 } });
const DATE = PINNED_DATE;

async function open(ctx: BrowserContext, as: 'A' | 'B' | 'G') {
  const page = await ctx.newPage();
  await page.goto(`?demo&date=${DATE}${as === 'A' ? '' : `&as=${as}`}`);
  await islandUp(page);
  await page.waitForFunction(() => (window as unknown as { __world?: unknown }).__world);
  return page;
}

const view = (p: Page) => p.getByRole('dialog', { name: 'けいじばん' });
const note = (p: Page, text: string) => view(p).getByRole('button', { name: new RegExp(`「${text}」$`) });

async function openBoard(p: Page) {
  await p.bringToFront();
  await tapBoard(p);
  await expect(view(p)).toBeVisible({ timeout: 10_000 });
}
async function write(p: Page, text: string) {
  // a note being read: put it back first (the controls are under it)
  if (await view(p).locator('[data-board-read]').count()) await view(p).getByRole('button', { name: '閉じる' }).click();
  await view(p).getByRole('button', { name: '書き込む' }).click();
  const field = view(p).getByRole('textbox', { name: 'メモ' });
  await expect(field).toBeFocused();
  await field.fill(text);
  await view(p).getByRole('button', { name: '貼る' }).click();
  await expect(note(p, text)).toBeVisible();
}
async function close(p: Page) {
  await view(p).getByRole('button', { name: /戻る/ }).click();
  await expect(view(p)).toBeHidden();
}

test('a tap walks my villager up to the board, it opens, and a note written there is on it', async ({ page, context }) => {
  void page;
  const a = await open(context, 'A');
  const before = await a.evaluate(() => (window as unknown as { __world: { mine(): [number, number] } }).__world.mine());
  await openBoard(a);
  // my villager walked up to it first (it stands in front of the board's face, on the beach)
  const after = await a.evaluate(() => (window as unknown as { __world: { mine(): [number, number] } }).__world.mine());
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeGreaterThan(30);
  expect(after[1]).toBeLessThan(110);
  await expect(view(a)).toContainText('1 / 1');
  await write(a, 'きょうは 1まんぽ あるいた！');
  // the counter and the caps: 4 lines and 100 characters at most, as typed
  await view(a).getByRole('button', { name: '書き込む' }).click();
  const field = view(a).getByRole('textbox', { name: 'メモ' });
  await field.fill('1\n2\n3\n4\n5');
  await expect(field).toHaveValue('1\n2\n3\n4');
  await field.fill('あ'.repeat(120));
  await expect(field).toHaveValue('あ'.repeat(100));
  await expect(view(a)).toContainText('あと0文字');
  await view(a).getByRole('button', { name: 'キャンセル' }).click();
  // a note reads in full; text is only ever text
  await write(a, '<b>やあ</b>');
  await note(a, '<b>やあ</b>').click();
  await expect(view(a).locator('[data-board-read] .text')).toHaveText('<b>やあ</b>');
  await expect(view(a).locator('[data-board-read] b')).toHaveText('ウェイ');
  await close(a);
  // my own notes put no 「！」 over the board
  await expect.poll(() => boardUnseen(a)).toBe(false);
});

test('a second phone sees the note at once; an author edits and takes down their own, a member anyone’s', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
  const a = await open(ctx, 'A'), b = await open(ctx, 'B');
  await openBoard(a);
  await write(a, 'つりたいかい 3じから');
  // うめ's phone: the 「！」 over the board, then the note on it
  await b.bringToFront();
  await expect.poll(() => boardUnseen(b), { timeout: 10_000 }).toBe(true);
  await openBoard(b);
  await expect(note(b, 'つりたいかい 3じから')).toBeVisible();
  await close(b);
  await expect.poll(() => boardUnseen(b)).toBe(false);
  // ウェイ edits it: うめ sees the new text
  await a.bringToFront();
  await note(a, 'つりたいかい 3じから').click();
  await view(a).getByRole('button', { name: '編集' }).click();
  await view(a).getByRole('textbox', { name: 'メモ' }).fill('つりたいかい 4じから');
  await view(a).getByRole('button', { name: '保存' }).click();
  await expect(note(a, 'つりたいかい 4じから')).toBeVisible();
  await expect(note(a, 'つりたいかい 3じから')).toHaveCount(0);
  await close(a);
  await openBoard(b);
  await expect(note(b, 'つりたいかい 4じから')).toBeVisible();
  // うめ can't edit ウェイ's note, but may take it down
  await note(b, 'つりたいかい 4じから').click();
  await expect(view(b).getByRole('button', { name: '編集' })).toHaveCount(0);
  await write(b, 'うめの メモ');
  await note(b, 'つりたいかい 4じから').click();
  // 削除: at once, 取り消す on the banner (no tap-twice ask)
  await view(b).getByRole('button', { name: '削除' }).click();
  await expect(note(b, 'つりたいかい 4じから')).toHaveCount(0);
  await expect(b.getByRole('button', { name: '取り消す' })).toBeVisible();
  // うめ takes down her own
  await note(b, 'うめの メモ').click();
  await view(b).getByRole('button', { name: '削除' }).click();
  await expect(view(b).locator('[data-note]')).toHaveCount(0);
  await expect(view(b)).toHaveAttribute('data-board-view', '3d');
  await close(b);
  // ウェイ's phone: both gone
  await openBoard(a);
  await expect(view(a).locator('[data-note]')).toHaveCount(0);
  await ctx.close();
});

test('the guest posts and edits its own, and takes down anyone’s as a member does', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
  const a = await open(ctx, 'A'), g = await open(ctx, 'G');
  await openBoard(a);
  await write(a, 'ようこそ！');
  await close(a);
  await openBoard(g);
  await expect(note(g, 'ようこそ！')).toBeVisible();
  await note(g, 'ようこそ！').click();
  await expect(view(g).getByRole('button', { name: '削除' })).toBeVisible();
  await expect(view(g).getByRole('button', { name: '編集' })).toHaveCount(0);
  await write(g, 'おじゃまします');
  await note(g, 'おじゃまします').click();
  await view(g).getByRole('button', { name: '編集' }).click();
  await view(g).getByRole('textbox', { name: 'メモ' }).fill('おじゃましました');
  await view(g).getByRole('button', { name: '保存' }).click();
  await expect(note(g, 'おじゃましました')).toBeVisible();
  await close(g);
  // ウェイ sees the guest's note, and may take it down
  await openBoard(a);
  await expect(note(a, 'おじゃましました')).toBeVisible();
  await note(a, 'おじゃましました').click();
  await expect(view(a).getByRole('button', { name: '削除' })).toBeVisible();
  await ctx.close();
});

// ---- what the face shows (the notes' buttons are only tap areas: the text is drawn on the canvas) ----
type BoardHook = { drawn(): string[]; face3(): { min: number[]; max: number[] } | null };
const drawn = (p: Page) => p.evaluate(() => (window as unknown as { __board: BoardHook }).__board.drawn());
const face3 = (p: Page) => p.evaluate(() => (window as unknown as { __board: BoardHook }).__board.face3());

test('a note written is drawn on the face at once, and still after a reload', async ({ page }) => {
  await page.goto(`?demo&date=${DATE}`);
  await islandUp(page);
  await page.waitForFunction(() => (window as unknown as { __board?: unknown }).__board);
  await openBoard(page);
  expect(await drawn(page)).toEqual([]);
  await write(page, 'よみかえし テスト');
  expect(await drawn(page)).toEqual(['よみかえし テスト']);
  await close(page);
  await page.reload();
  await islandUp(page);
  await openBoard(page);
  await expect(note(page, 'よみかえし テスト')).toBeVisible();
  expect(await drawn(page)).toEqual(['よみかえし テスト']);
});

test('「‹ しま」 sits under the HUD, never over it, and the face under both', async ({ page }) => {
  // (the 3D island loads its models: 20-odd s on CI before the board opens)
  test.setTimeout(60_000);
  await page.goto(`?demo&date=${DATE}`);
  await islandUp(page);
  const hud = (await hudMenu(page).boundingBox())!;
  await openBoard(page);
  await expect(view(page)).toHaveAttribute('data-board-view', '3d');
  const back = (await view(page).getByRole('button', { name: /戻る/ }).boundingBox())!;
  expect(back.y).toBeGreaterThanOrEqual(hud.y + hud.height);
  // the face (its notes' tap areas lie over the 3D board's, once the camera is there)
  const face = view(page).getByRole('group', { name: 'けいじばん' });
  await expect(face).toBeVisible({ timeout: 10_000 });
  expect((await face.boundingBox())!.y).toBeGreaterThanOrEqual(back.y + back.height);
});

// ---- the record's posts on a paired phone (the relay mocked: its snapshot holds one of うめ's notes) ----
async function pairedWithPost(page: Page) {
  // the pinned day's noon (e2e/fixtures.ts; a run at night had my villager asleep, so it never walked up)
  const day = PINNED_DATE.slice(0, 10);
  const now = Date.parse(`${day}T12:00:00+09:00`), at = now - 3_600_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const snap = {
    ok: true, me: 'A', now: iso(now), rev: 'e1',
    rows: { metrics: [], events: [[iso(at), 'B', 'ev-board-1', 'board', JSON.stringify({ id: `b${at.toString(36)}abcd`, at, p: at, t: 'Hi!!' })]] }
  };
  await page.addInitScript(() => localStorage.setItem('island.key', 'ab'.repeat(16)));
  await page.routeWebSocket(/\/room/, () => {});
  await page.route(`${RELAY_ORIGIN}/**`, (route) => {
    let action = '';
    try {
      action = JSON.parse(route.request().postData() ?? '{}').action;
    } catch { /* not JSON */ }
    return route.fulfill({
      status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: action === 'snapshot' ? JSON.stringify(snap) : '{"ok":true}'
    });
  });
  await page.goto(`?date=${day}T12:00`);
  await page.waitForFunction(() => (window as unknown as { __board?: unknown }).__board);
}

test('a note in the record’s snapshot is on the board when it opens', async ({ page }) => {
  test.setTimeout(60_000);
  await pairedWithPost(page);
  await expect.poll(() => boardUnseen(page), { timeout: 10_000 }).toBe(true);
  await openBoard(page);
  await expect(note(page, 'Hi!!')).toBeVisible();
  expect(await drawn(page)).toEqual(['Hi!!']);
  await write(page, 'みえる？');
  expect(await drawn(page)).toEqual(['みえる？', 'Hi!!']);
});

test('on the 3D island the face rides on the board’s cork, in front of NH’s notes', async ({ page }) => {
  test.setTimeout(60_000);
  await pairedWithPost(page);
  const where = () => page.evaluate(() => (window as unknown as { __world3d?: { where(id: string): { x: number; y: number; z: number } | null } }).__world3d?.where('board') ?? null);
  await expect.poll(where, { timeout: 20_000 }).not.toBeNull();
  await expect.poll(() => face3(page), { timeout: 10_000 }).not.toBeNull();
  const at = (await where())!, box = (await face3(page))!;
  // the cork (board.md: model y 3.5…13.5 about x 0, at 3.5 u a unit), in front of NH's own notes (z +1.02, three's
  // z: toward the camera)
  const S = 3.5;
  expect(Math.abs(box.min[1] - (at.y + 3.5 * S))).toBeLessThan(1);
  expect(Math.abs(box.max[1] - (at.y + 13.5 * S))).toBeLessThan(1);
  expect(Math.abs((box.min[0] + box.max[0]) / 2 - at.x)).toBeLessThan(1);
  expect(box.min[2] - at.z).toBeGreaterThan(1.02 * S);
  expect(box.min[2] - at.z).toBeLessThan(1.1 * S);
  await openBoard(page);
  await expect(view(page)).toHaveAttribute('data-board-view', '3d');
  await expect(note(page, 'Hi!!')).toBeVisible();
  expect(await drawn(page)).toEqual(['Hi!!']);
  // my villager (who walked up to it) is faded out of the way between the camera and the board, back once it closes
  const away = () => page.evaluate(() => {
    const w = window as unknown as { __world: { mine(): [number, number] }; __world3d: { away(x: number, z: number): boolean } };
    return w.__world3d.away(...w.__world.mine());
  });
  await expect.poll(away).toBe(true);
  await view(page).getByRole('button', { name: '戻る' }).click();
  await expect.poll(away).toBe(false);
});

// ---- writing with the keyboard up (iOS's, simulated: e2e/keyboard.ts) ----
test('writing with the keyboard up: the field, its controls and the face with the note as typed stay above it', async ({ page }) => {
  test.setTimeout(60_000);
  await fakeKeyboard(page);
  await page.goto(`?demo&date=${DATE}`);
  await islandUp(page);
  await openBoard(page);
  await expect(view(page)).toHaveAttribute('data-board-view', '3d');
  await expect(view(page)).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  await view(page).getByRole('button', { name: '書き込む' }).click();
  const field = view(page).getByRole('textbox', { name: 'メモ' });
  await expect(field).toBeFocused();
  await keyboard(page, KEYBOARD_PX);
  const text = 'みえてる？\nキーボードの うえ';
  await field.fill(text);
  // the composer just above the keyboard, the face (the note as typed on it) above the composer
  await expect.poll(async () => (await aboveKeyboard(page, '[data-board-write]')).ok).toBe(true);
  const bar = await aboveKeyboard(page, '[data-board-write]');
  expect(bar.bottom).toBeGreaterThan(852 - KEYBOARD_PX - 40);
  expect(await drawn(page)).toEqual([text]);
  const faceOk = async () => {
    const f = await aboveKeyboard(page, '[data-board-face-box]');
    return f.ok && f.bottom <= bar.top + 1 && f.bottom - f.top > 120;
  };
  await expect.poll(faceOk, { timeout: 10_000 }).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/board-keyboard.png` });
  // the keyboard goes (its ✓): the controls back at the screen's foot, the face still clear of them
  await keyboard(page, 0);
  await expect.poll(async () => (await aboveKeyboard(page, '[data-board-write]')).bottom).toBeGreaterThan(852 - 100);
  await expect.poll(async () => (await aboveKeyboard(page, '[data-board-face-box]')).ok, { timeout: 10_000 }).toBe(true);
  // up again and posted: the note on the face, the face above the keyboard
  await keyboard(page, KEYBOARD_PX);
  await view(page).getByRole('button', { name: '貼る' }).click();
  await expect(view(page).locator('[data-note]')).toHaveCount(1);
  expect(await drawn(page)).toEqual([text]);
  await expect.poll(async () => (await aboveKeyboard(page, '[data-board-face-box]')).ok, { timeout: 10_000 }).toBe(true);
  // a draft given up (キャンセル) leaves the face as it was
  await view(page).getByRole('button', { name: '書き込む' }).click();
  await view(page).getByRole('textbox', { name: 'メモ' }).fill('やっぱり やめ');
  expect(await drawn(page)).toEqual(['やっぱり やめ', text]);
  await view(page).getByRole('button', { name: 'キャンセル' }).click();
  expect(await drawn(page)).toEqual([text]);
});

// (engine.ts restore: a focus move cutting into it, BoardView's re-frame as the visible part changed, used to leave the
// camera in the board's framing with no focus to go back from, till the island remounted)
test('the keyboard still going down as the board closes (a note just posted): the camera comes back exactly where it was', async ({ page }) => {
  await fakeKeyboard(page);
  await page.goto(`?demo&date=${DATE}`);
  await islandUp(page);
  await settled(page);
  const cam = () => w3(page, (w) => w.view());
  const was = await cam();
  await openBoard(page);
  await expect(view(page)).toHaveAttribute('data-board-view', '3d');
  await expect(view(page)).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  await view(page).getByRole('button', { name: '書き込む' }).click();
  await view(page).getByRole('textbox', { name: 'メモ' }).fill('またね');
  await keyboard(page, KEYBOARD_PX);
  await view(page).getByRole('button', { name: '貼る' }).click();
  // 戻る at once, iOS's keyboard (the field blurred) still on its way down: the visible part changes as the camera
  // dollies back
  await view(page).getByRole('button', { name: '戻る' }).click();
  await keyboard(page, 0);
  await expect(view(page)).toBeHidden();
  await settled(page);
  const now = await cam();
  for (const k of ['camZ', 'zoom', 'camX'] as const) expect(Math.abs(now[k] - was[k]), k).toBeLessThan(0.5);
});

