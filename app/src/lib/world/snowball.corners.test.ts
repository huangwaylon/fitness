// The default island's corners (docs/design.md "Snowballs"): a small ball kicked into any concave corner (two blocked
// sides: an object, a cliff tier above) can be kicked out again from some spot my villager can stand on.
import { describe, expect, it } from 'vitest';
import { ballR, kickPlan, kicks, pushPlan, pushes, rollAlong, type Ball, type Ground } from './snowball.ts';
import { planTap } from '#lib/components/island/tapWalk.ts';
import type { Pt } from './world.ts';
import { setWorld, surfaceAt } from './world.ts';
import { worldOf } from './layoutWorld.ts';
import { defaultLayout } from '#lib/layout/model.ts';
import { levelAt, navOf, reachable, walkable } from '#lib/layout/nav.ts';
import { GRID } from '#lib/layout/grid.ts';

const C = 15;
const DIRS: Pt[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

describe('snowballs in the default island\'s corners', () => {
  it('no concave corner is kick-dead: some reachable spot kicks the ball out (≥ 15 u, not broken)', () => {
    const L = defaultLayout();
    setWorld(worldOf(L));
    const nav = navOf(L);
    const g: Ground = { surface: surfaceAt, walkable: (x, z) => walkable(nav, x, z), level: (x, z) => levelAt(nav, x, z), reach: (x, z) => reachable(nav, x, z) };
    const wet = (p: Pt) => ['sea', 'water'].includes(surfaceAt(p[0], p[1]));
    const blocks = (from: Pt, p: Pt) => !wet(p) && (!walkable(nav, p[0], p[1]) || levelAt(nav, p[0], p[1]) - levelAt(nav, from[0], from[1]) > 0.5);
    const corners: { p: Pt; out: Pt }[] = [];
    for (let j = 0; j < GRID.rows * 2; j++) for (let i = 0; i < GRID.cols * 2; i++) {
      const p: Pt = [GRID.x0 + (i + 0.5) * C, GRID.z0 + (j + 0.5) * C];
      if (!reachable(nav, p[0], p[1]) || surfaceAt(p[0], p[1]) !== 'grass') continue;
      const bl = DIRS.map((d) => blocks(p, [p[0] + d[0] * C, p[1] + d[1] * C]));
      for (let k = 0; k < 4; k++) if (bl[k] && bl[(k + 1) % 4]) {
        const [a, b] = [DIRS[k], DIRS[(k + 1) % 4]], n = Math.SQRT2;
        corners.push({ p, out: [-(a[0] + b[0]) / n, -(a[1] + b[1]) / n] });
      }
    }
    expect(corners.length).toBeGreaterThan(10);
    const dead: string[] = [], stuckBig: string[] = [], shoveDead: string[] = [];
    let tried = 0, spots = 0, freeSpots = 0, still = 0;
    const tile = (p: Pt) => `(${Math.round(p[0])},${Math.round(p[1])}) tile ${Math.floor((p[0] - GRID.x0) / 30)},${Math.floor((p[1] - GRID.z0) / 30)}`;
    // the spots round a ball my villager can stand on (feet e u past its radius, every 7.5°)
    const around = (b: Ball, es: number[]) => Array.from({ length: 48 }, (_, a) => es.map((e): Pt => {
      const R = ballR(b.s) + e;
      return [Math.round(b.x + Math.cos((a * Math.PI) / 24) * R), Math.round(b.z + Math.sin((a * Math.PI) / 24) * R)];
    })).flat().filter((p) => reachable(nav, p[0], p[1]));
    for (const c of corners) {
      // a ball rolled into the corner from 60 u out along its bisector, where it rests
      const start: Pt = [c.p[0] + c.out[0] * 60, c.p[1] + c.out[1] * 60];
      if (!reachable(nav, start[0], start[1])) continue;
      const r = rollAlong(g, { id: 'sb1', x: start[0], z: start[1], s: 0.25 }, [[c.p[0] - c.out[0] * 60, c.p[1] - c.out[1] * 60]]);
      if (r.end === 'broke' || r.end === 'stacked') continue;
      const at = r.pts.at(-1)!;
      tried++;
      // a small one there (0.3): kicked from every spot in reach, some kick frees it, and no kick does nothing
      const b: Ball = { id: 'sb1', x: at[0], z: at[1], s: 0.3 };
      let free = false;
      for (const from of around(b, [6, 14, 22, 30, 38])) {
        if (!kicks(from, b)) continue;
        const k = kickPlan(g, from, b, 1);
        spots++;
        if (k.roll.len < 1) still++;
        if (k.roll.len >= 15 && k.roll.end !== 'broke') (free = true), freeSpots++;
      }
      if (!free) dead.push(tile(at));
      // a big one (0.6): from some spot touching it, a tap on the ground beyond it pushes it out
      const B: Ball = { ...b, s: 0.6 };
      const pushed = around(B, [8, 16, 24]).some((from) => Array.from({ length: 24 }, (_, a): Pt => [B.x + Math.cos((a * Math.PI) / 12) * 90, B.z + Math.sin((a * Math.PI) / 12) * 90]).some((tap) => {
        const plan = pushes(from, B, tap) && planTap(nav, from, tap[0], tap[1]);
        if (!plan) return false;
        const p = pushPlan(g, from, plan.pts, B);
        return p.roll.len >= 15 && p.roll.end !== 'broke';
      }));
      if (!pushed) stuckBig.push(tile(at));
      // and as the phone lets it go: my villager can't get behind a big ball in a corner (the ground there is under its
      // tap area or a piece's), only to its open side; a tap from there shoves it out
      const open = around(B, [8, 16]).filter((p) => (p[0] - B.x) * c.out[0] + (p[1] - B.z) * c.out[1] > 0);
      if (open.length && !open.some((from) => kicks(from, B) && ((k) => k.roll.len >= 15 && k.roll.end !== 'broke')(kickPlan(g, from, B, 1)))) shoveDead.push(tile(at));
    }
    console.log(`corners ${corners.length}, balls in them ${tried}; small: kick-dead ${dead.length} ${dead.join(' ')}, kicks that free it ${freeSpots}/${spots}, do nothing ${still}; big: push-dead ${stuckBig.length} ${stuckBig.join(' ')}, shove-dead from the open side ${shoveDead.length} ${shoveDead.join(' ')}`);
    expect(tried).toBeGreaterThan(10);
    expect(dead).toEqual([]);
    expect(still).toBe(0);
    expect(stuckBig).toEqual([]);
    expect(shoveDead).toEqual([]);
  });
});
