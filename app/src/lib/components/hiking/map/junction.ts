// The junction card and the fork highlight (docs/hiking.md "In-hike map"), pure: from a trail's net file (lib/hiking/
// net.ts, OSM), where along the route the phone is and which way along it the hiker walks, the next fork ahead (within
// 150 m; every fork the file has is one to ask about: the build kept only those R12 lets through, a footpath off the
// route or the route's own three ways at a summit's spur, lib/hiking/netBuild.ts), which way to go there, and its
// branches' names. Walking the route backward (turned back), the fork is the one behind on the route, entered
// by the route's way out, and the way to go is the way the route came in. The direction is the ROUTE's (R1): the
// bearing into the fork against each branch's bearing out of it (both from the file, measured 20–30 m along), never
// the compass; a word (右 / 左 / まっすぐ) only when the route's branch stands more than 45° from every other way out
// and no other way out would get the same word, else the names alone and the map's highlighted branch.
import type { NetFile, NetFork } from '#lib/hiking/net.ts';
import { flatM } from '#lib/contract/geo.ts';
import { turn } from './compass.ts';
import type { LL } from '#lib/contract/geo.ts';

const JUNCTION = { ahead: 150, behind: 15, apart: 45, straight: 30, arrive: 60 } as const;

export type Dir = 'right' | 'left' | 'straight';
interface Branch { name: string | null; dir: Dir | null; take: boolean; line: number }
export interface Junction {
  fork: number;
  /** Its pass (an index in the fork's `pass`). */
  pass: number;
  /** Walking the route backward. */
  rev: boolean;
  /** Metres to it along the way walked (negative just past it). */
  to: number;
  /** The way to go (a word only when it stands clear of the others). */
  dir: Dir | null;
  /** The ways out (the arrival's way left off), the one to take first. */
  br: Branch[];
}

export const dirOf = (rel: number): Dir => (Math.abs(rel) <= JUNCTION.straight ? 'straight' : rel > 0 ? 'right' : 'left');

/** The route's branch a pass arriving at `inDeg` came in by (nearest behind it, within 60°), or -1. */
function arrival(f: NetFork, inDeg: number, take: number): number {
  const back = (inDeg + 180) % 360;
  let arrive = -1, best = Infinity;
  f.br.forEach((b, i) => {
    if (i === take || b.line !== -1) return;
    const off = Math.abs(turn(back, b.deg));
    if (off < best) ((best = off), (arrive = i));
  });
  return best <= JUNCTION.arrive ? arrive : -1;
}

/** The junction for a pass, walked forward or backward (`rev`): the way to go and the names (each branch's word only
 *  when it stands clear too); backward with no way in to tell, null. */
export function junctionAt(net: NetFile, fi: number, pi: number, d: number, rev = false): Junction | null {
  const f = net.forks[fi], s = f.pass[pi];
  // backward: in by the route's way out, out by the way it came in
  let inDeg = s.inDeg, take = s.take;
  if (rev) {
    take = arrival(f, s.inDeg, s.take);
    if (take < 0) return null;
    inDeg = (f.br[s.take].deg + 180) % 360;
  }
  const arrive = arrival(f, inDeg, take);
  const ids = f.br.map((_, i) => i).filter((i) => i !== arrive);
  // a word only when the way stands > 45° from every other AND no other way would get the same word (the route −40°
  // and a footpath −90°: both 左, so neither has one)
  const word = (i: number) => dirOf(turn(inDeg, f.br[i].deg));
  const clear = (i: number) => ids.every((j) => j === i || (Math.abs(turn(f.br[i].deg, f.br[j].deg)) > JUNCTION.apart && word(j) !== word(i)));
  const br = ids
    .map((i): Branch => {
      const b = f.br[i];
      return { name: b.n ?? (b.line >= 0 ? (net.lines[b.line].n ?? null) : null), dir: clear(i) ? word(i) : null, take: i === take, line: b.line };
    })
    .sort((a, b) => Number(b.take) - Number(a.take));
  return { fork: fi, pass: pi, rev, to: rev ? d - s.at : s.at - d, dir: clear(take) ? word(take) : null, br };
}

/**
 * The next fork on the way walked from distance d along the route (`dir` -1: walking it backward), within 150 m, or
 * null. One just passed (up to 15 m: a fix's jitter at the fork) is kept only while no fork is within 30 m ahead: two
 * forks 9-14 m apart (美ヶ原, 富士山 吉田) showed the first's way till the hiker was past the second (R9c M19). A pass
 * with no card (walked backward, its way in not told) gives way to the next. Before 12-10 a fork needed an OSM footpath
 * off it, which hid the summit spurs the build keeps on purpose (赤城 黒檜山 / 駒ヶ岳, 富士山's 上り / 下り: R9c M18).
 */
export function nextJunction(net: NetFile, d: number, dir: 1 | -1 = 1): Junction | null {
  const ahead: { fi: number; pi: number; to: number }[] = [], passed: typeof ahead = [];
  for (const [fi, f] of net.forks.entries())
    for (const [pi, s] of f.pass.entries()) {
      const to = dir * (s.at - d);
      if (to < -JUNCTION.behind || to > JUNCTION.ahead) continue;
      (to >= 0 ? ahead : passed).push({ fi, pi, to });
    }
  ahead.sort((a, b) => a.to - b.to);
  passed.sort((a, b) => b.to - a.to);
  const nearAhead = ahead.length > 0 && ahead[0].to <= 2 * JUNCTION.behind;
  for (const c of nearAhead ? [...ahead, ...passed] : [...passed, ...ahead]) {
    const j = junctionAt(net, c.fi, c.pi, d, dir < 0);
    if (j) return j;
  }
  return null;
}


/** A line's first `len` metres from its end nearer `p` (the fork's other ways, greyed). */
export function headOf(c: LL[], p: LL, len = 80): LL[] {
  const pts = flatM(c[0], p) <= flatM(c.at(-1)!, p) ? c : [...c].reverse();
  const out: LL[] = [pts[0]];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const s = flatM(pts[i - 1], pts[i]);
    if (run + s >= len) {
      const f = (len - run) / s;
      out.push([pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1])]);
      return out;
    }
    run += s;
    out.push(pts[i]);
  }
  return out;
}
