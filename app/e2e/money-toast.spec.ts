// お金's banners and its top (docs/finance.md "Toasts"): no island on any of its pages. An add on the /money app (at
// 375, 393 and 430 px) and in the island's お金 sheet shows the plain banner: no figure (no img, no svg, no pebble), the
// system font, 12px 16px padding, 16px in from the sides and over the home indicator's area, clear of 支出を追加; on
// /money no chunk of the island's figures is ever fetched. The status bar's band: solid お金's ground, fixed at the top
// over the rows, as tall as the safe area (an iPhone's, 47 px, emulated: a desktop browser has none), the page's ground
// the same. WebKit taps, Chromium clicks.
import { expect, test, type Locator, type Page } from './fixtures.ts';
import { islandUp } from './island.ts';
import { fromMenu } from './hud.ts';

const DATE = '2026-11-20T12:00';
let how: 'tap' | 'click' = 'click';
const press = (l: Locator) => l[how]();
test.beforeEach(({}, info) => void (how = info.project.name.startsWith('webkit') ? 'tap' : 'click'));
const GROUND = 'rgb(247, 245, 242)';
/** An iPhone 15's safe areas, portrait (tokens.css --safe-*: env() is 0 off a phone). */
const SAFE = { top: 47, bottom: 34 };
const safeAreas = (page: Page) => page.evaluate(({ top, bottom }) => {
  const s = document.documentElement.style;
  s.setProperty('--safe-top', `${top}px`);
  s.setProperty('--safe-bottom', `${bottom}px`);
}, SAFE);

/** An expense of ¥500 through the form; the banner it leaves. */
async function add(page: Page): Promise<Locator> {
  await press(page.locator('[data-fin-add]'));
  await page.locator('[data-fin-field="amt"]').fill('500');
  await press(page.locator('[data-fin-save]'));
  await expect(page.locator('[data-fin-form]')).toHaveCount(0);
  const banner = page.locator('.banner[role="status"]');
  await expect(banner).toContainText('追加しました');
  return banner;
}

/** The banner is お金's: no figure, its type, its padding and its room on the screen. */
async function plain(page: Page, banner: Locator) {
  await expect(banner).toHaveClass(/\bplain\b/);
  await expect(banner.locator('img, svg, .pebble, .re')).toHaveCount(0);
  const look = await banner.evaluate((el) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return { font: s.fontFamily, pad: s.padding, bg: s.backgroundColor, left: r.left, right: innerWidth - r.right, width: r.width };
  });
  expect(look.font).not.toMatch(/Zen Maru|Fredoka/);
  expect(look.pad).toBe('12px 16px');
  expect(look.bg).toBe('rgb(255, 255, 255)');
  expect(look.left).toBeGreaterThanOrEqual(15.5);
  expect(look.right).toBeGreaterThanOrEqual(15.5);
  expect(look.width).toBeLessThanOrEqual(480);
  // 16 px over the home indicator's area (measured at rest: the slide-in's 12 px aside)
  await expect.poll(() => banner.evaluate((el) => Math.round(innerHeight - el.getBoundingClientRect().bottom))).toBe(SAFE.bottom + 16);
  // never over 支出を追加
  const a = (await page.locator('[data-fin-add]').boundingBox())!, b = (await banner.boundingBox())!;
  expect(a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
}

/** The status bar's band: fixed at the top, opaque お金's ground, the safe area's height, above the balance band. */
async function band(page: Page) {
  const b = page.locator('[data-money] .topband');
  const s = await b.evaluate((el) => (({ position, top, backgroundColor, height }) => ({ position, top, backgroundColor, height }))(getComputedStyle(el)));
  expect(s).toEqual({ position: 'fixed', top: '0px', backgroundColor: GROUND, height: `${SAFE.top}px` });
  // it stays put while the rows scroll under it
  await page.locator('[data-money]').evaluate((el) => el.scrollBy(0, 400));
  expect(await b.evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
}

for (const width of [375, 393, 430]) {
  test(`/money at ${width} px: an add's banner is plain, in from the edges, its figures never fetched; the band and the page's ground お金's`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    const kit: string[] = [];
    page.on('request', (r) => void (/islandKitParts|\/(Host|OfficialArt|PersonFace)\.[\w-]+\.js/.test(r.url()) && kit.push(r.url())));
    await page.goto(`money/?demo&date=${DATE}`);
    await expect(page.locator('[data-money-app="ready"] [data-money]')).toBeVisible();
    await safeAreas(page);
    await band(page);
    expect(await page.evaluate(() => [document.documentElement, document.body].map((e) => getComputedStyle(e).backgroundColor))).toEqual([GROUND, GROUND]);
    await page.locator('[data-money]').evaluate((el) => el.scrollTo(0, 0));
    await plain(page, await add(page));
    expect(kit).toEqual([]);
  });
}

test("the island's お金 sheet: an add's banner is plain (no しずえ); the band over the status bar is お金's ground", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(`?demo&date=${DATE}`);
  await islandUp(page);
  await safeAreas(page);
  await fromMenu(page, 'money', how);
  await expect(page.locator('dialog[open] [data-money]')).toBeVisible();
  await band(page);
  await page.locator('[data-money]').evaluate((el) => el.scrollTo(0, 0));
  await plain(page, await add(page));
});
