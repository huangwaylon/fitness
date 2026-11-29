// The catch's plate (critters.svelte.ts): NH's caption on a plate with the official icon, popping up out of the catch
// (CatchStack.svelte, in the bottom stack), the find recorded in the shared ずかん (or kept as goods: junk, Bunny Day's
// water egg), the island told of a fish or a bug.
import { showCatch } from './catchCard.ts';
import { catchLine, loadNames } from './catchLine.ts';
import { recordFind, recordGoods } from '#lib/store/actions.ts';
import { eggTime, eventNow } from '#lib/world/events.ts';
import { eggOnLine } from '#lib/world/eggs.ts';
import { findArt } from '#lib/world/beach.ts';
import { critterArt } from '#lib/world/critterBits.ts';
import { findKind, type BugId, type Catch, type FishId, type JunkId } from '#lib/world/critters.ts';
import { now } from '#lib/time/clock.ts';
import { t } from '#lib/i18n/index.ts';
import type { DiveItem } from '#lib/world/sea.ts';
import type { PondFishId } from '#lib/world/pondFish.ts';
import { stillMine } from './critterShare.ts';

/** The plates of the island `scene` (its `island:catch` events); `sea`: the sea creatures' table once loaded. */
export function catchPlates(scene: () => HTMLElement | undefined, sea: () => object | null, rand: () => number) {
  /** The plates asked for: only a newer one drops one still waiting for its words (a spawn, a line or a dig in the
   *  meantime dropped it, its find already recorded: the session's first catch, its names' fetch the wait). */
  let plates = 0;
  /** The catch of `item` (its shared id `cid`) popping up at (x, y) (stage units). */
  return async function show(item: Catch | DiveItem, x: number, y: number, cid?: string) {
    // the partner's claim reached the relay first: it's theirs (its plate is the news's)
    if (!stillMine(cid)) return;
    const pearl = item === 'pearl', S = sea();
    const kind = pearl ? 'shell' : S && item in S ? 'sea' : findKind(item as FishId | PondFishId | JunkId | BugId);
    // Bunny Day's celebrations: now and then a fish on the line (any water's) is NH's water egg (a caption only, no find)
    const t0 = now();
    if (kind === 'fish' && eggTime(eventNow(t0)) && eggOnLine(rand)) {
      const n = ++plates;
      await loadNames().catch(() => {});
      if (plates !== n) return;
      recordGoods('water-egg', cid && `catch:${cid}`);
      showCatch(x, y, findArt('water-egg'), t('beach.fished', { name: t('beach.name.water-egg') }));
      return;
    }
    // the shared ずかん: the first catch of each fish, bug or sea creature (junk isn't a find; the pearl is a shell) gets
    // a second page saying so
    const added = kind ? recordFind(kind, item, cid && `catch:${cid}`) : false;
    // junk is no find, but it's kept (the shop buys it: contract/pocket.ts goods)
    if (!kind) recordGoods(item, cid && `catch:${cid}`);
    // a fish or a bug tells the island (Turkey Day's Franklin and Wendell wait for a fish; Chip and Nat cheer)
    if (kind === 'fish' || kind === 'bug') scene()?.dispatchEvent(new CustomEvent('island:catch', { detail: { kind, id: item } }));
    const n = ++plates;
    const text = pearl ? await loadNames().then(() => t('beach.picked', { name: t('beach.name.pearl') }), () => '') : await catchLine(item as Catch);
    if (plates !== n) return;
    const art = pearl ? findArt(item) : critterArt(item as Catch);
    showCatch(x, y, art, text, added);
  };
}
