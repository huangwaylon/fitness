// The 3D island's test hooks (window.__world3d: the e2e's and the console's; testMode.ts testHooks, never on a live
// phone), over Island3D's engine, registry and frame state: what a tap goes to, where a thing is drawn, as shown.
import { LineBasicMaterial, Vector3, type Line } from 'three';
import type { World } from './camera.svelte.ts';
import type { FindRow } from './finds.svelte.ts';
import type { CareRow } from './care.svelte.ts';
import type { ShakesRows } from './treeShakes.svelte.ts';
import type { VisitorRow } from './visitor.svelte.ts';
import type { KKRow } from './kk.svelte.ts';
import type { CakeRow } from './cake.svelte.ts';
import type { DeckRow } from './deck.svelte.ts';
import { boxOf, controlsOf, type Actor, type BoxKind, type Critter, type Dive, type fxLog, type GoalRow } from './probe.ts';
import { drawn3 } from './hitbox.ts';
import { flowersOf } from './flowers.svelte.ts';
import { sceneryOf } from './scenery.svelte.ts';
import { sitLook } from './sitting.ts';
import { decorOf } from './decor.svelte.ts';
import { GOAL_TREES } from '#lib/world/world.ts';
import { FIRE_AT, PUMPKIN_U } from '#lib/world/scene.ts';
import { figShown3, shown3 } from '../world3d/mirror3.ts';
import { things3 } from '../world3d/things3.ts';
import { ISLAND_CONTROLS, PICKED, boxTaps, claimAt, controlTaps, pick3dAt, tapsNow } from '../world3d/pick3d.ts';
import { bootReport } from '../world3d/boot.ts';
import { ktx2Stats } from '../world3d/ktx2.ts';
import { OVER_U } from '../world3d/biteMark.ts';
import type { FxKind } from '../world3d/effects.ts';
import type { Island3 } from '../world3d/engine.ts';
import type { Villagers3 } from '../world3d/villagers.ts';
import type { Balloon3 } from '../world3d/balloon3d.ts';
import type { Precip } from '../world3d/precip.ts';
import type { createOverheads } from '../world3d/villagerFrame.ts';

/** The scenery's piece fields a kind doesn't have. */
const OFF = { sit: null, fixture: null, tipped: false, lit: false, watered: false };

/** What the hooks read of the island (Island3D's): the engine and its registry, the ground's heights, and its
 *  frame state by getter (each changes over the island's life). */
export interface HookCtx {
  e: Island3;
  canvas: HTMLCanvasElement;
  world: World;
  reg3: ReturnType<typeof things3>;
  feetOf: (x: number, z: number) => number;
  inFocusWay: (x: number, z: number) => boolean;
  waterY: (x: number, z: number) => number;
  bedY: (x: number, z: number) => number;
  spotBox: (x: number, z: number, h: number) => { left: number; top: number; width: number; height: number };
  over: ReturnType<typeof createOverheads>;
  lines: Map<string, { obj: Line }>;
  v3Now: Map<string, boolean>;
  loaded: () => boolean;
  vil3: () => Villagers3 | null;
  lground: () => unknown;
  groundRev: () => number;
  b3: () => Balloon3 | null;
  p3: () => Precip | null;
  fxFired: () => ReturnType<typeof fxLog> | null;
  /** The first person's state (world3d/islandEyes.ts), null while its chunk isn't in. */
  fpv: () => unknown;
  /** The first person switched (its chunk loaded on the first on). */
  fpvTo: (on: boolean) => Promise<void>;
  /** The first person's head turned to a world point. */
  fpvAim: (x: number, z: number, y: number) => void;
}

export function island3dHooks(c: HookCtx) {
  const { e, canvas, world, reg3, feetOf, inFocusWay, waterY, bedY, spotBox, over, lines, v3Now } = c;
  /** Probe rows (no node of their own) each shown by the anchor rule (mirror3 shown3), their id3 dropped. */
  const shownRows = <T extends { id3: string }>(rows: T[]) => rows.map(({ id3, ...r }) => ({ ...r, shown: shown3(world, id3) }));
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
    const s = sceneryOf(world), off = OFF;
    if (!s) return [];
    return [
      ...s.scenery.map((x) => ((look) => ({ ...off, id: x.id, kind: x.kind, look, sit: sitLook(look) ? x.id : null, lit: s.lit && !!FIRE_AT[x.key] }))(s.keyOf(x))),
      ...s.fixtures.map((f) => ({ ...off, id: f.id, kind: 'fixture', look: f.key, sit: sitLook(f.key) && f.fixture !== 'shishi' ? f.id : null, fixture: f.fixture, tipped: f.fixture === 'shishi' && s.tipped })),
      ...s.buildings.map((b) => ({ ...off, id: b.id, kind: 'building', look: s.buildingLook(b.key) }))
    ];
  };
  /** The day's finds lying out (finds.svelte.ts: no node), each shown by the anchor rule (mirror3 shown3). */
  const findsNow = () => shownRows((reg3.probes.get('finds')?.() ?? []) as FindRow[]);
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
  const careNow = () => shownRows((reg3.probes.get('care')?.() ?? []) as CareRow[]);
  return {
    stats: () => e.stats(), fpv: () => c.fpv(), fpvTo: (on: boolean) => c.fpvTo(on), fpvAim: (x: number, z: number, y = 40) => c.fpvAim(x, z, y), depthAt: (cx: number, cy: number) => ((r) => e.depthAt(cx - r.left, cy - r.top))(canvas.getBoundingClientRect()), surfaceAt: (cx: number, cy: number) => ((r) => e.surfaceAt(cx - r.left, cy - r.top))(canvas.getBoundingClientRect()), view: () => e.view(), limits: () => e.limits(), loaded: () => c.loaded() && !e.stats().loading,
    go: (z: number, k?: number, x?: number) => e.go(z, k, false, x), pan: (dy: number, dx?: number) => (e.touching(true), e.pan(dy, dx), e.touching(false)), xRoom: (k?: number) => e.xRoom(k), zoomRange: () => e.zoomRange(),
    /** A world point on screen (client px), `lift` above the ground. */
    client: (x: number, z: number, lift = 0) => {
      const p = e.at(x, z, lift), r = canvas.getBoundingClientRect();
      return [r.left + p.sx, r.top + p.sy];
    },
    /** Where model `id` is drawn (client px), `lift` above its base (`where`'s y is world height: the ground's under
     *  it, 43 on the museum's tier, plus its perch); null: not in, or hidden. */
    modelAt: (id: string, lift = 0): [number, number] | null => {
      const p = e.things.where(id);
      if (!p || p.hidden) return null;
      const at = e.at(p.x, -p.z, p.y - feetOf(p.x, -p.z) + lift), r = canvas.getBoundingClientRect();
      return [r.left + at.sx, r.top + at.sy];
    },
    ground: (cx: number, cy: number) => {
      const r = canvas.getBoundingClientRect();
      return e.groundAt(cx - r.left, cy - r.top);
    },
    away: (x: number, z: number) => inFocusWay(x, z), camStill: () => e.camStill(), idle: () => e.idle(), fxWarmed: () => e.fxWarmed(), fx: (kind: FxKind, x: number, z: number, lift?: number, o?: Parameters<typeof e.fx>[4]) => e.fx(kind, x, z, lift, o), strays: (reach?: number) => e.strays(reach), alphaBlends: () => e.alphaBlends(),
    things: (id: string) => e.things.has(id), where: (id: string) => e.things.where(id), size: (id: string) => { let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity; if (!e.things.outlineEach(id, (v) => ((y0 = Math.min(y0, v.y)), (y1 = Math.max(y1, v.y)), (x0 = Math.min(x0, v.x)), (x1 = Math.max(x1, v.x))))) return null; return { h: y1 - y0, w: x1 - x0 }; }, part: (id: string, name: string) => e.things.part(id, name), groups: () => e.things.groups(), head: (slot: string) => { const h = c.vil3()?.head(slot); if (!h) return null; const p = h.getWorldPosition(new Vector3()); return [p.x, p.y, p.z]; },
    focus: (x: number, z: number, lift?: number) => e.focusOn({ x, z, lift }), restore: () => e.restore(),
    /** The water's surface and what's under it at world (x, z) (a fish's shadow is drawn between them). */
    water: (x: number, z: number) => [waterY(x, z), bedY(x, z)],
    /** The ids of the lamps lit now (a model's id; a stand-in's `s:` prefixed). */
    lamps: () => e.lamps(),
    /** A villager's bite 「！」 as drawn (biteMark.ts MarkState: canvas px), with its head's: the head bone's spot and
     *  the head's top (the ball's highest point, overHead's anchor less OVER_U) on screen; null: none yet. */
    bite: (slot = 'mine') => {
      const st = e.biteState(slot), hb = c.vil3()?.head(slot), o = new Vector3();
      if (!st) return null;
      const r = canvas.getBoundingClientRect(), px = (p: Vector3) => {
        const q = e.at(p.x, -p.z, p.y - feetOf(p.x, -p.z));
        return [q.sx, q.sy];
      };
      const head = hb ? px(hb.getWorldPosition(new Vector3())) : null, top = c.vil3()?.overHead(slot, o) ? px(o.setY(o.y - OVER_U)) : null;
      return { ...st, head, crown: top, canvas: [r.left, r.top] };
    },
    /** Hold a villager's 「！」 up (the e2e's: zoom and seat it without a fish's timing), or let it go (null). */
    pinBite: (slot: string | null) => ((over.pinned = slot), e.kick()),
    /** My angler's line up: its facing, its rod and its line's headings in plan (degrees), or null. */
    angler: (slot = 'mine') => c.vil3()?.angler(slot) ?? null,
    /** A line as drawn (a bobber's, by its node's id): its points (three's space), or null. */
    line: (id = 'bobber') => {
      const ln = lines.get(id), pos = ln?.obj.geometry.getAttribute('position');
      if (!ln || !pos) return null;
      const out: number[][] = [];
      for (let i = 0; i < ln.obj.geometry.drawRange.count && i < pos.count; i++) out.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
      return { visible: ln.obj.visible, bent: !!(ln.obj.material as LineBasicMaterial).userData.bent, pts: out };
    },
    /** On the layout: its ground built (the layout's); the homes, bridges and stairs placed. */
    onLayout: () => !!c.lground(),
    /** The ground's rebuilds after a layout change (its new fields and bands from the worker, then swapped in). */
    groundRev: () => c.groundRev(),
    placedGroups: () => e.placedGroups(),
    /** The balloon present drawn now (world space: its balloon's middle, the present's top, its shadow), or null. */
    balloon: () => c.b3()?.state() ?? null,
    /** The rain or the snow now (precip.ts PrecipState), and its draw calls in the last frame drawn. */
    precip: () => c.p3()?.state() ?? null,
    precipCalls: () => c.p3()?.calls() ?? 0,
    /** The launch timed (boot.ts), once its watch is over; null before (or not the page's first mount). */
    boot: () => bootReport(),
    /** The models' textures: from the KTX2 cache, transcoded, from their WebP; the GPU format (ktx2.ts). */
    ktx2: () => ({ ...ktx2Stats }),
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
      const off = OFF;
      const fl = [...flowersOf(world).map((f) => ({ ...off, id: f.id, kind: 'flower', look: f.key, watered: f.watered })), ...decorOf(world).map((d) => ({ ...off, id: d.id, kind: 'decor', look: d.item }))];
      const all = [...sceneryPieces(), ...fl];
      return id === undefined ? all : (all.find((p) => p.id === id) ?? null);
    },
    actor: (slot = 'mine') => ((r) => (r ? { ...r, v3: !!v3Now.get(slot) } : null))((reg3.probes.get('actors')?.() as Record<string, Omit<Actor, 'v3'>> | undefined)?.[slot]),
    controls: () => [...controlsOf(document), ...controlTaps(world, tapsNow(world), ISLAND_CONTROLS)],
    /** What the scene's own chain takes a tap at client (cx, cy) for, before the scenery and the ground (SceneTaps
     *  claims: plot, visitor, kk, reel, critter, chase, bubbles, deck, cake, find, care, fish), or null. */
    claim: (cx: number, cy: number) => claimAt(world, document, cx, cy),
    critters: () => (reg3.probes.get('critters')?.() ?? []) as Critter[], dive: () => (reg3.probes.get('dive')?.() ?? { bubbles: null, dive: null }) as Dive, finds: () => findsNow(), care: () => careNow(), snowballs: () => shownRows((reg3.probes.get('snowballs')?.() ?? []) as { id3: string }[]), throws: () => reg3.probes.get('throws')?.() ?? [], snowboys: () => shownRows((reg3.probes.get('snowboys')?.() ?? []) as { id3: string }[]), spots: () => ({ digs: (reg3.probes.get('digs')?.() ?? []) as [number, number][], weeds: (reg3.probes.get('weeds')?.() ?? []) as [number, number][] }), visitors: () => visitorsNow(), props: () => propsNow(), leave: (slot = 'visitor') => void reg3.probes.get(`leave:${slot}`)?.(), shakes: () => shakesNow(), board: () => (reg3.probes.get('board')?.() ?? null) as { unseen: boolean } | null,
    fruit: (tree: string) => (goalNow(tree)?.fruit ?? []).map(({ id3: _i, at: _a, ...f }) => f), goal: (tree: string) => ((g) => g && { open: g.open, glints: g.glints })(goalNow(tree)), fxLog: () => c.fxFired()?.list() ?? []
  };
}
