// The navigation journeys' helpers (docs/design.md "Navigation", e2e/nav.spec.ts): where the app is (navState: the route,
// the history's length, the open sheets, the topmost's title and whether its ‹ shows), the two ways out by every input
// (back: ‹ · Esc · the system's back; close: ✕ · a swipe down from the title bar · the backdrop · Esc), and where that
// landed (expectLands). The ‹ and ✕ are NavBar's [data-nav-back] / [data-nav-close], in the topmost open sheet.
//   await back(page, 'chevron'); await expectLands(page, { title: '設定', sheets: 1 });
import { expect, type Locator, type Page } from './fixtures.ts';

export interface NavState {
  /** location.pathname (the base path kept). */
  route: string;
  /** history.length. */
  history: number;
  /** The open sheets (dialog[open], a sinking one not counted). */
  sheets: number;
  /** The topmost sheet's accessible name. */
  label: string | null;
  /** The topmost sheet's shown title bar's title (its heading, shown or not). */
  title: string | null;
  /** Its ‹ shows. */
  canBack: boolean;
}

/** Where the app is now. */
export const navState = (page: Page): Promise<NavState> =>
  page.evaluate(() => {
    const shown = (el: Element) => (el as HTMLElement).checkVisibility?.() ?? (el as HTMLElement).offsetParent !== null;
    const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => !d.classList.contains('sinking'));
    // the topmost: the one holding the focus, else the last opened in document order (a nested one after its host)
    const top = open.find((d) => d.contains(document.activeElement) && ![...d.querySelectorAll('dialog[open]')].some((n) => n.contains(document.activeElement))) ?? open.at(-1) ?? null;
    const mine = (sel: string) => (top ? [...top.querySelectorAll<HTMLElement>(sel)].filter((e) => e.closest('dialog') === top) : []);
    const heading = mine('.navbar h2').find((h) => shown(h.closest('.navbar')!)) ?? null;
    return {
      route: location.pathname,
      history: history.length,
      sheets: open.length,
      label: top?.getAttribute('aria-label') ?? null,
      title: heading?.textContent?.trim() ?? null,
      canBack: mine('[data-nav-back]').some(shown)
    };
  });

/** The topmost open sheet (the last in the top layer that isn't sinking). */
const topSheet = (page: Page): Locator => page.locator('dialog[open]:not(.sinking)').last();
/** A NavBar button of the topmost sheet, the one shown (a sheet open inside it is the topmost then). */
const own = (page: Page, hook: 'nav-back' | 'nav-close'): Locator =>
  topSheet(page).locator(`[data-${hook}]:visible`).first();

/** A popped level gone (NavLevels' levelMotion: it slides out over the one below for 200 ms, inert and aria-hidden, so
 *  role locators skip it but CSS and text ones still find its fields and rows twice, and boxes measured meanwhile see
 *  it). After a pop, before a CSS / text locator or a measure that would see the level left. */
export const popped = (page: Page): Promise<void> => expect(page.locator('[data-lvl-out]')).toHaveCount(0);

/** Every finite animation under `el` ended (a level's slide in, its foot's): a box read next is where it rests. The
 *  outgoing level gone (`popped`) isn't that: on a loaded runner the incoming one was still ~2 px short of its place
 *  (food.spec's slim foot, Linux WebKit, 12-10). Infinite ones (a spinner) are left out. */
export const animsDone = (el: Locator): Promise<void> =>
  el.evaluate((e) => Promise.all(e.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))).then(() => {}));

/** ‹ by one input: the chevron, Esc, or the system's back (page.goBack: the viewer's, a room's). */
export async function back(page: Page, via: 'chevron' | 'esc' | 'system' = 'chevron'): Promise<void> {
  if (via === 'system') return void (await page.goBack());
  if (via === 'esc') return page.keyboard.press('Escape');
  await own(page, 'nav-back').click();
}

/** ✕ by one input: the button, a swipe down from the title bar (paper sheets), a tap on the backdrop (paper), or Esc
 *  (on a top level, where no ‹ shows). */
export async function close(page: Page, via: 'x' | 'swipe' | 'backdrop' | 'esc' = 'x'): Promise<void> {
  if (via === 'esc') return page.keyboard.press('Escape');
  if (via === 'x') return own(page, 'nav-close').click();
  const box = await topSheet(page).boundingBox();
  if (!box) throw new Error('nav.close: no sheet open');
  if (via === 'backdrop') {
    if (box.y < 24) throw new Error('nav.close: a full-height sheet has no backdrop');
    return page.mouse.click(box.x + box.width / 2, box.y / 2);
  }
  // the drag from the title bar (its grip): down past a quarter of the sheet
  const grip = await topSheet(page).locator('[data-sheet-grip]').first().boundingBox();
  if (!grip) throw new Error('nav.close: the sheet has no grip (a full-height sheet never swipes)');
  const x = grip.x + 24, y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (box.height / 2) * (i / 8));
  await page.mouse.up();
}

/** It landed there (polled: a pop's or a sink's motion settles first); only the fields given are checked. */
export async function expectLands(page: Page, want: Partial<NavState>): Promise<void> {
  await expect.poll(async () => {
    const s = await navState(page);
    return Object.fromEntries(Object.keys(want).map((k) => [k, s[k as keyof NavState]]));
  }).toEqual(want);
}
