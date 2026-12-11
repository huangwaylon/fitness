// What stands on the 3D island, from the layout (docs/island-layout.md "API for the 3D scene"): placeObjects(layout,
// day) gives the engine's instance list (Inst, ids = the layout's object ids) and the stand-ins (a card each) for what
// has no model yet. NH's models at the island's sizes and looks (the day's season, its hedge pair, the fixed decor's
// seasonal pieces, the scenery's swaps), at the layout's spots, turned by their facing. A default object keeps today's size (world.ts's height for its id) wherever it is moved.
import ISLAND_MODELS from '#lib/world/models.json' with { type: 'json' };
import W3D from './models.json' with { type: 'json' };
import { DECOR_U, TREE_H, WORLD_2D } from '#lib/world/world.ts';
import { TREE_FRUIT, TREE_FRUIT_U, flowerModel, hedgePair, wildFlower } from '#lib/world/scene.ts';
import type { Piece } from '#lib/world/fixedDecor.ts';
import { assetFor } from './assets.ts';
import { keyModel, modelBounds } from './models3d.ts';
import { POND_LILIES, POND_Y } from './pond.ts';
import { pondPlaces } from '#lib/layout/ponds.ts';
import { yawOf } from '#lib/layout/nav.ts';
import type { Season } from '#lib/ui-state/theme.svelte.ts';
import { kindDef } from '#lib/layout/catalog.ts';
import { doorOf, facingVec, footOf, objMid, type Layout } from '#lib/layout/model.ts';
import type { Who } from '#lib/types.ts';
import { WHO_OF_HOME, exteriorOf, homePorch, type HomeStyle } from '#lib/layout/homes.ts';
import { KK_STOOL_H } from '../island/kkSlider.ts';
import { topSpot } from '#lib/layout/tops.ts';
import { outdoorModel, outdoorPiece } from '#lib/layout/outdoor.ts';
import { FENCE_SNOW, cropStage, fenceJoin, isCrop, isFence, isGarden } from '#lib/layout/garden.ts';
import { cedarLit, gardenReady } from './garden.ts';
import { fieldPlots } from '#lib/layout/field.ts';
import { tileMid } from '#lib/layout/grid.ts';
import { standLift } from '#lib/layout/height.ts';

/** A model (static/room/world3d/<name>.glb). */
export type ModelName = string;
export interface Inst {
  model: ModelName;
  x: number;
  z: number;
  /** Height above the ground under it (a fruit in the canopy). */
  lift?: number;
  scale: number;
  yaw?: number;
  /** Tipped about its x axis (radians: a leaf lying flat on the water). */
  pitch?: number;
  /** Turned to the camera (a flat flourish). */
  face?: boolean;
  /** A tint for the petals (a flower's colour, on a model without its own colour). */
  tint?: number;
  /** Drawn see-through at this opacity (an empty plot's faint sprout: FAINT), its group soft (things.ts). */
  fade?: number;
  /** Shown and taken away at once, never a critter's fade in or out (things.ts SOFT: a thrown snowball, the dung
   *  beetle's ball model, flies 0.5-0.8 s and was half see-through for all of it). */
  pop?: true;
  /** Tappable: what it is (a tree jiggles). */
  tap?: 'tree' | 'rock' | 'tent' | 'thing';
  id: string;
}

/** A thing the 3D island has no model for yet: a card of today's art (cards.ts), its feet at (x, z). */
export interface Standin {
  id: string;
  key: string;
  x: number;
  z: number;
  h: number;
  flip?: boolean;
}

export interface Day {
  season: Season;
  foliage: string;
  month: number;
  /** The scenery's seasonal looks today (fixedDecor.ts swapsOn): an id → its look. */
  swaps?: Readonly<Record<string, { key: string; h: number }>>;
  /** The fixed decor's pieces today (fixedDecor.ts piecesOn: by their spot's id); none given: each spot's own look,
   *  and the seasonal spots empty. */
  pieces?: readonly Piece[];
  /** The goal trees' fruit as models (else the island's own). */
  fruit?: boolean;
  /** Today's hybrid flower (care.ts): its spot (a flower's id) shows that flower. */
  hybrid?: { id: string; flower: string } | null;
  /** The bulletin board as an instance here (the editor's preview); the 3D island's is its DOM node's model
   *  (board/Board.svelte: the same model at the same spot), so none by default. */
  board?: boolean;
  /** The day (Tokyo's `YYYY-MM-DD`): a crop's stage (layout/garden.ts cropStage), the cedars' festive lights. */
  date?: string;
  /** The fields' plots (docs/farming.md, island/farm.ts farmScene): a plot id → its plant's model and whether its
   *  soil is wet (dark), or an empty one's faint ＋ (`hint`); a plot not here is bare dry soil. */
  farm?: ReadonlyMap<string, { m?: string; wet?: boolean; hint?: string }>;
}

/** An empty plot's ＋ (island/farm.ts farmScene `hint`: proc/plot-plus), a place to plant: quiet by day, lifted by
 *  night (nightLift.ts). */
const FAINT = 0.55;

/** Watered soil: NH's darker tilled earth (the soil's colour multiplied). */
const WET_SOIL = 0x3c2a20;

const MU = ISLAND_MODELS as unknown as Record<string, { mu: [number, number] }>;
const MODELS = W3D.models as Record<string, { min: number[]; max: number[] }>;
const has = (m: string): m is ModelName => m in MODELS;
const bounds = (m: ModelName) => MODELS[m].max[1] - Math.min(0, MODELS[m].min[1]);
/** Any model's height (NH's asset models' bounds too: assets.json). */
const modelH = (m: ModelName) => {
  const b = modelBounds(m);
  return b ? b.max[1] - Math.min(0, b.min[1]) : bounds(m);
};
const scaleOf = (key: string | null, model: ModelName, h: number) => h / (key && MU[key] ? MU[key].mu[1] : bounds(model));
const COLOUR: Record<string, number> = {
  red: 0xe5463f, pink: 0xf6a0c4, white: 0xffffff, yellow: 0xffd84a, orange: 0xff9d3c, purple: 0x9c6fd9, blue: 0x7393f0, black: 0x4a3446, green: 0xa6d672, gold: 0xf3c24a
};
const FLOWER_MODEL: Record<string, ModelName> = {
  tulips: 'flower-tulip', hyacinths: 'flower-hyacinth', lilies: 'flower-yuri', roses: 'flower-rose', cosmos: 'flower-cosmos',
  mums: 'flower-mum', pansies: 'flower-pansy', windflowers: 'flower-anemone'
};
function bushModel(id: string): ModelName {
  if (id === 'white-plumeria') return 'bush-white-azalea';
  if (id === 'pink-plumeria') return 'bush-pink-azalea';
  const m = `bush-${id}`;
  if (has(m)) return m;
  if (/azalea/.test(id)) return /white/.test(id) ? 'bush-white-azalea' : 'bush-pink-azalea';
  if (/hibiscus/.test(id)) return 'bush-red-hibiscus';
  if (/tea-olive/.test(id)) return 'bush-orange-tea-olive';
  return 'bush-holly';
}
const oakOf = (season: Season, foliage: string): ModelName =>
  season === 'spring' && foliage === 'blossom' ? 'oak-spring' : season === 'autumn' && foliage === 'fall' ? 'oak-fall' : 'oak-summer';
/** A furniture kind's model (its name, else its art key's). */
const PROP: Record<string, ModelName> = {
  'deco/streetlamp': 'streetlamp', 'deco/garden-lantern': 'garden-lantern', 'deco/garden-lantern-white': 'garden-lantern-white',
  'deco/campfire': 'campfire', 'deco/log-stool': 'log-stool', 'deco/campsite-sign': 'campsite-sign', 'deco/flat-rock': 'flat-rock',
  'deco/garden-rock': 'garden-rock', 'deco/park-bench': 'park-bench', 'deco/log-bench': 'log-bench', 'deco/rod-stand': 'rod-stand',
  'deco/hammock': 'hammock', 'deco/firewood': 'firewood', 'deco/pullup': 'pullup', 'deco/pump': 'pump', 'deco/shishiodoshi': 'shishiodoshi'
};
/** world.ts's height for a default piece of scenery (its size wherever it goes). */
const SCENERY_H: Record<string, number> = Object.fromEntries(WORLD_2D.SCENERY.map((s) => [s.id, s.h]));
const SEASONAL = new Set(['beach-chair', 'sandcastle', 'snowboy']);

/** The fixed decor's kinds (world.ts DECOR_SLOTS): NH's furniture scale, as the decorations'. */
const SLOT_KINDS = new Set(['park-bench', 'log-bench', 'hammock', 'rod-stand', 'pump', 'shishiodoshi', 'pullup', 'firewood', ...SEASONAL]);


/** A winter flower's snow cap (proc/snow-cap, unit wide): its foot's height and its half width, as shares of the
 *  flower's height (the 2D cap's: near the top, half the flower's width). */
const SNOW_CAP = [0.86, 0.24] as const;

/** The whole island: its models, and its stand-ins for what has none yet. */
export function placeObjects(layout: Layout, day: Day): { insts: Inst[]; standins: Standin[] } {
  const { season, foliage, month } = day;
  const oak = oakOf(season, foliage);
  const [hedgeA, hedgeB] = hedgePair(month);
  const pieces = day.pieces ? new Map(day.pieces.map((p) => [p.id, p])) : null;
  const out: Inst[] = [], standins: Standin[] = [];
  const FRUIT: ModelName[] = ['fruit-pear', 'fruit-peach', 'fruit-cherry', 'fruit-apple'];
  const lit = cedarLit(day.date);
  for (const o of layout.objects.values()) {
    const [x, z] = objMid(layout, o);
    const def = kindDef(o.k);
    if (!def) continue;
    const yaw = yawOf(o);
    const h = SCENERY_H[o.id] ?? def.h;
    const thing = (model: ModelName, scale: number, extra: Partial<Inst> = {}) => out.push({ id: o.id, model, x, z, scale, yaw, tap: 'thing', ...extra });
    /** An oak at height `ht`: the season's, NH's snowy one in winter (the goal trees too: they stood summer-green in
     *  the snow, 12-11, while the scenery's oaks took their winter look through `swaps`). */
    const oakThing = (ht: number) => {
      const w = season === 'winter' ? keyModel(`trees/${oak}`, true) : null;
      if (w) thing(w.m as ModelName, ht / (MU[`trees/${oak}`]?.mu[1] ?? modelH(w.m as ModelName)), { tap: 'tree' });
      else thing(oak, scaleOf(`trees/${oak}`, oak, ht), { tap: 'tree' });
    };
    // the garden (layout/garden.ts; its models lazy, world3d/garden.ts: nothing till they're known) at NH's furniture
    // scale: a fence its piece for its neighbours, turned to them; a crop its stage today on its soil; a garden flower;
    // a cedar in its festive lights (its own model's scale: the same tree, lit)
    if (isGarden(o.k) || (o.k === 'cedar' && lit)) {
      if (!gardenReady()) continue;
      const winter = season === 'winter';
      if (isFence(o.k)) {
        const id = o.k.slice(6), j = fenceJoin(layout, o);
        out.push({ id: o.id, model: `garden/fence-${id}${winter && FENCE_SNOW[id] ? '-snow' : ''}-${j.part}`, x, z, scale: DECOR_U, yaw: (j.turns * Math.PI) / 2 });
      } else if (isCrop(o.k)) {
        const id = o.k.slice(5), n = cropStage(o.id, day.date);
        out.push({ id: `${o.id}:soil`, model: 'garden/crop-soil', x, z, scale: DECOR_U, yaw });
        thing(id === 'pumpkin' && n >= 3 ? `garden/crop-pumpkin-${o.s ?? 'orange'}-${n}` : `garden/crop-${id}-${n}`, DECOR_U);
      } else if (o.k === 'field') {
        // a field: NH's tilled soil a plot (dark once watered), its plant on it, or an empty one's faint ＋
        for (const t of fieldPlots(o)) {
          const [px, pz] = tileMid(t.c, t.r), at = day.farm?.get(t.p);
          out.push({ id: `${o.id}:${t.p}`, model: 'garden/crop-soil', x: px, z: pz, scale: DECOR_U, ...(at?.wet ? { tint: WET_SOIL } : {}) });
          if (at?.m) out.push({ id: t.p, model: at.m, x: px, z: pz, scale: DECOR_U });
          else if (at?.hint) out.push({ id: `hint:${t.p}`, model: at.hint, x: px, z: pz, scale: DECOR_U, fade: FAINT });
        }
      } else if (o.k === 'vine') thing(`garden/vine-${o.s ?? 'a'}${winter ? '-snow' : ''}`, DECOR_U);
      else if (o.k === 'cedar') thing(`garden/cedar-deco${winter || /winter/.test(day.swaps?.[o.id]?.key ?? '') ? '-snow' : ''}`, scaleOf('trees/cedar', 'cedar', day.swaps?.[o.id]?.h ?? h), { tap: 'tree' });
      else thing(`garden/${o.k}`, DECOR_U);
      continue;
    }
    // the outdoor catalogue's (layout/outdoor.ts): its room piece's own model at NH's furniture scale, turned by its
    // facing (nothing till the table's in: kindDef knows none of them before)
    if (def.room) {
      const p = outdoorPiece(o.k);
      // (an arch spanning water on its posts' banks: layout/height.ts standLift)
      const up = p ? standLift(layout, o) : 0;
      if (p) thing(outdoorModel(p), DECOR_U, up ? { lift: up } : {});
      continue;
    }
    // a look of the day in its place: a model, else a card
    // (the island passes every piece of scenery's look, today's swaps among them: a look is the 2D island's key, and
    // two of those name no art of their own, an oak's `oak` and a month's bush's `month-bush-a|b`: the season's oak and
    // the month's pair here. A look with no model falls through to the kind's own: it used to become a card of 2D art
    // the 3D island never loads, so every plain oak and every month's bush and hedge stood invisible on the phones)
    const swap = day.swaps?.[o.id];
    if (swap) {
      const key = swap.key === 'oak' ? `trees/${oak}` : swap.key === 'month-bush-a' ? `bushes/${hedgeA}` : swap.key === 'month-bush-b' ? `bushes/${hedgeB}` : swap.key;
      const m = PROP[key], k = m ? null : keyModel(key, season === 'winter');
      if (m) {
        thing(m, scaleOf(key, m, swap.h));
        continue;
      }
      // (a seasonal look of its own: NH's mushroom lamp, a pond stone…, fitted to its height)
      if (k) {
        thing(k.m as ModelName, swap.h / (MU[key]?.mu[1] ?? modelH(k.m as ModelName)));
        continue;
      }
    }
    // the decorations (the もようがえ's furniture and the gym's: their kind's icon `decor/<kind>-0`): NH's model
    // (assets.json `decor/<kind>-0`, at its own scale), turned by its facing: it used to look for a model of the kind's
    // bare name, found none and stood a card of the 2D art, which drew over what stood in front of it (a well behind a
    // campfire floated over it) and was missing from the editor's preview
    // (a pack's kinds, the camp goods, the food and the rest of the gym, wear the ずかん's icon: their model is the key's)
    const decor = keyModel(`decor/${o.k}-0`);
    if (def.icon.startsWith('decor/') || decor) {
      if (decor) thing(decor.m as ModelName, decor.s);
      else if (has(o.k)) thing(o.k, DECOR_U);
      else standins.push({ id: o.id, key: `decor/${o.k}-${o.f}`, x, z, h });
      continue;
    }
    switch (o.k) {
      case 'oak':
        oakThing(h);
        break;
      case 'cedar': case 'palm': case 'bamboo':
        thing(o.k, scaleOf(`trees/${o.k}`, o.k, h), { tap: 'tree' });
        break;
      case 'goal-tree': {
        const who = o.s === 'b' ? 'B' : 'A';
        oakThing(TREE_H);
        if (day.fruit !== false)
          TREE_FRUIT.forEach(([dx, up], k) => {
            const m = FRUIT[k];
            out.push({ id: `fruit-${who}-${k}`, model: m, x: x + dx * 1.1, z: z - 48, lift: up - TREE_FRUIT_U * 0.4, scale: TREE_FRUIT_U / bounds(m) });
          });
        break;
      }
      case 'bush': case 'hedge': {
        const s = o.s ?? 'holly';
        const id = s === 'month-a' ? hedgeA : s === 'month-b' ? hedgeB : s;
        // (NH's bushes the POC has no model of: their own, assets.json bushes/<id>)
        const own = !has(`bush-${id}`) && !/plumeria/.test(id) ? keyModel(`bushes/${id}`) : null;
        if (own) {
          thing(own.m as ModelName, (o.k === 'hedge' ? 40 : h) / modelH(own.m as ModelName), { yaw: 0 });
          break;
        }
        const m = bushModel(id);
        thing(m, scaleOf(`bushes/${id}`, m, o.k === 'hedge' ? 40 : h), { yaw: 0 });
        break;
      }
      case 'flower': {
        const clump = Number(o.s?.slice(1)) || 0;
        // (today's hybrid in its spot; each colour NH's own model: the POC's grey one tinted only for a
        // colour NH's files have none of, a dark tint over it drew the flower near black)
        const fid = day.hybrid?.id === o.id ? day.hybrid.flower : wildFlower({ clump }, season);
        const [colour, kind] = [fid.slice(0, fid.indexOf('-')), fid.slice(fid.indexOf('-') + 1)];
        const own = assetFor(`flowers/${fid}`)?.m as ModelName | undefined;
        const m = own ?? FLOWER_MODEL[kind] ?? 'flower-cosmos';
        const fh = flowerModel(fid as Parameters<typeof flowerModel>[0]).h;
        thing(m, fh / modelH(m), { yaw: ((Math.round(x) * 7 + Math.round(z) * 13) % 6) * 0.5, tint: m === own ? undefined : (COLOUR[colour] ?? 0xffffff) });
        // winter: a little cap of snow on its top (proc3d.ts)
        if (season === 'winter') out.push({ id: `${o.id}:snow-cap`, model: 'proc/snow-cap' as ModelName, x, z, lift: fh * SNOW_CAP[0], scale: fh * SNOW_CAP[1] });
        break;
      }
      case 'rock':
        thing('rock', 26 / bounds('rock'), { tap: 'rock' });
        break;
      case 'tape-deck':
        // NH's boom box at the villagers' scale (assets.json deco/tape-deck), as NH has it beside them
        thing('tape-deck', assetFor('deco/tape-deck')?.s ?? DECOR_U);
        break;
      case 'kk-stool':
        // K.K.'s stool: the log stool at its own height (K.K. sits on it: island/kk.svelte.ts, his model the 3D
        // villagers' slot `kk`)
        thing('log-stool', scaleOf('deco/log-stool', 'log-stool', KK_STOOL_H));
        break;
      case 'garden-lantern': {
        const key = o.s === 'white' ? 'deco/garden-lantern-white' : 'deco/garden-lantern', m = PROP[key];
        thing(m, scaleOf(key, m, h));
        break;
      }
      case 'home': {
        const style = layout.homes[WHO_OF_HOME[o.id] ?? 'A'];
        if (style.m !== 'campsite') break; // NH's tents and houses: world3d/home.ts
        const scale = scaleOf(WORLD_2D.BUILDINGS[0].key, 'tent', WORLD_2D.BUILDINGS[0].h);
        const door = doorOf(layout, o).at;
        out.push({ id: o.id, model: 'tent', x: door[0], z: door[1] - 10 * scale, scale, yaw: (o.f * Math.PI) / 2, tap: 'tent' });
        break;
      }
      case 'museum': {
        // NH's museum (models.json `museum`, its origin its front steps' middle): at NH's building scale (its furniture's,
        // DECOR_U), its steps on the footprint's front edge, its door the layout's (model.ts doorOf)
        const door = doorOf(layout, o).at;
        out.push({ id: o.id, model: season === 'winter' ? 'museum-winter' : 'museum', x: door[0], z: door[1], scale: DECOR_U, yaw: (o.f * Math.PI) / 2, tap: 'thing' });
        break;
      }
      case 'shop': {
        // NH's Nook's Cranny (models.json `shop`, its origin its front step's middle), the museum's way; each in winter
        // its snowy look (`<name>-winter`: NH's settled snow on its roofs)
        const door = doorOf(layout, o).at;
        out.push({ id: o.id, model: season === 'winter' ? 'shop-winter' : 'shop', x: door[0], z: door[1], scale: DECOR_U, yaw: (o.f * Math.PI) / 2, tap: 'thing' });
        break;
      }
      case 'pond': {
        // its lily pads and the lily on the biggest, on its water (pond.ts draws the water, its bed and its stones)
        const p = pondPlaces(layout).find((q) => q.id === o.id);
        if (!p) break;
        const at = (u: number, v: number): [number, number] => {
          const lx = u * p.rx, lz = v * p.rz, c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
          return [p.x + lx * c + lz * sn, p.z - (-lx * sn + lz * c)];
        };
        // (the island's own pad: NH's fx one draws black among the things)
        const pad = 'proc/lily-pad';
        POND_LILIES.forEach(([u, v, r], i) => {
          const [lx, lz] = at(u, v);
          out.push({ id: `${o.id}:lily-${i}`, model: pad as ModelName, x: lx, z: lz, lift: POND_Y + 0.05, scale: r / 3, yaw: i * 2.1 });
        });
        const [fx, fz] = at(POND_LILIES[0][0] + 0.06, POND_LILIES[0][1] - 0.04);
        out.push({ id: `${o.id}:lily-flower`, model: 'proc/lily-flower' as ModelName, x: fx, z: fz, lift: POND_Y + 0.1, scale: 1.7 });
        break;
      }
      case 'bridge': case 'stairs': case 'spot': case 'plaza': case 'beach-spot':
        break; // the bridges are the scene's (structure.ts, NH's own models), the stairs the ground's (terrain.ts); a spot, a visitors' spot (IslandEdit marks it), is never drawn
      case 'board': {
        // NH's bulletin board (its winter look in winter), as Board.svelte stands it: at its own scale, turned its way
        const a = day.board ? keyModel('deco/bulletin-board', season === 'winter') : null;
        if (a) thing(a.m as ModelName, a.s, { yaw: yaw + ((a.yaw ?? 0) * Math.PI) / 180 });
        break;
      }
      default: {
        // the fixed decor's spots: the day's piece there (a seasonal spot empty out of its season), else its own look
        const piece = pieces?.get(o.id);
        if (SEASONAL.has(o.k) && !piece) break;
        const key = piece?.key ?? `deco/${o.k}`;
        // its art key's model, else a model of the kind's own name (a new piece's: models.json), else a card
        const m = PROP[key] ?? (!piece && has(o.k) ? o.k : undefined), k = m ? null : keyModel(key, season === 'winter');
        // the fixed decor's pieces at NH's furniture scale; the scenery's props at their drawn height
        if (m) thing(m, piece || (SLOT_KINDS.has(o.k) && SCENERY_H[o.id] === undefined) ? DECOR_U : scaleOf(key, m, h));
        // (a seasonal piece of its own model: the picnic set, the illuminated tree, a snowboy… at its own scale)
        else if (k) thing(k.m as ModelName, k.s);
        else standins.push({ id: o.id, key, x, z, h: piece?.h ?? h, flip: o.f % 2 === 1 });
      }
    }
  }
  // the things on tables' tops (layout/tops.ts): on their table's top as it's drawn (its scale), turned with it
  const byId = new Map(out.map((i) => [i.id, i]));
  for (const i of out) {
    const o = layout.objects.get(i.id);
    if (!o?.on) continue;
    const p = byId.get(o.on), at = p && topSpot(layout, o, p.scale);
    if (at) Object.assign(i, at);
  }
  return { insts: out, standins };
}

/** Where each home built from NH's parts stands (world3d/home.ts buildHome draws it): its model's origin (its front
 *  wall's middle: the footprint's front edge, the porch in front of the wall inside it) and its turn. The campsite's
 *  tent is placeObjects' (a model of the island's own). */
export function homePlaces(layout: Layout, roomOf?: (who: Who) => number): { id: string; style: HomeStyle; x: number; z: number; yaw: number }[] {
  const out: { id: string; style: HomeStyle; x: number; z: number; yaw: number }[] = [];
  for (const id of ['home-A', 'home-B', 'home-G'] as const) {
    const o = layout.objects.get(id);
    if (!o) continue;
    const style = layout.homes[WHO_OF_HOME[id]];
    if (style.m === 'campsite') continue;
    const [mx, mz] = objMid(layout, o), [fx, fz] = facingVec(o.f);
    const [w, d] = footOf(layout, o);
    const half = (o.f % 2 ? w : d) * 15;
    const back = half - homePorch(style);
    // (drawn as its room's size has it: NH's first house for a smaller room, homes.ts exteriorOf)
    out.push({ id, style: roomOf ? exteriorOf(style, roomOf(WHO_OF_HOME[id])) : style, x: mx + fx * back, z: mz + fz * back, yaw: (o.f * Math.PI) / 2 });
  }
  return out;
}
