<script lang="ts">
  // Scenery taps (docs/design.md "Scene interactions"): the island's decorative scenery answers a tap with a ≤ 1 s
  // flourish after NH / Pocket Camp, and nothing else (no points, no state, no sheets). A bush rustles and sheds a few
  // leaves (petals in spring, maple leaves in autumn, a clump of snow in winter); a flower wiggles and drops a petal
  // with a sparkle (rarely a butterfly flutters off it; on a summer night, a firefly); a cloud squishes and puffs; the
  // sun glints; the moon bobs and twinkles; a tap in the night sky lights a star; the sea (the pond, the river) rings and
  // splashes (rarely a fish shadow darts off); sand takes two footprints and a puff, grass a dust puff (snow in winter).
  // On a clear night (NH: 7 pm – 4 am) a shower of shooting stars crosses the sky every few minutes (stars.ts), never
  // over the UI or the island (the sky above the horizon only); a tap in the sky while one streaks across is a wish (a sparkle, a chime, a caption: finds.svelte.ts wish). A popped balloon's
  // present (balloon.svelte.ts sends `island:present`) falls to the open spot in front it chose, sparkles and lies there.
  // The critters (critters.svelte.ts: fish shadows to fish, bugs to net) get each tap first; a shaken bush can let a bug out.
  //   <SceneTaps scene={el} {season} {tod} enabled={() => live && !covered} />   (inside .stage)
  // One `click` listener on the scene (a drag or a pinch never ends in one: world3d/gestures.ts swallows it; docs/design.md
  // "World"): anything inside a control (trees, fruit row, villagers, buildings, the balloon) is theirs; then the
  // critters and the island's things; then the scenery thing by its 3D tap area (a bush, a tree, a seat: scenery.svelte.ts;
  // a flower: flowers.svelte.ts); then the sky (above the horizon: the sun / moon / clouds against their live boxes) or the ground under
  // the finger (the camera's inverse projection → sceneTaps.ts hitWorld). A ground flourish is the 3D island's (fx3d)
  // where the tap landed; the sky's stay in the fixed sky (DOM: ≤ 4 at once, each removed after ≤ 1.1 s); nothing runs
  // while idle but the night's shower timer.
  //   ?shower (dev or test mode): a shower 1.5 s after the night sky shows, then every 8 s (the e2e's hook).
  // Decorative and pointer-only (aria-hidden, no focus stops).
  import { lazyModule } from '#lib/ui-state/lazyComponent.svelte.ts';
  import { visitorNow } from '#lib/world/visitors.ts';
  import { timers } from './timers.ts';
  import { site } from './site.svelte.ts';
  import { scenePreview } from '#lib/ui-state/preview.svelte.ts';
  import type { Season } from '#lib/ui-state/theme.svelte.ts';
  import { EDGE, place } from './placement.ts';
  import type { Visitor } from './visitor.svelte.ts';
  import type { KK } from './kk.svelte.ts';
  import type { Prop } from './deck.svelte.ts';
  import { BUSH_U, FLOWER_U, wildFlower, type Tod } from '#lib/world/scene.ts';
  import { ARCH, DECOR_SLOTS, FLOWERS, HEDGE_XS, HEDGE_Z, SCENERY, flowerById, type BuildingId, type Flower } from '#lib/world/world.ts';
  import { hitWorld, petalOf, sceneSfx, type SceneHit } from './sceneTaps.ts';
  import { OVER, useWorld } from './camera.svelte.ts';
  import type { Critters } from './critters.svelte.ts';
  import { CONTROLS, OVERLAYS, pickOf } from './probe.ts';
  import { things3, type Claim, type Route } from '../world3d/things3.ts';
  import { SHOWN, notBehind, type Seen } from './hitbox.ts';
  import { footprint } from '#lib/world/nav.ts';
  import { doorAt } from '#lib/world/buildings.ts';
  import { livePos } from '../motion/director.svelte.ts';
  import type { Finds } from './finds.svelte.ts';
  import type { Care } from './care.svelte.ts';
  import type { Snow } from './snowballs.svelte.ts';
  import { mdOf, snowGround } from '#lib/ui-state/season.ts';
  import { snowboyStage } from '#lib/contract/snow.ts';
  import { islandDay } from './ambientClock.ts';
  import type { Choice } from '#lib/world/pager.ts';
  import { water } from '#lib/world/sceneDay.ts';
  import { world as shared } from '#lib/store/world.svelte.ts';
  import { findArt } from '#lib/world/beach.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { partnerTurnTo, turnTo } from './avatar.ts';
  import { t } from '#lib/i18n/index.ts';
  import { onMount, tick, untrack } from 'svelte';
  import { echo3d, fx3d } from './to3d.svelte.ts';
  import type { SaySpeaker } from '#lib/world/say.ts';
  import { createFarmTaps } from './farmTaps.ts';
  import { usePresentDrop } from './presentDrop.svelte.ts';
  import { useStarShower } from './starShower.svelte.ts';
  import { plotAt } from '#lib/layout/field.ts';
  import { REACH, tileAt } from '#lib/layout/grid.ts';
  import { layout as layoutStore } from '#lib/store/layout.svelte.ts';
  import { week } from '#lib/store/week.svelte.ts';

  interface Props {
    /** The .if-scene element (the listener's home; the stage, orb and clouds are found inside it). */
    scene?: HTMLElement;
    season: Season;
    tod: Tod;
    /** Live, not covered by a sheet, page visible. */
    enabled: () => boolean;
    /** The pointerdown that just closed a tree's popup: that tap only closes it. */
    swallowed?: () => Event | null;
    /** A visitor's line in the speech balloon (IslandScene's Talk). */
    say?: (name: string, parts: string | string[], from: SaySpeaker, o?: { colour?: string; choices?: Choice[]; ondone?: () => void }) => void;
    /** Jack's trick (visitor.svelte.ts), when he gets no candy. */
    ontrick?: () => void;
    /** Either of us met 🍑 Exercise today (group stretching's tape deck comes out). */
    exercise?: boolean;
    /** A tap in the sky (client px) during a fireworks show sends one more (IslandScene's Fireworks): true when it did. */
    skyTap?: (x: number, y: number) => boolean;
    /** One of our birthdays: the cake is out (cake.svelte.ts). */
    cake?: boolean;
    /** Tap-to-walk (spec §4): a tap nothing else took, on the ground at world (x, z): true when my villager set off. */
    walk?: (x: number, z: number, hit: SceneHit) => boolean;
    /** A tap on a tree (scenery.svelte.ts' tap areas: an oak, a cedar, a palm): it rustles, three quick ones shake it (IslandScene;
     *  true when it took the tap). */
    tree?: (id: string) => boolean;
    /** A tap on a seat (scenery.svelte.ts' `sit` tap areas, its piece's id: a bench, a stool, the hammock): my villager walks up to it and
     *  sits or lies on it (IslandScene sitOn; true when it took the tap). */
    sit?: (piece: string) => boolean;
    /** At my eyes (the island's first person: the stick walks, a tap never does): a tap on the ground or the sea (`ground`:
     *  the stick's nudge), on a thing out of reach (`miss`, client px: 「とどかない」). */
    eyesTap?: { ground(): void; miss(cx: number, cy: number): void };
  }
  let { scene, season, tod, enabled, swallowed, say, ontrick, exercise = false, skyTap, cake = false, walk, tree, sit, eyesTap }: Props = $props();
  const w = useWorld();

  type Kind = 'bush' | 'fire' | 'flower' | 'cloud' | 'sun' | 'moon' | 'star' | 'shoot' | 'wish' | 'splash' | 'sand' | 'grass';
  /** The flourishes drawn in the fixed sky (stage px, DOM: the sky isn't the island); the rest are the 3D island's where
   *  the tap landed (fx3d, no DOM: R4 step 7). */
  const SKY_KINDS: readonly Kind[] = ['cloud', 'sun', 'moon', 'star', 'shoot', 'wish'];
  interface Fx {
    id: number;
    kind: Kind;
    /** sky: px from the stage's top-left; on the ground: world x and z, `lift` units above it. */
    x: number;
    y: number;
    lift?: number;
    /** bush: what it sheds; grass: 'snow' in winter; splash: 'pond' (a small one); flower: its petals' colour (the
     *  sparkle's tint). */
    v?: string;
    /** a rare extra: 'butterfly' | 'firefly' | 'fish'. */
    rare?: string;
    /** cloud: the side the puffs fly off (−1 / 1). */
    dir?: number;
    /** shoot: its heading (deg) and length (px). */
    a?: number;
    len?: number;
  }
  const MAX_FX = 4;
  const LIFE_MS = 1100;
  const TAP_ID = 'scene-tap';
  let fx = $state<Fx[]>([]);
  const skyFx = $derived(fx.filter((f) => SKY_KINDS.includes(f.kind)));
  let seq = 0;
  const { later, clear } = timers();
  const night = $derived(tod === 'night');
  const roll = (n: number) => Math.random() * n < 1;
  let critters = $state<Critters>();
  let finds = $state<Finds>();
  let care = $state<Care>();
  let visitor = $state<Visitor>();
  let kk = $state<KK>();
  let deck = $state<Prop>();
  let cakeEl = $state<Prop>();
  // Loaded the first time they're due (their chunks stay out of the first load), then kept: a visitor (who leaves
  // the way they came), the tape deck (a fixed piece of the layout, there every day: its tap says when it plays), a
  // birthday's cake.
  const visitorM = lazyModule(() => import('./visitor.svelte.ts')), kkM = lazyModule(() => import('./kk.svelte.ts')), deckM = lazyModule(() => import('./deck.svelte.ts')), cakeM = lazyModule(() => import('./cake.svelte.ts'));
  const VisitorM = $derived(visitorM.get(!!visitorNow(minuteNow())));
  const DeckM = $derived(deckM.get(true));
  // K.K. on his stool (a piece of the layout, there every day: kk.svelte.ts)
  const KKM = $derived(kkM.get(true));
  const CakeM = $derived(cakeM.get(cake));
  // (each a model whose effects run in a root of its own, started once its chunk is in: stopped with the scene)
  $effect(() => {
    const m = VisitorM;
    if (!m) return;
    const v = untrack(() => m.useVisitor(w, { scene: () => scene, enabled, say, ontrick }));
    visitor = v;
    return () => (v.stop(), (visitor = undefined));
  });
  $effect(() => {
    const m = KKM;
    if (!m) return;
    const k = untrack(() => m.useKK(w, { scene: () => scene, enabled, say }));
    kk = k;
    return () => (k.stop(), (kk = undefined));
  });
  $effect(() => {
    const m = DeckM;
    if (!m) return;
    const d = untrack(() => m.useDeck(w, { enabled, exercise: () => exercise, say }));
    deck = d;
    return () => (d.stop(), (deck = undefined));
  });
  $effect(() => {
    const m = CakeM;
    if (!m) return;
    const c = untrack(() => m.useCake(w, { enabled, on: () => cake }));
    cakeEl = c;
    return () => (c.stop(), (cakeEl = undefined));
  });
  /** A caption's nudge in from the screen's sides (EDGE: Gulliver may lie near one), measured as it shows. */
  function edgeIn(el: HTMLElement) {
    // (a frame on: its anchor placed by the camera first)
    const id = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect(), wd = el.offsetWidth, x0 = r.left + (r.width - wd) / 2;
      el.style.setProperty('--shift', `${Math.max(EDGE - x0, Math.min(0, innerWidth - EDGE - (x0 + wd)))}px`);
    });
    return () => cancelAnimationFrame(id);
  }
  // The critters, the day's finds and the weeds (their own chunks, out of the first load: nothing to show or tap before
  // the 3D island, so they load beside it)
  const crittersM = lazyModule(() => import('./critters.svelte.ts')), findsM = lazyModule(() => import('./finds.svelte.ts')), careM = lazyModule(() => import('./care.svelte.ts'));
  const CrittersM = $derived(crittersM.get(true)), FindsM = $derived(findsM.get(true)), CareM = $derived(careM.get(true));
  // the snowballs (docs/design.md "Snowballs"): their chunk in winter only, or while a snowboy stands (his melting days)
  const snowM = lazyModule(() => import('./snowballs.svelte.ts'));
  const snowboyUp = $derived((week.model?.state.snowboys ?? []).some((r) => snowboyStage(r.d, islandDay()) !== null));
  const SnowM = $derived(snowM.get(snowGround(mdOf(islandDay())) || snowboyUp));
  let snow = $state<Snow>();
  $effect(() => {
    const m = SnowM;
    if (!m) return;
    const s = untrack(() => m.useSnowballs(w, { enabled, say }));
    snow = s;
    return () => (s.stop(), (snow = undefined));
  });
  // the snowball throw (a still hold on another character, snowThrow.svelte.ts): winter's too
  const throwM = lazyModule(() => import('./snowThrow.svelte.ts'));
  const ThrowM = $derived(throwM.get(snowGround(mdOf(islandDay()))));
  $effect(() => {
    const m = ThrowM;
    if (!m) return;
    const s = untrack(() => m.useSnowThrow(w, { enabled, visitor: () => visitor }));
    return () => s.stop();
  });
  // (the critters', the finds' and the care's models, each its effects in a root of its own: stopped with the scene)
  $effect(() => {
    const m = CrittersM;
    if (!m) return;
    const c = untrack(() => m.useCritters(w, { scene: () => scene, enabled }));
    critters = c;
    return () => {
      c.stop();
      critters = undefined;
    };
  });
  $effect(() => {
    const m = FindsM;
    if (!m) return;
    const f = untrack(() => m.useFinds(w, { enabled }));
    finds = f;
    return () => {
      f.stop();
      finds = undefined;
    };
  });
  $effect(() => {
    const m = CareM;
    if (!m) return;
    const c = untrack(() => m.useCare(w, { enabled, rockBug: (x, z) => critters?.fromRock(x, z) }));
    care = c;
    return () => {
      c.stop();
      care = undefined;
    };
  });
  /** The shooting star crossing now: a tap in the sky before `until` is a wish on it (NH), once. */

  $effect(() => clear);

  /** A ground flourish, the 3D island's (to3d.svelte.ts fx3d): a splash (a rare fish's leap: a second, bigger one), sand or grass
   *  kicked up, a bush's leaves, a fire's sparks, a watering (the can tipping over it, the drops, a sparkle; a rare
   *  butterfly or firefly: a glint over it). */
  function ground3(f: Omit<Fx, 'id'>) {
    const lift = f.lift ?? 0;
    switch (f.kind) {
      case 'splash':
        fx3d('splash', f.x, f.y, 0, { size: f.v === 'pond' ? 0.6 : 1 });
        if (f.rare === 'fish') later(() => fx3d('splash', f.x, f.y, 0, { size: 1.3 }), 300);
        return;
      case 'sand': return void fx3d('sand', f.x, f.y);
      case 'grass': return void fx3d(f.v === 'snow' ? 'snow' : 'dust', f.x, f.y, 0, { v: '#cfe8a6' });
      case 'bush': return void fx3d('leaves', f.x, f.y, lift, { v: f.v === 'leaf' ? undefined : f.v === 'snow' ? 'snowflake' : f.v === 'maple-leaf' || f.v === 'petal' || f.v === 'snowflake' ? f.v : undefined });
      case 'fire': return void fx3d('sparks', f.x, f.y, lift);
      case 'flower':
        fx3d('art', f.x, f.y, lift + 14, { art: findArt('watering-can'), v: 'rise', size: 22, ms: 900 });
        fx3d('drops', f.x, f.y, 0);
        fx3d('sparkle', f.x, f.y, 6, { size: 0.7, v: f.v });
        if (f.rare) later(() => fx3d('glint', f.x, f.y, lift + 22, { size: 1.6 }), 400);
        return;
    }
  }
  function spawn(f: Omit<Fx, 'id'>, ms = LIFE_MS) {
    if (!SKY_KINDS.includes(f.kind)) return ground3(f);
    const id = ++seq;
    fx = [...fx.slice(-(MAX_FX - 1)), { ...f, id }];
    later(() => (fx = fx.filter((g) => g.id !== id)), ms);
  }

  /** A one-shot Web Animation on a sky element (the sun, the moon, a cloud: replacing the last tap's, so a quick re-tap
   *  restarts it). */
  function jiggle(el: Element | null | undefined, frames: Keyframe[], ms: number) {
    if (!el) return;
    for (const a of el.getAnimations()) if (a.id === TAP_ID) a.cancel();
    el.animate(frames, { duration: ms, easing: 'cubic-bezier(.3, .7, .4, 1)', id: TAP_ID });
  }
  const SQUISH: Keyframe[] = [
    { scale: '1' }, { scale: '1.1 .86', offset: 0.22 }, { scale: '.95 1.07', offset: 0.5 }, { scale: '1.02 .98', offset: 0.76 }, { scale: '1' }
  ];
  const POP: Keyframe[] = [{ scale: '1' }, { scale: '1.18', offset: 0.3 }, { scale: '.96', offset: 0.65 }, { scale: '1' }];

  const shed = (s: Season): string => (s === 'spring' ? 'petal' : s === 'autumn' ? 'maple-leaf' : s === 'winter' ? 'snow' : 'leaf');

  /** A box padded to ≥ 44px each way (shrunk to its middle 70% first: the sun's glow is wider than the sun). */
  function near(r: DOMRect, x: number, y: number, core = 1): boolean {
    const w = Math.max(44, r.width * core), h = Math.max(44, r.height * core);
    return Math.abs(x - (r.left + r.width / 2)) <= w / 2 && Math.abs(y - (r.top + r.height / 2)) <= h / 2;
  }

  /** The sky's sun or moon (`.orb`) or clouds a tap may be on: at the eyes the skybox's in view (SkyEyes.svelte; third
   *  person's are faded out there), else third person's. */
  const skyEls = (sel: string): Element[] =>
    [...(scene?.querySelectorAll(scene.querySelector('[data-sky-eyes]') ? `[data-sky-eyes] ${sel}` : sel) ?? [])].filter((e) => (e as HTMLElement).style.visibility !== 'hidden');

  /** Whether (x, y) (client px) is on the sun, the moon or a cloud. */
  function inSky(x: number, y: number): boolean {
    const orb = skyEls('.orb')[0]?.getBoundingClientRect();
    if (orb && near(orb, x, y, 0.7)) return true;
    return skyEls('.cloud').some((c) => near(c.getBoundingClientRect(), x, y));
  }

  /** A tap on my villager (IslandScene's button): now and then a flea hops off it (critters.svelte.ts). */
  export function villagerTap() {
    if (enabled()) critters?.fromVillager();
  }

  /** A bush by its scenery id (world.ts SCENERY, or the river-bank hedge's `hedge-<i>`): its feet and height. */
  function bushAt(id: string): { x: number; z: number; h: number } | null {
    const m = /^hedge-(\d+)$/.exec(id);
    if (m && HEDGE_XS.length) return HEDGE_XS[+m[1]] === undefined ? null : { x: HEDGE_XS[+m[1]], z: HEDGE_Z, h: BUSH_U };
    const s = SCENERY.find((t) => t.id === id);
    return s ? { x: s.x, z: s.z, h: s.h } : null;
  }

  /** Whether the click comes from the pointerdown that closed a tree's popup (IslandScene marks it in the capture phase,
   *  before this sees the pointerdown): that tap only closes it. */
  let downSwallowed = false;
  /** The last touch's start (client px, its time): at my eyes a tap goes by where it began (the head may still ease
   *  after a look). */
  let down0: { x: number; y: number; t: number } | null = null;
  function onDown(e: PointerEvent) {
    downSwallowed = !!swallowed && e === swallowed();
    down0 = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }
  /** At my eyes (the island's camera there: Proj3 eyes). */
  const atEyes = () => !!w.three?.eyes?.();

  /** The plot under world (x, z) that farmAt farms (its tile's), or null. */
  function plotUnder(x: number, z: number): string | null {
    const layout = site.layout ?? layoutStore.current, [c, r] = tileAt(x, z), plot = layout ? plotAt(layout, c, r) : undefined;
    return week.model && plot ? String(plot.p) : null;
  }
  /** The island's controls (probe.ts CONTROLS): a tap on one is its, but for a plot under it, a visitor before a door,
   *  a bug in front. */
  const CONTROL_KINDS: ReadonlySet<string> = new Set(CONTROLS);
  const SCENERY_KINDS: ReadonlySet<string> = new Set(['tree', 'bush', 'campfire', 'sit', 'fixture', 'flower']);
  /** What a tap hit-tests to (probe.ts Picked: a control or a scenery thing, and what else the same area is). */
  type Under = { kind: string; id: string; also?: readonly { kind: string; id: string }[] };
  /**
   * The scene's chain, the tap's and its dry run's (R4 step 6: one chain): what a tap at client (cx, cy) on the stage
   * goes to before the controls, the scenery and the ground, given what it hit-tests to (`under`: the 3D pick's tap
   * areas, world3d/pick3d.ts; or probe.ts pickOf the DOM's node over the island: the HUD, an overlay); the modules' boxes
   * are the 3D island's; `onHouse`: whether a point is on that building's body. `run`: each module's tap() acts (its
   * claim's id then ''), else their claims() (no side effect: the test hooks' claim). Null: the control or
   * the scenery `under` takes it, else the ground or the sky. Kinds: plot (id its plot), visitor (who), reel, critter
   * (its species), chase, bubbles, deck, cake, find (its uid), care (a weed's uid, rock), kk, fish (the water's kind).
   */
  function chain(cx: number, cy: number, under: Under | null, onHouse: ((px: number, py: number) => boolean) | undefined, run: boolean): Claim | null {
    const stage = scene?.querySelector<HTMLElement>('.stage');
    if (!enabled() || !stage) return null;
    const k = under?.kind ?? null, top = stage.getBoundingClientRect().top;
    const step = (kind: string, dry: () => string | boolean | null | undefined, act: () => boolean | undefined): Claim | null =>
      run ? (act() ? { kind, id: '' } : null) : ((v) => (v ? { kind, id: v === true ? '' : v } : null))(dry());
    const bug = (seen: Seen, reel: boolean): Claim | null =>
      run ? (critters?.tap(cx, cy, seen, reel) ? { kind: 'critter', id: '' } : null) : (critters?.claims(cx, cy, seen, reel) ?? null);
    const vis = (body: boolean) => step('visitor', () => visitor?.claims(cx, cy, body) ?? null, () => visitor?.tap(cx, cy, body) ?? false);
    const kk_ = () => step('kk', () => kk?.claims(cx, cy), () => kk?.tap(cx, cy));
    const plot = () => {
      const g = cy - top < w.view.horizon ? null : w.worldAtClient(cx, cy);
      return step('plot', () => g && plotUnder(g.x, g.z), () => !!g && farmAt(g.x, g.z));
    };
    const prop = (p: Prop | undefined, kind: string, seen: Seen) => step(kind, () => p?.claims(cx, cy, seen), () => p?.tap(cx, cy, seen));
    const finds_ = (seen: Seen, bare = false) => step('find', () => finds?.claims(cx, cy, seen, bare), () => finds?.tap(cx, cy, seen, bare));
    const care_ = (seen: Seen, bare = false) => step('care', () => care?.claims(cx, cy, seen, bare), () => care?.tap(cx, cy, seen, bare));
    const snow_ = (seen: Seen) => step('snowball', () => snow?.claims(cx, cy, seen), () => snow?.tap(cx, cy, seen));
    const fish = (seen: Seen) => step('fish', () => critters?.fishClaims(cx, cy, seen), () => critters?.fish(cx, cy, seen));
    // a plot under a goal tree's canopy or trunk, or a villager (their tap areas reach over a field beside them): the
    // plot's, farmed where it is; a bug in front keeps its tap
    if ((k === 'goal' || k === 'villager') && !critters?.lineOut() && !critters?.onCritter(cx, cy)) {
      const p = plot();
      if (p) return p;
    }
    // a visitor standing in front of a building (K.K. and Jack at night before the campsite) over its door: theirs (the
    // 3D island's camera shows the door small behind them)
    if (k === 'building') {
      const v = vis(false) ?? kk_();
      if (v) return v;
    }
    // my line out: a tap anywhere on the island is its reel (NH's A button: my villager, a tree, a seat, the water), but
    // a building's door, which one goes through with it (the line ends there)
    if (critters?.lineOut() && k !== 'building') return step('reel', () => true, () => critters?.tap(cx, cy));
    if (k === 'building') {
      // what the island tests by position in front of a building's body (its tap area: the model's silhouette), a
      // present lying before it, a fish in the pond before it, a bug by its wall: theirs, not the door's; what's behind
      // it is hidden, but where some of it is off the building's area on screen
      const before = notBehind(footprint(under!.id as BuildingId)), off = (px: number, py: number) => !onHouse?.(px, py);
      // (at my eyes the building may be any way round: what's tested in front of it is by the tap areas' depth, shown)
      const seen: Seen = w.three?.eyes?.() ? SHOWN : (x, z, r = 0) => {
        if (before(x, z)) return true;
        const [px, py] = w.clientAt(x, z);
        return r > 0 && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dy]) => off(px + dx, py + dy));
      };
      const c = bug(seen, false) ?? prop(deck, 'deck', seen) ?? prop(cakeEl, 'cake', seen) ?? finds_(seen) ?? care_(seen) ?? fish(seen);
      if (c) return c;
    }
    // a snowball at a villager's feet (mine walks up to one to kick it): the ball's, on what it draws
    if (k === 'villager') {
      const b = step('snowball', () => snow?.claims(cx, cy, SHOWN, true), () => snow?.tap(cx, cy, SHOWN, true));
      if (b) return b;
    }
    // a bug in front of the island's own controls (flying past my villager, a tree's canopy, a door): the bug's (it was
    // in view; the net is what the tap was for), else theirs
    if (k && CONTROL_KINDS.has(k)) return critters?.onCritter(cx, cy) ? bug(SHOWN, true) : null;
    // the critters (hit-tested against their live boxes; a cast bobber takes any tap), group stretching's tape deck
    // (small and exact, before the visitor's wider reach), a birthday's cake; then what's exactly under the finger: a
    // visitor's figure, a plot (a field's tile, docs/farming.md: farmed where it is, before a weed's or a find's slack
    // round them reaches over it, never walked to), the day's finds (a shell, a fragment, the bottle, a dig spot, a
    // present) and the island's care (a weed, the rock) on their own boxes; the visitor's reach (a finger's slack round
    // it); K.K. on his stool (his figure's box is wider than he is: a shell by his stool is the shell's); the water under
    // the finger with nothing of the island's over it (a canopy over the pond shakes its tree): a cast, however far
    // (a find or a weed drawn under the finger first, then their thumb-sized margins: a weed a tile behind a dig spot
    // lost its taps to the spot's margin, the prod sweep 2026-11-28)
    return bug(SHOWN, true) ?? prop(deck, 'deck', SHOWN) ?? prop(cakeEl, 'cake', SHOWN) ?? snow_(SHOWN) ?? vis(true) ?? plot() ?? finds_(SHOWN, true) ?? care_(SHOWN, true)
      ?? finds_(SHOWN) ?? care_(SHOWN) ?? vis(false)
      ?? kk_() ?? (k && SCENERY_KINDS.has(k) ? null : fish(SHOWN));
  }
  /** The chain's dry run (things3 claims: the test hooks' claim, world3d/pick3d.ts claimAt). */
  export const claims = (cx: number, cy: number, under: Under | null, onHouse?: (px: number, py: number) => boolean): Claim | null =>
    chain(cx, cy, under, onHouse, false);
  $effect(() => {
    const r = things3(w);
    r.claims = claims;
    return () => void (r.claims === claims && (r.claims = undefined));
  });

  /** A tap the canvas router left to the DOM (onRoute's 'dom': off the stage, the sky, an overlay, the HUD's buttons,
   *  the speech balloon; a click with no point): an overlay's or a field's own (never the island's under it), else the
   *  chain on the DOM's answer, else the scenery or the sky. */
  function onClick(e: MouseEvent) {
    if (downSwallowed) return void (downSwallowed = false);
    const t = e.target, stage = scene?.querySelector<HTMLElement>('.stage');
    if (e.button > 0 || !enabled() || !(t instanceof Element) || !stage) return;
    const cx = e.clientX, cy = e.clientY, on = stage.contains(t), under = on ? pickOf(t) : null, control = !!under && CONTROL_KINDS.has(under.kind);
    // (a field, a label, the HUD's buttons, an overlay: a popup, the gap between a balloon's answers, the say picker:
    // theirs, never the island under them; my line out still reels on the island)
    if (!control && t.closest(`button, a, input, select, textarea, label, [role="button"], [tabindex], ${OVERLAYS}`)) {
      if (on && critters?.lineOut()) (critters.tap(cx, cy), e.stopPropagation());
      return;
    }
    const c = chain(cx, cy, under, undefined, true);
    if (c) {
      // (before the control's own handler: delegated to the root, after this one)
      if (control || c.kind === 'reel') e.stopPropagation();
      if (control && c.kind === 'plot') e.preventDefault();
      return;
    }
    if (!control) scenery(cx, cy, under);
  }

  /** The canvas router (R4 step 6: things3 route, Island3D's): a tap on the island goes by the 3D pick (stopped here,
   *  on the stage in the capture phase, before anything under it): the chain
   *  on the 3D boxes, else the control's own act (its tap area's), else the scenery or the ground. Where the DOM stays
   *  (route's 'dom': an overlay, the HUD's buttons, the speech balloon) and a click with no point (a keyboard's, an
   *  el.click(): no detail, at 0, 0), the DOM's (onClick). A touch on a fling only stops it. */
  function onRoute(e: MouseEvent) {
    const route = things3(w).route;
    if (!route || e.button > 0 || (!e.detail && !e.clientX && !e.clientY)) return;
    const eyes = atEyes(), from = eyes && down0 && e.timeStamp - down0.t < TAP_HOLD_MS ? down0 : null;
    const cx = from?.x ?? e.clientX, cy = from?.y ?? e.clientY, r = route(cx, cy);
    if (r === 'dom') return;
    e.stopPropagation();
    e.preventDefault();
    const swallowed = downSwallowed;
    downSwallowed = false;
    if (r === 'rush') return;
    const control = !!r.under && CONTROL_KINDS.has(r.under.kind), act = () => void (control && r.tap?.act?.(cx, cy, r.area!, e));
    // (the touch that closed a tree's popup only closes it, as onClick, but on a control: its button's own, as the DOM's)
    if (swallowed || !enabled()) return act();
    if (eyes && outOfReach(cx, cy, r, control)) return eyesTap?.miss(cx, cy);
    if (chain(cx, cy, r.under, r.onHouse, true)) return;
    if (control) return act();
    scenery(cx, cy, r.under);
  }

  /** A touch's click this long after its start is still told by where it began (ms: a tap's, TAP_MS, and the click's
   *  own lag). */
  const TAP_HOLD_MS = 700;
  /** At my eyes, whether a tap at (cx, cy) is on a thing (the chain's, a control, the scenery's) out of reach: what's
   *  drawn there farther than REACH on the ground (Proj3 inReach); my line's reel, the sun, the moon and the clouds at
   *  any distance; the ground's and the sky's left to the scenery (nothing, the stick's nudge). */
  function outOfReach(cx: number, cy: number, r: Exclude<Route, string>, control: boolean): boolean {
    const under = r.under, c = claims(cx, cy, under, r.onHouse);
    if (c?.kind === 'reel' || (!c && !control && !under)) return false;
    const top = scene!.querySelector<HTMLElement>('.stage')!.getBoundingClientRect().top;
    if (cy - top < w.view.horizon && inSky(cx, cy)) return false;
    // (a building by its door: what's drawn of it may be well behind the door)
    if (under?.kind === 'building') return ((d, m) => Math.hypot(d[0] - m[0], d[1] - m[1]) > REACH)(doorAt(under.id as BuildingId), livePos('mine'));
    return w.three?.inReach?.(cx - w.view.left, cy - w.view.top, c ? null : r.tap) === false;
  }

  /** A tap the chain and the controls left: the scenery thing `under` is (by its id: a tree, a bush, the campfire, a
   *  seat, the fixed decor, a flower), else the sky above the horizon or the ground under the finger. */
  function scenery(cx: number, cy: number, under: Under | null) {
    const r = scene!.querySelector<HTMLElement>('.stage')!.getBoundingClientRect();
    const idOf = (kind: string) => (under?.kind === kind ? under.id : under?.also?.find((o) => o.kind === kind)?.id);
    // (a tree top reaching into the sky leaves the sun, the moon and the clouds theirs)
    const treeId = idOf('tree');
    if (treeId !== undefined && !(cy - r.top < w.view.horizon && inSky(cx, cy)) && tree?.(treeId)) return;
    const bushId = idOf('bush'), b = bushId !== undefined && bushAt(bushId);
    if (b) return bush(bushId!, b);
    const fireId = idOf('campfire'), fire = fireId !== undefined && SCENERY.find((s) => s.id === fireId);
    if (fire) return poke(fireId!, fire);
    // a seat: walked up to and sat or lain on (the one exception, with the doors, to "it answers where it stands")
    const sitId = idOf('sit');
    if (sitId !== undefined && sit?.(sitId)) return;
    const fxId = idOf('fixture');
    if (fxId !== undefined) return fixture(fxId);
    const fl = ((id) => id !== undefined && flowerById(id))(idOf('flower'));
    if (fl) return flower(fl);
    // the sky: above the horizon (where the ground's inverse projection finds nothing)
    const at = cy - r.top < w.view.horizon ? null : w.worldAtClient(cx, cy);
    if (!at) return sky(cx, cy, r);
    // (at my eyes the stick walks: the ground and the water only point at it)
    if (atEyes()) return eyesTap?.ground();
    const { x, z } = at;
    const hit = hitWorld(x, z);
    // tap-to-walk (spec §4): my villager sets off there (to the nearest bank for water); on land its tap ring is the
    // flourish, on water the ripple still plays
    // (touching a snowball, a tap beyond it pushes it: my villager walks behind it, snowballs.svelte.ts)
    if ((hit.kind === 'grass' || hit.kind === 'sand') && snow?.push(x, z)) return;
    const walked = walk?.(x, z, hit) ?? false;
    switch (hit.kind) {
      case 'sea': {
        const rare = roll(10) ? 'fish' : undefined;
        spawn({ kind: 'splash', x, y: z, rare });
        return sceneSfx(rare ? 'fish' : 'splash');
      }
      case 'pond':
      case 'river':
        // still or flowing fresh water: a small ring and a few drops (no fish darting off: its fish come by on their own)
        spawn({ kind: 'splash', x, y: z, v: 'pond' });
        return sceneSfx('splash');
      case 'sand':
        if (walked) return;
        spawn({ kind: 'sand', x, y: z });
        return sceneSfx('sand');
      default: {
        if (walked) return;
        const snow = season === 'winter';
        spawn({ kind: 'grass', x, y: z, v: snow ? 'snow' : undefined });
        return sceneSfx(snow ? 'snow' : 'grass');
      }
    }
  }

  /** A bush: my villager turns to it (avatar.ts) and THAT bush rustles and sheds (and on the partner's phone too). */
  function bush(id: string, b: { x: number; z: number; h: number }) {
    shared.share({ kind: 'act', act: 'bush', id, pt: [Math.round(b.x), Math.round(b.z)] });
    turnTo(b.x);
    rustle(id, b);
    critters?.fromBush(id); // now and then a bug flies out (critters.svelte.ts)
  }
  /** A bush's rustle (mine, or the partner's at `at`: its sound from there): its jiggle, what it sheds, its sound. */
  function rustle(id: string, b: { x: number; z: number; h: number }, at?: [number, number]) {
    echo3d(id);
    spawn({ kind: 'bush', x: b.x, y: b.z, lift: b.h * 0.62, v: shed(season) });
    sceneSfx('bush', at);
  }

  /** The campfire poked (where it is: nobody walks): its logs shift, sparks fly up, a soft crackle. */
  function poke(id: string, f: { x: number; z: number; h: number }) {
    turnTo(f.x);
    echo3d(id);
    spawn({ kind: 'fire', x: f.x, y: f.z, lift: f.h * 0.3 });
    sceneSfx('campfire');
  }

  /** The pump (NH's water pump): its gush waters every wild flower within PUMP_U (each as a tap's watering does: on
   *  both phones, the shared day's `watered`), a sprinkle over the nearest two. */
  const PUMP_U = 70;
  function pump(x: number, z: number) {
    sceneSfx('pump');
    const near = FLOWERS.filter((f) => Math.hypot(f.x - x, f.z - z) <= PUMP_U).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (const f of near) {
      water(dayKey(), f.id);
      shared.share({ kind: 'world', op: 'watered', id: f.id });
    }
    for (const f of near.slice(0, 2)) spawn({ kind: 'flower', x: f.x, y: f.z, lift: FLOWER_U * 0.72, v: petalOf(wildFlower(f, season)) });
    if (near.length) later(() => sceneSfx('water'), 420);
  }
  /** The fixed decor (fixedDecor.ts) tapped: it answers where it stands (nobody walks), my villager turns to it. */
  function fixture(id: string) {
    const slot = DECOR_SLOTS.find((d) => d.id === id);
    const [x, z] = slot ? [slot.x, slot.z] : ARCH;
    turnTo(x);
    echo3d(id);
    if (id === 'bench-mae' || id === 'bench-pond') {
      spawn({ kind: 'bush', x, y: z, lift: 24, v: shed(season) });
      return sceneSfx('bench');
    }
    if (id === 'shishi') {
      document.dispatchEvent(new CustomEvent('island:shishi'));
      return;
    }
    if (id === 'pullup') return sceneSfx('bar');
    if (id === 'pump') return pump(x, z);
    if (id === 'sandcastle') {
      spawn({ kind: 'sand', x, y: z });
      return sceneSfx('sand');
    }
    sceneSfx('decor');
  }

  /** A wild flower: my villager waters it. */
  function flower(f: Flower) {
    // NH: butterflies by day among the flowers (not in winter); fireflies on summer nights
    const rare = night ? (season === 'summer' && roll(2) ? 'firefly' : undefined) : season !== 'winter' && roll(8) ? 'butterfly' : undefined;
    water(dayKey(), f.id);
    // the partner's phone: the flower glitters there too, my villager waters it
    shared.share({ kind: 'world', op: 'watered', id: f.id });
    // my villager turns to it; the watering can floats over the bloom
    turnTo(f.x);
    glitter(f, rare);
    if (rare === 'butterfly') sceneSfx('butterfly');
  }
  /** A flower watered (mine, or the partner's at `at`): NH's watering can, a tilt over the bloom, a sprinkle, the
   *  flower glitters (and maybe grows a hybrid tomorrow); `rare` a butterfly or firefly with it. */
  function glitter(f: Flower, rare?: string, at?: [number, number]) {
    echo3d(f.id);
    spawn({ kind: 'flower', x: f.x, y: f.z, lift: FLOWER_U * 0.72, v: petalOf(wildFlower(f, season)), rare });
    sceneSfx('water', at);
  }

  // the plots' taps and the partner's watering (farmTaps.ts)
  const { farmAt, partnerWatered } = createFarmTaps({ w, spawn, later });

  /** A tap in the sky (x, y: px from the stage's top-left). */
  function sky(cx: number, cy: number, r: DOMRect) {
    const x = cx - r.left, y = cy - r.top;
    const orb = skyEls('.orb')[0];
    const o = orb?.getBoundingClientRect();
    if (orb && o && near(o, cx, cy, 0.7)) {
      const ox = o.left + o.width / 2 - r.left, oy = o.top + o.height / 2 - r.top;
      jiggle(orb, POP, 600);
      if (night) {
        spawn({ kind: 'moon', x: ox, y: oy });
        return sceneSfx('moon');
      }
      spawn({ kind: 'sun', x: ox, y: oy });
      return sceneSfx('sun');
    }
    for (const c of skyEls('.cloud')) {
      const b = c.getBoundingClientRect();
      if (!near(b, cx, cy)) continue;
      jiggle(c, SQUISH, 620);
      // the wisps break off the cloud's edge on the tapped side (white on white would vanish inside it)
      const dir = cx < b.left + b.width / 2 ? -1 : 1;
      const ex = (dir < 0 ? b.left + b.width * 0.1 : b.right - b.width * 0.1) - r.left;
      spawn({ kind: 'cloud', x: ex, y: b.top + b.height * 0.55 - r.top, dir });
      return sceneSfx('cloud');
    }
    // a wish comes first (it's only a moment); then, during a show, one more firework where the tap was
    const now = stars.streak();
    if (night && now && !now.wished && performance.now() < now.until) {
      now.wished = true;
      spawn({ kind: 'wish', x, y });
      sceneSfx('wish');
      // a star the preview brought (せってい's きせつ) brings no fragment: the island's finds are the real day's
      if (scenePreview().on || !finds) return;
      finds.wish();
      return wishNote(cx, cy);
    }
    if (skyTap?.(cx, cy)) return;
    if (!night) return;
    spawn({ kind: 'star', x, y });
    sceneSfx('star');
  }

  /** A wish's caption (stage px, placed clear of every control): a small cream caption by the tap that floats up a
   *  little and fades (NH has no words for it: the moment). */
  let note = $state<{ n: number; x: number; y: number; placed: boolean } | null>(null);
  let noteEl = $state<HTMLElement>();
  function wishNote(px: number, py: number) {
    const n = ++seq;
    note = { n, x: 0, y: 0, placed: false };
    void tick().then(() => {
      const s = scene?.querySelector('.stage')?.getBoundingClientRect(), b = noteEl?.getBoundingClientRect();
      if (!scene || !s || !b || note?.n !== n) return;
      const at = place(scene, b.width, b.height, px, py);
      if (!at) return void (note = null);
      note = { n, x: at.x - s.left, y: at.y - s.top, placed: true };
      later(() => note?.n === n && (note = null), 1900);
    });
  }

  // NH's balloon present, shot down (presentDrop.svelte.ts)
  const present = usePresentDrop({ w, enabled: () => enabled(), finds: () => finds, later });
  // the night sky's shooting stars, a wish's moment after each (starShower.svelte.ts)
  const stars = useStarShower({ scene: () => scene, w, spawn, later, enabled: () => enabled(), night: () => night });

  // The partner's bush shakes and waterings (the shared day's news, just now): their villager walks over and does it,
  // then the bush rustles, the flower glitters or the plots get their drops here too.
  onMount(() =>
    shared.on(({ e, live }) => {
      if (!live || !enabled()) return;
      if (e.kind === 'act' && e.act === 'bush' && e.id) {
        const b = bushAt(e.id);
        if (!b) return;
        partnerTurnTo(b.x, e.who, e.t);
        rustle(e.id, b, [b.x, b.z]);
      } else if (e.kind === 'act' && e.act === 'water' && e.id?.startsWith('fd:')) {
        partnerWatered(e.id, e.who, e.t);
      } else if (e.kind === 'world' && e.op === 'watered') {
        const f = flowerById(e.id);
        if (!f) return;
        partnerTurnTo(f.x, e.who, e.t);
        glitter(f, undefined, [f.x, f.z]);
      }
    })
  );

  // The listeners live on the scene (a click after a drag never comes: gestures.ts swallows it).
  $effect(() => {
    const el = scene;
    if (!el) return;
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('click', onClick);
    const stage = el.querySelector<HTMLElement>('.stage');
    stage?.addEventListener('click', onRoute, true);
    el.addEventListener('island:present', present);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('click', onClick);
      stage?.removeEventListener('click', onRoute, true);
      el.removeEventListener('island:present', present);
    };
  });

  const STAR = 'M12 0 C13 8 16 11 24 12 C16 13 13 16 12 24 C11 16 8 13 0 12 C8 11 11 8 12 0 Z';
</script>

{#if visitor}
  {@const v = visitor}
  {#if v.shop.Sheet && v.shop.for}<v.shop.Sheet bind:open={v.shop.open} {...v.shop.for} />{/if}
  <!-- Gulliver's sleep talk, an おねがい's caption: over the head (anchored by the camera, World.at: its true size, nudged in from the sides) -->
  {#if v.mumble}
    {@const m = v.mumble}
    {#key m.n}
      <span class="mumble-node" aria-hidden="true" {@attach w.at({ x: v.mumbleAt()[0], z: v.mumbleAt()[1], lift: v.mumbleAt()[2], h: 20, zi: OVER, inv: true, live: () => v.mumbleAt() })}>
        <span class="mumble if-caption" data-mumble data-veg-want={m.want} {@attach edgeIn}>{m.text}</span>
      </span>
    {/key}
  {/if}
{/if}
{#if kk?.caption}
  {@const c = kk.caption}
  <span class="kk-caption if-caption" class:placed={c.placed} data-fx="kk-caption" data-unheard={c.unheard || undefined} {@attach kk.captionEl} style:left="{c.x}px" style:top="{c.y}px">{c.text}</span>
{/if}

<!-- the sky's flourishes: in the fixed sky (stage px) -->
<div class="taps" aria-hidden="true">
  {#each skyFx as f (f.id)}
    <span class="fx {f.kind}" data-fx={f.kind} style:left="{f.x}px" style:top="{f.y}px" style:--dir={f.dir}>
      {#if f.kind === 'cloud'}
        {#each [-0.6, 0.2, 1] as dy, i (i)}<i class="wisp" style:--dy={dy} style:--i={i}></i>{/each}
      {:else if f.kind === 'sun'}
        <i class="halo"></i>
        <svg class="glint" viewBox="0 0 24 24"><path d={STAR} /></svg>
        <i class="flare"></i><i class="flare far"></i>
      {:else if f.kind === 'moon' || f.kind === 'star'}
        <svg class="twinkle" viewBox="0 0 24 24"><path d={STAR} /></svg>
      {:else if f.kind === 'shoot'}
        <span class="streak" style:--a="{f.a ?? 152}deg" style:--len="{f.len ?? 150}px"><i></i></span>
      {:else if f.kind === 'wish'}
        <!-- a wish: a little burst of sparkles where the tap was -->
        {#each [[-14, -10, 0], [12, -16, 1], [2, 8, 2]] as [dx, dy, i] (i)}
          <svg class="twinkle wishspark" viewBox="0 0 24 24" style:--dx="{dx}px" style:--dy="{dy}px" style:--i={i}><path d={STAR} /></svg>
        {/each}
      {/if}
    </span>
  {/each}
  {#if note}
    {#key note.n}<span class="wish if-caption" class:placed={note.placed} data-fx="wish-note" bind:this={noteEl} style:left="{note.x}px" style:top="{note.y}px">{t('beach.wish')}</span>{/key}
  {/if}
</div>

<style>
  /* the sky's: inside the stage, over the canvas and the fog; the ground's are the 3D island's (fx3d) */
  .taps { position: absolute; inset: 0; z-index: var(--z-taps); pointer-events: none; --su: calc(100cqw / 390); }
  /* a visitor's caption over its head (drawn at its true size: the node's --inv), nudged in from the screen's edge */
  .mumble-node { width: 0; height: 0; pointer-events: none; }
  .mumble { position: absolute; left: 0; bottom: 4px; transform-origin: 40% 100%; scale: var(--inv, 1); translate: calc(-60% + var(--shift, 0px) * var(--inv, 1)) 0; animation: v-mumble 1.6s ease-out both; }
  .mumble[data-veg-want] { animation-duration: 3s; }
  @keyframes v-mumble { from { opacity: 0; transform: translateY(6px) scale(.8); } 15% { opacity: 1; transform: none; } 80% { opacity: 1; } to { opacity: 0; transform: translateY(-6px); } }
  /* K.K.'s 「♪ title」, placed clear of every control */
  .kk-caption { position: absolute; z-index: var(--z-taps); translate: -50% -50%; animation: kk-appear .4s ease-out both; }
  .kk-caption:not(.placed) { visibility: hidden; }
  @keyframes kk-appear { from { opacity: 0; transform: scale(.85); } 60% { opacity: 1; transform: scale(1.04); } to { opacity: 1; transform: none; } }
  /* a wish's caption: floats up a little and fades */
  .wish { translate: -50% -50%; box-shadow: 0 2px 0 var(--plate-lip), 0 0 12px rgba(255, 246, 190, .55); animation: wish-note 1.9s ease-out both; }
  .wish:not(.placed) { visibility: hidden; animation: none; }
  @keyframes wish-note { 0% { transform: translateY(6px) scale(.85); opacity: 0; } 15% { transform: none; opacity: 1; } 75% { opacity: 1; } 100% { transform: translateY(-10px); opacity: 0; } }
  .fx { position: absolute; width: 0; height: 0; }
  .fx > * { position: absolute; }
  .fx i { display: block; }
  .twinkle, .glint { fill: #FFF8D8; overflow: visible; }
  @keyframes twinkle {
    0% { transform: scale(0) rotate(0); opacity: 0; } 35% { transform: scale(1.1) rotate(45deg); opacity: 1; }
    100% { transform: scale(0) rotate(90deg); opacity: 0; }
  }
  @keyframes ring { 0% { transform: scale(.15); opacity: 1; } 100% { transform: scale(1.35); opacity: 0; } }
  @keyframes print { 0% { opacity: 0; } 15% { opacity: 1; } 60% { opacity: .9; } 100% { opacity: 0; } }
  /* cloud: three soft wisps break off the side you tapped and dissolve */
  .wisp {
    --s: calc(15px - var(--i) * 3px);
    left: 0; top: 0; width: var(--s); height: var(--s); margin: calc(var(--s) / -2); border-radius: 50%; background: var(--cloud-top, #fff);
    box-shadow: inset 0 -3px 3px var(--cloud-mid, #E3F0FB); opacity: calc(.95 * var(--cloud-op, 1)); animation: wisp .7s ease-out calc(var(--i) * 50ms) both;
  }
  @keyframes wisp {
    0% { transform: translate(0, 0) scale(.9); opacity: 0; } 20% { opacity: .95; }
    100% { transform: translate(calc(var(--dir, 1) * (18px + var(--i) * 8px)), calc(var(--dy) * 12px)) scale(.35); opacity: 0; }
  }

  /* sun: a soft halo, a turning four-point glint and two lens flecks down-right (light from the upper left) */
  .halo {
    left: 0; top: 0; width: 44px; height: 44px; margin: -22px; border-radius: 50%; border: 2px solid rgba(255, 250, 215, .9);
    animation: ring .65s ease-out both;
  }
  .glint { left: -15px; top: -15px; width: 30px; height: 30px; animation: twinkle .75s ease-out both; }
  .flare {
    left: 18px; top: 15px; width: 7px; height: 7px; margin: -3.5px; border-radius: 50%; background: rgba(255, 255, 240, .75);
    animation: print .7s ease-out .08s both;
  }
  .flare.far { left: 34px; top: 28px; width: 4px; height: 4px; margin: -2px; animation-delay: .16s; }

  /* moon / night sky: a star twinkles where you tapped */
  .twinkle { left: -8px; top: -8px; width: 16px; height: 16px; animation: twinkle .7s ease-out both; }
  .moon .twinkle { left: 12px; top: -22px; width: 12px; height: 12px; }

  /* shooting star: NH's quick white streak falling to the lower left */
  .streak { left: 0; top: 0; transform-origin: 0 0; animation: shoot .85s cubic-bezier(.45, 0, .8, .6) both; }
  .wishspark { animation-delay: calc(var(--i) * 90ms); translate: var(--dx) var(--dy); fill: #FFF3B0; filter: drop-shadow(0 0 3px rgba(255, 240, 170, .9)); }
  .streak i {
    position: absolute; right: 0; top: -1px; width: 64px; height: 2px; border-radius: 2px;
    background: linear-gradient(to left, #FFFBEA, rgba(255, 251, 234, 0));
  }
  .streak::after {
    content: ''; position: absolute; left: -2.5px; top: -2.5px; width: 5px; height: 5px; border-radius: 50%;
    background: #FFFDF0; box-shadow: 0 0 6px 2px rgba(255, 246, 200, .7);
  }
  @keyframes shoot {
    0% { transform: rotate(var(--a)) translateX(0); opacity: 0; } 12% { opacity: 1; } 75% { opacity: 1; }
    100% { transform: rotate(var(--a)) translateX(var(--len)); opacity: 0; }
  }

</style>
