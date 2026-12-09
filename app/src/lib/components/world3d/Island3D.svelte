<script lang="ts">
  // The island in 3D (docs/design.md "World", docs/decisions.md "The island in 3D"): IslandScene's drawing. A canvas
  // under the island's overlays: NH's models, the ground and the water, the lights (engine.ts), the villagers and the
  // day's visitor (NH's models), their marks and flourishes. The island has no DOM of its own (R4 steps 7–8): its things
  // come from the models' registry (things3.ts), its taps go by their tap areas (pick3d.ts, the canvas router); over it
  // only the overlays (balloons, popups, captions), placed through this camera (camera.svelte.ts Proj3). The finger is
  // gestures.ts': one finger scrolls along the island (z only, a free fling), two pinch the zoom; nothing else moves the
  // camera. Its own chunk with three.js.
  import { onMount, untrack } from 'svelte';
  import { art, artUrl, isMark, reactionArt, villagerArt, villagerEmote } from '#lib/art.ts';
  import { fxImg } from './fxArt.ts';
  import { NH_LIFT } from './blank.ts';
  import { resolveLook } from '#lib/villagers/look.ts';
  import type { Look as Worn } from '#lib/contract/look.ts';
  import { createPainter, person3, type Dirs, type Person3 } from '../person3d/person3d.ts';
  import { useIdlePainter } from '../look/portraits.svelte.ts';
  import type { Who } from '#lib/types.ts';
  import type { VillagerActor } from '#lib/ui-state/cast.ts';
  import type { Season } from '#lib/ui-state/theme.svelte.ts';
  import { actors, livePos } from '../motion/director.svelte.ts';
  import { FX_MS } from '../motion/reactions.ts';
  import type { Proj3, World } from '../island/camera.svelte.ts';
  import { eachV3, figShown3, model3, models3, shown3 } from './mirror3.ts';
  import type { FindRow } from '../island/finds.svelte.ts';
  import type { CareRow } from '../island/care.svelte.ts';
  import type { ShakesRows } from '../island/treeShakes.svelte.ts';
  import { tap as tap3, things3, type Tap3, type V3 } from './things3.ts';
  import { provideAreaGuards, uiBoxes } from '../island/placement.ts';
  import { ISLAND_CONTROLS, PICKED, areaGuards, boxTaps, claimAt, controlTaps, pick3dAt, route3d, tapsNow } from './pick3d.ts';
  import { drawn3 } from '../island/hitbox.ts';
  import { flowersOf } from '../island/flowers.svelte.ts';
  import { sceneryOf } from '../island/scenery.svelte.ts';
  import { sitLook } from '../island/sitting.ts';
  import { decorOf } from '../island/decor.svelte.ts';
  import { CAMPSITE, GOAL_TREES, SEAT_DROP, TREE_H } from '#lib/world/world.ts';
  import { charInView, FIRE_AT, GLOW_AT, PUMPKIN_U, VILLAGER, type Tod } from '../island/scene.ts';
  import { stepHeld } from '../island/clouds.ts';
  import { dayFindKeys } from '#lib/world/dayModels.ts';
  import { islandSeed } from '#lib/world/devHooks.ts';
  import { jst, minuteNow } from '#lib/time/clock.ts';
  import { LAMP_GLOW, type Piece } from '#lib/world/fixedDecor.ts';
  import type { Scenery } from '#lib/world/world.ts';
  import { listen3d, listenPose3d } from '../island/echo3d.ts';
  import { listenFx3 } from '#lib/world/fx3d.ts';
  import { ambient3 } from '../island/ambient3d.svelte.ts';
  import PLACES from '#lib/world/models.json' with { type: 'json' };
  import { createIsland, islandRenderer, type At, type Island3 } from './engine.ts';
  import { endZooms, fitZoomEnds } from './islandCam.ts';
  import { assetFor } from './assets.ts';
  import { keyModel, modelBounds } from './models3d.ts';
  import { floats as floatsNow, floatAt, type Float } from './floats3d.ts';
  import { attachGestures } from './gestures.ts';
  import { gymPose, idlePose, motionPose, pullLift } from './motion3d.ts';
  import type { GymUse } from '../villager3d/poses.ts';
  import { prefetchArt, type CardSpec } from './cards.ts';
  import type { LampSpot } from './lights.ts';
  import { createVillagers, type VSpec, type Villagers3 } from './villagers.ts';
  import { createBalloon3, type Balloon3 } from './balloon3d.ts';
  import { LINE_MAX, blocksOf, liftOf, linePoints, pointsFor, type Block } from './fishLine.ts';
  import { BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial, Vector3, type Object3D, type WebGLRenderer } from 'three';
  import type { FxKind } from './effects.ts';
  import { pace, SLOW_PX, walkFast } from './pace.ts';
  import { anglerOf, floatWants, onAngle } from './fishing3d.ts';
  import { OVER_U, POP_IN_MS } from './biteMark.ts';
  import { BITE_WINDOW_MS } from '#lib/world/fishing.ts';
  import { site } from '../island/site.svelte.ts';
  import { boxOf, controlsOf, fxLog, type Actor, type GoalRow, type BoxKind, type Critter, type Dive } from '../island/probe.ts';
  import type { VisitorRow } from '../island/visitor.svelte.ts';
  import type { KKRow } from '../island/kk.svelte.ts';
  import type { CakeRow } from '../island/cake.svelte.ts';
  import type { DeckRow } from '../island/deck.svelte.ts';
  import { layout as layoutStore } from '#lib/store/layout.svelte.ts';
  import { buildGround, groundSteps, type Ground as LayoutGround, type Look } from './terrain.ts';
  import { fieldsFrom, primeFields } from '#lib/layout/fieldsPrime.ts';
  import { hasFields } from '#lib/layout/fields.ts';
  import { diffLayouts } from '#lib/layout/diff.ts';
  import { meshKeyOf } from '#lib/layout/mesh.ts';
  import { bootReport, lateCards, lateModels, progsOf, watchBoot, type BootClock, type BootReport } from './boot.ts';
  import { watchRest } from './rest.ts';
  import { NoWebGL, endRenderer } from './stage.ts';
  import { ktx2Stats } from './ktx2.ts';
  import { placeObjects, type Inst, type Standin } from './objects.ts';
  import { gardenReady, loadGarden, wantsGarden } from './garden.ts';
  import { farmNow as farmAt, farmScene, plantHint } from '../island/farm.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { rooms } from '#lib/store/tent.svelte.ts';
  import { homeTod } from './home.ts';
  import { createBuilt } from './built.ts';
  import { lookOf } from './groundLook.ts';
  import { POND_Y } from './pond.ts';
  import { wetLift } from './swim.ts';
  import { pondOval, pondPlaces } from '#lib/layout/ponds.ts';
  import { washAt } from '#lib/layout/swash.ts';
  import { inOval } from '#lib/world/world.ts';
  import { extentOf, midXOf, type Layout } from '#lib/layout/model.ts';
  import { GRASS_Y, SEA_Y as LAYOUT_SEA_Y, WATER_DROP as LAYOUT_DROP, fieldOf } from '#lib/layout/height.ts';
  import { TIER_H, TILE } from '#lib/layout/grid.ts';
  import { drawOff, testHooks } from '#lib/ui-state/testMode.ts';
  import { releaseWorker } from '#lib/ui-state/swLate.ts';
  import { timers } from '../island/timers.ts';
  import { DEVICE, localKV } from '#lib/sync/storage.ts';
  import { logError, setDrawnFps } from '#lib/sync/log.ts';
  import { weather } from '../island/weatherNow.svelte.ts';
  import { createPrecip, type Precip } from './precip.ts';
  import { hermite } from '#lib/math.ts';
  import { staticUrl } from '#lib/staticUrl.ts';
  import { playOf } from '../island/islandPlay.ts';

  /** The villagers' GLBs and the players' parts (person3d, world3d/villagers.ts). */
  const dirs: Dirs = { villagers: staticUrl('room/villagers3d/'), player: staticUrl('room/player/') };

  /** A villager on this island now (IslandScene's cast). */
  export interface Cast {
    id: VillagerActor;
    person: Who;
    villager: string | null;
    /** The look they wear (store/look.ts lookOf): who draws them (person3d). */
    look: Worn;
    side: 'left' | 'right';
    /** On the island and out of the tent. */
    shown: boolean;
    seated: boolean;
    /** Its seat's name (world.ts SEATS: a bench's, a stool's), or null. */
    seat: string | null;
    stung: boolean;
    /** The gym piece it's using (its seat's: villager3d/seats3d.ts useAt), or null. */
    gym: GymUse | null;
    /** Its hat (an asset key: a birthday's), or null. */
    hat?: string | null;
    /** Tricked by Jack (Halloween: faces.svelte.ts): party nose glasses on its face a while. */
    tricked?: boolean;
  }

  interface Props {
    world: World;
    scene: HTMLElement;
    season: Season;
    foliage: string;
    month: number;
    /** Today (Tokyo's `YYYY-MM-DD`): the crops' stages, the cedars' festive lights (world3d/garden.ts). */
    date?: string;
    tod: Tod;
    /** The day's scenery (its swaps) and the fixed decor's pieces (IslandScene's). */
    scenery: readonly Scenery[];
    pieces: readonly Piece[];
    /** Petals or maple leaves on the stream (their weeks), or none. */
    floating: 'petal' | 'maple' | null;
    /** Today's hybrid flower in its spot (care.ts). */
    hybrid: { id: string; flower: string } | null;
    /** A wet day's darkening (0 … 1). */
    wet: number;
    /** Halloween night: the light's purple and orange grade (Halloween.svelte's wash, on the island). */
    spooky?: boolean;
    cast: () => readonly Cast[];
    /** The finger may move the camera (no sheet over the island). */
    enabled: () => boolean;
    /** Where the camera opens (back from the tent: where it was), or null: まえ. */
    start: number | null;
    /** The camera moved (a scroll's frame: the balloons hold, the rest of the island learns where it settled). */
    onscroll: () => void;
    /** The horizon's height on screen changed (the sky's band follows it). */
    onhorizon: (px: number) => void;
    /** The engine failed to start (no WebGL): the scene shows its no-WebGL line. */
    onfail: () => void;
    /** The camera is up and the island's models are in (once). */
    onready: () => void;
  }
  let { world, scene, season, foliage, month, date, tod, scenery, pieces, hybrid, floating, wet, spooky = false, cast, enabled, start, onscroll, onhorizon, onfail, onready }: Props = $props();

  let canvas = $state<HTMLCanvasElement>();
  let eng = $state.raw<Island3 | null>(null);
  let loaded = $state(false);

  const q = new URLSearchParams(location.search);
  const num = (k: string) => (q.get(k) !== null && q.get(k) !== '' && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : null);

  // ---- the island on its layout (island/site.svelte.ts, synced as the island opens): the layout's ground (terrain.ts
  // buildGround), its objects (objects.ts placeObjects), its homes and bridges and stairs (home.ts, structure.ts), the
  // camera's ends from its extent ----
  site.sync();
  /** The layout the island stands on (site's, synced above). */
  const layoutNow = (): Layout => site.layout ?? layoutStore.current;
  /** While a layout change's ground is made in the fields' worker: the layout the drawn ground is (the scene's models,
   *  its water, its ends and the rings stay on it till the new ground is swapped in, then all move at once). */
  let groundWait = $state.raw<Layout | null>(null);
  /** The layout the 3D scene stands on: the drawn ground's. */
  const sceneLayout = (): Layout => groundWait ?? layoutNow();
  let lground: LayoutGround | null = null;
  /** The ground's look today: the season's, the petals' or the fallen leaves' weeks. */
  const lookNow = (): Look => lookOf(season, foliage);

  // ---- what has no model yet: a card of today's art, standing on its feet point (world/models.json) ----
  const P = PLACES as unknown as Record<string, { ax: number; ay: number }>;
  function artCard(key: string, h: number): Omit<CardSpec, 'x' | 'z'> | null {
    const a = art(key), url = artUrl(key);
    if (!a || !url) return null;
    const box = a.box;
    const aspect = box ? box[2] / box[3] : a.w / a.h;
    const crop = box ? ([box[0] / a.w, box[1] / a.h, box[2] / a.w, box[3] / a.h] as const) : undefined;
    const p = P[key];
    return { url, aspect, h, crop, ax: p?.ax, foot: p ? 1 - p.ay : 0 };
  }
  let standinIds: string[] = [];
  function standins(list: readonly Standin[]) {
    if (!eng) return;
    const ids = new Set<string>();
    for (const s of list) {
      const c = artCard(s.key, s.h);
      if (!c) continue;
      ids.add(`s:${s.id}`);
      eng.cards.set(`s:${s.id}`, { ...c, x: s.x, z: s.z, flip: s.flip, cast: true, shadow: 0 });
    }
    for (const id of standinIds) if (!ids.has(id)) eng.cards.set(id, null);
    standinIds = [...ids];
  }
  /** A stand-in lamp's light (a seasonal lamp from the decor: its share of its height, as a lamp's glow). */
  function standinLamps(list: readonly Standin[]): LampSpot[] {
    const out: LampSpot[] = [];
    for (const s of list) {
      const at = GLOW_AT[s.key] ?? LAMP_GLOW[s.key] ?? (s.key === 'deco/illumi-tree' ? 0.5 : 0);
      if (!at) continue;
      const gy = heightOf(s.x, s.z);
      out.push({ id: `s:${s.id}`, x: s.x, z: s.z - 1, y: gy + s.h * at, gy, kind: 'lamp', colour: 0xffd38a, glow: 12, pool: 34 });
    }
    return out;
  }

  // ---- the villagers: cards of their renders (the director's state: where, which way, its motion) ----
  const motionAt: Partial<Record<VillagerActor, { n: number; t0: number }>> = {};
  /** The seats' tops (u): a bench's, a stool's (NH's park bench and log stool at 3u a model unit). */
  const seatTop = (name: string) => (name.startsWith('stool') ? 9 : 13);
  let vil3: Villagers3 | null = null;
  let painter: ReturnType<typeof createPainter> | null = null;

  // ---- the rain and the snow (precip.ts: in the world, one draw call each, the motion in the shader) ----
  let p3 = $state.raw<Precip | null>(null);
  /** The page's first seconds: the sky it opens to is there at once (Weather.svelte's OPENING_MS). */
  const OPENING_MS = 20_000;
  $effect(() => {
    const p = p3, s = weather.sky;
    if (p) untrack(() => p.set(s, performance.now() < OPENING_MS));
  });
  /** The rings' surface on the layout (precip.ts surface): the ground's height, or the water's over it. */
  function precipSurface(p: Precip) {
    const lay = sceneLayout();
    if (!lground || !p.wantsSurface() || p.has(lay)) return;
    p.surface(lay, meshKeyOf(lay), (x, z) => {
      const g = heightOf(x, z), w = waterY(x, z);
      return w > g + 0.1 ? { h: w, water: true } : { h: g, water: false };
    }, extentOf(lay).land);
  }
  /** The board's focus (its face's middle on the ground): a villager between the camera and it fades out of the way. */
  let focusAt: { x: number; z: number } | null = null;
  function inFocusWay(x: number, z: number): boolean {
    if (!focusAt || !eng) return false;
    // (the canvas's size as the ResizeObserver keeps it: a getBoundingClientRect here forced a layout read for each
    // figure, ~7 a frame while the board holds the camera)
    const p = eng.at(x, z, VILLAGER.h / 2), b = eng.at(focusAt.x, focusAt.z, VILLAGER.h / 2);
    // (on screen any part of it: a near one is big)
    const m = 20 + p.k * VILLAGER.h;
    return p.depth > 1 && p.depth < b.depth - 4 && p.sx > -m && p.sx < cw + m && p.sy > -m && p.sy < ch + m;
  }
  /** The villagers' emotes over the head (R4 step 8: they have no DOM): a mark (NH's ♪ ♥ ✦ ！ sweat zzz) as its model, a
   *  reaction (glee, love, surprise…) or the ？ its picture popping in and out (Emote.svelte's float, at the size the
   *  visitors' are); over a model's head, or a card's top. */
  const MARK3: Record<string, true> = { sparkle: true, heart: true, note: true, zzz: true, bang: true, sweat: true };
  const markAt: Record<string, { n: number; t: number }> = {};
  const headV = new Vector3();
  function marks3(e: Island3, t: number, slot: string, x: number, z: number) {
    const a = actors[slot as keyof typeof actors];
    if (!a.emote) return;
    const was = markAt[slot];
    // once each; a held one (a sleeper's, a surprise held) again as the last fades
    if (was && was.n === a.emoteN && !(a.emoteHold && t - was.t > 2000)) return;
    // (a held one's repeats are ambience: they play at the ambient rate)
    const again = !!was && was.n === a.emoteN;
    markAt[slot] = { n: a.emoteN, t };
    // over the head (NH's head joint is at the head's base: its top about as high again)
    const hb = vil3?.head(slot), feet = feetOf(x, z);
    const lift = hb ? (hb.getWorldPosition(headV).y - feet) * 2 + 10 : VILLAGER.h + 10;
    const em = villagerEmote(a.emote), m = isMark(em) ? em.slice(5) : null;
    if (m && MARK3[m]) e.fx('mark', x, z, lift, { v: m, ms: 2200, tag: again ? 'mark' : undefined });
    else e.fx('art', x, z, lift + 12, withImg({ v: 'emote', art: m ? `mark:${m}` : reactionArt(em), size: 26, ms: 2200 }));
    fxFired?.add(m && MARK3[m] ? 'mark' : 'art', x, z, m ?? em, performance.now());
  }
  /** What a villager wears for a while, drawn flat over it (R4 step 8: the 2D figure's are gone): Jack's trick's party
   *  nose glasses on its face (a model's head, a step toward the camera), a birthday hat on a card's head (a model
   *  wears its own). Each held while it's worn (effects.ts `art` 'float', following it), by `<slot>:<what>`; `wearing`
   *  is the frame's (villagerCards fills it). */
  const worn = new Set<string>(), wearing = new Set<string>();
  function wear(e: Island3, c: Cast, card: boolean) {
    const glasses = `${c.id}:glasses`, hat = `${c.id}:hat`;
    if (c.shown && c.tricked) wearing.add(glasses);
    if (c.shown && card && c.hat) wearing.add(hat);
    for (const key of [glasses, hat]) {
      if (!wearing.has(key)) {
        worn.delete(key);
        continue;
      }
      if (worn.has(key)) continue;
      worn.add(key);
      const isHat = key === hat, held = () => wearing.has(key);
      const follow = (): readonly [number, number, number] => {
        const [px, pz] = livePos(c.id), hb = isHat ? null : vil3?.head(c.id), yaw = isHat ? null : vil3?.yaw(c.id);
        // (the glasses at the eyes, a little over the head joint, a step out the way its face looks: from behind, its
        // head hides them; a card's hat on its top, a card faces the camera)
        if (!hb || yaw == null) return [px, pz - 9, isHat ? VILLAGER.h * 0.98 : VILLAGER.h * 0.66];
        // (NH's head joint is at the head's base, the head about as tall again: the eyes ~0.35 up it, its face ~0.3 out)
        const hh = hb.getWorldPosition(headV).y - feetOf(px, pz);
        return [px + Math.sin(yaw) * hh * 0.3, pz - Math.cos(yaw) * hh * 0.3, hh * 1.35];
      };
      const [fx, fz, fl] = follow();
      e.fx('art', fx, fz, fl, withImg({ v: 'float', art: isHat ? (c.hat ?? '') : 'trick-glasses', size: VILLAGER.h * (isHat ? 0.24 : 0.15), held, follow }));
      fxFired?.add('art', fx, fz, isHat ? 'hat' : 'glasses', performance.now());
    }
  }
  // ---- the bite's 「！」 (world3d/biteMark.ts): over each angler's head while its fish bites (mine, and the others' as
  // their phones tell it: fishing3d.ts), on its head as it's posed this frame ----
  const biteAt = new Vector3();
  /** The e2e's: a villager's 「！」 held up (its anchor as a bite's), whatever its line; null: the anglers' own. */
  let pinned: string | null = null;
  /** This frame's cast (villagerCards' read; bites runs after it in the frame: one read a frame, not two). */
  let castFrame: ReturnType<typeof cast> = [];
  function bites(e: Island3) {
    const now = performance.now();
    for (const c of castFrame) {
      // (while it bites, the window at most; a bite reeled in at once still pops in whole: the others' phones may hear
      // the bite and the reel in one go)
      const a = anglerOf(c.id), since = now - a.bite;
      const on = c.shown && (pinned === c.id || (since < BITE_WINDOW_MS && (a.phase === 'bite' || since < POP_IN_MS)));
      if (!on) {
        e.bite(c.id, null);
        continue;
      }
      // its 3D model's head; a card's (no model, or loading): over the card's top
      if (!vil3?.overHead(c.id, biteAt)) {
        const [x, z] = livePos(c.id);
        biteAt.set(x, feetOf(x, z) + VILLAGER.h + OVER_U, -z);
      }
      e.bite(c.id, biteAt);
    }
  }
  // ---- the day's visitor: NH's model (world3d/villagers.ts, slot 'visitor'; Reese's Cyrus 'visitor:b'), posed by the
  // director's 'visitor' actor as the villagers are by theirs; its two specs kept and written over (no allocation a frame) ----
  const visSpecs: VSpec[] = ['visitor', 'visitor:b'].map((slot) => ({
    slot, id: '', x: 0, z: 0, y: 0, walking: false, face: 'home', side: 'left', asleep: false, prone: false, seat: null, lift: 0,
    motion: null, motionN: 0, emote: null, stung: false, shown: false, hat: null, tool: null, away: false
  }));
  let visN = 0;
  // K.K. on his stool (island/kk.svelte.ts): one more, the director's 'kk' actor, seated on it, facing its way
  const kkSpec: VSpec = { ...visSpecs[0], slot: 'kk' };
  /** K.K. is out (his node registered), and has been in view: his model loads the first time he is (never fetched for
   *  an island opened and left without a look at him), then stays, hidden while he's out of view. */
  let kkOn = false, kkLoad = false;
  /** A scratch point for the engine's at() where it's read at once (the frame's own: no object a call). */
  const AT: At = { sx: 0, sy: 0, k: 0, up: 0, ground: 0, depth: 0, visible: false };
  /** Each villager's tap area (things3 Tap3: the canvas router's, the e2e's box('villager')): its model's core (u), at
   *  least 48 px on screen up from its foot, 2 px under it (and a seat's drop); a card's its render, 8 px round it.
   *  Kept and rewritten each frame. */
  const vilTaps = new Map<string, { t: Tap3; off: () => void }>();
  function vilTap(slot: string, at: readonly [number, number, number, number] | null, seat: boolean, card: boolean) {
    let v = vilTaps.get(slot);
    if (!at) return void (v?.off(), vilTaps.delete(slot));
    if (!v) {
      const t: Tap3 = { kind: 'villager', id: slot, x: 0, z: 0, h: VILLAGER.h, l: 0, r: 0, b: 0, t: 0, round: [0.4, 0.2], act: () => things3(world).onVillager?.(slot) };
      vilTaps.set(slot, (v = { t, off: tap3(world, [t])() }));
    }
    const t = v.t, px = 1 / world.view.s, drop = 2 * px + (seat ? SEAT_DROP : 0);
    // (a 2D card's: its render, 8 px's padding round it but under it, at least 64 px of the node's; a model's core: 48 on screen)
    const [w, h] = card ? [Math.max(at[2] + 16 * px, 64 * px), Math.max(at[3] + 8 * px, 64 * px)] : [at[2], at[3]];
    [t.x, t.z, t.l, t.r, t.b, t.t, t.min] = [at[0], at[1], -w / 2, w / 2, -drop, h - drop, card ? undefined : ([48, 48, 'bottom'] as const)];
  }
  /** A character on screen or near it (scene.ts charInView); off it, it's hidden and not posed (villagers.ts VSpec seen). */
  const onScreen = (e: Island3, x: number, z: number) => charInView(e, x, z, cw, ch, AT);
  /** Whether an actor's walk asks for the full rate (villagers.ts VSpec `fast`): its segment's speed on screen at its
   *  feet (`k`: px a unit there) at least SLOW_PX a second (pace.ts walkFast); not walking, yes (not judged). */
  const walkFastAt = (e: Island3, a: { walking: boolean; walkMs: number; x: number; y: number; from: readonly [number, number] }, x: number, z: number) =>
    !a.walking || !a.walkMs || walkFast((Math.hypot(a.x - a.from[0], a.y - a.from[1]) / a.walkMs) * 1000 * e.at(x, z, 0, AT).k);
  function visSpec(s: VSpec, id: string, x: number, z: number, v: V3, shown: boolean) {
    const a = actors[v.actor ?? 'visitor'];
    s.id = id;
    s.x = x;
    s.z = z;
    // (seated, K.K.: on the ground his stool stands on, the things' heightAt, not the walk's feet: a bridge's deck)
    s.y = v.seat !== undefined ? heightOf(x, z) : feetOf(x, z);
    s.walking = a.walking;
    s.fast = !eng || walkFastAt(eng, a, x, z);
    s.face = a.face === 'in' ? 'home' : a.face;
    s.prone = v.prone();
    s.lift = v.lift();
    s.motion = a.motion;
    s.motionN = a.motionN;
    s.emote = a.emote;
    s.shown = shown;
    s.away = v.away() || inFocusWay(x, z);
    s.seat = v.seat ?? null;
    s.yaw = v.yaw;
    s.asleep = !!v.asleep?.();
    s.seen = !eng || onScreen(eng, x, z);
    if (eng && s.slot !== 'visitor:b') visEmote(eng, s.slot, v.actor ?? 'visitor', x, z, shown && s.seen, s.lift);
  }
  /** A visitor's or K.K.'s emote over its head (their DOM's gone, R4 step 7), once each (its emoteN): a mark as the
   *  villagers' (marks3: NH's models; the ？ drawn), a reaction its official picture popping in and out (Emote.svelte's
   *  float). */
  const visEmoteAt: Record<string, number> = {};
  /** The e2e's log of the flourishes fired (__world3d.fxLog: fx3d's, the visitors' emotes, the held emitters'). */
  let fxFired: ReturnType<typeof fxLog> | null = null;
  function visEmote(e: Island3, slot: string, actor: 'visitor' | 'kk', x: number, z: number, shown: boolean, lift: number) {
    const a = actors[actor];
    if (!a.emote || visEmoteAt[slot] === a.emoteN) return;
    visEmoteAt[slot] = a.emoteN;
    if (!shown) return;
    const em = villagerEmote(a.emote), hb = vil3?.head(slot), feet = feetOf(x, z);
    const top = (hb ? (hb.getWorldPosition(headV).y - feet) * 2 : VILLAGER.h) + lift + 10;
    const m = isMark(em) ? em.slice(5) : null;
    if (m && MARK3[m]) e.fx('mark', x, z, top, { v: m, ms: 2200 });
    else e.fx('art', x, z, top + 12, withImg({ v: 'emote', art: m ? `mark:${m}` : reactionArt(em), size: 26, ms: 2200 }));
    fxFired?.add(m && MARK3[m] ? 'mark' : 'art', x, z, m ?? em, performance.now());
  }
  const onV3 = (v: V3, x: number, z: number, shown: boolean) => {
    if (v.actor === 'kk') {
      visSpec(kkSpec, v.id, x, z, v, shown);
      kkOn = true;
      return;
    }
    if (visN) return; // (one visitor at a time)
    const half = v.also ? v.also.dx / 2 : 0;
    visSpec(visSpecs[0], v.id, x - half, z, v, shown);
    visN = 1;
    if (v.also) visSpec(visSpecs[visN++], v.also.id, x + half, z - 1, v, shown);
  };

  /** The guest's villager asleep (its app closed: IslandScene), on every member's island. At the launch its model waits
   *  for the island's first whole frame (boot.ts `shown`), and while it loads no card is drawn: its GLB, textures and
   *  programs cost a member's first frame ~130 ms at 4x CPU (docs/ops/perf.md); it comes in after, through the engine's
   *  compile ahead (warmup.ts), its skinned Lambert the players' programs. */
  const dozing = (c: Cast) => c.person === 'G' && actors[c.id].asleep;
  let guestLate = true, lateFrom = 0;
  /** Let go of the wait at most this long after the mount (a launch whose first whole frame never comes). */
  const GUEST_LATE_MAX_MS = 4000;
  /** The people's villager renders (their cards while a model loads, or for good: villagerCards below): asked for as
   *  the island mounts (cards.ts prefetchArt). */
  function cardArts(): string[] {
    const out: string[] = [];
    for (const c of cast()) {
      const p = person3(c.person, c.look, c.villager, dirs);
      if (p.kind !== 'villager' || (p.has3d && dozing(c))) continue;
      const url = artUrl(villagerArt(resolveLook({ villager: p.villager, person: c.person }).id));
      if (url) out.push(url);
    }
    return out;
  }

  /** Each person drawn by its 3D model now (not a card, nor away): the e2e's actor().v3. */
  const v3Now = new Map<string, boolean>();
  /** The frame's specs, the people's models and spots, and each person's spec (kept from frame to frame). */
  const specs: VSpec[] = [], ps: Person3[] = [], at: (readonly [number, number])[] = [], personSpecs = new Map<string, VSpec>();
  /** The villagers' frame wanted the ambience (a gym piece's loop, a card's breathing), and its next blink (ms). */
  let vilAmbient = false, vilWake = Infinity;
  const noVillagers = { cards: new Set<string>(), moving: false, ambient: false, wake: Infinity };
  function villagerCards(t: number, active: boolean): boolean {
    if (!eng) return false;
    let moving = false;
    const swaying = scene.hasAttribute('data-show');
    // NH's own 3D villagers where they have one (world3d/villagers.ts); a card for the rest, and while one loads; the
    // day's visitor (no card: drawn once its model is in)
    specs.length = 0;
    visN = 0;
    kkOn = false;
    eachV3(world, onV3);
    for (let i = 0; i < visN; i++) specs.push(visSpecs[i]);
    if (kkOn && (kkLoad ||= kkSpec.shown)) specs.push(kkSpec);
    const people = (castFrame = cast());
    // (the asleep guest's model only after the launch's first whole frame: guestLate)
    if (guestLate && (!boot || boot.marks().shown || boot.spoiled() || t - lateFrom > GUEST_LATE_MAX_MS)) guestLate = false;
    // each person's model and spot once a frame (both loops read them), into arrays and specs kept from frame to frame
    ps.length = at.length = 0;
    for (const c of people) {
      ps.push(person3(c.person, c.look, c.villager, dirs));
      at.push(livePos(c.id));
    }
    for (let i = 0; i < people.length; i++) {
      const c = people[i], a = actors[c.id], p = ps[i];
      if (!p.has3d || (guestLate && dozing(c))) continue;
      const [x, z] = at[i];
      let s = personSpecs.get(c.id);
      if (!s) personSpecs.set(c.id, (s = { ...visSpecs[0], slot: c.id, prone: false, yaw: undefined }));
      s.id = p.villager;
      s.model = p;
      s.x = x;
      s.z = z;
      s.y = feetOf(x, z);
      s.walking = a.walking;
      s.face = a.face;
      s.side = c.side;
      s.asleep = a.asleep;
      s.seat = c.seat ? seatTop(c.seat) : null;
      s.lift = c.gym === 'pullup' ? pullLift(t) : 0;
      s.motion = a.motion;
      s.motionN = a.motionN;
      s.emote = a.emote;
      s.stung = c.stung;
      s.shown = c.shown;
      s.away = inFocusWay(x, z);
      s.hat = c.hat;
      s.tool = c.id === 'mine' && fishing ? 'tools/rod' : null;
      s.play = playOf(c.id, a.walking);
      s.seen = onScreen(eng, x, z);
      // (my own villager's walk, the one I'm watching, always at the full rate)
      s.fast = c.id === 'mine' || walkFastAt(eng, a, x, z);
      specs.push(s);
    }
    if (!vil3) {
      noVillagers.cards.clear();
      for (const s of specs) noVillagers.cards.add(s.slot);
    }
    const r = vil3?.frame(t, specs, active) ?? noVillagers;
    moving = r.moving;
    vilAmbient = r.ambient;
    // (waiting on the launch's first whole frame: a frame soon to look again, however still the island)
    vilWake = guestLate ? Math.min(r.wake, 250) : r.wake;
    wearing.clear();
    for (let i = 0; i < people.length; i++) {
      const c = people[i], a = actors[c.id], p = ps[i], look = resolveLook({ villager: p.villager, person: c.person });
      const [x, z] = at[i];
      const card = !p.has3d || r.cards.has(c.id);
      const in3 = c.shown && !card;
      v3Now.set(c.id, in3);
      // its tap area its model's core (u), not the 2D render's: in front of the tent's door that covered most of it
      // (docs/design.md "Tap targets", "Players")
      const sz = in3 ? vil3?.size(c.id) : null;
      // (a thumb's least, 44 px on screen either way: hitbox.ts MIN_HIT, with a margin: the node is placed a frame behind a walker)
      const k = sz ? eng.at(x, z, 0, AT).k : 0, least = k > 0 ? 50 / k : 0;
      const core = sz ? (sz.map((v) => Math.ceil(Math.max(v, least) * 2) / 2) as [number, number]) : null;
      const flat = !core && c.shown ? art(villagerArt(look.id) ?? '') : null;
      vilTap(c.id, core ? [x, z, core[0], core[1]] : c.shown ? [x, z, flat ? (VILLAGER.h * flat.w) / flat.h : VILLAGER.h * 0.8, VILLAGER.h] : null, !!c.seat, !core);
      if (c.shown) marks3(eng, t, c.id, x, z);
      wear(eng, c, card);
      // (a player: nothing till its model is in, never its villager's render; nor the asleep guest: its model only)
      const base = c.shown && card && p.kind === 'villager' && !(p.has3d && dozing(c)) && !inFocusWay(x, z) ? artCard(villagerArt(look.id) ?? '', VILLAGER.h) : null;
      if (!base) {
        eng.cards.set(`v:${c.id}`, null);
        continue;
      }
      const m = motionAt[c.id];
      if (!m || m.n !== a.motionN) motionAt[c.id] = { n: a.motionN, t0: t };
      const mp = a.motion ? motionPose(a.motion, t - motionAt[c.id]!.t0) : null, gp = c.gym && !a.walking ? gymPose(c.gym, t) : null;
      const ip = idlePose(t, a.walking, a.asleep, a.stepMs || 640, c.id === 'partner' ? 1.2 : c.id === 'third' ? 0.6 : 0);
      if (mp || gp || a.walking) moving = true;
      // (a card breathes: idlePose, the ambient rate)
      vilAmbient = true;
      const f = a.face, wantRight = f === 'l' ? false : f === 'r' ? true : f === 'in' ? c.side === 'left' : null;
      const flip = !(wantRight === null || look.noMirror || wantRight === look.looksRight);
      const sway = swaying ? Math.sin(t / 420 + (c.id === 'partner' ? Math.PI : 0)) * 0.05 : 0;
      eng.cards.set(`v:${c.id}`, {
        ...base, x, z, flip, shadow: 17,
        lift: (mp?.lift ?? 0) + ip.lift + (c.seated ? -SEAT_DROP * 0.6 : 0) + (gp?.lift ?? 0),
        squash: (mp?.squash ?? 0) + ip.squash + (gp?.squash ?? 0), tilt: (mp?.tilt ?? 0) + ip.tilt + sway + (gp?.tilt ?? 0)
      });
    }
    return moving;
  }

  /** An `art` flourish's picture from its art key (fxArt.ts). */
  const withImg = <O extends { art?: string }>(o: O) => (o.art ? { ...o, img: fxImg(o.art) ?? undefined } : o);
  // ---- the characters' flourishes (the director's fx: sparkles, hearts, notes, confetti, a puff, a sleeper's zzz; a
  // visitor's sweat drop) ----
  const FX3: Record<string, FxKind> = { sparkles: 'sparkle', hearts: 'hearts', notes: 'notes', confetti: 'confetti', puff: 'dust', glint: 'sparkle', zzz: 'zzz' };
  /** The fx played (or passed off screen), by their number (the director's, page-wide): each plays once while it's in
   *  its actor's list (the director drops it after its FX_MS), the gone ones forgotten. */
  const fxSeen = new Set<number>(), zzzAt: Record<string, number> = {};
  /** A character's small in-place flourishes, drawn at the ambient rate (effects.ts calm); confetti and a walk's dust
   *  as before. */
  const CALM_FX: Partial<Record<FxKind, true>> = { sparkle: true, hearts: true, notes: true };
  /** How far toward the camera a character's sparkles start (u): clear of its head. */
  const SPARKLE_NEAR = 12;
  const FX_ACTORS = ['mine', 'partner', 'third', 'visitor', 'kk'] as const;
  function actorFx(e: Island3, t: number) {
    for (const id of FX_ACTORS) {
      const a = actors[id];
      if (!a.fx.length) continue;
      const [x, z] = livePos(id);
      // (one off screen: nothing to see, and each of a walk's dust puffs held the full rate a while: seen, not played)
      const shown = onScreen(e, x, z);
      for (const f of a.fx) {
        if (f.kind === 'sweat' && shown && !fxSeen.has(f.n)) {
          fxSeen.add(f.n);
          e.fx('mark', x + 7, z, VILLAGER.h * 0.85, { v: 'sweat', ms: FX_MS.sweat, size: 0.7 });
          continue;
        }
        const k = FX3[f.kind];
        if (!k) continue;
        if (!shown) {
          if (f.kind !== 'zzz') fxSeen.add(f.n);
          continue;
        }
        if (f.kind === 'zzz') {
          // a sleeper's zzz: one every couple of seconds while it sleeps
          if (t - (zzzAt[id] ?? -Infinity) < 1900) continue;
          zzzAt[id] = t;
          e.fx('zzz', x + 8, z, VILLAGER.h * 0.75, { tag: 'zzz' });
          continue;
        }
        if (fxSeen.has(f.n)) continue;
        fxSeen.add(f.n);
        const lift = VILLAGER.h * (f.kind === 'confetti' ? 0.6 : f.kind === 'puff' ? 0 : 0.7);
        if (k === 'sparkle') {
          // round the top of the head (as its marks: marks3), a step toward the camera, a little bigger: from the
          // head's middle the 3D head hid them (depth tested), but for one now and then
          const hb = vil3?.head(id), feet = feetOf(x, z), top = hb ? (hb.getWorldPosition(headV).y - feet) * 2 - 6 : lift;
          const near = e.at(x, z - 1, top).depth < e.at(x, z + 1, top).depth ? -1 : 1;
          e.fx(k, x, z + near * SPARKLE_NEAR, Math.max(lift, top), { size: 1.25, calm: true });
        } else e.fx(k, x, z, lift, { calm: CALM_FX[k] });
      }
    }
    if (fxSeen.size > 40) {
      const now = new Set(FX_ACTORS.flatMap((id) => actors[id].fx.map((f) => f.n)));
      for (const n of fxSeen) if (!now.has(n)) fxSeen.delete(n);
    }
  }

  // ---- what comes and goes (a find, a weed, a decoration, a fallen fruit): the DOM nodes with an `m3` key ----
  interface Live3 {
    m: string;
    on: boolean;
    /** Where it's drawn now, and its move (from, to, start, length). */
    x: number;
    z: number;
    lift: number;
    to: [number, number, number];
    from: [number, number, number];
    t0: number;
    ms: number;
    yaw: number;
    pitch?: number;
    size?: number;
    grey: number;
    /** Its wings' angle as last written (a flier's: things.ts flap). */
    flap?: number;
    /** Its opacity, when it washes in (Over `fade`). */
    fade?: number;
  }
  const live3 = new Map<string, Live3>(), seen3 = new Set<string>();
  /** The emitters' last flourish, the lines drawn (by node). */
  const emitted = new Map<string, number>(), seenEmit = new Set<string>();
  /** The held emitters' spots this frame (world x, z, lift: their flourish follows), by node. */
  const held = new Map<string, readonly [number, number, number]>();
  /** The lines drawn (by node): a fishing line's arc kept for its ends (fishLine.ts liftOf: looked at once they move). */
  const lines = new Map<string, { obj: Line; off: () => void; key?: string; lift?: number }>(), seenLine = new Set<string>();
  const LINE_N = 12;
  /** What stands in a long line's way on each layout (fishLine.ts), made the first time a line asks. */
  const blocksOn = new WeakMap<Layout, Block[]>();
  const blocksNow = () => {
    const l = sceneLayout();
    let b = blocksOn.get(l);
    if (!b && lground) blocksOn.set(l, (b = blocksOf(l, heightOf)));
    return b ?? [];
  };
  const lineAB: [[number, number, number], [number, number, number]] = [[0, 0, 0], [0, 0, 0]];
  /** What a line passes over at (x, z): the ground, or the water's surface over it (a sag never dips into the sea). */
  const overOf = (x: number, z: number) => Math.max(heightOf(x, z), waterY(x, z));
  /** The water's surface at (x, z): the sea's level, or a stream's or a pond's (its banks less the drop). */
  const waterY = (x: number, z: number) => {
    const l = sceneLayout();
    // a pond put down (pond.ts): its water POND_Y over the grass it stands on
    const pd = pondIn(l, x, z);
    if (pd) return heightOf(pd.x, pd.z) + POND_Y + 0.2;
    // the layout's: the sea's level, or a fresh water's (its tier's banks less the drop: layout/mesh.ts)
    const f = fieldOf(l);
    return f.surfaceAt(x, z) === 'sea' ? LAYOUT_SEA_Y + 0.2 : f.tierAt(x, z) * TIER_H + GRASS_Y - LAYOUT_DROP + 0.2;
  };
  /** Water at (x, z) (the engine draws its ambience only while some is in view): the sea's, a river's or a pond's
   *  surface over the ground there. */
  const isWater = (x: number, z: number) => waterY(x, z) > heightOf(x, z) + 0.1;
  /** The ponds put down on a layout (their water's ovals), once a layout; a pond's own a little past its rim (a
   *  shadow's model is placed by its head, which noses up to the stones). */
  const pondsOf = new WeakMap<Layout, ReturnType<typeof pondOval>[]>();
  const pondIn = (l: Layout, x: number, z: number) => {
    let ps = pondsOf.get(l);
    if (!ps) pondsOf.set(l, (ps = pondPlaces(l).map(pondOval)));
    return ps.find((o) => inOval(o, x, z, 6)) ?? null;
  };
  /** What's under the water at (x, z): a put-down pond's bed (pond.ts: 0.4 under its water, over the grass), else the
   *  ground (a river's or a pond's bed, the seabed). A fish's shadow keeps above it: under a pond put down, the shadow's
   *  2.5 under the water was under the grass, hidden. */
  const bedY = (x: number, z: number) => {
    const pd = pondIn(sceneLayout(), x, z);
    return pd ? heightOf(pd.x, pd.z) + POND_Y - 0.4 : heightOf(x, z);
  };
  let lamps3: LampSpot[] = [];
  // (the ground is built as the engine starts: 0 before it, should anything ask)
  const heightOf = (x: number, z: number) => lground?.heightAt(x, z) ?? 0;
  /** The water's height for a swimmer (swim.ts wetLift): a fish's read at its middle (m3 `wet`), not its nose. */
  const waters = { waterY, bedY, heightOf };
  const feetOf = (x: number, z: number) => lground?.feet(x, z) ?? 0;
  /** The self-light of the island's models at each time of day (look.ts TOD lift): the 3D villagers' too. */
  const LIFT = { day: NH_LIFT, dusk: 0.22, night: 0.08 } as const;
  const todNow = () => (tod === 'night' ? 'night' : tod === 'dusk' || tod === 'dawn' ? 'dusk' : 'day');
  /** My cast is out (the bobber's node): my 3D villager holds NH's rod, its line from the rod's tip. */
  let fishing = false;
  /** An emitter on the island now (bubbles, a firefly, flames): ambience. */
  let emitting = false;
  /** A model's move slower on screen than SLOW_PX (pace.ts) or off it is ambience (the ambient rate: a fish's shadow
   *  drifting); the canvas's size from the ResizeObserver (a read in the frame forced a layout each frame). */
  let cw = 0, ch = 0, slowAmbient = true;
  /** The last pixel-ratio swaps (on, the set's ms, its first frame's ms): the e2e's. */
  const swaps: [boolean, number, number][] = [];
  /** The models the things draw now (their `m3` keys') and the day's finds and weeds will (dayModels.ts: their
   *  things come later). */
  function nodeModels(): Set<string> {
    const winter = season === 'winter', out = new Set<string>(), { hour, minute } = jst(minuteNow());
    const keys = date ? dayFindKeys(date, (hour * 60 + minute) * 60_000, season, islandSeed()) : new Set<string>();
    for (const node of models3(world)) if (node.m3?.key) keys.add(node.m3.key);
    for (const k of keys) {
      const a = keyModel(k, winter);
      if (a) out.add(a.m);
    }
    return out;
  }
  function mirror(e: Island3, t: number): boolean | 'ambient' {
    // (per frame for every model: nothing new made where nothing changed, its sets kept from frame to frame)
    const winter = season === 'winter', seen = seen3, add: Inst[] = [];
    seen.clear();
    let moving: boolean | 'ambient' = false;
    fishing = false;
    emitting = false;
    for (const node of models3(world)) {
      const n = model3(world, node);
      const a = n.m3.key ? keyModel(n.m3.key, winter) : null;
      // a flourish it gives off (bubbles, a firefly, flames), where it is
      if (n.m3.emit && n.shown && !n.m3.off) {
        const em = n.m3.emit, last = emitted.get(n.id) ?? -Infinity;
        if (em.hold) {
          // (one flourish while it's shown, following it: its last spot this frame; let go once it's gone or hidden)
          const id = n.id, y0 = n.lift + (em.lift ?? 0);
          held.set(id, [n.x, n.z, y0]);
          if (!emitted.has(id)) {
            emitted.set(id, t);
            e.fx(em.kind as FxKind, n.x, n.z, y0, withImg({ v: em.v, art: em.art, size: em.size, tag: 'emit', held: () => held.has(id), follow: () => held.get(id) ?? [n.x, n.z, y0] }));
            fxFired?.add(em.kind, n.x, n.z, em.art ?? em.v, performance.now());
          }
        } else if (t - last >= em.every) {
          emitted.set(n.id, t);
          const y0 = n.m3.water ? waterY(n.x, n.z) - heightOf(n.x, n.z) : n.lift;
          // (an emitter's flourishes are ambience: the ambient rate)
          e.fx(em.kind as FxKind, n.x, n.z, y0 + (em.lift ?? 0), { v: em.v, size: em.size, ms: em.every * 1.5, tag: 'emit' });
        }
        seenEmit.add(n.id);
        emitting = true;
      }
      if (!a) continue;
      seen.add(n.id);
      const b = modelBounds(a.m);
      // a flier's model hangs by its middle at the node's height; the rest stand on their feet
      const base = n.m3.y !== undefined ? n.m3.y - heightOf(n.x, n.z) : n.m3.water ? wetLift(waters, n.x, n.z, n.lift, n.m3.wet?.()) : n.lift;
      const lift = base - (a.anchor === 'centre' && b ? ((b.min[1] + b.max[1]) / 2) * a.s : 0);
      let L = live3.get(n.id);
      const fresh = !L || L.m !== a.m;
      if (!L || fresh) {
        const drop = n.m3.drop ?? 0;
        L = { m: a.m, on: false, x: n.x, z: n.z, lift: lift + drop, to: [n.x, n.z, lift], from: [n.x, n.z, lift + drop], t0: t, ms: drop ? (n.m3.ms ?? 500) : 0, yaw: 0, grey: -1 };
        // (one the layout's objects already draw, its id theirs: the rock, the tape deck, the board: not twice)
        if (!placedIds.has(n.id)) add.push({ id: n.id, model: a.m, x: n.x, z: n.z, lift, scale: a.s });
        live3.set(n.id, L);
      } else if (n.x !== L.to[0] || n.z !== L.to[1] || lift !== L.to[2]) {
        // (in place: a moving one's every frame)
        (L.from[0] = L.x), (L.from[1] = L.z), (L.from[2] = L.lift);
        (L.to[0] = n.x), (L.to[1] = n.z), (L.to[2] = lift);
        L.t0 = t;
        L.ms = n.m3.ms ?? 0;
      }
      const k = L.ms > 0 ? Math.min(1, (t - L.t0) / L.ms) : 1, q = hermite(k);
      const x = L.from[0] + (L.to[0] - L.from[0]) * q, z = L.from[1] + (L.to[1] - L.from[1]) * q, lf = L.from[2] + (L.to[2] - L.from[2]) * q;
      if (k < 1 && moving !== true) {
        const p = e.at(x, z, lf, AT), on = p.visible && p.sx > -80 && p.sx < cw + 80 && p.sy > -80 && p.sy < ch + 80;
        const px = (Math.hypot(L.to[0] - L.from[0], L.to[1] - L.from[1], L.to[2] - L.from[2]) / L.ms) * 1000 * p.k;
        moving = (on && px >= SLOW_PX) || !slowAmbient ? true : 'ambient';
      }
      let yaw = (n.m3.yaw ?? 0) + ((a.yaw ?? 0) * Math.PI) / 180;
      if (n.m3.face === 'move') {
        const dx = L.to[0] - L.from[0], dz = L.to[1] - L.from[1];
        yaw += Math.hypot(dx, dz) > 0.5 ? Math.atan2(dx, -dz) : L.yaw - (n.m3.yaw ?? 0);
      }
      const on = n.shown && !n.m3.off, grey = n.m3.grey ?? 0, pitch = n.m3.pitch ?? 0, size = n.m3.size ?? 1;
      // a find washing in from the sea (finds.svelte.ts: its thing's live spot slides it up the beach): it fades in as it comes
      let fade = L.fade;
      if (n.m3.wash) {
        const t = performance.now(), w = washAt(n.m3.wash, t);
        fade = w.a;
        // (waiting for its wave: the ambient rate; sliding in: the full)
        if (!w.done) moving = t >= n.m3.wash.t0 ? true : moving || 'ambient';
      }
      if (fresh || on !== L.on || x !== L.x || z !== L.z || lf !== L.lift || yaw !== L.yaw || grey !== L.grey || pitch !== (L.pitch ?? 0) || fade !== L.fade || size !== (L.size ?? 1))
        e.things.over(n.id, { hidden: !on, x, z, lift: lf, yaw, pitch, grey, size, face: n.m3.face === 'camera', ...(fade !== undefined && { fade }) });
      L.on = on, L.x = x, L.z = z, L.lift = lf, L.yaw = yaw, L.pitch = pitch, L.grey = grey, L.size = size, L.fade = fade;
      // a flier's wings (things.ts flap), written only while it's drawn
      const flap = n.m3.flap;
      if (on && flap !== undefined && (fresh || flap !== L.flap)) e.things.flap(n.id, (L.flap = flap));
      // its line (a fishing line, a thread): from where it starts to it, sagging a little
      if (n.m3.line) {
        let ln = lines.get(n.id);
        if (!ln) {
          const geo = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(LINE_MAX * 3), 3));
          const obj = new Line(geo, new LineBasicMaterial({ color: 0xf6f1e4, transparent: true, opacity: 0.85 }));
          ln = { obj, off: e.add(obj) };
          lines.set(n.id, ln);
        }
        // (the line and the rod by the cast, not by the float's node on screen: a pinch or a scroll that took the float
        // off the screen's edge hid the whole line, the rod's tip and the rest of it still in view)
        if (n.id === 'bobber') fishing = true;
        // (a bobber's: from its 3D villager's rod's tip, where it holds one: mine `bobber`, another's `bobber-<slot>`)
        const tip = n.id === 'bobber' ? vil3?.tip('mine') : n.id.startsWith('bobber-') ? vil3?.tip(n.id.slice(7)) : null;
        let [sx, sz, sl] = n.m3.line(), y0 = heightOf(sx, sz) + sl;
        if (tip) [sx, sz, y0] = [tip.x, -tip.z, tip.y];
        const pos = ln.obj.geometry.getAttribute('position') as Float32BufferAttribute, y1 = heightOf(x, z) + lf;
        if (n.id.startsWith('bobber')) {
          // a fishing line, any length (fishLine.ts): its sag by its length, clear of what's under it, a point every 16u
          const [a, b] = lineAB;
          a[0] = sx, a[1] = y0, a[2] = sz, b[0] = x, b[1] = y1, b[2] = z;
          const len = Math.hypot(x - sx, y1 - y0, z - sz), np = pointsFor(len);
          const key = `${Math.round(sx / 4)},${Math.round(y0 / 4)},${Math.round(sz / 4)},${Math.round(x)},${Math.round(z)}`;
          if (ln.key !== key) [ln.key, ln.lift] = [key, liftOf(a, b, overOf, blocksNow())];
          linePoints(pos.array as Float32Array, np, a, b, ln.lift!);
          // (three's z is the world's −z)
          for (let i = 0; i < np; i++) pos.array[i * 3 + 2] = -pos.array[i * 3 + 2];
          ln.obj.geometry.setDrawRange(0, np);
        } else {
          for (let i = 0; i < LINE_N; i++) {
            const k = i / (LINE_N - 1), sag = Math.sin(k * Math.PI) * 6;
            pos.setXYZ(i, sx + (x - sx) * k, y0 + (y1 - y0) * k - sag, -(sz + (z - sz) * k));
          }
          ln.obj.geometry.setDrawRange(0, LINE_N);
        }
        pos.needsUpdate = true;
        ln.obj.visible = !n.m3.off;
        seenLine.add(n.id);
      }
    }
    for (const [id, ln] of lines) if (!seenLine.has(id)) {
      ln.off();
      ln.obj.geometry.dispose();
      (ln.obj.material as LineBasicMaterial).dispose();
      lines.delete(id);
    }
    seenLine.clear();
    for (const id of emitted.keys()) if (!seenEmit.has(id)) (emitted.delete(id), held.delete(id));
    seenEmit.clear();
    let gone: string[] | null = null;
    if (live3.size > seen.size) for (const id of live3.keys()) if (!seen.has(id) && !placedIds.has(id)) (gone ??= []).push(id);
    for (const id of gone ?? []) live3.delete(id);
    if (gone) void e.things.remove(gone).then(() => e.glows(lamps3));
    if (add.length) void e.things.set(add).then(() => e.glows(lamps3));
    return moving;
  }

  // ---- the season's fall (Particles' rules: ambient3d.svelte.ts): that many falling round the camera ----
  let fallNext = 0;
  function fall(e: Island3, t: number) {
    const { kind, count } = ambient3;
    if (!kind || t < fallNext || e.fxCount('fall') >= count) return;
    fallNext = t + 900;
    const z = e.view().camZ + rnd(40, 420), drop = rnd(90, 140);
    e.fx('fall', site.midX + rnd(-190, 190), z, drop, { v: kind, tag: 'fall', ms: (drop / 18) * 1000, size: kind === 'snowflake' ? 1.1 : 1.3 });
  }
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  // ---- petals or maple leaves on the stream in their weeks (floats3d.ts) ----
  let floatsOn: string | null = null, floatList: readonly Float[] = [];
  function floats(e: Island3, t: number) {
    const key = floating ? `season/${floating === 'petal' ? 'petal' : 'maple-leaf'}` : null;
    const a = key ? assetFor(key) : null;
    // (on the layout its river and pond: a new list when the layout changes)
    const list = key ? floatsNow() : floatList;
    if (key !== floatsOn || list !== floatList) {
      void e.things.remove(floatList.map((f) => f.id));
      floatsOn = key;
      floatList = list;
      if (a) void e.things.set(list.map((f) => ({ id: f.id, model: a.m, x: f.x, z: f.z, scale: a.s * 1.4, pitch: -Math.PI / 2 })));
    }
    if (!a) return;
    for (const f of floatList) {
      const p = floatAt(f, t);
      // (the water's surface there: the layout's levels on the layout)
      const y = waterY(p.x, p.z) + 0.2;
      e.things.over(f.id, { x: p.x, z: p.z, yaw: p.yaw, lift: y - heightOf(p.x, p.z), size: Math.max(0.01, p.show) }, false);
    }
  }

  // ---- the balloon present flying over the island (balloon3d.ts: its flight is world/balloonFlight.ts') ----
  let b3: Balloon3 | null = null;

  // ---- the island's day: its models and stand-ins ----
  /** (cleared as the island goes: a pending one held its engine, context and canvas while in a room) */
  const pending = timers();
  let placed = '';
  /** The ids the layout's objects draw (placeObjects'): a DOM node's model of the same id isn't added again. */
  let placedIds = new Set<string>();
  const layoutN = new WeakMap<Layout, number>();
  let layouts = 0;
  /** The layout whose ends the camera was last fitted to by the placing below (layoutN's number). */
  let fittedLayout = -1;
  /** The garden's models known (world3d/garden.ts: fetched only once the island has a fence, a crop… or lit cedars). */
  let gardenIn = $state(gardenReady());
  /** The garden's manifest asked for when the layout (or the day: a cedar's lights) has some of it: as the island is
   *  made, so its crops and fences join the first placing and its models the first wave (asked only once the engine
   *  was up, the phones' launches drew the island whole 27-30 garden models after `loaded`, perf.boot late; a failed fetch: asked again at the next layout or mount). */
  const askGarden = (lay: Layout) => void (!gardenIn && wantsGarden(lay, date) && loadGarden().then(() => (gardenIn = true), () => {}));
  askGarden(layoutNow());
  /** The fields now (island/farm.ts): each plot's plant and wet soil; while I hold starts, the empty plots' faint ＋.
   *  Placed again at the next stage change (`next`): one timer, never a poll (`farmTick`). */
  let farmTick = $state(0);
  const farmNow = $derived.by(() => {
    void farmTick;
    const m = week.model, lay = sceneLayout();
    if (!m || !date) return null;
    const { farm, now, wet } = farmAt(m.state);
    return { ...farmScene(lay, farm, now, wet, !!plantHint(m.state, m.me)), now };
  });
  $effect(() => {
    const f = farmNow;
    if (f?.next == null) return;
    const id = setTimeout(() => farmTick++, Math.max(0, f.next - f.now) + 50);
    return () => clearTimeout(id);
  });
  /** (a string: the placement below reruns only when the fields' look changed, not on each fold's new farmNow) */
  const farmSig = $derived(farmNow?.sig ?? '');
  let firstPlace: Pick<BootReport, 'garden' | 'farm'> | null = null;
  $effect(() => {
    const e = eng;
    if (!e) return;
    const lay = sceneLayout();
    if (!layoutN.has(lay)) layoutN.set(lay, ++layouts);
    askGarden(lay);
    const fsig = farmSig;
    const sig = `${season}|${foliage}|${month}|${date}|${gardenIn}|${hybrid?.id}:${hybrid?.flower}|${scenery.map((s) => s.id + s.key).join()}|${pieces.map((p) => p.id + p.key).join()}|${layoutN.get(lay)}|${fsig}`;
    if (sig === placed) return;
    placed = sig;
    untrack(() => {
      const farm = farmNow;
      // (what the launch's first placing had, perf.boot: the garden's models known, the record's fields)
      if (!loaded) firstPlace ??= { garden: gardenIn ? 'first' : wantsGarden(lay, date) ? 'late' : 'none', farm: farm ? 'first' : 'late' };
      const { insts, standins: st } = placeObjects(lay, { season, foliage, month, date, pieces, hybrid, swaps: Object.fromEntries(scenery.map((s) => [s.id, { key: s.key, h: s.h }])), fruit: false, structures: true, ...(farm ? { farm: farm.plots } : {}) });
      placedIds = new Set(insts.map((i) => i.id));
      void e.place(insts).then(() => {
        if (!loaded) {
          timed?.loaded(performance.now());
          queueMicrotask(onready);
          // the flourishes' models on the GPU ahead of their first use (a high five's sparkles whole at once)
          pending.later(() => void e.warmFx().catch(() => {}), 400);
          // the service worker registered once every model is in (loaded()), not competing with them (ui-state/swLate.ts;
          // the island gone first, at once)
          const settled = () => void (eng !== e || !e.stats().loading ? releaseWorker() : pending.later(settled, 250));
          settled();
        }
        loaded = true;
      });
      // the launch: the DOM's node models (the day's finds and weeds, the board: mirror() asks for them only from the
      // first frame, and the finds' nodes come later still) asked for with this first wave (things.ts prefetch)
      if (!loaded) e.things.prefetch(nodeModels());
      standins(st);
      e.glows((lamps3 = standinLamps(st)));
      lground?.look(lookNow());
      built.sync(lay, heightOf, roomOf);
      e.water(isWater);
      // (the ends are the layout's: fitted again only for a new one, not for a farm tap's or a day's placing; their
      // measures of the HUD and the canvas forced a layout, 23 ms of a farm tap's 30 at 4x CPU)
      if (layoutN.get(lay) !== fittedLayout) (fittedLayout = layoutN.get(lay)!), fitEnds(e);
    });
  });

  // ---- the layout's homes (NH's parts: home.ts), its bridges and stairs (NH's models: structure.ts) and its ponds
  // (pond.ts), built and stood on the ground; again when one's look or spot changes (built.ts: the editor's preview
  // keeps its own the same way) ----
  const TOD_LAMPS = { day: 0, dusk: 0.7, night: 1 } as const;
  const built = createBuilt((id, g, at) => eng?.placeGroup(id, g, at), (id, g) => {
    if (id.startsWith('home:')) homeTod(g, TOD_LAMPS[todNow()], LIFT[todNow()]);
  });
  // each home's outside as its room's size has it (homes.ts exteriorOf: NH's first house for a smaller room), again as
  // a room's size changes
  const roomOf = (who: Who) => rooms[who].size;
  $effect(() => {
    void [rooms.A.size, rooms.B.size, rooms.G.size];
    if (!eng) return;
    untrack(() => built.sync(sceneLayout(), heightOf, roomOf));
  });
  // the homes' lamps and self-light with the time of day
  $effect(() => {
    const t3 = todNow();
    if (!eng) return;
    untrack(() => {
      built.each((id, g) => id.startsWith('home:') && homeTod(g as Parameters<typeof homeTod>[0], TOD_LAMPS[t3], LIFT[t3]));
      eng?.kick();
    });
  });
  $effect(() => {
    const e = eng, t3 = tod === 'night' ? 'night' : tod === 'dusk' || tod === 'dawn' ? 'dusk' : 'day';
    const w = wet, sp = spooky;
    if (!e) return;
    untrack(() => {
      const hz = getComputedStyle(scene).getPropertyValue('--sky-hz').trim();
      e.tod(t3, w, hz, sp);
      p3?.tod(t3);
      vil3?.lift(LIFT[t3] * (1 - 0.35 * w));
      b3?.lift(LIFT[t3] * (1 - 0.35 * w));
    });
  });

  // (a sheet over the island: no frames)
  $effect(() => {
    const e = eng, on = !enabled();
    if (e) untrack(() => e.pause(on));
  });

  /** Put the camera at a world z at once (the e2e, IslandScene's goTo). */
  export function go(z: number, k?: number) {
    eng?.go(z, k, true);
  }
  /** The camera's two ends (まえ, おく). */
  export function limits(): { min: number; max: number } {
    return eng?.limits() ?? { min: 30, max: 1000 };
  }

  /** The layout ground's bake (px a unit): nothing drawn (the e2e's logic mode), a token one; a software renderer
   *  half the phone's (its bake held every tab of CI's browser up for seconds). */
  const groundPx = (soft: boolean) => (drawOff() ? 0.05 : soft ? 0.8 : undefined);
  /** The camera's ends for this screen, at each of a few zooms (islandCam.ts fitZoomEnds): まえ the shore, おく the
   *  land's last row on its highest ground with its trees' tops (the user, 2026-11-25: "scroll further back, to see the
   *  back of the island too"; zoomed in, "I can't scroll to the very back to see the trees"), at the default and wider
   *  also the goal tree's canopy clear of the HUD and ウェイ's home's door half way down. */
  function fitEnds(e: Island3) {
    const v = e.view(), H = canvas?.clientHeight ?? 0;
    if (!H) return;
    const hud = Math.max(0, (document.querySelector('.ribbon-wrap')?.getBoundingClientRect().bottom ?? 0) - scene.getBoundingClientRect().top);
    const x = extentOf(sceneLayout()), midX = midXOf(x.land), lo = x.shore - 400, hi = Math.max(x.land.z1, x.home[1]) + 700;
    // (the last row's highest ground across: a cliff top, not the sea at its foot)
    const ez = x.land.z1 - TILE / 2;
    let ex = midX;
    for (let cx = x.land.x0 + TILE / 2; cx < x.land.x1; cx += TILE) if (heightOf(cx, ez) > heightOf(ex, ez)) ex = cx;
    e.setLimits([{ k: 1, min: lo, max: hi }]);
    const marks = { midX, shore: x.shore, canopy: [GOAL_TREES.A[0], GOAL_TREES.A[1], TREE_H], home: [x.home[0], x.home[1], CAMPSITE.h], edge: [ex, ez, TREE_H], hud, H } as const;
    const sy = (cz: number, k: number, px: number, pz: number, lift: number) => (e.go(cz, k), e.at(px, pz, lift).sy);
    e.setLimits(fitZoomEnds(sy, marks, endZooms(e.zoomRange().min), lo, hi));
    e.go(v.camZ, v.zoom);
  }

  /** A software renderer (no GPU: headless CI's SwiftShader, llvmpipe), asked of a throwaway context before the
   *  island's own is made (its antialiasing is fixed at its making). */
  function softwareGL(): boolean {
    // (asked once a device: a throwaway context costs seconds under SwiftShader; the e2e's logic mode draws nothing)
    if (drawOff()) return true;
    try {
      const was = localKV()?.getItem(DEVICE.softGL);
      if (was === '1' || was === '0') return was === '1';
    } catch {
      // (private mode: asked each time)
    }
    const soft = askGL();
    try {
      localKV()?.setItem(DEVICE.softGL, soft ? '1' : '0');
    } catch {
      // (as above)
    }
    return soft;
  }
  function askGL(): boolean {
    try {
      const c = document.createElement('canvas'), gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
      if (!gl) return false;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /swiftshader|llvmpipe|software/i.test(name);
    } catch {
      return false;
    }
  }

  /** The launch's clock (boot.ts: the page's first mount only), the mount's timed (that, or the first return's), and
   *  how long the mount waited for the fields. */
  let boot: BootClock | null = null, timed: BootClock | null = null, fieldsMs = 0;
  /** The ground's rebuilds after layout changes (the e2e's: __world3d.groundRev). */
  let groundRev = 0;
  /** The layout the drawn ground was last built from (its mount's, its last rebuild's). */
  let groundLayout: Layout | null = null;
  onMount(() => {
    let stop: (() => void) | undefined, gone = false, again = 0;
    const t0 = performance.now();
    prefetchArt(cardArts());
    // (a context refused: once more a second later, mount's catch)
    const go = (first: boolean) => {
      if (!gone) stop = mount(first ? () => (again = window.setTimeout(() => go(false), 1000)) : undefined);
    };
    // the ground's fields first (layout/fieldsPrime.ts: the cache's, or the worker's; the launch's prime if it has
    // started, else this one starts it), and the e2e's logic mode alike; built (a mount after the first, back from a
    // room): the next display frame's, not in the page's own mount (WebKit: its ~55 ms and this ~35 ms were one frame)
    const l = layoutNow();
    const fieldsIn = hasFields(l) ? new Promise<void>((ok) => requestAnimationFrame(() => ok())) : primeFields(l);
    // and the garden's manifest, when the island has some of it (asked for above, as the island was made): its chunk is
    // in early, but its import resolves in a task of its own, after the mount's long one, so the first placing went
    // without it and its 13-37 models came after `loaded` (the phones' perf.boot: `shown` ~0.8 s past it, the last a crop)
    const gardenIn0 = gardenIn || !wantsGarden(l, date) ? null : loadGarden().catch(() => {});
    void Promise.all([fieldsIn.then(() => (fieldsMs = performance.now() - t0)), gardenIn0]).then(() => prepare(() => gone)).then(() => go(true));
    return () => {
      gone = true;
      clearTimeout(again);
      stop?.();
    };
  });
  // a software renderer draws a frame in a fraction of a second only at its lightest: half the pixels, no
  // antialiasing, no shadow map (?dpr= ?aa= ?shadows=1 keep theirs), the ambience a couple of frames a second (CI's
  // tabs share their runner's cores: at the phone's pixel ratio a frame took ~0.5 s)
  function mountOpts() {
    const soft = softwareGL();
    return {
      soft,
      dpr: num('dpr') ?? (soft ? 0.5 : Math.min(2, window.devicePixelRatio || 1)),
      shadows: soft ? q.get('shadows') === '1' : q.get('shadows') !== '0',
      aa: q.get('aa') !== null ? q.get('aa') !== '0' : !soft,
      ktx2: q.get('ktx2') !== '0'
    };
  }
  /** The renderer and the ground made ahead of the mount, a task a step (the context; the ground's fields, its bands
   *  two at a time, its bake: terrain.ts groundSteps): the mount was one long task (~37 ms desktop WebKit, ~150 on a
   *  phone, L2's trace 130-210 at 4x CPU) and a tap on the HUD just shown waited for it; now each piece ~3-10 ms
   *  (desktop), the taps answered between. Nothing is drawn before the mount, so the island still appears whole. A
   *  context refused here: the mount asks again (its retry). `layout`: the one the ground was made for (a change landing
   *  meanwhile is caught up once the mount listens: its ground was the old river, editor-river:141's red). */
  let ahead: { renderer: WebGLRenderer; ground: LayoutGround; layout: Layout; at: number } | null = null;
  const nextTask = () => new Promise<void>((ok) => setTimeout(ok, 0));
  async function prepare(gone: () => boolean): Promise<void> {
    if (!canvas || gone()) return;
    const o = mountOpts(), at = performance.now();
    let renderer: WebGLRenderer;
    try {
      renderer = islandRenderer(canvas, o.aa, o.dpr);
    } catch {
      return;
    }
    const layout = layoutNow();
    const steps = groundSteps(layout, { renderer, look: lookNow(), stairs: false, px: groundPx(o.soft) });
    for (;;) {
      await nextTask();
      if (gone()) return void endRenderer(renderer);
      const r = steps.next();
      if (r.done) return void (ahead = { renderer, ground: r.value, layout, at });
    }
  }
  function mount(retry?: () => void): (() => void) | undefined {
    if (!canvas) return;
    // (perf.boot `mount`: the mount's start, its renderer's and ground's steps ahead of it included)
    const made = ahead, mountAt = made?.at ?? performance.now(), fields = fieldsFrom(layoutNow());
    let e: Island3;
    const o = mountOpts();
    ahead = null;
    try {
      groundWait = null;
      e = createIsland(canvas, (renderer) => {
        const kept = made?.renderer === renderer ? made : null;
        groundLayout = kept?.layout ?? layoutNow();
        return (lground = kept?.ground ?? buildGround(groundLayout, { renderer, look: lookNow(), stairs: false, px: groundPx(o.soft) }));
      }, { ...o, renderer: made?.renderer });
    } catch (err) {
      // (in IslandLog either way: a context refused, NoWebGL, is tried again once, as WebKit under load gives one back
      // a moment later; anything else, a bug in what's built on it, isn't)
      logError('error', err);
      if (err instanceof NoWebGL && retry) return void retry();
      onfail();
      return;
    }
    eng = e;
    fittedLayout = -1;
    // (the launch timed: the page's first mount; the first return to it, perf.back)
    const watch = watchBoot((m) => ({ progs: e.stats().programs, ...progsOf(e.progStats(), m.loaded), fieldsMs: Math.round(fieldsMs), fields, ...lateModels(e.things.arrivals(), m.loaded, m.shown), ...lateCards(e.cards.arrivals(), m.loaded, m.shown), tx: ktx2Stats.made, txFail: ktx2Stats.fail, txWebp: ktx2Stats.webp, txOff: ktx2Stats.off, data: week.dataAt, ...firstPlace }), () => e.isPaused());
    timed = watch?.clock ?? null;
    boot = watch && !watch.back ? watch.clock : null;
    timed?.mount(mountAt);
    lateFrom = performance.now();
    let restFrame: (() => void) | null = null;
    e.onDrawn((t0, t1, wait) => (timed?.frame(t0, t1, wait), restFrame?.()));
    // (the island at rest, counted all the time and logged at each hide: perf.rest; sampled in its frames)
    const offRest = watchRest({ stats: () => e.stats(), ok: () => loaded && !document.hidden && !e.isPaused(), onFrame: (fn) => ((restFrame = fn), () => void (restFrame = null)) });
    // (the canvas router taps by the 3D pick, SceneTaps; the tree popup's touch-down asks it too)
    const reg3 = things3(world), route = (x: number, y: number) => route3d(world, document, x, y);
    reg3.route = route;
    // (a building's box: its body's tap area, the iris's door; the controls with no button kept clear of: placement.ts)
    const buildingBox = (id: string) => boxTaps(world, tapsNow(world), 'building', id);
    reg3.boxes.set('building', buildingBox);
    // (a villager's box: its tap area, the balloons' speaker (IslandScene's Says), what a bug's flower keeps away from)
    const vilBox = (id: string) => boxTaps(world, tapsNow(world), 'villager', id);
    reg3.boxes.set('villager', vilBox);
    /** A spot's box on screen (client px): `h` u tall standing on it, as wide (a prop the size of its art). */
    const spotBox = (x: number, z: number, h: number) => {
      const [cx, cy] = world.clientAt(x, z), s = h * world.scaleAt(x, z) * world.view.s;
      return { left: cx - s / 2, top: cy - s, width: s, height: s };
    };
    // (the wedding arch's box: its model's silhouette, till built its height at its spot; its foot the spot's)
    const archBox = () => {
      const a = reg3.probes.get('arch')?.() as { x: number; z: number; h: number; id3: string } | undefined;
      if (!a) return null;
      const d = drawn3(world, a.id3), r = d?.width && d.height ? { left: d.left, top: d.top, width: d.width, height: d.height } : spotBox(a.x, a.z, a.h);
      return { ...r, foot: world.clientAt(a.x, a.z) as [number, number] };
    };
    reg3.boxes.set('arch', archBox);
    provideAreaGuards((keep) => areaGuards(world, keep));
    e.onSwap((on, set, frame) => void (swaps.push([on, set, frame]) > 20 && swaps.shift()));
    // (?ambient= the frames a second of the ambience, anywhere)
    // (not in the e2e's logic mode: nothing's drawn, a frame costs nothing, and the island's life runs in its frames)
    const amb = num('ambient') ?? (o.soft && !drawOff() ? 2 : null);
    if (amb !== null) e.options({ ambient: Math.max(0, amb) });
    // (a slow move as ambience only where the ambience runs near the full rate: not on a software renderer's 2)
    slowAmbient = pace.slow = (amb ?? 30) >= 24;
    fitEnds(e);
    e.go(start ?? e.limits().min);
    const proj: Proj3 = {
      at: (x, z, lift, out) => e.at(x, z, lift, out), outline: (id) => e.outline(id), ground: (sx, sy) => e.groundAt(sx, sy), feet: (x, z) => feetOf(x, z), horizon: () => e.horizon(),
      rev: () => e.rev(), rushing: () => e.rushing(), kick: () => e.kick(false), idle: () => e.idle(), paused: () => e.isPaused(),
      focus: (f, ms) => ((focusAt = { x: f.x, z: f.z }), e.frame(f, ms)), unfocus: (ms) => ((focusAt = null), e.restore(ms)), attach: (id, obj) => e.things.attach(id, obj as Object3D | null)
    };
    world.useThree(proj);
    let camWas = NaN, horizonWas = NaN, revWas = -1;
    vil3 = createVillagers((o) => e.add(o), dirs.villagers, () => e.kick(), e.things, true, (o) => e.ready(o));
    // the 2D heads' portraits of the players' looks (the partner's, one never opened in すがた here): drawn through this
    // renderer when the island is idle
    painter = createPainter(e.renderer(), dirs.player, () => e.idle() || e.isPaused(), () => e.kick());
    useIdlePainter(painter.paint);
    vil3.lift(LIFT[todNow()]);
    b3 = createBalloon3((o) => e.add(o), heightOf, () => e.kick());
    b3.lift(LIFT[todNow()]);
    p3 = createPrecip((o) => e.add(o), () => e.kick());
    p3.tod(todNow());
    let zoomWas = NaN, xWas = NaN;
    e.onFrame((t) => {
      const cv = e.view(), z = cv.camZ;
      world.view.camZ = z;
      // (the camera moved: a scroll, or a pinch's zoom and its sideways pan, which may leave z where it was)
      if (z !== camWas || cv.zoom !== zoomWas || cv.camX !== xWas) {
        if (!Number.isNaN(camWas)) onscroll();
        camWas = z;
        zoomWas = cv.zoom;
        xWas = cv.camX;
      }
      const hz = e.horizon();
      if (!(Math.abs(hz - horizonWas) <= 0.5)) onhorizon((horizonWas = hz));
      // (the sky's clouds behind the canvas and the island's CSS loops step in its frames: island/clouds.ts)
      stepHeld(t);
      const more = world.step(t);
      const camMoved = e.rev() !== revWas;
      revWas = e.rev();
      const moving = mirror(e, t);
      floats(e, t);
      fall(e, t);
      b3?.frame(performance.now());
      actorFx(e, t);
      const posed = villagerCards(t, camMoved || more === true);
      // (after the villagers are posed: the 「！」 on the head where it's drawn this frame)
      bites(e);
      let falling: 'ambient' | false = false;
      if (p3) {
        precipSurface(p3);
        falling = p3.frame(t, cv.camX, z, cv.zoom, e.at(cv.camX, z, 0, AT).depth, ch);
      }
      // my float: bobbing the ambience's frames, a nibble's dip and the bite the full rate (fishing3d.ts)
      const fl = floatWants(performance.now());
      if (posed || more === true || moving === true || fl === true) {
        // (what of it, for perf.rest)
        if (fl === true) e.tag('nodes:float');
        if (posed) e.tag('vil');
        if (more === true) e.tag(world.going ?? 'world');
        if (moving === true) e.tag('mirror');
        return true;
      }
      // a still villager's next blink: one frame then (not the ambient rate's for as long as it stands still)
      e.wake(vilWake);
      // the ambience (the ambient rate): a slow move, the season's fall, the stream's floats, an emitter, a gym
      // piece's loop or a card's breathing, the balloon drifting over, someone walking off screen
      return more || moving || fl || falling || ambient3.kind || floatsOn || emitting || vilAmbient || b3?.shown() ? 'ambient' : false;
    });
    // the island's reactions (fx3d): the e2e's log of them (__world3d.fxLog)
    fxFired = testHooks() ? fxLog() : null;
    listenFx3((kind, x, z, lift, o) => {
      fxFired?.add(kind, x, z, o.art ?? o.v, performance.now());
      // (under a sheet no frame runs to end a flourish: the glints' timers went on adding parts, thousands in a long
      // sheet, all dropped on the first frame back; a held one follows its source and comes back with it)
      if (e.isPaused() && !o.held) return;
      e.fx(kind, x, z, lift, withImg(o));
    });
    // (an angler's step: a frame at once, the 「！」 popped in with the bite however idle the island was)
    onAngle(() => e.kick());
    listenPose3d((id, key) => e.things.swap(id, key ? (keyModel(key)?.m ?? null) : null));
    // the layout changed (the editor, a phone's もようがえ): the ground's changed chunks rebuilt (site's own listener,
    // first, has re-derived world.ts and bumped site.rev: the objects, the homes and the ends follow in the day's effect)
    // The new ground's fields and bands are made in the fields' worker (fieldsPrime.ts, as at the launch: a whole river's
    // change was one ~550 ms long task here at 4x CPU, its fields ~380 and its bands ~150), the old ground drawn till
    // they're in; then only the changed bands are swapped in. Changes landing meanwhile are gathered: the last layout's
    // answer rebuilds them all (an earlier one, no longer the island's, rebuilds nothing).
    const pendingChunks = new Set<number>();
    const isNow = (l: Layout) => meshKeyOf(layoutNow()) === meshKeyOf(l);
    const rebuild = (chunks: number[]) => {
      if (!lground || !chunks.length) return;
      const l = layoutNow();
      for (const c of chunks) pendingChunks.add(c);
      groundWait ??= groundLayout;
      void primeFields(l, 4000, isNow).then(() => {
        if (!lground || eng !== e || !isNow(l) || !pendingChunks.size) return;
        lground.rebuild((groundLayout = layoutNow()), [...pendingChunks]);
        pendingChunks.clear();
        groundRev++;
        // (the scene onto the new layout: its models placed and its ends fitted on the new ground, the day's effect)
        groundWait = null;
        e.water(isWater);
      });
    };
    const offLayout = layoutStore.on(({ diff }) => rebuild(diff.chunks));
    // (a change that landed while the ground was being made ahead, before this listened: its chunks rebuilt now)
    if (groundLayout && !isNow(groundLayout)) rebuild(diffLayouts(groundLayout, layoutNow()).chunks);
    e.water(isWater);
    listen3d((id, k) => {
      if (e.things.has(id)) e.things.jiggle(id, k);
      else e.cards.jiggle(`s:${id}`, k);
    });
    const off = attachGestures(scene, e, { enabled, top: () => scene.getBoundingClientRect().top, left: () => scene.getBoundingClientRect().left });
    [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
    const ro = new ResizeObserver(() => {
      [cw, ch] = [canvas!.clientWidth, canvas!.clientHeight];
      e.resize();
      fitEnds(e);
      world.invalidate();
    });
    ro.observe(canvas);
    // the e2e's and the console's hooks (testMode.ts testHooks: never on a live phone, a hook holds the engine)
    /** A goal tree's row (FruitTree's probe `goal:<tree>`: its popup open, glints, fruit), or null (no such tree). */
    const goalNow = (tree: string) => (reg3.probes.get(`goal:${tree}`)?.() ?? null) as GoalRow | null;
    /** A goal tree's fruit `tree:f` (`A:apple`): its model's silhouette, till it's built 24 u round its spot (client px). */
    const fruitBox = (id: string) => {
      const [tree, f] = id.split(':'), r = goalNow(tree)?.fruit.find((g) => g.f === f);
      if (!r) return null;
      const d = drawn3(world, r.id3);
      if (d?.width && d.height) return { left: d.left, top: d.top, width: d.right - d.left, height: d.bottom - d.top };
      const [cx, cy] = world.clientAt(r.at[0], r.at[1], r.at[2]), s = 24 * world.scaleAt(r.at[0], r.at[1]) * world.view.s;
      return { left: cx - s / 2, top: cy - s, width: s, height: s };
    };
    /** A figure kind's box from the 3D island (things3 boxes: its model's silhouette or its spot), as probe.ts' Box. */
    const box3 = (kind: string, id = '') => {
      const b = things3(world).boxes, own = b.get(kind === 'visitor' ? 'visitor:visitor' : kind);
      const r = kind === 'fruit' ? fruitBox(id) : kind === 'toy' ? (toysNow().find((t) => !id || t.id3 === id)?.box ?? null) : own?.(id);
      return r ? { left: r.left, top: r.top, width: r.width, height: r.height, foot: ('foot' in r && r.foot) || null } : null;
    };
    /** The scenery's pieces as shown (scenery.svelte.ts: the trees, bushes, props; the fixed decor; the buildings). */
    const sceneryPieces = () => {
      const s = sceneryOf(world), off = { sit: null, fixture: null, tipped: false, lit: false, watered: false };
      if (!s) return [];
      return [
        ...s.scenery.map((x) => ((look) => ({ ...off, id: x.id, kind: x.kind, look, sit: sitLook(look) ? x.id : null, lit: s.lit && !!FIRE_AT[x.key] }))(s.keyOf(x))),
        ...s.fixtures.map((f) => ({ ...off, id: f.id, kind: 'fixture', look: f.key, sit: sitLook(f.key) && f.fixture !== 'shishi' ? f.id : null, fixture: f.fixture, tipped: f.fixture === 'shishi' && s.tipped })),
        ...s.buildings.map((b) => ({ ...off, id: b.id, kind: 'building', look: s.buildingLook(b.key) }))
      ];
    };
    /** The day's finds lying out (finds.svelte.ts: no node), each shown by the anchor rule (mirror3 shown3). */
    const findsNow = () => ((reg3.probes.get('finds')?.() ?? []) as FindRow[]).map(({ id3, ...f }) => ({ ...f, shown: shown3(world, id3) }));
    /** A tree shake's leavings (treeShakes.svelte.ts: no node), each drop's box its tap area's. */
    const shakesNow = () => {
      const s = (reg3.probes.get('shakes')?.() ?? { drops: [], nests: [], swarms: [], dangles: [] }) as ShakesRows, taps = tapsNow(world);
      return { ...s, drops: s.drops.map((d) => ({ ...d, box: ((r) => (r ? { left: r.left, top: r.top, width: r.width, height: r.height } : { left: 0, top: 0, width: 0, height: 0 }))(boxTaps(world, taps, 'drop', d.id)) })) };
    };
    /** The visitors out and K.K. (visitor.svelte.ts, kk.svelte.ts: no node), each shown by the anchor rule. */
    const visitorsNow = () => (['visitor:visitor', 'kk'] as const).flatMap((k) => {
      const r = reg3.probes.get(k)?.() as (VisitorRow | KKRow | null | undefined);
      return r ? [{ ...r, shown: figShown3(world, r.slot ?? 'kk') }] : [];
    });
    /** Toy Day's presents (Particles' probe 'toys'): each's model's silhouette, till it's in its art's size at its spot
     *  (the 2D present's 18 u). */
    const TOY_U = 18;
    const toysNow = () => ((reg3.probes.get('toys')?.() ?? []) as { x: number; z: number; id3: string }[]).map((t) => ({
      id3: t.id3, shown: shown3(world, t.id3),
      box: ((d) => (d?.width && d.height ? { left: d.left, top: d.top, width: d.width, height: d.height } : spotBox(t.x, t.z, TOY_U)))(drawn3(world, t.id3))
    }));
    /** The day's props: the toys, the cake, the tape deck, Halloween's pumpkins, the arch (Particles, cake/deck.svelte.ts,
     *  Halloween.svelte, Wedding.svelte: no node). */
    const propsNow = () => {
      const c = reg3.probes.get('cake')?.() as CakeRow | null | undefined, d = reg3.probes.get('deck')?.() as DeckRow | undefined;
      const hw = reg3.probes.get('halloween')?.() as { when: 'day' | 'night'; pumpkins: { x: number; z: number; id3: string; lit: boolean }[] } | undefined;
      return {
        toys: toysNow().map(({ shown, box }) => ({ shown, box })),
        arch: ((a) => a && { shown: shown3(world, 'arch'), box: { left: a.left, top: a.top, width: a.width, height: a.height } })(reg3.boxes.get('arch')?.('') ?? null),
        halloween: hw?.when ?? null,
        pumpkins: (hw?.pumpkins ?? []).map((p) => ({ lit: p.lit, shown: shown3(world, p.id3), box: spotBox(p.x, p.z, PUMPKIN_U) })),
        cake: c ? { out: c.out, shown: shown3(world, c.id3), box: c.box } : null,
        deck: d ? { state: d.state, hint: d.hint, shown: shown3(world, d.id3), box: d.box } : null
      };
    };
    /** The weeds and the rock (care.svelte.ts: no node), as the finds. */
    const careNow = () => ((reg3.probes.get('care')?.() ?? []) as CareRow[]).map(({ id3, ...c }) => ({ ...c, shown: shown3(world, id3) }));
    if (testHooks()) window.__world3d = {
      stats: () => e.stats(), swaps: () => swaps.slice(), view: () => e.view(), limits: () => e.limits(), loaded: () => loaded && !e.stats().loading,
      go: (z: number, k?: number, x?: number) => e.go(z, k, false, x), pan: (dy: number, dx?: number) => (e.touching(true), e.pan(dy, dx), e.touching(false)), xRoom: (k?: number) => e.xRoom(k), zoomRange: () => e.zoomRange(),
      zoom: (f: number) => e.zoom(f), fling: (vy: number, vx?: number) => e.fling(vy, vx),
      /** A world point on screen (client px), `lift` above the ground. */
      client: (x: number, z: number, lift = 0) => {
        const p = e.at(x, z, lift), r = canvas!.getBoundingClientRect();
        return [r.left + p.sx, r.top + p.sy];
      },
      /** Where model `id` is drawn (client px), `lift` above its base (`where`'s y is world height: the ground's under
       *  it, 43 on the museum's tier, plus its perch); null: not in, or hidden. */
      modelAt: (id: string, lift = 0): [number, number] | null => {
        const p = e.things.where(id);
        if (!p || p.hidden) return null;
        const at = e.at(p.x, -p.z, p.y - feetOf(p.x, -p.z) + lift), r = canvas!.getBoundingClientRect();
        return [r.left + at.sx, r.top + at.sy];
      },
      ground: (cx: number, cy: number) => {
        const r = canvas!.getBoundingClientRect();
        return e.groundAt(cx - r.left, cy - r.top);
      },
      away: (x: number, z: number) => inFocusWay(x, z), camStill: () => e.camStill(), idle: () => e.idle(), fxWarmed: () => e.fxWarmed(), fx: (kind: FxKind, x: number, z: number, lift?: number, o?: Parameters<typeof e.fx>[4]) => e.fx(kind, x, z, lift, o), strays: (reach?: number) => e.strays(reach), alphaBlends: () => e.alphaBlends(),
      things: (id: string) => e.things.has(id), where: (id: string) => e.things.where(id), size: (id: string) => { let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity; if (!e.things.outlineEach(id, (v) => ((y0 = Math.min(y0, v.y)), (y1 = Math.max(y1, v.y)), (x0 = Math.min(x0, v.x)), (x1 = Math.max(x1, v.x))))) return null; return { h: y1 - y0, w: x1 - x0 }; }, part: (id: string, name: string) => e.things.part(id, name), groups: () => e.things.groups(), over: (id: string, o: Parameters<typeof e.things.over>[1]) => e.things.over(id, o), head: (slot: string) => { const h = vil3?.head(slot); if (!h) return null; const p = h.getWorldPosition(new Vector3()); return [p.x, p.y, p.z]; },
      focus: (x: number, z: number, lift?: number) => e.focusOn({ x, z, lift }), restore: () => e.restore(),
      /** The water's surface and what's under it at world (x, z) (a fish's shadow is drawn between them). */
      water: (x: number, z: number) => [waterY(x, z), bedY(x, z)],
      /** The ids of the lamps lit now (a model's id; a stand-in's `s:` prefixed). */
      lamps: () => e.lamps(),
      /** A villager's bite 「！」 as drawn (biteMark.ts MarkState: canvas px), with its head's: the head bone's spot and
       *  the head's top (the ball's highest point, overHead's anchor less OVER_U) on screen; null: none yet. */
      bite: (slot = 'mine') => {
        const st = e.biteState(slot), hb = vil3?.head(slot), o = new Vector3();
        if (!st) return null;
        const r = canvas!.getBoundingClientRect(), px = (p: Vector3) => {
          const q = e.at(p.x, -p.z, p.y - feetOf(p.x, -p.z));
          return [q.sx, q.sy];
        };
        const head = hb ? px(hb.getWorldPosition(new Vector3())) : null, top = vil3?.overHead(slot, o) ? px(o.setY(o.y - OVER_U)) : null;
        return { ...st, head, crown: top, canvas: [r.left, r.top] };
      },
      /** Hold a villager's 「！」 up (the e2e's: zoom and seat it without a fish's timing), or let it go (null). */
      pinBite: (slot: string | null) => ((pinned = slot), e.kick()),
      /** My angler's line up: its facing, its rod and its line's headings in plan (degrees), or null. */
      angler: (slot = 'mine') => vil3?.angler(slot) ?? null,
      /** A line as drawn (a bobber's, by its node's id): its points (three's space), or null. */
      line: (id = 'bobber') => {
        const ln = lines.get(id), pos = ln?.obj.geometry.getAttribute('position');
        if (!ln || !pos) return null;
        const out: number[][] = [];
        for (let i = 0; i < ln.obj.geometry.drawRange.count && i < pos.count; i++) out.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
        return { visible: ln.obj.visible, bent: !!(ln.obj.material as LineBasicMaterial).userData.bent, pts: out };
      },
      /** On the layout: its ground built (the layout's); the homes, bridges and stairs placed. */
      onLayout: () => !!lground,
      /** The ground's rebuilds after a layout change (its new fields and bands from the worker, then swapped in). */
      groundRev: () => groundRev,
      placedGroups: () => e.placedGroups(),
      /** The balloon present drawn now (world space: its balloon's middle, the present's top, its shadow), or null. */
      balloon: () => b3?.state() ?? null,
      /** The rain or the snow now (precip.ts PrecipState), and its draw calls in the last frame drawn. */
      precip: () => p3?.state() ?? null,
      precipCalls: () => p3?.calls() ?? 0,
      /** The launch timed (boot.ts), once its watch is over; null before (or not the page's first mount). */
      boot: () => bootReport(),
      /** The models' textures: from the KTX2 cache, transcoded, from their WebP; the GPU format (ktx2.ts). */
      ktx2: () => ({ ...ktx2Stats }),
      /** The GPU programs (three's): each one's shader, cache key and how many materials use it (the perf plan's
       *  program count, docs/ops/perf.md). */
      /** What a tap at client (cx, cy) goes to: { kind, id, also } or null (the ground or the sky: `ground`); the box
       *  of thing (kind, id) on screen (client px, its foot) or null, and of what it draws; a villager as shown; the
       *  scenery's pieces (one by id, or all: look, seat, fixture, tipped, lit, watered); the critters, the dive spot, finds, care things, the day's dig spots and weeds,
       *  visitors, the day's props (the cake, the arch, the pumpkins, the tape deck…), a tree shake's leavings, the board (its 「！」), a goal tree's fruit and state (popup open, glints); the effects as they fired (island/probe.ts: the
       *  tap areas' (pick3d.ts) and the registry's (things3 probes and boxes); the HUD and the speech balloon the DOM's). */
      pick: (cx: number, cy: number) => pick3dAt(world, document, cx, cy),
      box: (kind: BoxKind, id?: string) => (PICKED.has(kind) ? boxTaps(world, tapsNow(world), kind, id) : box3(kind, id) ?? boxOf(document, kind)),
      drawn: (kind: BoxKind, id = '') => {
        // (a tree's trunk: its model's silhouette within the trunk's tap area across, down to its foot; a goal tree's
        // instance is goal-<tree>)
        if (kind === 'trunk') {
          const d = drawn3(world, id in GOAL_TREES ? `goal-${id}` : id), t = boxTaps(world, tapsNow(world), 'trunk', id);
          if (!d || !t) return null;
          const l = Math.max(d.left, t.left), r = Math.min(d.right, t.left + t.width), tp = Math.max(d.top, t.top);
          return l < r && tp < d.bottom ? { left: l, top: tp, width: r - l, height: d.bottom - tp } : null;
        }
        const own = reg3.boxes.get(`drawn:${kind}`);
        if (own) return own(id);
        const r = PICKED.has(kind) ? drawn3(world, id) : boxOf(document, kind, true);
        return r && { left: r.left, top: r.top, width: r.width, height: r.height };
      },
      scenery: (id?: string) => {
        const off = { sit: null, fixture: null, tipped: false, lit: false, watered: false };
        const fl = [...flowersOf(world).map((f) => ({ ...off, id: f.id, kind: 'flower', look: f.key, watered: f.watered })), ...decorOf(world).map((d) => ({ ...off, id: d.id, kind: 'decor', look: d.item }))];
        const all = [...sceneryPieces(), ...fl];
        return id === undefined ? all : (all.find((p) => p.id === id) ?? null);
      },
      actor: (slot = 'mine') => ((r) => (r ? { ...r, v3: !!v3Now.get(slot) } : null))((reg3.probes.get('actors')?.() as Record<string, Omit<Actor, 'v3'>> | undefined)?.[slot]),
      controls: () => [...controlsOf(document), ...controlTaps(world, tapsNow(world), ISLAND_CONTROLS)],
      /** What the scene's own chain takes a tap at client (cx, cy) for, before the scenery and the ground (SceneTaps
       *  claims: plot, visitor, kk, reel, critter, chase, bubbles, deck, cake, find, care, fish), or null. */
      claim: (cx: number, cy: number) => claimAt(world, document, cx, cy),
      /** What an overlay or a figure keeps clear of (placement.ts' guards, client px: the island's controls by their
       *  tap areas, standsClear's and the balloon's present's). */
      guards: () => uiBoxes(),
      critters: () => (reg3.probes.get('critters')?.() ?? []) as Critter[], dive: () => (reg3.probes.get('dive')?.() ?? { bubbles: null, dive: null }) as Dive, finds: () => findsNow(), care: () => careNow(), spots: () => ({ digs: (reg3.probes.get('digs')?.() ?? []) as [number, number][], weeds: (reg3.probes.get('weeds')?.() ?? []) as [number, number][] }), visitors: () => visitorsNow(), props: () => propsNow(), leave: (slot = 'visitor') => void reg3.probes.get(`leave:${slot}`)?.(), shakes: () => shakesNow(), board: () => (reg3.probes.get('board')?.() ?? null) as { unseen: boolean } | null,
      fruit: (tree: string) => (goalNow(tree)?.fruit ?? []).map(({ id3: _i, at: _a, ...f }) => f), goal: (tree: string) => ((g) => g && { open: g.open, glints: g.glints })(goalNow(tree)), fxLog: () => fxFired?.list() ?? [],
      programs: () => ((e.renderer().info.programs ?? []) as unknown as { name: string; cacheKey: string; usedTimes: number }[]).map((p) => ({ name: p.name, key: p.cacheKey, used: p.usedTimes }))
    };
    setDrawnFps(() => e.stats().fps);
    return () => {
      pending.clear();
      // (settled's wait cut short: what its next tick did)
      if (loaded) releaseWorker();
      setDrawnFps(null);
      watch?.stop();
      built.stop();
      e.onDrawn(null);
      offRest();
      if (reg3.route === route) reg3.route = undefined;
      if (reg3.boxes.get('building') === buildingBox) reg3.boxes.delete('building');
      if (reg3.boxes.get('villager') === vilBox) reg3.boxes.delete('villager');
      if (reg3.boxes.get('arch') === archBox) reg3.boxes.delete('arch');
      provideAreaGuards(null);
      boot = timed = null;
      offLayout();
      listen3d(null);
      useIdlePainter(null);
      painter?.dispose();
      painter = null;
      vil3?.dispose();
      vil3 = null;
      b3?.dispose();
      b3 = null;
      p3?.dispose();
      p3 = null;
      listenPose3d(null);
      listenFx3(null);
      onAngle(null);
      off();
      ro.disconnect();
      e.onFrame(null);
      world.useThree(null);
      e.dispose();
      eng = null;
      delete window.__world3d;
      for (const v of vilTaps.values()) v.off();
      vilTaps.clear();
    };
  }
</script>

<canvas class="w3d" bind:this={canvas} data-w3d data-loaded={loaded || undefined} aria-hidden="true"></canvas>

<style>
  /* over the sky (the sun and the moon behind the world), under every overlay */
  .w3d { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 5; pointer-events: none; display: block; }
</style>
