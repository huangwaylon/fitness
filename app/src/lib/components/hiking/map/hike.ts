// Hike mode's arithmetic (docs/hiking.md "In-hike map"), pure: where on the route a fix is (walked vs ahead), how far
// off it, the off-route banner's hysteresis, and the strip's figures (歩いた · のこり · のぼり · 到着 ごろ). Navigation only:
// nothing here is recorded; the fixes stay on the phone.
import { pointAt, segAt, type Prepared } from '#lib/hiking/track.ts';
import type { Trail } from '#lib/hiking/types.ts';
import { M_LAT, flatM, mLon } from '#lib/contract/geo.ts';
import { hasEle } from '#lib/contract/hikeTrack.ts';

type P = { lon: number; lat: number };

/** The nearest point of segment i to `q` on a local flat projection (metres): its distance, fraction and point. */
function onSeg(pr: Prepared, i: number, q: P): { dist: number; f: number; lon: number; lat: number } {
  const [ax, ay] = pr.pts[i], [bx, by] = pr.pts[i + 1];
  const k = mLon(q.lat);
  const ux = (bx - ax) * k, uy = (by - ay) * M_LAT, wx = (q.lon - ax) * k, wy = (q.lat - ay) * M_LAT;
  const L = ux * ux + uy * uy;
  const f = L > 0 ? Math.max(0, Math.min(1, (wx * ux + wy * uy) / L)) : 0;
  const dx = wx - f * ux, dy = wy - f * uy;
  return { dist: Math.hypot(dx, dy), f, lon: ax + f * (bx - ax), lat: ay + f * (by - ay) };
}

export interface Match { d: number; dist: number; lon: number; lat: number }

const at = (pr: Prepared, i: number, s: ReturnType<typeof onSeg>): Match => ({ d: pr.d[i] + s.f * (pr.d[i + 1] - pr.d[i]), dist: s.dist, lon: s.lon, lat: s.lat });

/** The route's nearest point to `q` anywhere along it (the off-route distance and its line). */
export function nearest(pr: Prepared, q: P): Match {
  let best: Match | null = null;
  for (let i = 0; i < pr.pts.length - 1; i++) {
    const s = onSeg(pr, i, q);
    if (!best || s.dist < best.dist) best = at(pr, i, s);
  }
  return best ?? { d: 0, dist: Infinity, lon: pr.pts[0][0], lat: pr.pts[0][1] };
}

/** A silence this long (ms) and a fix is no longer where the hiker is: the matcher searches the whole route at the next
 *  one (MATCH.gapMs), and live.svelte.ts greys the dot and says so in the top slot. */
export const SILENCE_MS = 60_000;

/** How the matcher looks. */
const MATCH = {
  /** The moving window: back of the last place (m). */
  back: 150,
  /** The moving window: ahead of the last place (m). */
  ahead: 600,
  /** After a silence this long (ms), the whole route searched first. */
  gapMs: SILENCE_MS,
  /** After a jump this far between fixes (m), the whole route searched first. */
  jumpM: 300,
  /** A hiker's pace on a mountain (m/s): where a silence puts them along the route. */
  pace: 3 / 3.6,
  /** The most anyone walks (m/s), plus `spare` m: how far a silence lets them go. */
  fast: 6 / 3.6,
  /** Added to `fast`'s reach (m). */
  spare: 200,
  /** The least GPS noise allowed for in a step ahead (m). */
  slack: 30,
  /** How far along the route the direction of travel is read over (m). */
  dirM: 30,
  /** A step along the route faster than this (m/s: a GPS spike, a snap to the next switchback) has no say in the
   *  direction, and a step ahead beyond it (plus the fixes' own move) is taken only when the next fix agrees. */
  spike: 12 / 3.6,
  /** Passes within this of the fix (m: a crossing, an out-and-back's two legs) make a whole-route match unsure. */
  twinM: 20,
  /** An unsure match is sure once the window has followed it this far (m). */
  sureM: 50,
  /** The fixes' own way is read over their last this many metres (m: past GPS jitter), within `wayMs`. */
  wayM: 40,
  wayMs: 180_000,
  /** A part of the route this far along from the place (m) is another pass of it (a hairpin's other leg). */
  apartM: 50
} as const;

/** How far along the route a step between two fixes `ms` apart and `m` metres apart may go in the window (farther: a
 *  drift or a short cut): a fast walker's, plus the fixes' own move or GPS noise, whichever is more. */
const reach = (ms: number, m: number) => (MATCH.spike * Math.max(0, ms)) / 1000 + Math.max(MATCH.slack, m);

/** Where a hike is when resumed (a relaunch: components/hiking/resume.ts): a distance along the route and a direction, no
 *  position; `open`, kept longer than a walker at the standard pace needed: the pace unknown, so the pass nearest
 *  ahead of it (never one behind). */
export interface Resumed { d: number; dir: 1 | -1; t: number; open?: boolean }

/** A walker this many times slower than the standard time (rests included) still on the route. */
const SLOW = 3;

/** A resumed place still worth searching from at `now`: while the time since it is within the remaining route's
 *  standard time (3 h without one) as it was; within SLOW times that, `open` (slow walkers: an out-and-back's way down
 *  stays the way down); else null (a hike left unended: the next one starts from the first pass along). */
export function resumable(pr: Prepared, r: Resumed, std: number | null, now: number, e: number[]): Resumed | null {
  const total = e.at(-1)!;
  const timed = std !== null && total > 0;
  const left = timed ? ((total - along(pr, e, r.d)) / total) * std * 60_000 : 3 * 3_600_000;
  if (now - r.t <= left) return r;
  return timed && now - r.t <= SLOW * left ? { ...r, open: true } : null;
}

/** Where along the route each fix is: a moving window around the last place (so an out-and-back's way down never
 *  snaps to the way up passing near it), the whole route searched first after a gap or a jump (the pass a walker could
 *  have reached since, nearest where their pace puts them in their direction of travel). Only accurate fixes on the
 *  route move it (`fix`); the direction of travel is the sign of the last 30 m along the route, turned only by two
 *  fixes in a row 30 m the other way. */
export class Matcher {
  /** The place last matched (null: none yet). */
  at: Match | null = null;
  /** The direction of travel along the route: 1 forward, -1 walking it backward. */
  dir: 1 | -1 = 1;
  last: { d: number; t: number; lon: number; lat: number } | null = null;
  private pr: Prepared;
  /** (where the last 30 m of progress began; the last step that counted for it; fixes in a row the other way) */
  private from: number | null = null;
  private step: { d: number; t: number } | null = null;
  private turns = 0;
  /** (an unsure match's place: null when sure) */
  private twin: number | null = null;
  /** (the window's best for the last fix when it lay ahead beyond `reach`: taken only if the next fix agrees) */
  private leap: { d: number; t: number; lon: number; lat: number } | null = null;
  /** (the place last returned) */
  private prev: Match | null = null;
  /** (resumed `open`: the first whole-route search takes the pass nearest ahead of the kept place) */
  private open = false;
  /** (the placed fixes of the last `wayMs`: their own way) */
  private trail: (P & { t: number })[] = [];
  constructor(pr: Prepared, resumed?: Resumed | null) {
    this.pr = pr;
    // a resumed place has no position: the next fix searches the whole route from it (NaN: never a "short" jump)
    if (resumed) ((this.last = { d: resumed.d, t: resumed.t, lon: NaN, lat: NaN }), (this.dir = resumed.dir), (this.open = !!resumed.open));
  }

  /** False after a whole-route search from a last place with two passes near the fix (which one is a guess: the card gives no way), till
   *  the window has followed it 50 m or a search finds one pass. */
  get sure(): boolean {
    return this.twin === null;
  }

  /** The fixes' own way over their last 40 m (null: they have not moved that far in 3 min) against the route:
   *  `back`, whether it goes more the way of the route walked backward to the place than forward to it; `other`, the
   *  place on another pass (over `apartM` along from it) within max(20 m, `acc`) of the last fix that goes their way
   *  forward, or null. Two 30 m steps back turn `dir`, but correlated GPS error slides the match back along the route
   *  now and then while the hiker walks on (the fixes then go forward again before `dir` turns back), and on a hairpin
   *  whose legs are 15 m apart a bias toward the first slides it back along that leg while the hiker walks the second
   *  forward (the fixes go the second leg's way): live.svelte.ts findJunction gives no card for the fork behind then. */
  way(acc: number): { back: boolean; other: number | null } | null {
    const q = this.trail.at(-1), d = this.at?.d;
    const p = q && this.trail.findLast((f) => flatM([f.lon, f.lat], [q.lon, q.lat]) >= MATCH.wayM);
    if (!q || !p || d === undefined) return null;
    const pr = this.pr, k = mLon(q.lat), hx = (q.lon - p.lon) * k, hy = (q.lat - p.lat) * M_LAT;
    const along = (ax: number, ay: number, bx: number, by: number) => hx * (bx - ax) * k + hy * (by - ay) * M_LAT;
    const a = pointAt(pr, d - MATCH.wayM), o = pointAt(pr, d), b = pointAt(pr, d + MATCH.wayM);
    let other: Match | null = null;
    for (let i = 0; i < pr.pts.length - 1; i++) {
      if (pr.d[i + 1] >= d - MATCH.apartM && pr.d[i] <= d + MATCH.apartM) continue;
      if (along(pr.pts[i][0], pr.pts[i][1], pr.pts[i + 1][0], pr.pts[i + 1][1]) <= 0) continue;
      const c = at(pr, i, onSeg(pr, i, q));
      if (c.dist <= Math.max(MATCH.twinM, acc) && (!other || c.dist < other.dist)) other = c;
    }
    // (the route's 40 m walked backward to the place against its 40 m walked forward to it: on a hairpin's bend the
    // fixes' last 40 m cross it, never along either leg)
    return { back: along(b.lon, b.lat, o.lon, o.lat) > along(a.lon, a.lat, o.lon, o.lat), other: other && other.d };
  }

  /** A fix from the watch: placed only when its accuracy is 100 m or better (OFF.worstAcc: a cell fix can sit on the
   *  summit) and it is on the route (within max(50 m, 2 × accuracy)), or nothing is placed yet and it is within 1 km;
   *  `g` the route's nearest point (the off-route distance and its line); `placed`, whether this fix was. */
  fix(q: P & { t: number; acc: number }): { at: Match | null; g: Match; placed: boolean } {
    const g = nearest(this.pr, q);
    const placed = placedOn(g.dist, q.acc, !this.at);
    if (placed) this.at = this.match(q, g);
    return { at: this.at, g, placed };
  }

  /** (`g`: the route's nearest point to `q`, when already found) */
  match(q: P & { t: number }, g: Match = nearest(this.pr, q)): Match {
    const last = this.last;
    let m: Match | null = null;
    const far = !last || q.t - last.t > MATCH.gapMs || !(flatM([last.lon, last.lat], [q.lon, q.lat]) <= MATCH.jumpM);
    let held = false;
    if (!far) ({ m, held } = this.window(q, last!));
    // the window lost it (off-route far, or a short cut across): the whole route if it is clearly nearer there (unsure:
    // as soon as another pass is 20 m nearer)
    const lost = !held && (!m || (this.twin === null ? m.dist > 80 && g.dist < m.dist / 2 : m.dist - g.dist > MATCH.twinM));
    if (far || lost) {
      m = this.whole(q, last ? { d: last.d, ms: q.t - last.t } : null);
      // a new place: the direction read from it
      ((this.from = null), (this.step = null), (this.turns = 0), (this.leap = null));
    } else if (this.twin !== null && Math.abs(m!.d - this.twin) >= MATCH.sureM) this.twin = null;
    this.last = { d: m!.d, t: q.t, lon: q.lon, lat: q.lat };
    while (this.trail.length && q.t - this.trail[0].t > MATCH.wayMs) this.trail.shift();
    this.trail.push({ lon: q.lon, lat: q.lat, t: q.t });
    this.travel(m!.d, q.t);
    return (this.prev = m!);
  }

  /** The direction of travel: turned by two fixes in a row 30 m along the route the other way; a step faster than
   *  anyone walks since the last that counted (a GPS spike, a snap to the next switchback) counts for nothing. */
  private travel(d: number, t: number): void {
    const st = this.step;
    if (st && Math.abs(d - st.d) > MATCH.spike * Math.max(1, (t - st.t) / 1000)) return;
    this.step = { d, t };
    if (this.from === null) return void (this.from = d);
    const s = d - this.from;
    if (Math.abs(s) < MATCH.dirM) return void (this.turns = 0);
    if (Math.sign(s) !== this.dir && ++this.turns < 2) return;
    ((this.dir = s > 0 ? 1 : -1), (this.from = d), (this.turns = 0));
  }

  /** (the moving window: a step back costs a little, so a tie near a turnaround goes forward; a step ahead a tenth of
   *  that, so on legs that overlap (out and back within 300 m of the top) the nearer pass along wins a tie. A step ahead
   *  beyond `reach` (one fix drifting toward the next switchback's leg) is taken
   *  only when the next fix agrees by the same measure (a short cut walked): till then `held`, the place stays) */
  private window(q: P & { t: number }, last: { d: number; t: number; lon: number; lat: number }): { m: Match | null; held: boolean } {
    const pr = this.pr, d0 = last.d;
    let best: Match | null = null, score = Infinity;
    for (let i = 0; i < pr.pts.length - 1; i++) {
      if (pr.d[i + 1] < d0 - MATCH.back || pr.d[i] > d0 + MATCH.ahead) continue;
      const c = at(pr, i, onSeg(pr, i, q));
      const s = c.dist + Math.max(0, d0 - c.d) * 0.2 + Math.max(0, c.d - d0) * 0.02;
      if (s < score) ((score = s), (best = c));
    }
    const leap = this.leap;
    this.leap = null;
    // (a step as long as the fixes themselves moved, plus a walker's reach, is no drift: a bus or a ropeway with a fix
    // every 20 s is followed; a leap the next fix agrees with, likewise)
    const moved = (p: { d: number; t: number; lon: number; lat: number }) => reach(q.t - p.t, flatM([p.lon, p.lat], [q.lon, q.lat]));
    if (!best || !this.prev || best.d - d0 <= moved(last) || (leap && Math.abs(best.d - leap.d) <= moved(leap))) return { m: best, held: false };
    this.leap = { d: best.d, t: q.t, lon: q.lon, lat: q.lat };
    return { m: this.prev, held: true };
  }

  /** The whole route: the candidates within 20 m of the nearest (each pass near the spot: out and back has two); from
   *  a last place `ms` ago, the one nearest where 3 km/h in the direction of travel puts them, each metre beyond what a
   *  walker could have reached (6 km/h + 200 m, either way) counted twice (resumed `open`: the one nearest ahead of
   *  it, within 150 m behind), and the match unsure when there were two or more; never placed: the first along (the
   *  hike's start). */
  private whole(q: P, from: { d: number; ms: number } | null): Match {
    const pr = this.pr;
    const segs = Array.from({ length: pr.pts.length - 1 }, (_, i) => at(pr, i, onSeg(pr, i, q)));
    const min = segs.reduce((m, s) => Math.min(m, s.dist), Infinity);
    // each pass's own nearest point: a run of near segments is one pass
    const passes: Match[] = [];
    let run: Match | null = null;
    for (const s of segs) {
      if (s.dist <= min + MATCH.twinM) run = !run || s.dist < run.dist ? s : run;
      else if (run) (passes.push(run), (run = null));
    }
    if (run) passes.push(run);
    this.twin = null;
    if (!from) return passes[0];
    const s = Math.max(0, from.ms) / 1000, reach = s * MATCH.fast + MATCH.spare, aim = from.d + this.dir * s * MATCH.pace;
    const behind = (p: Match) => this.dir * (p.d - from.d) < -MATCH.back;
    const open = this.open && passes.some((p) => !behind(p));
    this.open = false;
    const cost = open ? (p: Match) => (behind(p) ? Infinity : Math.abs(p.d - from.d)) : (p: Match) => Math.abs(p.d - aim) + Math.max(0, Math.abs(p.d - from.d) - reach);
    const m = passes.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    if (passes.length > 1) this.twin = m.d;
    return m;
  }
}

/** The off-route banner's rules (spec R4): off after `fixes` plainly off (plainlyOff) within `winMs` spanning `ms` (a
 *  count older than that expires: lone spikes minutes apart never add up; good fixes a minute apart still raise it); a
 *  fix plainly on (plainlyOn) restarts the count; in between (110 m off at 60 m) neither, and a poor fix (worse than
 *  50 m) plainly on is in between too while the count holds a good one (under trees the accuracy flips 10/60 m: a
 *  60 m fix 70 m off never wipes the 10 m fixes' count; with no good fix counted it still restarts it, so a run of
 *  poor fixes alone raises nothing a good one wouldn't have). Back at once by one fix under `backM` at `sureAcc` or
 *  better, else by `ms` of fixes within `nearM` at `sureAcc` or better, a poorer one counting `sureAcc` / its
 *  accuracy of its time (a 100 m fix a fifth: an iPhone's fixes come every second with errors correlated over half a
 *  minute, so three poor fixes near the line in 20 s are one excursion of the error, not a hiker back), a fix beyond
 *  `farK` × its accuracy (and `minM`) taking back twice its time, a fix plainly off all of it. Over `farM` from the
 *  route before ever on it: an approach (live.svelte.ts: a neutral note, not the alert). */
export const OFF = {
  /** The least distance off that counts (m), and the circle's near edge beyond which any fix is plainly off. */
  minM: 50,
  /** At 100 m or better, off beyond accK × the accuracy (when that is over minM). */
  accK: 2,
  /** Fixes plainly off counted to raise the banner (back is by time: `ms`). */
  fixes: 3,
  /** The counted fixes span at least this (ms); while off, this long within nearM at sureAcc or better is back. */
  ms: 20_000,
  /** A counted fix older than this (ms) expires. */
  winMs: 120_000,
  /** At 50–100 m accuracy, plainly on within poorK × the accuracy. */
  poorK: 1.8,
  /** While off, only a fix within this (m, at 100 m or better) counts toward back: a trail 30–40 m beside the drawn
   *  line never keeps the banner up; a false "back" is the worse error, so 40–50 m keeps it. */
  nearM: 40,
  /** While off, one fix under this (m) at `sureAcc` or better is back at once. */
  backM: 30,
  /** The accuracy (m) a fix must have to say back alone, and to count its whole time toward back. */
  sureAcc: 20,
  /** While off, a fix beyond farK × its accuracy (and minM) counts against back. */
  farK: 1.5,
  /** The most of the time since the previous fix (ms) one fix counts toward back. */
  stepMs: 5_000,
  /** The worst accuracy (m) that places a fix or says it is on the route (a cell fix can sit on the summit). */
  worstAcc: 100,
  /** Over this from the route (m) before ever on it: an approach; the first fix placed only within it. */
  farM: 1000
} as const;

/** A fix the matcher places (Matcher.fix): 100 m or better and within max(50 m, 2 × accuracy) of the route, or, nothing
 *  placed yet (`first`), within 1 km. */
function placedOn(dist: number, acc: number, first: boolean): boolean {
  return acc <= OFF.worstAcc && dist <= (first ? OFF.farM : Math.max(OFF.minM, OFF.accK * acc));
}

/** Plainly on the route (OffRoute: the count restarts): at 50 m or better whatever is not plainly off (45 m at 10 m),
 *  at 50–100 m within poorK × the accuracy. */
function plainlyOn(dist: number, acc: number): boolean {
  return acc <= OFF.worstAcc && dist <= (acc <= OFF.minM ? Math.max(OFF.minM, OFF.accK * acc) : OFF.poorK * acc);
}

/** Plainly off the route (OffRoute: counted): over 50 m even from the accuracy circle's near edge, whatever the
 *  accuracy, or beyond max(50 m, 2 × accuracy) at 100 m or better. */
function plainlyOff(dist: number, acc: number): boolean {
  return dist - acc > OFF.minM || (acc <= OFF.worstAcc && dist > Math.max(OFF.minM, OFF.accK * acc));
}

/** The route reached (live.svelte.ts: the walk to it over): a fix plainly on it, its whole accuracy circle within
 *  100 m, or within max(50 m, 2 × accuracy) at 50 m or better; at 100 m or better either way. */
export function reachedOn(dist: number, acc: number): boolean {
  return acc <= OFF.worstAcc && (dist + acc <= 2 * OFF.minM || (acc <= OFF.minM && dist <= Math.max(OFF.minM, OFF.accK * acc)));
}

export class OffRoute {
  off = false;
  /** (while on: the fixes counted toward off, `good` at 50 m or better) */
  private hits: { t: number; good: boolean }[] = [];
  /** (while off: the time counted toward back, ms) */
  private near = 0;
  /** (the previous fix's time) */
  private prev: number | null = null;

  /** A fix's distance from the route: 'off' or 'back' when the state flips, else null. */
  update(dist: number, acc: number, t: number): 'off' | 'back' | null {
    const step = this.prev === null ? 0 : Math.min(OFF.stepMs, Math.max(0, t - this.prev));
    this.prev = t;
    const out = plainlyOff(dist, acc);
    if (this.off) {
      // (one 150 m off at 100 m accuracy is "on" for the count up, never evidence of being back, and one at 45 m comes
      // now and then from a hiker truly 55–70 m off: only fixes within 40 m count)
      if (out) return ((this.near = 0), null);
      if (acc > OFF.worstAcc) return null;
      if (acc <= OFF.sureAcc && dist < OFF.backM) return (this.reset(), 'back');
      if (dist <= OFF.nearM) this.near += step * Math.min(1, OFF.sureAcc / acc);
      else if (dist > Math.max(OFF.minM, OFF.farK * acc)) this.near = Math.max(0, this.near - 2 * step);
      return this.near >= OFF.ms ? (this.reset(), 'back') : null;
    }
    const held = acc > OFF.minM && this.hits.some((h) => h.good && t - h.t <= OFF.winMs);
    if (plainlyOn(dist, acc) && !held) return ((this.hits = []), null);
    if (!out) return null;
    this.hits = this.hits.filter((h) => t - h.t <= OFF.winMs);
    this.hits.push({ t, good: acc <= OFF.minM });
    if (this.hits.length < OFF.fixes || t - this.hits[0].t < OFF.ms) return null;
    this.reset();
    this.off = true;
    return 'off';
  }

  reset(): void {
    this.off = false;
    this.hits = [];
    this.near = 0;
  }
}

/** The trail's standard time (minutes): a walked record's 標準タイム, else its time as written ('3 h 17 min',
 *  '~3 h 30 min'; a range '10 – 13 h' its longer end: the arrival never promised early); null when none reads. */
export function standardMin(t: Pick<Trail, 'time' | 'walked'>): number | null {
  if (t.walked?.standard) {
    const [h, m] = t.walked.standard.split(':').map(Number);
    if (Number.isFinite(h) && Number.isFinite(m)) return h * 60 + m;
  }
  const s = t.time ?? '';
  const range = s.match(/(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)\s*h/);
  if (range) return Math.round(+range[2] * 60);
  const h = s.match(/(\d+(?:\.\d+)?)\s*h/), m = s.match(/(\d+)\s*min/);
  if (!h && !m) return null;
  return Math.round((h ? +h[1] : 0) * 60 + (m ? +m[1] : 0));
}

/** Each point's cumulative effort along the route (hours of a DIN 33466 walker: 4 km/h on the flat, 300 m/h up, 500 m/h
 *  down): the standard time is spread over the route by it, so a climb left weighs more than a descent. */
export function effort(pr: Prepared): number[] {
  const e = [0];
  for (let i = 1; i < pr.pts.length; i++) {
    const dz = pr.pts[i][2] - pr.pts[i - 1][2];
    e.push(e[i - 1] + (pr.d[i] - pr.d[i - 1]) / 4000 + (dz > 0 ? dz / 300 : -dz / 500));
  }
  return e;
}

/** A value of a per-point series at distance D (linear between points). */
function along(pr: Prepared, s: number[], D: number): number {
  const x = Math.max(0, Math.min(pr.total, D));
  const i = Math.min(segAt(pr, x), pr.d.length - 2);
  const seg = pr.d[i + 1] - pr.d[i];
  return s[i] + (seg > 0 ? (x - pr.d[i]) / seg : 0) * (s[i + 1] - s[i]);
}

/** Climb left from D to the end (m): every rise of the track's elevations as they are (not smoothed). */
export function climbLeft(pr: Prepared, D: number): number {
  let up = 0, prev = pointAt(pr, D).ele;
  for (let i = 0; i < pr.pts.length; i++) {
    if (pr.d[i] <= D) continue;
    const z = pr.pts[i][2];
    if (z > prev) up += z - prev;
    prev = z;
  }
  return up;
}

export interface Strip {
  /** Walked along the route and left to its end (m). */
  walked: number;
  left: number;
  /** Climb left (m). */
  up: number;
  /** 山頂 while the summit is ahead (not at either end), else ゴール; its clock time (epoch ms), null without a standard time. */
  goal: 'summit' | 'goal';
  eta: number | null;
  /** The track says no heights (contract/hikeTrack.ts hasEle): its climb unknown, its time spread by distance alone. */
  noEle: boolean;
}

/** Whether a track says its heights (found once a track). */
const eleOf = new WeakMap<Prepared, boolean>();
function elevated(pr: Prepared): boolean {
  let e = eleOf.get(pr);
  if (e === undefined) eleOf.set(pr, (e = hasEle(pr.pts.map((p) => p[2]))));
  return e;
}

/** The highest point's distance along (found once a track: the strip asks each fix). */
const tops = new WeakMap<Prepared, number>();
function summitOf(pr: Prepared): number {
  let d = tops.get(pr);
  if (d === undefined) {
    let top = 0;
    pr.pts.forEach((p, i) => p[2] > pr.pts[top][2] && (top = i));
    tops.set(pr, (d = pr.d[top]));
  }
  return d;
}

/** The strip at distance D along, now `now` (the standard time scaled by the effort left: R13, no pace adjustment yet). */
export function strip(pr: Prepared, D: number, std: number | null, now: number, e: number[] = effort(pr)): Strip {
  const summitD = summitOf(pr);
  const summit = summitD > D + 30 && summitD > 150 && pr.total - summitD > 150;
  const target = summit ? summitD : pr.total;
  const total = e.at(-1)!;
  const eta = std === null || total <= 0 ? null : now + ((along(pr, e, target) - along(pr, e, D)) / total) * std * 60_000;
  return { walked: D, left: Math.max(0, pr.total - D), up: climbLeft(pr, D), goal: summit ? 'summit' : 'goal', eta, noEle: !elevated(pr) };
}
