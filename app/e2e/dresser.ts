// すがた's panel taps (look.spec, nav.spec): a tile scrolled to first and tapped once the stage is still. The scroll
// compacts the stage (262 → 150 px, a height transition that moves the panel); a tap during it landed on another tile
// or none (LK-01: the round trip and the guest, WebKit, 1 in 50; 8 in 50 once the tab switch got faster).
import { expect, type Locator } from './fixtures.ts';

/** `tile` (in the open すがた's panel) scrolled into view, the stage settled into the height that scroll gives it, tapped. */
export async function tapSettled(tile: Locator): Promise<void> {
  await tile.scrollIntoViewIfNeeded();
  await expect.poll(() => tile.evaluate((el) => {
    const panel = el.closest('.panel') as HTMLElement, stage = el.closest('dialog')!.querySelector('[data-look-stage]')!;
    // (scrolled: compact, as LookPage's scroll handler makes it; and no transition running in the stage, its hint's
    // loop aside)
    const mode = stage.getAttribute('data-look-stage');
    return (panel.scrollTop <= 8 || mode !== 'full') && !stage.getAnimations({ subtree: true }).some((a) => a instanceof CSSTransition);
  })).toBe(true);
  await tile.click();
}
