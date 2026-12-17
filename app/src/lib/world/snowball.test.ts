import { describe, expect, it } from 'vitest';
import { BALL_IDS, KICK_U, PUSH_SPEED, SHOVE_U, RESPAWN_MS, SPAWN_S, ballR, ballsNow, cutWalk, stackOf, stackedOf, kickPlan, kicks, pushPlan, pushes, respawnAt, rollAlong, rollAt, spawnsOn, wireS, type Ground } from './snowball.ts';
import { dist } from '#lib/math.ts';
import type { Pt } from './world.ts';
import { walkNav } from './nav.ts';
import { reachable, walkable, levelAt } from '#lib/layout/nav.ts';
import { DECOR_SLOTS, surfaceAt } from './world.ts';

/** A test island: snowy grass on x 0–600, z 0–1000; sand west of x 100; a path (dirt) along z 600; the sea past z 900;
 *  a wall at x 300–320, z 380–420; a raised tier (level 1) north of z 700 up to the sea. */
const g: Ground = {
  surface: (x, z) => (z > 900 || x < 0 || x > 600 || z < 0 ? 'sea' : x < 100 ? 'sand' : Math.abs(z - 600) < 10 ? 'dirt' : 'grass'),
  walkable: (x, z) => x >= 0 && x <= 600 && z >= 0 && z <= 900 && !(x >= 300 && x <= 320 && z >= 380 && z <= 420),
  level: (_x, z) => (z > 700 ? 1 : 0),
  reach: (x, z) => g.walkable(x, z)
};
const ball = (x: number, z: number, s = SPAWN_S) => ({ id: 'sb1', x, z, s });

describe('rolling (world/snowball.ts)', () => {
  it('grows on snowy grass by d/480, shrinks off it by d/960, never past 1', () => {
    const r = rollAlong(g, ball(200, 100), [[200, 340]]);
    expect(r.end).toBe('ok');
    expect(r.len).toBeCloseTo(240);
    expect(r.sizes.at(-1)).toBeCloseTo(SPAWN_S + 240 / 480);
    expect(r.pts.at(-1)).toEqual([200, 340]);
    // every point CHECK_U apart (15 u)
    expect(dist(r.pts[0], r.pts[1])).toBeCloseTo(15);
    const sand = rollAlong(g, ball(90, 100, 0.5), [[90, 196]]);
    expect(sand.sizes.at(-1)).toBeCloseTo(0.5 - 96 / 960);
    expect(rollAlong(g, ball(200, 100, 0.95), [[200, 500]]).sizes.at(-1)).toBe(1);
  });
  it('a small ball rolled far over sand melts away (broke)', () => {
    expect(rollAlong(g, ball(50, 10, 0.05), [[50, 300]]).end).toBe('broke');
  });
  it('stops before what blocks it (a wall), stacks on the other ball, breaks in water or off a drop', () => {
    const wall = rollAlong(g, ball(310, 300), [[310, 500]]);
    expect(wall.end).toBe('stop');
    expect(wall.pts.at(-1)![1]).toBeLessThan(380);
    const other = { id: 'sb2', x: 200, z: 300, s: 0.2 };
    const hit = rollAlong(g, ball(200, 100), [[200, 400]], other);
    expect(hit.end).toBe('stacked');
    expect(dist(hit.pts.at(-1)!, [200, 300])).toBeGreaterThanOrEqual(ballR(hit.sizes.at(-1)!) + ballR(0.2) - 1);
    // off the raised tier (level 1 → 0): broken where it fell; up onto it: stopped
    expect(rollAlong(g, ball(200, 760), [[200, 650]]).end).toBe('broke');
    expect(rollAlong(g, ball(200, 650), [[200, 760]]).end).toBe('stop');
    const sea = rollAlong(g, { id: 'sb1', x: 200, z: 880, s: 0.2 }, [[200, 950]]);
    expect(sea.end).toBe('broke');
    expect(sea.pts.at(-1)![1]).toBeGreaterThan(900);
  });
  it('rollAt: where the ball is d u along, its size there and its heading', () => {
    const r = rollAlong(g, ball(200, 100), [[200, 400]]);
    const mid = rollAt(r, 150);
    expect([mid.x, mid.z]).toEqual([200, 250]);
    expect(mid.s).toBeCloseTo(SPAWN_S + 150 / 480);
    expect(mid.yaw).toBeCloseTo(Math.PI); // (toward +z: away from the camera)
    expect(rollAt(r, 1e6).z).toBe(400);
  });
});

describe('in the way: slides, turned kicks, bounces', () => {
  /** Open snowy grass (0–600 square, level 0, sea round it) with `blocked` cells. */
  const open = (blocked: (x: number, z: number) => boolean): Ground => ({
    surface: (x, z) => (x < 0 || x > 600 || z < 0 || z > 600 ? 'sea' : 'grass'),
    walkable: (x, z) => x >= 0 && x <= 600 && z >= 0 && z <= 600 && !blocked(x, z),
    level: () => 0,
    reach: (x, z) => x >= 0 && x <= 600 && z >= 0 && z <= 600 && !blocked(x, z)
  });
  const hedge = open((x, z) => z >= 300 && z <= 310 && x >= 100 && x <= 500);
  const fence = open((x, z) => (z >= 300 && z <= 310 && x >= 100 && x <= 410) || (x >= 400 && x <= 410 && z >= 100 && z <= 310));
  const trunk = open((x, z) => x >= 300 && x <= 320 && z >= 300 && z <= 320);
  it('pushed into a hedge at 45°, it slides along it toward where it was going (stopped there); head-on or nearly, it stops', () => {
    const r = rollAlong(hedge, ball(200, 250, 0.5), [[300, 350]]);
    expect(r.end).toBe('stop');
    expect(r.len).toBeGreaterThan(100);
    expect(r.len).toBeLessThanOrEqual(Math.hypot(100, 100));
    expect(r.pts.every((p) => p[1] < 300)).toBe(true);
    expect(r.pts.at(-1)![0]).toBeGreaterThan(285);
    // on past the hedge's end, it heads on for its waypoint
    const past = rollAlong(hedge, ball(450, 250, 0.5), [[550, 350]]);
    expect(past.end).toBe('ok');
    expect(past.pts.at(-1)![1]).toBeGreaterThan(310);
    expect(rollAlong(hedge, ball(200, 250, 0.5), [[200, 350]]).end).toBe('stop');
    expect(rollAlong(hedge, ball(200, 250, 0.5), [[220, 350]]).end).toBe('stop'); // 11° off head-on: past 75° of a slide
  });
  it('into a fence\'s inside corner it stops; round a tree trunk it slides on to where it was going', () => {
    const r = rollAlong(fence, ball(330, 220), [[430, 320]]);
    expect(r.end).toBe('stop');
    expect(dist(r.pts.at(-1)!, [400, 300])).toBeLessThan(25);
    const t = rollAlong(trunk, ball(260, 270), [[360, 370]]);
    expect(t.end).toBe('ok');
    expect(dist(t.pts.at(-1)!, [360, 370])).toBeLessThan(30);
  });
  it('up against a cliff tier it slides along its foot; water and drops still break it, slide or not', () => {
    const r = rollAlong(g, ball(200, 660), [[300, 760]]);
    expect(r.end).toBe('stop');
    expect(r.pts.at(-1)![0]).toBeGreaterThan(270);
    expect(r.pts.every((p) => p[1] <= 700)).toBe(true);
    expect(rollAlong(g, ball(200, 860), [[260, 960]]).end).toBe('broke');
    expect(rollAlong(g, ball(200, 760), [[260, 650]]).end).toBe('broke');
  });
  it('a kick into a corner takes the turn that rolls farthest instead (at least 15 u); into a wall it bounces back a third of the rest', () => {
    // from outside the fence's corner, straight at it: it rolls out along the fence
    const k = kickPlan(fence, [370, 270], ball(385, 285), 1);
    expect(kickPlan(fence, [370, 270], ball(385, 285), 1)).toEqual(k);
    expect(k.roll.end).not.toBe('broke');
    expect(dist(k.roll.pts[0], k.roll.pts.at(-1)!)).toBeGreaterThanOrEqual(15);
    // head-on into the hedge from 20 u off: 15 u on, stopped, 10 u back
    const w = kickPlan(hedge, [200, 260], ball(200, 280), 1);
    expect(w.roll.end).toBe('stop');
    expect(w.roll.pts.at(-1)![1]).toBeCloseTo(285);
    expect(w.roll.len).toBeCloseTo(25);
    // a bigger ball still kicks (KICK_S 0.45: three kicks from new, not two)
    expect(kicks([200, 80], ball(200, 100, 0.4))).toBe(true);
  });
});

describe('stacking (a snowboy)', () => {
  it('the larger is the body, where it stands; the smaller the head; perfect with two large balls, the head ~90 %', () => {
    expect(stackOf({ id: 'sb1', x: 200, z: 280, s: 0.6 }, { id: 'sb2', x: 200.4, z: 300, s: 0.9 })).toEqual({ at: [200, 300], b: 90, h: 60, perfect: false });
    expect(stackOf({ id: 'sb1', x: 10, z: 20, s: 1 }, { id: 'sb2', x: 0, z: 0, s: 0.9 })).toEqual({ at: [10, 20], b: 100, h: 90, perfect: true });
    expect(stackOf({ id: 'sb1', x: 10, z: 20, s: 1 }, { id: 'sb2', x: 0, z: 0, s: 0.99 }).perfect).toBe(false);
  });
  it('a push into the other ball stacks them: the day\'s stack from the rolls, the same on every phone', () => {
    const other = { id: 'sb2', x: 200, z: 300, s: 0.9 };
    const p = pushPlan(g, [200, 85], [[200, 400]], ball(200, 100, 0.5), other);
    expect(p.roll.end).toBe('stacked');
    const at = p.roll.pts.at(-1)!, s = p.roll.sizes.at(-1)!;
    const rolls = { sb1: { at: [Math.round(at[0]), Math.round(at[1])] as Pt, s: wireS(s), end: 'stacked' as const, t: 1 } };
    const balls = [{ id: 'sb1', x: rolls.sb1.at[0], z: rolls.sb1.at[1], s: rolls.sb1.s / 100 }, other];
    expect(stackedOf(balls, rolls)).toEqual({ at: [200, 300], b: 90, h: wireS(s), perfect: false });
    expect(stackedOf(balls, {})).toBeNull();
  });
});

describe('kicks and pushes', () => {
  it('a tap on a ball within reach kicks it KICK_U away from my villager (a big one: a SHOVE_U shove); too far, no', () => {
    expect(kicks([200, 80], ball(200, 100))).toBe(true);
    expect(kicks([200, 0], ball(200, 100))).toBe(false);
    expect(kicks([200, 80], ball(200, 100, 0.5))).toBe(true);
    const shove = kickPlan(g, [200, 80], ball(200, 100, 0.5), 1);
    expect(shove.roll.pts.at(-1)![1]).toBeCloseTo(100 + SHOVE_U);
    expect(shove.ms).toBeCloseTo((SHOVE_U / PUSH_SPEED) * 1000, -1);
    const k = kickPlan(g, [200, 80], ball(200, 100), 1);
    expect(k.roll.pts.at(-1)![1]).toBeCloseTo(100 + KICK_U);
    expect(k.ms).toBeGreaterThan(0);
    // standing on it: across, the way my villager faces
    expect(kickPlan(g, [200, 100], ball(200, 100), -1).roll.pts.at(-1)![0]).toBeCloseTo(200 - KICK_U);
  });
  it('touching a ball, a tap beyond it (ahead within 60°) pushes; behind me, beside it or too far, no', () => {
    const b = ball(200, 100, 0.3);
    expect(pushes([200, 85], b, [200, 300])).toBe(true);
    expect(pushes([200, 85], b, [260, 300])).toBe(true);
    expect(pushes([200, 85], b, [200, 0])).toBe(false);
    expect(pushes([200, 85], b, [400, 90])).toBe(false);
    expect(pushes([200, 85], b, [200, 95])).toBe(false);
    expect(pushes([200, 40], b, [200, 300])).toBe(false);
  });
  it('a push: the ball ahead along the walk and past its end by its lead, my villager as far as it went, at PUSH_SPEED', () => {
    const p = pushPlan(g, [200, 85], [[200, 300]], ball(200, 100, 0.3));
    expect(p.roll.end).toBe('ok');
    expect(p.roll.pts.at(-1)![1]).toBeCloseTo(300 + ballR(0.3) + 6);
    expect(p.walk.at(-1)![1]).toBeCloseTo(85 + p.roll.len, -1);
    expect(p.ms).toBe(Math.round((p.roll.len / PUSH_SPEED) * 1000));
    // into the wall: it stops short, and my villager behind it
    const w = pushPlan(g, [310, 285], [[310, 500]], ball(310, 300, 0.3));
    expect(w.roll.end).toBe('stop');
    expect(w.walk.at(-1)![1]).toBeLessThan(w.roll.pts.at(-1)![1]);
  });
  it('cutWalk keeps the first d u of a walk', () => {
    expect(cutWalk([0, 0], [[0, 100], [100, 100]], 150)).toEqual([[0, 100], [50, 100]]);
    expect(cutWalk([0, 0], [[0, 100]], 0)).toEqual([]);
    expect(cutWalk([0, 0], [[0, 100]], 500)).toEqual([[0, 100]]);
  });
});

describe('where they lie', () => {
  it('two a day, seeded: the same on every phone, ball 1 by the slot, ≥ 90 u apart, on grass ≥ 60 u from water, clear of the finds', () => {
    const a = spawnsOn('2027-01-10', 'island-fund', g, [250, 340], [[250, 340]]);
    expect(a).toEqual(spawnsOn('2027-01-10', 'island-fund', g, [250, 340], [[250, 340]]));
    expect(a.map((b) => b.id)).toEqual([...BALL_IDS]);
    expect(dist([a[0].x, a[0].z], [250, 340])).toBeLessThanOrEqual(40);
    expect(dist([a[0].x, a[0].z], [250, 340])).toBeGreaterThanOrEqual(30);
    expect(dist([a[0].x, a[0].z], [a[1].x, a[1].z])).toBeGreaterThanOrEqual(90);
    for (const b of a) {
      expect(g.surface(b.x, b.z)).toBe('grass');
      expect(b.z).toBeLessThanOrEqual(840);
      expect(b.s).toBe(SPAWN_S);
    }
    expect(spawnsOn('2027-01-11', 'island-fund', g, [250, 340])[1]).not.toEqual(a[1]);
  });
  it('a ball rolled rests where its last roll left it; a broken one is gone RESPAWN_MS, then back new near its spawn', () => {
    const spawns = spawnsOn('2027-01-10', 'island-fund', g, [250, 340]);
    const back = (b: { id: string; x: number; z: number; s: number }, at: Pt) => respawnAt('2027-01-10', 'island-fund', g, b, at, [[400, 400]]);
    const t = 1_800_000_000_000;
    expect(ballsNow(spawns, {}, t, back)).toEqual(spawns);
    const rolled = ballsNow(spawns, { sb1: { at: [300, 500], s: 42, end: 'stop', t } }, t, back);
    expect(rolled[0]).toEqual({ id: 'sb1', x: 300, z: 500, s: 0.42 });
    const broke = { sb2: { at: [200, 880] as Pt, s: 20, end: 'broke' as const, t } };
    expect(ballsNow(spawns, broke, t + 1000, back)[1].back).toBe(t + RESPAWN_MS);
    const again = ballsNow(spawns, broke, t + RESPAWN_MS, back)[1];
    expect(again.back).toBeUndefined();
    expect(again.s).toBe(SPAWN_S);
    expect(dist([again.x, again.z], [spawns[1].x, spawns[1].z])).toBeLessThanOrEqual(240);
    expect(back(spawns[1], [200, 880])).toEqual(back(spawns[1], [200, 880]));
  });
  it('on the real island\'s winter layout: both on reachable snowy grass, ball 1 by the snowboy\'s spot', () => {
    const nav = walkNav();
    const real: Ground = { surface: surfaceAt, walkable: (x, z) => walkable(nav, x, z), level: (x, z) => levelAt(nav, x, z), reach: (x, z) => reachable(nav, x, z) };
    const slot = DECOR_SLOTS.find((s) => s.id === 'snowboy')!;
    for (const date of ['2026-12-11', '2027-01-10', '2027-02-24']) {
      const [one, two] = spawnsOn(date, 'island-fund', real, [slot.x, slot.z]);
      for (const b of [one, two]) {
        expect(surfaceAt(b.x, b.z), date).toBe('grass');
        expect(reachable(nav, b.x, b.z), date).toBe(true);
      }
      expect(dist([one.x, one.z], [slot.x, slot.z]), date).toBeLessThan(120);
    }
  });
  it('a size on the wire: 0–100', () => {
    expect([wireS(0.423), wireS(-1), wireS(2)]).toEqual([42, 0, 100]);
  });
});

describe('fields and big balls in corners (the prod island, 12-11: a ball on the crops, a big one stuck by the gym)', () => {
  /** g with a field's plots on x 200–380, z 200–320 (walkable: my villager walks among the crops). */
  const fg: Ground = { ...g, field: (x, z) => x >= 200 && x < 380 && z >= 200 && z < 320 };
  it('a ball never rolls onto a field: it slides along its edge', () => {
    const r = rollAlong(fg, ball(150, 260, 0.3), [[300, 260]]);
    expect(r.end).toBe('stop');
    expect(r.pts.every((p) => !fg.field!(p[0] + ballR(0.6), p[1]))).toBe(true);
    const slid = rollAlong(fg, ball(150, 150, 0.3), [[300, 330]]);
    expect(slid.pts.every((p) => !fg.field!(p[0], p[1]))).toBe(true);
    expect(slid.len).toBeGreaterThan(60);
  });
  it('never spawns on or beside a field', () => {
    const near: Ground = { ...fg, field: (x, z) => x >= 100 && x < 600 && z >= 0 && z < 260 };
    for (const d of ['2026-12-11', '2026-12-12', '2027-01-10']) for (const b of spawnsOn(d, 'seed', near, [250, 200]))
      for (let a = 0; a < 8; a++) expect(near.field!(b.x + Math.cos(a * Math.PI / 4) * 24, b.z + Math.sin(a * Math.PI / 4) * 24)).toBe(false);
  });
  it('one left on a plot (an older build rolled it there) is at its respawn spot at once, new', () => {
    const spawns = [ball(150, 150), { ...ball(450, 500), id: 'sb2' }];
    const rolls = { sb1: { at: [300, 260] as [number, number], s: 60, end: 'ok' as const, t: 0 } };
    const [b1] = ballsNow(spawns, rolls, 1, () => [140, 160], (p) => fg.field!(p[0], p[1]));
    expect(b1).toEqual({ id: 'sb1', x: 140, z: 160, s: SPAWN_S });
    expect(ballsNow(spawns, rolls, 1, () => [140, 160])[0]).toMatchObject({ x: 300, z: 260 });
  });
  it('a big ball in a corner: a tap from the open side shoves it out along the wall', () => {
    // the wall's west face and a block across its south end make a corner; my villager on the open side (north-west)
    const corner: Ground = { ...g, walkable: (x, z) => g.walkable(x, z) && !(x >= 260 && x <= 320 && z >= 420 && z <= 440) };
    const b = ball(285, 405, 0.6);
    const k = kickPlan(corner, [265, 385], b, 1);
    expect(k.roll.end).not.toBe('broke');
    expect(k.roll.len).toBeGreaterThanOrEqual(15);
  });
});
