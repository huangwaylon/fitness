// A trail view's live map state (docs/hiking.md "In-hike map"): the location watch (map/geo.ts LocWatch), the
// compass (compass.ts: the cone only, never the map's turn; on while the location is), the camera's mode (follow.ts), and hike mode (歩きはじめる … 終了: hike.ts's matching, the
// off-route hysteresis, the strip; junction.ts's fork ahead; the screen wake lock; resume.ts's place kept for a
// relaunch; notify.ts's notification, asked by 歩きはじめる's tap). Navigation only: nothing recorded, the position never leaves the phone (the counters say what was used,
// never where). Call in a component's init; `visible` from its visibilitychange, `stop` at its end.
import { LocWatch } from '../../map/geo.ts';
import type { LL } from '#lib/contract/geo.ts';
import { NOTE_MS } from '../../map/locate.svelte.ts';
import type { Prepared } from '#lib/hiking/track.ts';
import { pointAt } from '#lib/hiking/track.ts';
import { forksFresh, type NetFile } from '#lib/hiking/net.ts';
import { clearHike, readHike, writeHike, type HikeNow } from '../resume.ts';
import type { KV } from '#lib/sync/storage.ts';
import { count } from '#lib/sync/log.ts';
import { Compass, coneHalf, inaccurate, type CompassSource } from './compass.ts';
import { camToast, onPan, tapLocate, type Cam } from './follow.ts';
import { Matcher, OFF, OffRoute, SILENCE_MS, reachedOn, strip, effort, resumable, type Match } from './hike.ts';
import { headOf, nextJunction, type Junction } from './junction.ts';
import { Wake, type WakeNav } from './wake.ts';
import { HikeNote } from './notify.ts';
import type { Locale } from '#lib/i18n/index.ts';
import type { Fix, Heading, Highlight, Loc } from './engine.ts';

type Geo = ConstructorParameters<typeof LocWatch>[1];

/** In hike mode, on screen: a fix SILENCE_MS old is no longer where the hiker is (under trees, in a gorge, iOS pausing
 *  delivery): the dot greyed, the ETA counting on, the top slot saying so, looked at every LOST_TICK_MS. */
const LOST_TICK_MS = 15_000;
export type Slot = 'off' | 'toRoute' | 'lost' | 'fork' | 'back' | 'loc' | 'again' | 'compass' | 'calib' | 'notify';

/** After a turn of the direction of travel, this long (ms) without a card for the fork behind. */
const TURN_MS = 20_000;

/** Two cards giving the same way at the same fork (the way to take first, its word and name). */
const sameWay = (a: Junction, b: Junction | null) => !!b && a.fork === b.fork && a.dir === b.dir && a.br[0]?.name === b.br[0]?.name;

/** The calibration hint counted once a session (a page load). */
let calibCounted = false;

export class Live {
  fix = $state.raw<Loc | null>(null);
  locDenied = $state(false);
  cam = $state<Cam>('off');
  bearing = $state(0);
  heading = $state.raw<Heading | null>(null);
  /** The compass refused (the session's answer): following goes on without the cone, never asked again. */
  compassDenied = $state(false);
  /** The refusal's copy on screen (once, after the tap that asked). */
  compassMsg = $state(false);
  /** iOS asked for the location again (map/askAgain.ts): the once-only hint, a while. */
  locAgain = $state(false);
  calib = $state(false);
  /** A hike's notification needs the Home Screen app (an iPhone's Safari tab, once a phone: notify.ts), a while. */
  noteHint = $state(false);
  /** The 1 s label after a tap (strings.ts key). */
  toast = $state<'camFollow' | 'camOff' | null>(null);

  hiking = $state(false);
  at = $state.raw<Match | null>(null);
  /** Off the route: metres to it (to 10 m) and the line to its nearest point; `approach` while the hike has not reached
   *  the route yet (the trailhead still ahead: a neutral note, never the alert; at once when it began over 1 km off). */
  off = $state.raw<{ n: number; line: [Fix, Fix]; approach: boolean } | null>(null);
  back = $state(false);
  /** In hike mode, on screen, no fix for over SILENCE_MS: the minutes since the last one (null: fixes coming). */
  lost = $state<number | null>(null);
  /** Back on screen with the last fix older than SILENCE_MS (a lock, the app in the background): what was worked out from
   *  it (the fork card, the off banner, the arrival) not shown till a fresh fix placed on the route or off it. */
  held = $state(false);
  /** (when the last fix that told where the hiker is came: placed on the route, or good and off it) */
  private toldAt = 0;
  now = $state(Date.now());
  wake = $state(false);
  wakeOk = $state(false);

  net = $state.raw<NetFile | null>(null);
  netShown = $state(true);
  /** The fork ahead (hike mode, on the route, the reference layer shown and its forks this track's), and its drawing. */
  junction = $state.raw<Junction | null>(null);
  hl = $state.raw<Highlight | null>(null);

  private prep: () => Prepared | null;
  private std: () => number | null;
  /** The hike's start (epoch ms, its day's and the start in force: lib/hiking/start.ts scheduleOf), or null. */
  private startAt: () => number | null;
  private slug: () => string;
  private name: () => string;
  private locale: () => Locale;
  private note: Pick<HikeNote, 'start' | 'end'>;
  /** 歩きはじめる's time (kept with the place: the notification's 出発 after a relaunch). */
  private began: number | undefined;
  private kv: KV | null | undefined;
  private matcher: Matcher | null = null;
  private offr = new OffRoute();
  private eff = $state.raw<number[] | null>(null);
  /** A fix on the route since 歩きはじめる (before it, a start far off is an approach). */
  private reached = false;
  private approach = false;
  private saved: { d: number; dir: 1 | -1; t: number; r?: boolean } | null = null;
  private forks: { net: NetFile | null; p: Prepared | null; ok: boolean } = { net: null, p: null, ok: false };
  /** (when the direction of travel last turned) */
  private turnAt = 0;
  private hlKey = '';
  private hlSure = true;
  /** stop() ran (the view left): an undo of 終了 after it is nothing (no watch started again with no one to stop it). */
  private dead = false;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** On screen (visible()), since when (a return from a lock gives the watch its minute again). */
  private shown = true;
  private shownAt = Date.now();
  private ticker: ReturnType<typeof setInterval> | null = null;
  private watch: LocWatch;
  private compass: Compass;
  private wakeLock: Wake;

  constructor(o: { prep: () => Prepared | null; std: () => number | null; start?: () => number | null; slug: () => string; name?: () => string; locale?: () => Locale; geo?: Geo; ask?: ConstructorParameters<typeof LocWatch>[2]; compass?: CompassSource; wake?: WakeNav; kv?: KV | null; note?: Pick<HikeNote, 'start' | 'end'> }) {
    this.prep = o.prep;
    this.std = o.std;
    this.startAt = o.start ?? (() => null);
    this.slug = o.slug;
    this.name = o.name ?? (() => '');
    this.locale = o.locale ?? (() => 'ja');
    this.note = o.note ?? new HikeNote();
    this.kv = o.kv;
    this.watch = new LocWatch((w) => this.onFix(w), o.geo, o.ask);
    this.compass = new Compass((c) => {
      this.heading = c.state === 'on' && c.heading !== null ? { deg: c.heading, half: coneHalf(c.acc) } : null;
      this.calib = c.state === 'on' && inaccurate(c.acc);
      if (this.calib && !calibCounted) ((calibCounted = true), count('act:hike.compass.calib'));
      if ((c.state === 'denied' || c.state === 'unsupported') && !this.compassDenied) {
        count(`act:hike.compass.${c.state}`);
        this.compassDenied = true;
        if (c.state === 'denied') this.flash('compassMsg', 6000);
      }
    }, o.compass ? { source: o.compass } : {});
    this.wakeLock = new Wake((w, lost) => {
      this.wake = w.on;
      if (lost) count('act:hike.wake.lost');
    }, ...(o.wake ? [o.wake] : []));
    this.wakeOk = this.wakeLock.supported;
  }

  /** The location disc. Into 追従, the compass is asked FIRST, synchronously (iOS asks only inside the tap: no await
   *  before); off, the location and the compass stop together. */
  tap(): void {
    const next = tapLocate(this.cam, { hiking: this.hiking });
    if (next === 'off') {
      this.watch.stop();
      this.compass.stop();
      this.fix = null;
    } else {
      this.startCompass();
      this.watch.start();
    }
    this.cam = next;
    this.toast = camToast(next);
    this.flash('toast', 1000, () => (this.toast = null));
  }

  /** A one-finger pan: the camera let go. */
  pan(): void {
    this.cam = onPan(this.cam);
  }

  /** The compass on with the location (the cone): asked only inside a tap, never again once refused. */
  private startCompass(): void {
    if (!this.compassDenied) this.compass.start();
  }

  /** 歩きはじめる: hike mode on (follow, fresh fixes); `resumed`, the place a relaunch kept (resume.ts), searched from
   *  only while the time since is within the remaining route's standard time (a hike left unended: hike mode, from the
   *  first pass along). */
  startHike(resumed: HikeNow | null = null): void {
    if (this.dead) return;
    // (歩きはじめる's tap: the compass and the notification asked first, synchronously; a relaunch's resume is no tap, so
    // never asks)
    if (!resumed && !this.hiking) this.startCompass();
    const p = this.prep();
    if (!p || this.hiking) return;
    this.began = resumed ? resumed.s : Date.now();
    if (this.note.start(this.noteInfo(), resumed ? 'resume' : 'tap')) this.flash('noteHint', NOTE_MS);
    this.eff = effort(p);
    const place = resumed && resumable(p, resumed, this.std(), Date.now(), this.eff);
    this.matcher = new Matcher(p, place);
    this.offr.reset();
    // (the route reached is the hike's, kept with it: a place too old to search from is no new walk to the trailhead)
    this.reached = !!place || resumed?.r === true;
    this.approach = false;
    this.saved = resumed;
    this.hiking = true;
    count(resumed ? 'act:hike.resume' : 'act:hike.start');
    if (!resumed) this.save(0, 1, Date.now());
    this.watch.fresh(true);
    this.watch.start();
    if (this.cam !== 'follow') this.cam = 'follow';
    this.arm();
    if (this.fix && !this.watch.stale) this.onFix(this.watch);
  }

  /** A hike under way on this trail when the app was killed: hike mode back on, from where it was. */
  resumeHike(): void {
    if (this.hiking || !this.prep()) return;
    const h = readHike(this.slug(), Date.now(), this.kv);
    if (h) this.startHike(h);
  }

  /** 終了; the returned undo (the banner's 取り消す) puts hike mode back where it was: the match, its place kept, the
   *  wake switch as it was. Once the view has left (stop()), the undo does nothing. */
  endHike(): () => void {
    const was = this.hiking ? { matcher: this.matcher, eff: this.eff, reached: this.reached, approach: this.approach, saved: this.saved, wake: this.wake } : null;
    if (was) count('act:hike.end');
    this.end();
    return () => {
      if (!was || this.hiking || !was.matcher || this.dead) return;
      count('act:hike.undoEnd');
      ((this.matcher = was.matcher), (this.eff = was.eff), (this.reached = was.reached), (this.approach = was.approach), (this.saved = null));
      this.offr.reset();
      this.hiking = true;
      this.note.start(this.noteInfo(), 'undo');
      if (was.saved) this.save(was.saved.d, was.saved.dir, was.saved.t, true);
      this.watch.fresh(true);
      this.watch.start();
      this.cam = 'follow';
      if (was.wake) this.wakeLock.set(true);
      this.at = this.matcher.at;
      this.arm();
      this.findJunction();
    };
  }

  private end(): void {
    this.hiking = false;
    this.watch.fresh(false);
    this.wakeLock.set(false);
    this.matcher = null;
    this.saved = null;
    clearHike(this.kv);
    this.note.end();
    this.noteHint = false;
    this.at = null;
    this.off = null;
    this.held = false;
    this.toldAt = 0;
    this.back = false;
    this.arm();
    this.findJunction();
  }

  setWake(on: boolean): void {
    this.wakeLock.set(on);
    if (on && this.wake) count('act:hike.wake.on');
  }

  /** 参考ルート: the reference layer's file (loaded) and its toggle. */
  setNet(n: NetFile | null): void {
    this.net = n;
    this.findJunction();
  }
  toggleNet(): void {
    this.netShown = !this.netShown;
    this.findJunction();
  }

  visible(on: boolean): void {
    // (hidden, the system may end the page: the place kept now, at the time of the fix that placed it)
    const m = this.matcher;
    if (!on && this.hiking && m?.at && m.last) this.save(m.at.d, m.dir, m.last.t, true);
    this.watch.visible(on);
    this.compass.visible(on);
    this.wakeLock.visible(on);
    if (on && !this.shown) {
      this.shownAt = Date.now();
      if (this.hiking && this.watch.at && this.shownAt - this.watch.at > SILENCE_MS) ((this.held = true), (this.off = null), this.findJunction());
    }
    this.shown = on;
    this.arm();
  }

  stop(): void {
    this.dead = true;
    this.watch.dispose();
    this.compass.stop();
    this.wakeLock.set(false);
    for (const t of this.timers.values()) clearTimeout(t);
    this.arm();
  }

  /** The lost-fix check runs while hike mode is on and the map on screen (and the view lives). */
  private arm(): void {
    const want = this.hiking && this.shown && !this.dead;
    if (want && !this.ticker) this.ticker = setInterval(() => this.checkLost(), LOST_TICK_MS);
    else if (!want && this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
    if (!want) this.lost = null;
  }

  /** No fix for SILENCE_MS (counted from the last, or from the return on screen; while `held`, from the last fix that
   *  told where the hiker is, so poor fixes coming in still say so): the dot stale, `now` on (the strip's
   *  arrival from the last place, at this time), `lost` the minutes since the fix. */
  private checkLost(): void {
    const t = Date.now(), last = this.held ? this.toldAt || this.watch.at : this.watch.at;
    if (!this.hiking || !this.fix || !last || t - Math.max(last, this.shownAt) <= SILENCE_MS) return;
    if (!this.fix.stale) this.fix = { ...this.fix, stale: true };
    this.now = Math.max(this.now, t);
    this.lost = Math.floor((t - last) / 60_000);
  }

  /** Whether the forks in the net file are this track's (else lines only): hashed once a file and track. */
  get forksOk(): boolean {
    const p = this.prep(), f = this.forks;
    if (f.net !== this.net || f.p !== p) this.forks = { net: this.net, p, ok: !!(this.net && p && forksFresh(this.net, p.pts)) };
    return this.forks.ok;
  }

  /** The strip's figures (hike mode, once placed): the arrival counted from the start when that's still ahead (the
   *  car park before a 7:00 start: not from now); none while `held`. */
  strip = $derived.by(() => {
    const p = this.prep();
    const s = p && this.at ? strip(p, this.at.d, this.std(), Math.max(this.now, this.startAt() ?? -Infinity), this.eff ?? undefined) : null;
    return s && this.held ? { ...s, eta: null } : s;
  });

  /** The one top slot's content: off the route wins (an approach is a note), then the fork ahead, then the notes. */
  get slot(): Slot | null {
    if (this.off) return this.off.approach ? 'toRoute' : 'off';
    // (where the hiker was a while ago: no fork's way to give from there)
    if (this.lost !== null) return 'lost';
    return this.junction ? 'fork' : this.back ? 'back' : this.locDenied ? 'loc' : this.locAgain ? 'again' : this.compassMsg ? 'compass' : this.calib && this.heading && this.fix && !this.fix.stale ? 'calib' : this.noteHint ? 'notify' : null;
  }

  /** The fork on the way walked, and its drawing (made again only for another fork). An unsure match (two passes near:
   *  which one is a guess) gives no way: the card says the map's thick line, no names, no branch drawn. Walking the
   *  route backward, a card only TURN_MS after the turn (a fresh one is the least sure: correlated GPS error slides
   *  the match back now and then) and while the fixes' own way (Matcher.way: 40 m in 3 min) goes backward along the
   *  route with no other pass near going their way forward with another card (a hairpin's leg beside; an
   *  out-and-back's way down at its fork says the same). */
  private findJunction(): void {
    const ok = this.hiking && this.at && !this.off && !this.held && this.net && this.netShown && this.forksOk;
    let j = ok ? nextJunction(this.net!, this.at!.d, this.matcher?.dir ?? 1) : null;
    const w = j?.rev ? this.matcher!.way(this.fix?.acc ?? 0) : null;
    if (j?.rev && (this.now - this.turnAt < TURN_MS || !w?.back || (w.other !== null && !sameWay(j, nextJunction(this.net!, w.other, 1))))) j = null;
    const sure = this.matcher?.sure ?? true;
    const key = j ? `${j.fork}.${j.pass}.${j.rev}` : '';
    if (key !== this.hlKey || sure !== this.hlSure) {
      if (j && key !== this.hlKey) count('act:hike.fork');
      ((this.hlKey = key), (this.hlSure = sure));
      this.hl = j && sure ? this.highlight(j) : null;
    }
    if (j && !sure) j = { ...j, dir: null, br: [] };
    this.junction = j;
  }

  /** A fork drawn: the way to go thick (the route's own way out: its next 80 m along the way walked), the other ways'
   *  first metres grey. */
  private highlight(j: Junction): Highlight | null {
    const p = this.prep(), net = this.net;
    if (!p || !net) return null;
    const f = net.forks[j.fork], at = f.pass[j.pass].at, step = j.rev ? -10 : 10;
    return {
      take: Array.from({ length: 9 }, (_, k): LL => {
        const q = pointAt(p, at + k * step);
        return [q.lon, q.lat];
      }),
      others: j.br.filter((b) => !b.take && b.line >= 0).map((b) => headOf(net.lines[b.line].c, f.p))
    };
  }

  /** The place kept for a relaunch: every 10 m along, a turn, a minute, or now (`force`: the page hiding). */
  private save(d: number, dir: 1 | -1, t: number, force = false): void {
    const s = this.saved;
    const r = this.reached;
    if (!force && s && Math.abs(s.d - d) < 10 && s.dir === dir && !!s.r === r && t - s.t < 60_000) return;
    this.saved = { d, dir, t, r };
    writeHike({ slug: this.slug(), d, dir, t, ...(this.began && { s: this.began }), ...(r && { r: true as const }) }, this.kv);
  }

  private onFix(w: LocWatch): void {
    this.fix = w.fix ? { lon: w.fix.lon, lat: w.fix.lat, acc: w.fix.acc, ...(w.stale ? { stale: true } : {}) } : null;
    const denied = w.state === 'denied';
    if (denied && !this.locDenied) count('act:hike.loc.denied');
    this.locDenied = denied;
    if (w.again) this.flash('locAgain', NOTE_MS);
    // (refused: the camera off, so the disc's next tap asks again, not 現在地オフ; hike mode's loop never goes off)
    if (denied && !this.hiking) this.cam = 'off';
    if (!w.fix || w.stale) return;
    this.compass.place(w.fix.lat, w.fix.lon);
    const m = this.matcher;
    if (!this.hiking || !this.prep() || !m) return void (this.lost = null);
    const t = w.at || Date.now();
    this.now = t;
    const dir = m.dir;
    const { at, g, placed } = m.fix({ lon: w.fix.lon, lat: w.fix.lat, acc: w.fix.acc, t });
    // (a turn of the direction of travel: a hairpin's slide or an out-and-back's lock shows here, the place never sent)
    if (m.dir !== dir) (count('act:hike.turn'), (this.turnAt = t));
    this.at = at;
    // (the route reached (reachedOn): the count from the walk to it starts again, so 40 m from it is no alert)
    const acc = w.fix.acc, good = acc <= OFF.worstAcc;
    if (reachedOn(g.dist, acc) && !this.reached) ((this.reached = true), this.offr.reset());
    if (at) this.save(at.d, m.dir, t);
    // a start far off (the drive, the station): a neutral note till the route is reached
    if (!this.reached && w.fix.acc <= OFF.worstAcc && g.dist > OFF.farM) this.approach = true;
    const line: [Fix, Fix] = [{ lon: w.fix.lon, lat: w.fix.lat }, { lon: g.lon, lat: g.lat }];
    let off: typeof this.off = null;
    if (this.approach && !this.reached) off = { n: Math.round(g.dist / 10) * 10, line, approach: true };
    else {
      // (off before the route was ever reached, 50 m to 1 km from it: the walk to the trailhead, the same neutral note)
      const ev = this.offr.update(g.dist, acc, t);
      // (a fix worse than 100 m: its accuracy circle's near edge, never its own distance)
      if (this.offr.off) off = { n: Math.max(10, Math.round((good ? g.dist : g.dist - acc) / 10) * 10), line, approach: !this.reached };
      if (ev === 'off' && this.reached) count('act:hike.offroute');
      if (ev === 'back') (count('act:hike.back'), this.flash('back', 4000));
    }
    // (a fix telling where the hiker is: placed on the route, or off it at 100 m or better or with its whole accuracy
    // circle over 50 m off. Held from a lock, only such a one lets go; till then a poor one shows nothing worked out
    // from it, and after the minute's grace the slot says the place is old)
    if (placed || (this.offr.off && (good || g.dist - acc > OFF.minM))) ((this.held = false), (this.toldAt = t));
    if (!this.held) this.lost = null;
    this.off = this.held ? null : off;
    this.findJunction();
  }

  /** The notification's words: the trail, the locale, 歩きはじめる's time. */
  private noteInfo() {
    return { slug: this.slug(), name: this.name(), l: this.locale(), ...(this.began && { at: this.began }) };
  }

  /** A flag on for `ms` (or `done` after it). */
  private flash(key: 'compassMsg' | 'back' | 'locAgain' | 'noteHint' | 'toast', ms: number, done?: () => void): void {
    clearTimeout(this.timers.get(key));
    if (key !== 'toast') this[key] = true;
    this.timers.set(key, setTimeout(done ?? (() => (this[key as 'compassMsg' | 'back' | 'locAgain' | 'noteHint'] = false)), ms));
  }
}
