// トレイル's photos (docs/hiking.md "Photos": components/hiking/PhotoStrip.svelte, PhotoViewer.svelte, photos.svelte.ts,
// photo.ts) on a paired phone over a record of its own (e2e/record.ts: the relay's real StoreCore): 写真を追加
// with two photos picked (setInputFiles: JPEGs drawn in the page, one carrying an Exif segment with a GPS position), the
// pictures `POST /himg` gets (route-mocked; their bytes served back on `GET /himg/<id>`: never the relay) at most 1600 px
// with no Exif or location, their `hike_pic` ops kept; a tap full screen, a swipe, リストの写真にする (`hike_cover`) and
// the list's row showing it; 削除, 取り消す (nothing sent), 削除 again (the removal sent after UNDO_MS) and the row back on
// its shipped thumb. A second phone (B) reads the photos and the list's choice from the relay (`/himg/<thumb>`).
// Screenshots for the review in /tmp/hiking-photos/.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type Route } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu } from './hud.ts';
import { newRecord } from './record.ts';
import { RELAY_ORIGIN } from './relay.ts';
import { toTrack } from '../src/lib/contract/hikeTrack.ts';

const TRACK = toTrack(readFileSync(join(import.meta.dirname, 'fixtures', 'hiking', 'tiny.gpx'), 'utf8'));
const SHOTS = '/tmp/hiking-photos';
const sheet = (p: Page) => p.locator('dialog[open] [data-hiking]');

/** A `w`×`h` JPEG drawn in the page: its left half `a`, its right half `b`. */
async function drawn(page: Page, w: number, h: number, a: string, b: string): Promise<Buffer> {
  const b64 = await page.evaluate(async ([w, h, a, b]) => {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d')!;
    g.fillStyle = a;
    g.fillRect(0, 0, w / 2, h);
    g.fillStyle = b;
    g.fillRect(w / 2, 0, w / 2, h);
    const x = await new Promise<Blob>((ok) => cv.toBlob((x) => ok(x!), 'image/jpeg', 0.9));
    const u = new Uint8Array(await x.arrayBuffer());
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    cv.width = cv.height = 0;
    return btoa(s);
  }, [w, h, a, b] as const);
  return Buffer.from(b64, 'base64');
}

/** The JPEG with an APP1 Exif segment carrying a GPS IFD (GPSLatitudeRef 'N'). */
function withGps(jpeg: Buffer): Buffer {
  const tiff = Buffer.alloc(44);
  tiff.write('MM', 0, 'ascii');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x8825, 10); tiff.writeUInt16BE(4, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt32BE(26, 18);
  tiff.writeUInt32BE(0, 22);
  tiff.writeUInt16BE(1, 26);
  tiff.writeUInt16BE(0x0001, 28); tiff.writeUInt16BE(2, 30); tiff.writeUInt32BE(2, 32); tiff.write('N\0', 36, 'ascii');
  tiff.writeUInt32BE(0, 40);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body, jpeg.subarray(2)]);
}

/** A picture's metadata segments and size (JPEG's APP1 / APP13 and its frame; WebP's EXIF / XMP chunks and its frame). */
function inspect(b: Buffer): { w: number; h: number; meta: string[] } {
  const meta: string[] = [];
  let w = 0, h = 0;
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length && b[i] === 0xff;) {
      const m = b[i + 1];
      if (m === 0xda) break;
      if (m === 0xe1 || m === 0xed) meta.push(`APP${m - 0xe0}`);
      if (m >= 0xc0 && m <= 0xc2) (h = b.readUInt16BE(i + 5)), (w = b.readUInt16BE(i + 7));
      i += 2 + b.readUInt16BE(i + 2);
    }
    return { w, h, meta };
  }
  for (let i = 12; i + 8 <= b.length;) {
    const tag = b.toString('ascii', i, i + 4), n = b.readUInt32LE(i + 4), d = i + 8;
    if (tag === 'EXIF' || tag === 'XMP ') meta.push(tag);
    if (tag === 'VP8 ') (w = b.readUInt16LE(d + 6) & 0x3fff), (h = b.readUInt16LE(d + 8) & 0x3fff);
    if (tag === 'VP8X') (w = b.readUIntLE(d + 4, 3) + 1), (h = b.readUIntLE(d + 7, 3) + 1);
    i = d + n + (n & 1);
  }
  return { w, h, meta };
}

test('写真を追加 → the strip → full screen → リストの写真 on the list → 削除, 取り消す, 削除', async ({ browser }, info) => {
  const rec = newRecord();
  const context = await browser.newContext({ ...(info.project.name === 'webkit' ? { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true } : { viewport: { width: 393, height: 852 }, hasTouch: true }) });
  await context.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await rec.pair(context, 'A');
  await context.route('**/hiking/tracks/*.json', (r) => r.fulfill({ json: TRACK }));
  await context.route('**/hiking/net/*.json', (r) => r.fulfill({ status: 404, body: '' }));
  const page = await context.newPage();
  // (the page's timers and Date under Playwright's clock, at the record's time: the removal's hold is run past, not
  // waited out: its 4 s of wall time put Linux WebKit's run at its 30 s, 2 of 5 on 12-16, run 49742205345)
  await page.clock.install({ time: rec.now() });
  // the relay's pictures: an upload kept here, served back by its id
  const held = new Map<string, { b: Buffer; type: string }>();
  const uploads: string[] = [];
  const pics = async (r: Route) => {
    const u = new URL(r.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.pathname === '/himg') {
      const id = u.searchParams.get('id') ?? '';
      held.set(id, { b: r.request().postDataBuffer() ?? Buffer.alloc(0), type: r.request().headers()['content-type'] ?? '' });
      uploads.push(id);
      return r.fulfill({ status: 200, json: { ok: true }, headers: cors });
    }
    const x = held.get(u.pathname.slice(6));
    return x ? r.fulfill({ status: 200, body: x.b, headers: { ...cors, 'content-type': x.type } }) : r.fulfill({ status: 404, body: '', headers: cors });
  };
  await page.route(`${RELAY_ORIGIN}/himg**`, pics);
  await page.goto('');
  await islandUp(page);
  await fromMenu(page, 'hiking', 'tap');
  const s = sheet(page);
  const row = s.locator('button.row.trail').first();
  const slug = (await row.getAttribute('data-trail'))!;
  const shipped = await row.locator('img.thumb').getAttribute('src');
  expect(shipped).toContain(`hiking/thumbs/${slug}.webp`);
  await row.tap();
  const view = s.locator(`[data-trail-view="${slug}"]`);
  await expect(view).toBeVisible();
  // the sheet up (its peek's tap), the strip in view: ＋ 写真を追加 alone
  await view.locator('[data-sheet-peek]').tap();
  await expect(view).toHaveAttribute('data-sheet', 'full');
  const strip = view.locator('[data-photo-strip]');
  await strip.scrollIntoViewIfNeeded();
  await expect(strip.locator('[data-photo-add]')).toHaveText(/写真を追加/);
  await expect(strip.locator('[data-photo-input]')).toHaveAttribute('accept', 'image/*');
  await page.screenshot({ path: `${SHOTS}/strip-empty-${info.project.name}.png` });

  // two photos picked: a 3000×2000 one with a GPS position, a portrait 1200×1800
  const big = withGps(await drawn(page, 3000, 2000, '#2e7d32', '#1565c0')), tall = await drawn(page, 1200, 1800, '#c62828', '#f9a825');
  await strip.locator('[data-photo-input]').setInputFiles([{ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: big }, { name: 'IMG_0002.jpg', mimeType: 'image/jpeg', buffer: tall }]);
  await expect(strip.locator('[data-photo]')).toHaveCount(2, { timeout: 20_000 });
  await expect.poll(() => uploads.length, { timeout: 20_000 }).toBe(4);
  for (const id of uploads) {
    const p = inspect(held.get(id)!.b);
    expect(Math.max(p.w, p.h), id).toBeLessThanOrEqual(1600);
    expect(p.meta, id).toEqual([]);
    expect(held.get(id)!.b.includes(Buffer.from('Exif\0')), id).toBe(false);
    expect(held.get(id)!.b.length, id).toBeLessThanOrEqual(900_000);
  }
  await expect.poll(() => rec.sent.filter((x) => x.type === 'hike_pic').length, { timeout: 15_000 }).toBe(2);
  const ops = rec.sent.filter((x) => x.type === 'hike_pic');
  expect(ops.map((o) => [o.ok, o.data.slug, o.data.w, o.data.h])).toEqual([[true, slug, 1600, 1067], [true, slug, 1067, 1600]]);
  expect(uploads.sort()).toEqual([...ops.flatMap((o) => [o.data.img, o.data.th])].sort());
  // uploaded: the relay's copies shown, the object URLs let go (D-01: never pinned for the app's life)
  await expect.poll(() => strip.locator('[data-photo] img').evaluateAll((es) => es.map((e) => (e as HTMLImageElement).src.startsWith('blob:'))), { timeout: 10_000 }).toEqual([false, false]);
  await page.screenshot({ path: `${SHOTS}/strip-${info.project.name}.png` });
  // (the strip whole in its card, never shrunk to the sheet's scroller: 2026-12-08, a 20 px card clipped its cells)
  expect(await strip.evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(124);

  // a tap: full screen at the first, a swipe to the second; リストの写真にする
  await strip.locator('[data-photo]').first().tap();
  const viewer = page.locator('dialog[open][data-hike-viewer]');
  await expect(viewer.locator('[data-photo-count]')).toHaveText('1 / 2');
  await viewer.locator('.pages').evaluate((e) => e.scrollTo({ left: e.clientWidth }));
  await expect(viewer.locator('[data-photo-count]')).toHaveText('2 / 2');
  await expect(viewer.locator('[data-photo-page="1"] img')).toHaveJSProperty('complete', true);
  await page.screenshot({ path: `${SHOTS}/viewer-${info.project.name}.png` });
  await viewer.locator('[data-photo-set-cover]').tap();
  await expect.poll(() => rec.sent.filter((x) => x.type === 'hike_cover').map((x) => [x.ok, x.data])).toEqual([[true, { slug, pic: ops[1].data.id }]]);
  await expect(viewer.locator('[data-photo-set-cover]')).toHaveAttribute('aria-pressed', 'true');
  await viewer.locator('[data-nav-close]').tap();
  await expect(viewer).toHaveCount(0);
  await expect(strip.locator(`[data-photo="${ops[1].data.id}"]`)).toHaveAttribute('data-photo-cover', 'true');

  // back on the list: the row shows the chosen photo's thumb
  await view.locator('.nav.back').tap();
  const back = s.locator(`button.row.trail[data-trail="${slug}"] img.thumb`);
  // (this phone draws its own photos from their bytes; the others read /himg/<thumb>)
  await expect(back).not.toHaveAttribute('src', shipped!);
  await expect.poll(() => back.evaluate((i: HTMLImageElement) => [i.complete, i.naturalWidth, i.naturalHeight])).toEqual([true, 427, 640]);
  await page.screenshot({ path: `${SHOTS}/list-${info.project.name}.png` });

  // B's phone, opened now: the photos and the list's choice from the record, the thumb the relay's /himg/<thumb>
  const other = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
  await other.addInitScript(() => localStorage.setItem('e2e.render', 'none'));
  await rec.pair(other, 'B');
  const pageB = await other.newPage();
  await pageB.route(`${RELAY_ORIGIN}/himg**`, pics);
  await pageB.goto('');
  await islandUp(pageB);
  await fromMenu(pageB, 'hiking', 'tap');
  const rowB = sheet(pageB).locator(`button.row.trail[data-trail="${slug}"] img.thumb`);
  await expect(rowB).toHaveAttribute('src', new RegExp(`/himg/${ops[1].data.th}$`));
  await expect.poll(() => rowB.evaluate((i: HTMLImageElement) => [i.complete, i.naturalHeight])).toEqual([true, 640]);
  await other.close();

  // 削除 on it, 取り消す: nothing sent; 削除 again: the removal after UNDO_MS, the row back on its shipped thumb
  await s.locator(`button.row.trail[data-trail="${slug}"]`).tap();
  await view.locator('[data-sheet-peek]').tap();
  await strip.locator(`[data-photo="${ops[1].data.id}"]`).tap();
  await expect(viewer.locator('[data-photo-count]')).toHaveText('2 / 2');
  await viewer.locator('[data-photo-remove]').tap();
  await expect(viewer.locator('[data-photo-count]')).toHaveText('1 / 1');
  const undo = page.locator('[data-toast-act]');
  await expect(undo).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/removed-${info.project.name}.png` });
  await undo.tap();
  await expect(viewer.locator('[data-photo-count]')).toHaveText(/\/ 2$/);
  expect(rec.sent.filter((x) => x.type === 'hike_pic' && x.data.rm)).toEqual([]);
  // (the viewer stays on the one shown: the restored photo is the second again)
  await viewer.locator('.pages').evaluate((e) => e.scrollTo({ left: e.clientWidth }));
  await expect(viewer.locator('[data-photo-count]')).toHaveText('2 / 2');
  await viewer.locator('[data-photo-remove]').tap();
  // (ui-state/toast.svelte.ts UNDO_MS: the hold's 4 s, run at once)
  await page.clock.fastForward(4_000);
  await expect.poll(() => rec.sent.filter((x) => x.type === 'hike_pic' && x.data.rm).map((x) => [x.ok, x.data.id]), { timeout: 15_000 }).toEqual([[true, ops[1].data.id]]);
  await viewer.locator('[data-nav-close]').tap();
  await view.locator('.nav.back').tap();
  await expect(s.locator(`button.row.trail[data-trail="${slug}"] img.thumb`)).toHaveAttribute('src', shipped!);
  await context.close();
});
