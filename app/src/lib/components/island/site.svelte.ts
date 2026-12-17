// The island on its layout (docs/island-layout.md "How the 3D island reads it"): world.ts's geometry is the
// editable layout's (layoutWorld.ts worldOf, swapped in by world.ts setWorld) for the gameplay (the walk, the critters'
// waters, the fishing, the finds, the doors, the seats, the visitors, the tap areas over the 3D canvas) and the 3D
// scene alike, and follows every change of it (the editor's) as it lands.
//   site.layout   the layout it reads (null before the first sync: world.ts's own fixed island till then, and the
//                 unit tests')
//   site.nav      the layout's walk grid (layout/nav.ts navOf), or null before it
//   site.extent   the layout's box (model.ts extentOf: its land's, its shore), site.midX its middle across (midXOf: 195
//                 on the default island, moved by a lopsided resize)
//   site.rev      bumped by each change applied (a DOM overlay reading world.ts's values reads it to follow)
//   site.sync()   apply what's due now (IslandScene calls it as it opens)
//   site.bare(ids) the seasonal spots empty today (fixedDecor.ts emptySpots): the walk goes over them (navOf `bare`)
import { layout } from '#lib/store/layout.svelte.ts';
import { navOf, type LayoutNav } from '#lib/layout/nav.ts';
import { extentOf, midXOf, type Layout } from '#lib/layout/model.ts';
import { setWorld } from '#lib/world/world.ts';
import { worldOf } from '#lib/world/layoutWorld.ts';
import { layoutSpots, useSpots } from '#lib/world/beach.ts';

class Site {
  rev = $state(0);
  #applied: Layout | null = null;
  #nav: LayoutNav | null = null;
  #extent: ReturnType<typeof extentOf> | null = null;
  #storeExtent: { of: Layout; e: ReturnType<typeof extentOf> } | null = null;
  #heard = false;
  #bare: readonly string[] = [];
  #bareKey = '';
  get layout(): Layout | null {
    void this.rev;
    return this.#applied;
  }
  get nav(): LayoutNav | null {
    void this.rev;
    return this.#nav;
  }
  /** The layout's box (extentOf: the applied layout's, else the store's). */
  get extent(): ReturnType<typeof extentOf> {
    void this.rev;
    if (!this.#applied) {
      // (once a layout, not a scan of the grid each read: midX is read per tree, per bush, per shake)
      const cur = layout.current;
      if (this.#storeExtent?.of !== cur) this.#storeExtent = { of: cur, e: extentOf(cur) };
      return this.#storeExtent.e;
    }
    return (this.#extent ??= extentOf(this.#applied));
  }
  /** The island's middle across (midXOf: its land box's), where a thing turns to face the other way. */
  get midX(): number {
    return midXOf(this.extent.land);
  }

  /** world.ts's geometry as it should be now: the layout's (when on), else world.ts's own. */
  sync(): void {
    if (!this.#heard) {
      this.#heard = true;
      layout.on(() => this.sync());
    }
    const want = layout.current;
    if (want === this.#applied) return;
    this.#apply(want);
  }
  /** The seasonal spots empty now (IslandScene's, from the day's pieces): the walk grid without them, when they change. */
  bare(ids: readonly string[]): void {
    const key = [...ids].sort().join(' ');
    if (key === this.#bareKey) return;
    this.#bare = ids;
    this.#bareKey = key;
    if (this.#applied) this.#apply(this.#applied);
  }
  #apply(want: Layout | null): void {
    this.#applied = want;
    this.#nav = want ? navOf(want, this.#bare) : null;
    this.#extent = null;
    setWorld(want && this.#nav ? worldOf(want, this.#nav) : null);
    // the day's weeds and fossils on the layout's open grass (beach.ts)
    useSpots(want ? layoutSpots(() => this.#applied ?? layout.current) : null);
    this.rev++;
  }
}

export const site = new Site();
