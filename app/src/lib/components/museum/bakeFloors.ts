// The floors' baked light (bake.ts): dark at the walls' feet and in the corners and under what stands on them, the
// exhibits' pools of light (and the hall's, the lamps'); a room's baked again as its exhibits change. And what stands
// on the floors (`standing`: the walk's grid, the first person's eye's keep-offs, the seats to tap), made again with it.
import { Box3, Vector3, type MeshLambertMaterial } from 'three';
import { DESK, OPENINGS, navOf, wingOfRoom, type Nav, type Rect, type RoomId, type Wing } from './plan.ts';
import { POOL } from './look.ts';
import { floorBlank, floorPixels, type Block, type Pool } from './bake.ts';
import { BENCHES, benchRect } from './seats.ts';
import { MED_Z, type Floor, type Lamp } from './shell.ts';
import type { Ctx, Exhibit } from './types.ts';

const BAKE = 128;
const GAPS = OPENINGS.map((o) => ({ axis: o.axis, at: o.at, from: o.from, to: o.to }));
/** The hall's own pools: over the owl's medallion and at Blathers' desk (its lamps': the brightest). */
const HALL_POOLS: Pool[] = [{ x: 0, z: MED_Z, rx: 26, color: POOL.hall, at: 0.6 }, { x: 0, z: (DESK.z0 + DESK.z1) / 2 + 4, rx: 34, rz: 24, edge: 0.3, color: POOL.hall }];

/** A room's pools of light: the hall's own, under each wall lamp a pool on the floor before the wall (an edge to it:
 *  the floor between the lamps darker), round each bench out of the aquarium and the garden (the lamps' at a seat;
 *  the tanks light the aquarium's), its exhibits'. Pure. */
export function poolsOf(room: RoomId, lamps: readonly Lamp[], mine: readonly Exhibit[]): Pool[] {
  const wing = wingOfRoom(room);
  const lampPools = lamps.filter((l) => l.wall && l.room === room).map((l): Pool => {
    const w = wing as Exclude<Wing, 'bug'>;
    return { x: l.x + Math.sin(l.yaw) * 12, z: l.z + Math.cos(l.yaw) * 12, rx: 20, rz: 17, edge: 0.4, color: POOL[w], at: 0.9 };
  });
  const benchPools = wing === 'fish' || wing === 'bug' ? [] : BENCHES.filter((b) => b.room === room).map((b): Pool => {
    const r = benchRect(b);
    return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, rx: (r.x1 - r.x0) / 2 + 12, rz: (r.z1 - r.z0) / 2 + 12, color: POOL[wing as Exclude<Wing, 'bug'>], at: 0.6 };
  });
  return [...(room === 'hall' ? HALL_POOLS : []), ...lampPools, ...benchPools, ...mine.flatMap((e) => e.pools ?? [])];
}

/** What stands on the floors with these exhibits up: `solids` (the walk keeps off it; the first person's eye too),
 *  `solidsSeated` the same less the seats (a seated villager's eye is over its own), the seats to tap (their boxes),
 *  the walk's grid. */
interface Standing { nav: Nav; solids: Rect[]; solidsSeated: Rect[]; seatBoxes: { id: string; box: Box3; room: RoomId }[] }

/** `sh` the shell's floors, lamps and what stands in the hall (shell.ts), `baked` the light's (lighting.ts), `drawn`
 *  once a frame has been. */
export function floorBake(c: Ctx, sh: { floors: readonly Floor[]; lamps: readonly Lamp[]; BLOCKS: Rect[] }, baked: MeshLambertMaterial[], drawn: () => boolean) {
  const { floors, BLOCKS } = sh, { exhibits } = c;
  const standing: Standing = { nav: navOf(BLOCKS), solids: BLOCKS, solidsSeated: BLOCKS, seatBoxes: [] };
  function blocksChanged() {
    standing.solidsSeated = [...BLOCKS, ...exhibits.flatMap((x) => x.blocks)];
    const seats = exhibits.flatMap((x) => (x.seats ?? []).map((r) => ({ ...r, room: x.room })));
    standing.nav = navOf((standing.solids = [...standing.solidsSeated, ...seats]));
    standing.seatBoxes = seats.map((r) => ({ id: r.id, room: r.room, box: new Box3(new Vector3(r.x0, 0, r.z0), new Vector3(r.x1, r.h, r.z1)) }));
  }
  const bakeDue = new Set<RoomId>();
  let bakeT: ReturnType<typeof setTimeout> | undefined;
  /** A room's floors baked again and the walk's grid made again (soon, once for all: an exhibit's rebuild drops one and
   *  puts another, a dozen at the way in). Before the first frame, baked by it (bakeDue): the way in's exhibits come in
   *  two or three tasks, and each floor was baked at the start and again for each (14 bakes for 7 floors). */
  function rebake(room: RoomId) {
    bakeDue.add(room);
    bakeT ??= setTimeout(() => {
      bakeT = undefined;
      if (!c.alive()) return;
      blocksChanged();
      if (drawn()) bakesDue();
      c.invalidate();
    }, 0);
  }
  function bakesDue() {
    for (const r of bakeDue) bakeNow(r);
    bakeDue.clear();
  }
  function bakeNow(room: RoomId) {
    const mine = exhibits.filter((e) => e.room === room);
    const blocks: Block[] = [...BLOCKS, ...mine.flatMap((e) => [...e.blocks, ...(e.seats ?? [])])];
    const pools = poolsOf(room, sh.lamps, mine);
    for (const f of floors) {
      if (f.room !== room) continue;
      const near = blocks.filter((b) => b.x1 > f.r.x0 - 8 && b.x0 < f.r.x1 + 8 && b.z1 > f.r.z0 - 8 && b.z0 < f.r.z1 + 8);
      const b = floorPixels(f.room, f.r, near, pools, { gaps: GAPS, size: BAKE });
      // (into the textures it has: the same program, no texture to warm, only its pixels sent again)
      for (const [to, from] of [[f.mat.aoMap!, b.ao], [f.mat.lightMap!, b.light]] as const) {
        (to.image.data as Uint8Array).set(from);
        to.needsUpdate = true;
      }
    }
  }
  // (their maps from the start, unbaked: baked by the first frame, with what the way in put on them)
  for (const f of floors) {
    const b = floorBlank(BAKE);
    (f.mat.aoMap = b.ao), (f.mat.lightMap = b.light), baked.push(f.mat);
    c.disposables.push(b.ao, b.light);
    bakeDue.add(f.room);
  }
  return { standing, rebake, bakesDue, dispose: () => clearTimeout(bakeT) };
}
