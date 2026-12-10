<script lang="ts" module>
  /** The ベル still in the air (HudMenu's ベル row holds its number by this much until they land). */
  export const coinsInFlight = $state({ bells: 0 });
</script>

<script lang="ts">
  // Today's new ベル flying into the HUD's menu (HudMenu, the leaf at the sky's top-right corner, where the ベル row
  // drops from): when a sync brings goals met since this phone last showed them (SCENE.bellsSeen, per day), a "+1"
  // pops over that fruit under its tree on the island and three coins hop up into the leaf (or, the menu open, into the
  // ベル row's number) (CoinFlow); it squashes as each flight lands and the ベル row's number counts up by it
  // (coinsInFlight), today's +N flashing by it. It all waits while a sheet, the panel or the harvest covers the scene.
  //   <HudCoins {view} {covered} {later} />
  import { onMount, untrack } from 'svelte';
  import type { PersonId, RingBells, WeekView } from '#lib/types.ts';
  import { RING_FRUITS } from '#lib/config/rules.ts';
  import CoinFlow, { type Flight } from './CoinFlow.svelte';
  import { localKV, readJson, SCENE, writeJson } from '#lib/sync/storage.ts';
  import { cue } from '#lib/sound/cues.ts';
  import { FRUIT_SPOTS, fruitLean } from '#lib/world/scene.ts';
  import { site } from './site.svelte.ts';
  import { GOAL_TREES } from '#lib/world/world.ts';
  import { live } from './camera.svelte.ts';

  interface Props {
    view: WeekView;
    /** A sheet or the harvest covers the scene: hold the coins until it is gone. */
    covered: boolean;
    /** The page's timer (cleared with the page). */
    later: (fn: () => void, ms: number) => void;
  }
  let { view, covered, later }: Props = $props();
  /** A frame drawn since the mount: the first look (its stage and landing measured, a forced layout of ~19 ms at 4×
   *  CPU) waits for the page's first frame, out of the mount's long task. */
  let drawn = $state(false);
  onMount(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const r = requestAnimationFrame(() => (t = setTimeout(() => (drawn = true))));
    return () => (cancelAnimationFrame(r), clearTimeout(t));
  });

  /** At most this many flights at once (one per person × fruit is 8). */
  const MAX_FLIGHTS = 8;

  let flights = $state<Flight[]>([]);
  /** The island's stage on screen (px) and where the coins land in stage units, measured when coins take off. */
  let stage = $state<{ left: number; top: number; width: number } | null>(null);
  let mouth = $state<[number, number]>([0, 0]);
  let flightN = 0;

  type Seen = { date: string; parts: Record<PersonId, Partial<RingBells>> };
  const zero = (): Partial<RingBells> => ({});
  /** Where a person's fallen fruit lies (world units: the tree's trunk, the row leaning out from the island's middle
   *  like FruitTree's), on screen in stage units; off screen (the camera elsewhere) the coins rise from the screen's
   *  foot under it. */
  const fruitAt = (p: PersonId, i: number): [number, number] => {
    const [tx, tz] = GOAL_TREES[p];
    const x = tx + fruitLean(tx, site.midX) + FRUIT_SPOTS[i][0], z = tz + FRUIT_SPOTS[i][1];
    const w = live(), k = stage ? 390 / stage.width : 1;
    if (!w) return [195, 600]; // (the stage's foot, its middle: off the island's view, no tree to rise under)
    const [sx, sy] = w.screenU(x, z);
    return [sx, Math.min(sy, w.view.vh * k)];
  };

  /** Where the coins land: the open menu's ベル number, else the leaf. */
  const target = () =>
    document.querySelector<HTMLElement>('.ribbon-wrap .hud-menu.open [data-hud-bells] .num') ??
    document.querySelector<HTMLElement>('.ribbon-wrap .hud-menu .leaf');
  $effect(() => {
    coinsInFlight.bells = flights.reduce((a, f) => a + f.bells, 0);
  });
  $effect(() => () => (coinsInFlight.bells = 0));

  /** The stage's box and the landing's middle in its units; false if either is gone. */
  function measure(): boolean {
    const st = document.querySelector<HTMLElement>('.if-scene .stage')?.getBoundingClientRect();
    const jb = target()?.getBoundingClientRect();
    if (!st?.width || !jb?.width) return false;
    const k = 390 / st.width;
    stage = { left: st.left, top: st.top, width: st.width };
    mouth = [(jb.left + jb.width / 2 - st.left) * k, (jb.top + jb.height * 0.5 - st.top) * k];
    return true;
  }

  /** New earnings since this phone last showed them → flights (and the seen marks move up to now). The stage is
   *  measured only for some (a layout read: as the island opens it forced one, ~5 ms at 4× CPU, for nothing new). */
  function newFlights(): Flight[] {
    const kv = localKV();
    const seen = readJson<Seen>(kv, SCENE.bellsSeen);
    const base = seen && seen.date === view.today ? seen.parts : { A: zero(), B: zero() };
    const now: Record<PersonId, RingBells> = { A: { ...view.people.A.today.rings }, B: { ...view.people.B.today.rings } };
    const some = [view.me, view.partner].some((p) => RING_FRUITS.some((f) => now[p][f] > (base[p]?.[f] ?? 0)));
    // (no stage to fly over yet: kept unseen for the next look)
    if (some && !measure()) return [];
    writeJson(kv, SCENE.bellsSeen, { date: view.today, parts: now } satisfies Seen);
    if (!some) return [];
    const out: Flight[] = [];
    for (const p of [view.me, view.partner]) {
      RING_FRUITS.forEach((f, i) => {
        const d = now[p][f] - (base[p]?.[f] ?? 0);
        if (d > 0 && out.length < MAX_FLIGHTS) {
          out.push({ id: ++flightN, from: fruitAt(p, i), bells: d, delay: out.length * 320 });
        }
      });
    }
    return out;
  }

  // Each change of today's ring ベル once nothing covers the scene: fly what's new.
  $effect(() => {
    void view.people.A.today.rings;
    void view.people.B.today.rings;
    if (covered || !drawn) return;
    untrack(() => {
      const fresh = newFlights();
      if (!fresh.length) return;
      flights = [...flights, ...fresh];
      // the first "+N" pops: the bells jingle once for the batch (each coin then clinks as it lands, CoinFlow)
      cue('bells-arrive');
      // whatever of this batch didn't land in 4 s is let go (a later batch still flying stays)
      const ids = new Set(fresh.map((f) => f.id));
      later(() => (flights = flights.filter((f) => !ids.has(f.id))), 4000 + fresh.length * 320);
    });
  });

  function land(id: number) {
    flights = flights.filter((x) => x.id !== id);
    const el = target();
    if (!el) return;
    el.classList.remove('catch');
    void el.offsetWidth; // restart the catch squash
    el.classList.add('catch');
    el.addEventListener('animationend', () => el.classList.remove('catch'), { once: true });
  }
</script>

{#if flights.length && stage}
  <!-- the coins fly over the island's stage (its own units), up out of it into the leaf -->
  <div class="flow" data-coin-flow style:left="{stage.left}px" style:top="{stage.top}px" style:width="{stage.width}px">
    <CoinFlow {flights} to={mouth} onland={land} />
  </div>
{/if}

<style>
  .flow { position: fixed; z-index: var(--z-hud); aspect-ratio: 390 / 360; container-type: inline-size; pointer-events: none; }
</style>
