// Snowballs (docs/design.md "Snowballs"), after NH: two a winter day, shared by everyone, seeded on snowy grass (ball 1
// by the old snowboy's spot). A small one is kicked (a tap on it, my villager within a tile: it rolls a tile and a half
// on); touching one, a tap on the ground beyond it pushes it ahead of my villager along that walk at PUSH_SPEED. Rolling
// on snowy grass it grows (+d/480 of its size), on sand, a path or stone it shrinks (−d/960); every CHECK_U it looks at
// the ground: water or a drop of more than half a tier breaks it, anything in its way (a blocked cell, a climb) it
// slides along (stopped in a corner; a kick there turns to an open way, a short kick bounces back), and rolled into
// the other ball it stacks: a snowboy where the larger stands, the smaller on top (stackOf), both balls gone for the
// day. A broken ball is back RESPAWN_MS later (or when someone comes out of a building), somewhere near its own spawn.
// Pure: the ground comes in (Ground), the date, the seed and the rolls, so both phones work out the same balls; the
// island's chunk (island/snowballs.svelte.ts) draws and plays them.
import type { Pt } from './world.ts';
import { dayRand } from './daySeed.ts';
import { dist } from '#lib/math.ts';
import type { RollEnd } from '#lib/contract/live-protocol.ts';
import { snowboyPerfect } from '#lib/contract/snow.ts';

export const BALL_IDS = ['sb1', 'sb2'] as const;

/** A new ball's size (0–1); from KICK_S up a tap shoves it SHOVE_U at push pace instead of kicking it KICK_U. */
export const SPAWN_S = 0.2;
const KICK_S = 0.45;
/** A ball's radius (u) at size `s`: 7 u new, 18 u at its largest. */
export const ballR = (s: number): number => 4 + 14 * s;
/** A push's pace (u/s: a run is 300), a kick's, how far a kick sends it (u). */
export const PUSH_SPEED = 70;
export const KICK_SPEED = 150;
export const KICK_U = 45;
export const SHOVE_U = 30;
/** A kick stopped under KICK_MIN (u) tries these turns (°, each way); one stopped short bounces back KICK_BACK at most. */
const KICK_MIN = 15, KICK_BACK = 15;
const KICK_TURNS = [30, 45, 60, 75, 90, 105, 120, 135];
/** My villager touches a ball within its radius and this (u): a tap beyond it pushes it; a kick reaches this far. */
const TOUCH_U = 26;
const KICK_REACH = 40;
/** A ball keeps this far ahead of the pusher's feet (u, past its radius). */
const LEAD_U = 6;
/** The ground looked at every CHECK_U (u); growth per u on snow, shrinking off it. */
const CHECK_U = 15;
const GROW_U = 480, SHRINK_U = 960;
/** A drop (tiers) that breaks a ball, a climb that stops it. */
const STEP = 0.5;
/** A slide along what's in the way keeps at least this share of the step (cos 75°). */
const SLIDE_COS = Math.cos((75 * Math.PI) / 180);
/** A broken ball is back this long after (ms). */
export const RESPAWN_MS = 600_000;
/** Spawns: this far from water and from each other at least (u), ball 2 within this of ball 1, clear of the day's
 *  finds by KEEP_OFF_U, snowy grass SNOW_U all round. */
const WATER_U = 60, SNOW_U = 24, APART_U = 90, NEAR_U: readonly [number, number] = [120, 420], KEEP_OFF_U = 30;

type Surface = 'sea' | 'sand' | 'grass' | 'dirt' | 'stone' | 'water';
/** The ground as the balls read it (world.ts surfaceAt, layout/nav.ts walkable, levelAt, reachable). */
export interface Ground {
  surface(x: number, z: number): Surface;
  walkable(x: number, z: number): boolean;
  level(x: number, z: number): number;
  /** Walkable in the island's main region (a spawn must be reachable). */
  reach(x: number, z: number): boolean;
  /** A field's plot (layout/field.ts plotAt): walkable, but a ball never lies on the crops: it slides along the
   *  field's edge and never comes on it. */
  field?(x: number, z: number): boolean;
}

export interface Ball {
  id: string;
  x: number;
  z: number;
  /** Its size, 0–1. */
  s: number;
}

/** A roll worked out: the ball's centre every CHECK_U along it (its start first, where it rests last), its size at each,
 *  how far it went, how it ended. */
export interface Roll {
  pts: Pt[];
  sizes: number[];
  len: number;
  end: RollEnd;
}

const wet = (s: Surface) => s === 'sea' || s === 'water';

/** Ball `b` rolled along `way` (the points it heads for in turn, from where it is): growing and shrinking, stopped or
 *  broken where the ground says, stacked on `other` (the other ball) when it rolls into it. A step into something (a
 *  blocked cell, a climb) slides along it instead: the step's x-only or z-only part, whichever is free and keeps more
 *  of it (SLIDE_COS at least), re-aimed at the waypoint after, the leg's length in all; stopped when neither is. */
export function rollAlong(g: Ground, b: Ball, way: readonly Pt[], other?: Ball | null): Roll {
  let s = b.s, prev: Pt = [b.x, b.z], lv = g.level(b.x, b.z), len = 0;
  const pts: Pt[] = [prev], sizes = [s];
  const out = (end: RollEnd): Roll => ({ pts, sizes, len, end });
  // in the way: a blocked cell or a climb (water and drops aren't: they break it)
  // (a field by the ball's whole width: none of it over the crops, their taps free)
  const onField = (p: Pt) => !!g.field && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => g.field!(p[0] + a * ballR(s), p[1] + c * ballR(s)));
  const stuck = (p: Pt) => !wet(g.surface(p[0], p[1])) && (!g.walkable(p[0], p[1]) || onField(p) || g.level(p[0], p[1]) - lv > STEP);
  for (const to of way) {
    const seg = dist(prev, to);
    for (let used = 0; used < seg - 1e-6; ) {
      const left = dist(prev, to);
      if (left < 1e-6) break;
      const k = Math.min(CHECK_U, left, seg - used) / left, dx = (to[0] - prev[0]) * k, dz = (to[1] - prev[1]) * k;
      let p: Pt = k === 1 ? [to[0], to[1]] : [prev[0] + dx, prev[1] + dz];
      if (stuck(p)) {
        const ax: Pt = [prev[0] + dx, prev[1]], az: Pt = [prev[0], prev[1] + dz], min = Math.hypot(dx, dz) * SLIDE_COS;
        const free = (Math.abs(dx) >= Math.abs(dz) ? [ax, az] : [az, ax]).find((q) => dist(prev, q) >= min && !stuck(q));
        if (!free) return out('stop');
        p = free;
      }
      const step = dist(prev, p), ground = g.surface(p[0], p[1]);
      used += step;
      if (wet(ground)) return (pts.push(p), sizes.push(s), (len += step), out('broke'));
      const l = g.level(p[0], p[1]);
      if (lv - l > STEP) return (pts.push(p), sizes.push(s), (len += step), out('broke'));
      // into the other ball: stacked (a snowboy, the smaller on top), resting where it touched
      if (other && dist(p, [other.x, other.z]) < ballR(s) + ballR(other.s)) return out('stacked');
      s = Math.min(1, ground === 'grass' ? s + step / GROW_U : s - step / SHRINK_U);
      pts.push(p);
      sizes.push(Math.max(0, s));
      len += step;
      if (s <= 0) return out('broke');
      prev = p;
      lv = l;
    }
  }
  return out('ok');
}

/** Where a roll has the ball `d` u along it (its size there too). */
export function rollAt(r: Roll, d: number): Ball & { yaw: number } {
  let left = Math.max(0, d);
  for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], b = r.pts[i], seg = dist(a, b);
    const yaw = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    if (left <= seg || i === r.pts.length - 1) {
      const k = seg ? Math.min(1, left / seg) : 1;
      return { id: '', x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, s: r.sizes[i - 1] + (r.sizes[i] - r.sizes[i - 1]) * k, yaw };
    }
    left -= seg;
  }
  const p = r.pts[0];
  return { id: '', x: p[0], z: p[1], s: r.sizes[0], yaw: 0 };
}

/** Whether my villager at `from` touches ball `b` and a tap at `tap` is beyond it (ahead within 60°): a push. */
export function pushes(from: Pt, b: Ball, tap: Pt): boolean {
  const d = dist(from, [b.x, b.z]);
  if (d > ballR(b.s) + TOUCH_U) return false;
  const t = dist(from, tap);
  if (t <= d + 4) return false;
  if (d < 1) return true;
  const cos = ((b.x - from[0]) * (tap[0] - from[0]) + (b.z - from[1]) * (tap[1] - from[1])) / (d * t);
  return cos >= 0.5;
}

/** The first `d` u of a walk from `from` along `pts` (its waypoints after the start). */
export function cutWalk(from: Pt, pts: readonly Pt[], d: number): Pt[] {
  const out: Pt[] = [];
  let at = from, left = d;
  for (const p of pts) {
    const seg = dist(at, p);
    if (seg >= left) {
      if (left > 0.5) out.push([Math.round(at[0] + ((p[0] - at[0]) * left) / seg), Math.round(at[1] + ((p[1] - at[1]) * left) / seg)]);
      return out;
    }
    out.push(p);
    left -= seg;
    at = p;
  }
  return out;
}

/** A push: my villager at `from` walking `pts` (a tap's way, tapWalk.ts planTap) with ball `b` ahead of it. The ball
 *  heads for the walk's waypoints past it and on past its end by its lead; my villager walks as far as the ball went
 *  (its walk cut there: it stops behind a stopped ball), both at PUSH_SPEED (`ms`). */
export function pushPlan(g: Ground, from: Pt, pts: readonly Pt[], b: Ball, other?: Ball | null): { roll: Roll; walk: Pt[]; ms: number } {
  const far = dist(from, [b.x, b.z]);
  const way: Pt[] = pts.filter((p) => dist(from, p) > far + 1).map((p) => [p[0], p[1]] as Pt);
  const end = pts.at(-1) ?? from, before = way.length > 1 ? way[way.length - 2] : ([b.x, b.z] as Pt);
  const L = dist(before, end) || 1, lead = ballR(b.s) + LEAD_U;
  const past: Pt = [end[0] + ((end[0] - before[0]) / L) * lead, end[1] + ((end[1] - before[1]) / L) * lead];
  if (way.length) way[way.length - 1] = past;
  else way.push(past);
  const roll = rollAlong(g, b, way, other);
  const walk = cutWalk(from, pts, roll.len);
  return { roll, walk, ms: Math.round((roll.len / PUSH_SPEED) * 1000) };
}

/** A tap's kick: ball `b` rolls KICK_U on (a big one, KICK_S up, a SHOVE_U shove at push pace), away from my
 *  villager at `from` (straight across it, `faceX`, when on top of it). Stopped under KICK_MIN (a corner), it goes the
 *  turn of KICK_TURNS that rolls it farthest unbroken (the smaller turn on a tie); stopped short, it bounces back a
 *  third of what was left (KICK_BACK at most). The shove is what frees a big ball from a corner: my villager can't get
 *  behind it there to push it out (the ground behind is under its tap area or a piece's). */
export function kickPlan(g: Ground, from: Pt, b: Ball, faceX: number, other?: Ball | null): { roll: Roll; ms: number } {
  const big = b.s >= KICK_S, far = big ? SHOVE_U : KICK_U, pace = big ? PUSH_SPEED : KICK_SPEED;
  const d = dist(from, [b.x, b.z]);
  const [ux, uz] = d >= 1 ? [(b.x - from[0]) / d, (b.z - from[1]) / d] : [faceX < 0 ? -1 : 1, 0];
  const turned = (deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180), n = Math.sin((deg * Math.PI) / 180);
    return rollAlong(g, b, [[b.x + (ux * c - uz * n) * far, b.z + (ux * n + uz * c) * far]], other);
  };
  let roll = turned(0);
  if (roll.end === 'stop' && roll.len < KICK_MIN)
    for (const deg of KICK_TURNS.flatMap((a) => [a, -a])) {
      const r = turned(deg);
      if (r.end !== 'broke' && r.len > roll.len) roll = r;
    }
  const rest = far - roll.len;
  if (roll.end === 'stop' && rest > 1) {
    // the bounce: back the way it came in (toward my villager when it never moved)
    const n = roll.pts.length, p = roll.pts[n - 1], q: Pt = n > 1 ? roll.pts[n - 2] : [p[0] - ux, p[1] - uz];
    const L = dist(p, q) || 1, back = Math.min(KICK_BACK, rest / 3);
    const r = rollAlong(g, { id: b.id, x: p[0], z: p[1], s: roll.sizes[n - 1] }, [[p[0] + ((q[0] - p[0]) / L) * back, p[1] + ((q[1] - p[1]) / L) * back]], other);
    roll = { pts: [...roll.pts, ...r.pts.slice(1)], sizes: [...roll.sizes, ...r.sizes.slice(1)], len: roll.len + r.len, end: r.end === 'ok' ? 'stop' : r.end };
  }
  return { roll, ms: Math.round((roll.len / pace) * 1000) };
}

/** Whether a tap on ball `b` kicks (or shoves) it: my villager at `from` within reach. */
export const kicks = (from: Pt, b: Ball): boolean => dist(from, [b.x, b.z]) <= ballR(b.s) + KICK_REACH;

// ---------- where they are ----------

/** A spot a ball keeps clear of: [x, z] (KEEP_OFF_U), or [x, z, how far]. */
export type KeepOff = readonly [number, number, number?];

/** Whether a ball may lie at `p`: reachable snowy grass, WATER_U from any water, clear of `keepOff` and of `apart`. */
function fits(g: Ground, p: Pt, keepOff: readonly KeepOff[], apart: readonly Pt[]): boolean {
  if (!g.reach(p[0], p[1]) || g.surface(p[0], p[1]) !== 'grass' || g.field?.(p[0], p[1])) return false;
  // snowy grass all round it, off the fields (never on a path's or a field's edge)
  for (let a = 0; a < 8; a++) {
    const q: Pt = [p[0] + Math.cos((a * Math.PI) / 4) * SNOW_U, p[1] + Math.sin((a * Math.PI) / 4) * SNOW_U];
    if (g.surface(q[0], q[1]) !== 'grass' || g.field?.(q[0], q[1])) return false;
  }
  for (let a = 0; a < 8; a++) if (wet(g.surface(p[0] + Math.cos((a * Math.PI) / 4) * WATER_U, p[1] + Math.sin((a * Math.PI) / 4) * WATER_U))) return false;
  return keepOff.every((q) => dist(p, [q[0], q[1]]) >= (q[2] ?? KEEP_OFF_U)) && apart.every((q) => dist(p, q) >= APART_U);
}

/** The first spot that fits in rings round `c` (radius `r0` to `r1`, every 10 u), a seeded turn to start each. */
function near(g: Ground, r: () => number, c: Pt, r0: number, r1: number, keepOff: readonly KeepOff[], apart: readonly Pt[]): Pt | null {
  for (let rad = r0; rad <= r1; rad += 10) {
    const n = Math.max(1, Math.ceil((rad * Math.PI * 2) / 20)), a0 = r() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const p: Pt = [Math.round(c[0] + Math.cos(a0 + (i / n) * Math.PI * 2) * rad), Math.round(c[1] + Math.sin(a0 + (i / n) * Math.PI * 2) * rad)];
      if (fits(g, p, keepOff, apart)) return p;
    }
  }
  return null;
}

/** Today's two balls where they first lie (seeded by the date and the island's seed): ball 1 on the snowboy's spot (or
 *  the nearest that fits), ball 2 a seeded spot NEAR_U from it. `keepOff`: the day's finds (dig spots, mushrooms), and
 *  what a ball would hide under (the snowboy standing there, a goal tree's crown and its buttons). */
export function spawnsOn(date: string, seed: string, g: Ground, slot: Pt, keepOff: readonly KeepOff[] = []): Ball[] {
  const r = dayRand(date, 'snowballs', seed);
  const one = near(g, r, slot, 0, 200, keepOff, []) ?? slot;
  let two: Pt | null = null;
  for (let i = 0; i < 80 && !two; i++) {
    const a = r() * Math.PI * 2, d = NEAR_U[0] + r() * (NEAR_U[1] - NEAR_U[0]);
    const p: Pt = [Math.round(one[0] + Math.cos(a) * d), Math.round(one[1] + Math.sin(a) * d)];
    if (fits(g, p, keepOff, [one])) two = p;
  }
  two ??= near(g, r, one, APART_U, 600, keepOff, [one]) ?? [one[0], one[1] + APART_U];
  return [{ id: 'sb1', x: one[0], z: one[1], s: SPAWN_S }, { id: 'sb2', x: two[0], z: two[1], s: SPAWN_S }];
}

/** Where ball `id` comes back after it broke at `at` (seeded by both: the same on every phone), near its own spawn and
 *  APART_U from the others. */
export function respawnAt(date: string, seed: string, g: Ground, spawn: Ball, at: Pt, others: readonly Pt[], keepOff: readonly KeepOff[] = []): Pt {
  const r = dayRand(date, `snowballs|${spawn.id}|${at[0]},${at[1]}`, seed);
  return near(g, r, [spawn.x, spawn.z], 0, 240, keepOff, others) ?? [spawn.x, spawn.z];
}

/** A roll as the shared day keeps it (sync/world-day.ts BallRoll). */
interface Rolled {
  at: Pt;
  s: number;
  end: RollEnd;
  t: number;
}

/** Each ball now: where its last roll left it (`rolls`, by id: sizes 0–100), else its spawn; a broken one gone till
 *  RESPAWN_MS after (`back`), then at `respawn`'s spot new. A stacked one where it touched the other (stackedOf: both
 *  are the day's snowboy then). One left on a field's plot (`onField`: rolled there by a build before balls kept off
 *  the fields, or a field placed under it) is at `respawn`'s spot at once, new: never over the crops. */
export function ballsNow(spawns: readonly Ball[], rolls: Readonly<Record<string, Rolled>>, now: number, respawn: (b: Ball, at: Pt) => Pt, onField: (p: Pt) => boolean = () => false): (Ball & { back?: number })[] {
  return spawns.map((b) => {
    const r = rolls[b.id];
    if (!r) return b;
    if (r.end !== 'broke' && onField(r.at)) return ((p) => ({ id: b.id, x: p[0], z: p[1], s: SPAWN_S }))(respawn(b, r.at));
    if (r.end !== 'broke') return { id: b.id, x: r.at[0], z: r.at[1], s: r.s / 100 };
    if (now < r.t + RESPAWN_MS) return { ...b, back: r.t + RESPAWN_MS };
    const [x, z] = respawn(b, r.at);
    return { id: b.id, x, z, s: SPAWN_S };
  });
}

/** A size as the wire carries it (0–100). */
export const wireS = (s: number): number => Math.max(0, Math.min(100, Math.round(s * 100)));

/** A snowboy as the record keeps it (contract/snow.ts), its day aside: where it stands, the body's and the head's sizes
 *  (0–100), perfect or not. */
export interface Stack {
  at: [number, number];
  b: number;
  h: number;
  perfect: boolean;
}

/** Two balls stacked: the larger the body, where it stands; the smaller its head (NH: any sizes). */
export function stackOf(a: Ball, b: Ball): Stack {
  const [body, head] = a.s >= b.s ? [a, b] : [b, a];
  const B = wireS(body.s), H = Math.min(B, wireS(head.s));
  return { at: [Math.round(body.x), Math.round(body.z)], b: B, h: H, perfect: snowboyPerfect(B, H) };
}

/** The day's stack, if a roll ended stacked (`balls`: ballsNow's, the stacked one where it touched the other): the
 *  same on every phone that has the day's rolls. */
export function stackedOf(balls: readonly Ball[], rolls: Readonly<Record<string, Rolled>>): Stack | null {
  const id = Object.keys(rolls).find((k) => rolls[k].end === 'stacked');
  const a = id ? balls.find((b) => b.id === id) : undefined, b = balls.find((x) => x.id !== id);
  return a && b ? stackOf(a, b) : null;
}
