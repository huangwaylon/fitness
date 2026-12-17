// The island's launch, timed (the log's `perf.boot`, once a page load): when its first frame
// was drawn, when the models were in (place() resolved), when the island first stood whole on screen (`shown`: a frame
// with nothing held back: no model loading but an effect's (fx/, the stream's floats: ambience), no program linking, no
// texture still to upload), the longest display frame meanwhile and the engine's longest frame, and how the launch was
// served (the service worker, the network). Real iPhones' numbers, not the Simulator's. No three.js here (Island3D and the engine feed it).
import { launchSw } from '#lib/ui-state/launchSw.ts';
import { log, pageHid } from '#lib/sync/log.ts';
import { bootFields } from '#lib/contract/log.ts';
import { DEVICE, localKV, readJson, type KV } from '#lib/sync/storage.ts';

/** After `shown`, the frames are watched this much longer (the follow-up frames: the shadows, the flourishes' warm-up). */
const SETTLE_MS = 1000;
/** A watch not over this long after it began (or the page came to the front) is let go, unreported (it asks for a
 *  frame each display frame while it runs). */
const WATCH_MAX_MS = 30_000;

export interface BootReport {
  /** ms since the navigation's start: the island's mount (after the ground's fields), its first frame, the models in,
   *  the island whole on screen. */
  mount: number;
  first: number;
  loaded: number;
  shown: number;
  /** The longest display frame (rAF interval, ms) from the first frame to SETTLE_MS after `shown`. */
  long: number;
  /** The engine's longest frame (its own work, the GL calls and their waits, ms) over the same span. */
  draw: number;
  /** The engine's longest frame from the models in to the island whole: the "island appears" frame. */
  appear: number;
  /** The frames from the models in to the island whole (1: all at once). */
  steps: number;
  /** Those steps by what held each back (programs linking, models loading, cards loading: the first of these): how
   *  many, and the wall ms from each to the next step; the steps' own frame ms, all told. */
  sLink: number;
  msLink: number;
  sModels: number;
  msModels: number;
  sCards: number;
  msCards: number;
  stepMs: number;
  /** The GPU programs at the watch's end. */
  progs: number;
  /** The launch's programs linked ahead (progCache.ts: the last launch's set, made after the first frame), how many of
   *  them its models' materials took, and the ms from the models in (`loaded`) to the last program linked (0: all
   *  linked by then). */
  progPre?: number;
  progHit?: number;
  prog?: number;
  /** How long the mount waited for the ground's fields (ms), and where they came from. */
  fieldsMs: number;
  fields: 'cache' | 'worker' | 'main';
  /** The service worker at the launch: controlling the page, not (yet), or none in this browser. */
  sw: 'ctl' | 'none' | 'no';
  /** Every model from a cache: no model's resource timing has a transfer size (`net`: how many have one; only what
   *  went past the worker, one it answers reads 0 even when it fetched it) and the worker fetched no room file
   *  (`swRoom`, when it answered). */
  warm: boolean;
  net: number;
  /** The models that came in after `loaded` up to `shown`, and the last of them (its name: what the island waited
   *  for); an effect's (fx/) never counted, as `shown` doesn't wait for one (things.ts holding). */
  late?: number;
  lastM?: string;
  /** That last one's fetch end (its file's resource timing: none for a room piece's) and its arrival in the scene (ms
   *  since the navigation's start): a gap is the parse, the textures, the queue, not the network. */
  lateF?: number;
  lateA?: number;
  /** The last card's art in after `loaded` up to `shown` (`lastC`: its key, what a step held back by cards waited for),
   *  its fetch end and its arrival (ms since the navigation's start; cards.ts arrivals). */
  lastC?: string;
  cardF?: number;
  cardA?: number;
  /** The page was hidden before the island's mount (sync/log.ts pageHid: a deploy's reload out of sight, its marks
   *  counting time away, not a launch in front of the player: the logs report leaves it out). */
  hid?: boolean;
  /** The page before this one died while showing the island (its alive stamp never cleared by a hide: aliveWatch). */
  crashed?: boolean;
  /** The service worker's cache entries in all as storage.use last counted them (a day old at most; persist.ts). */
  ents?: number;
  /** A deploy's new worker beside the launch (`inst`, `wait` at the start, `found` during it, at `swiMs`), and the last
   *  of the app's files begun before the mount arrived (`chunkEnd`, ms) of `chunkN` (ui-state/launchSw.ts). */
  swi?: 'inst' | 'wait' | 'found';
  swiMs?: number;
  /** The record cache's early read: its open asked → its store read whole (ms; sync/cacheEarly.ts). */
  idb?: number;
  chunkEnd?: number;
  chunkN?: number;
  /** The KTX2 textures transcoded by the report (ktx2.ts ktx2Stats.made: not read back from the texture cache). */
  tx?: number;
  /** The WebP fallbacks (ktx2.ts ktx2Stats) by the report: textures whose KTX2 couldn't be had (a fetch or transcode
   *  failure, a null, the worker given up), textures drawn from their WebP (those, and every one with `?ktx2=0`), and
   *  the transcoder's worker given up for the page (an error, or silent past its stall: every miss a WebP from then). */
  txFail?: number;
  txWebp?: number;
  txOff?: boolean;
  /** ms since the navigation's start when the record's model was first composed (week.svelte.ts dataAt; 0: not by
   *  the report): the farm's plots, the finds and the garden's crops are placed only from it. */
  data?: number;
  /** The launch's first placing: the garden's models known (`late`: placed only by a later pass, its models after
   *  `loaded`; `none`: the island has none), the record's fields in (`late`: their plants a later pass's). */
  garden?: 'first' | 'late' | 'none';
  farm?: 'first' | 'late';
  /** What the launch learnt of the deployed build (service-worker/caches.ts ShellFrom: the page always the cache;
   *  `new` the network's page another build's, taken at the next safe moment; `same` the network's this build's; `skip` no
   *  check; `cache` the network late or offline), and the check's ms from the navigation's fetch event (launch.ts Checked: since 11-23 in the
   *  background, a worker before then raced it before its answer); none: not the worker's (a first visit, no worker). */
  shell?: 'new' | 'same' | 'skip' | 'cache';
  raceMs?: number;
  /** ms from the worker's fetch event to the page's clock start (its Server-Timing `t0`; on WebKit the clock starts
   *  once the worker answers, so its race and lookups are before every mark here; negative: inside the page's clock,
   *  as on Chromium); the worker started for this navigation (`swCold`: its own start is before even that). */
  pre?: number;
  swCold?: boolean;
  /** The worker's steps before its answer (its Server-Timing `sw`: service-worker/launch.ts marked), ms: from its start
   *  to the fetch event (`swUp`, a worker started for it only), from the event to the shell's lookup (`swOwn`), to
   *  FRESH_KEY's (`swFresh`), to the answer made (`swAns`); `pre` less `swAns` is iOS's own, from the answer to the page. */
  swUp?: number;
  swOwn?: number;
  swFresh?: number;
  swAns?: number;
  /** The worker's own network fetches from its fetch event to the report, of them room files, and their KB
   *  (service-worker/launch.ts netLog: the page's transfer sizes read 0 for everything the worker answers, `net` above
   *  only counts what went past it). */
  swNet?: number;
  swRoom?: number;
  swKB?: number;
  /** The biggest of those (64 KB or more): its path's last two parts and KB (launch.ts netLog). */
  swBig?: string;
  swBigKB?: number;
}

/** A file's fetch end (ms since the navigation's start: its first resource timing), or undefined. */
const fetchEnd = (url: string): number | undefined => (globalThis.performance?.getEntriesByName?.(url, 'resource')[0] as PerformanceResourceTiming | undefined)?.responseEnd || undefined;

/** Of the models in (things.ts arrivals: name, time, file) but the effects' (fx/: `shown` waits for none), those after
 *  `loaded` up to `shown`, and the last's name (at most 40 characters, the log's token), its arrival and its file's
 *  fetch end. */
export function lateModels(ins: readonly (readonly [string, number, string?])[], loaded: number, shown: number, end = fetchEnd): Pick<BootReport, 'late' | 'lastM' | 'lateF' | 'lateA'> {
  let late = 0, last: (typeof ins)[number] | undefined;
  for (const m of ins) if (m[1] > loaded && m[1] <= shown && !m[0].startsWith('fx/')) (late++, (last = m));
  if (!last) return { late };
  const f = last[2] ? end(last[2]) : undefined;
  return { late, lastM: last[0].slice(0, 40), lateA: Math.round(last[1]), ...(f ? { lateF: Math.round(f) } : {}) };
}

/** Of the cards' arts in (cards.ts arrivals: URL, time), the last after `loaded` up to `shown`: its key (the path
 *  under art/ less its extension, at most 40 characters), its arrival and its file's fetch end. */
export function lateCards(ins: readonly (readonly [string, number])[], loaded: number, shown: number, end = fetchEnd): Pick<BootReport, 'lastC' | 'cardF' | 'cardA'> {
  let last: (typeof ins)[number] | undefined;
  for (const a of ins) if (a[1] > loaded && a[1] <= shown) last = a;
  if (!last) return {};
  const url = new URL(last[0], globalThis.location?.href ?? 'http://x/'), f = end(url.href);
  return { lastC: url.pathname.replace(/^.*?\/art\//, '').replace(/\.\w+$/, '').slice(0, 40), cardA: Math.round(last[1]), ...(f ? { cardF: Math.round(f) } : {}) };
}

const SHELLS = ['new', 'same', 'skip', 'cache'] as const;
/** The worker's steps (Server-Timing `sw`'s desc) by their perf.boot field. */
const SW_STEPS = { up: 'swUp', own: 'swOwn', fresh: 'swFresh', ans: 'swAns' } as const;
type SwStep = (typeof SW_STEPS)[keyof typeof SW_STEPS];
/** Where the launch's page came from and the race's ms, and the page's clock start (`origin`: ms since the epoch) less
 *  the worker's fetch event (the worker's Server-Timing `shell` and `t0`: service-worker/launch.ts marked); {} when the
 *  worker didn't say. */
export function shellFrom(nav: readonly PerformanceEntry[] = globalThis.performance?.getEntriesByType?.('navigation') ?? [], origin = globalThis.performance?.timeOrigin ?? 0): Pick<BootReport, 'shell' | 'raceMs' | 'pre' | 'swCold' | SwStep> {
  const st = (nav[0] as PerformanceNavigationTiming | undefined)?.serverTiming;
  const t = st?.find((x) => x.name === 'shell'), t0 = st?.find((x) => x.name === 't0');
  const d = SHELLS.find((s) => s === t?.description);
  if (!d) return {};
  const steps: Partial<Record<SwStep, number>> = {};
  for (const x of st ?? []) if (x.name === 'sw' && Object.hasOwn(SW_STEPS, x.description)) steps[SW_STEPS[x.description as keyof typeof SW_STEPS]] = Math.round(x.duration);
  return { shell: d, raceMs: Math.round(t?.duration ?? 0), ...(t0?.duration ? { pre: Math.round(origin - t0.duration), swCold: t0.description === '1' } : {}), ...steps };
}

/** The navigation's fetch event's clock as the worker said it (Server-Timing `t0`), or undefined. */
const navT0 = (nav: readonly PerformanceEntry[] = globalThis.performance?.getEntriesByType?.('navigation') ?? []): number | undefined =>
  (nav[0] as PerformanceNavigationTiming | undefined)?.serverTiming?.find((x) => x.name === 't0')?.duration || undefined;

/** The worker's network fetches since `since` (ms since the epoch), asked of it (service-worker/index.ts `net`), and
 *  what its background check of the navigation at `t0` learnt (`shell`, `raceMs`: Server-Timing says `cache` while
 *  it is on its way); {} with no worker or no answer within a second (an older worker's). */
export function swFetches(since: number, sw: ServiceWorker | null | undefined = globalThis.navigator?.serviceWorker?.controller, t0 = navT0()): Promise<Pick<BootReport, 'swNet' | 'swRoom' | 'swKB' | 'swBig' | 'swBigKB' | 'shell' | 'raceMs'>> {
  if (!sw) return Promise.resolve({});
  return new Promise((done) => {
    const ch = new MessageChannel(), timer = setTimeout(() => (ch.port1.close(), done({})), 1000);
    ch.port1.onmessage = (e: MessageEvent) => (clearTimeout(timer), ch.port1.close(), done(e.data ?? {}));
    sw.postMessage({ k: 'net', since, t0 }, [ch.port2]);
  });
}

/** The launch's programs linked ahead and its wait on links after the models were in (the engine's progStats). */
export function progsOf(s: { progPre: number; progHit: number; linkedAt: number }, loaded: number): Pick<BootReport, 'progPre' | 'progHit' | 'prog'> {
  return { progPre: s.progPre, progHit: s.progHit, prog: loaded && s.linkedAt > loaded ? Math.round(s.linkedAt - loaded) : 0 };
}

/** The service worker as the page was launched. */
export function swState(nav: Navigator | undefined = globalThis.navigator): BootReport['sw'] {
  const sw = nav?.serviceWorker;
  return !sw ? 'no' : sw.controller ? 'ctl' : 'none';
}

/** The island's models fetched over the network (a transfer size: not from a cache), and how many were fetched. */
export function modelFetches(entries: readonly { name: string; transferSize?: number }[]): { n: number; net: number } {
  let n = 0, net = 0;
  for (const e of entries) {
    if (!/\/room\/world3d\/.*\.glb/.test(e.name)) continue;
    n++;
    if ((e.transferSize ?? 0) > 0) net++;
  }
  return { n, net };
}

type Clocked = Omit<BootReport, 'progs' | 'progPre' | 'progHit' | 'prog' | 'fieldsMs' | 'fields' | 'sw' | 'warm' | 'net' | 'late' | 'lastM' | 'data' | 'garden' | 'farm'>;

/** What held a frame back from the island whole (engine.ts onDrawn), or null: nothing. */
export type BootWait = 'link' | 'models' | 'cards' | null;
const WAIT = { link: ['sLink', 'msLink'], models: ['sModels', 'msModels'], cards: ['sCards', 'msCards'] } as const;

/** The launch's clock: the engine's frames (`frame`), the page's display frames (`tick`), the marks. `done` once
 *  SETTLE_MS past `shown`; spoiled (never done) by the page hidden or the island paused meanwhile: its frames say
 *  nothing then. */
export function createBootClock(settleMs = SETTLE_MS) {
  const c: Clocked = { mount: 0, first: 0, loaded: 0, shown: 0, long: 0, draw: 0, appear: 0, steps: 0, sLink: 0, msLink: 0, sModels: 0, msModels: 0, sCards: 0, msCards: 0, stepMs: 0 };
  let lastTick = 0, done = false, spoiled = false;
  /** The last step's start and what held it. */
  let prevAt = 0, prev: BootWait = null;
  const r = (x: number) => Math.round(x);
  return {
    mount(t: number) {
      c.mount ||= r(t);
    },
    loaded(t: number) {
      c.loaded ||= r(t);
    },
    /** An engine frame drawn, `t0` → `t1`; `wait`: what held some of it back (null: nothing, the island whole). */
    frame(t0: number, t1: number, wait: BootWait) {
      if (done || spoiled) return;
      c.first ||= r(t1);
      c.draw = Math.max(c.draw, r(t1 - t0));
      if (c.loaded && !c.shown && t0 >= c.loaded) {
        c.appear = Math.max(c.appear, r(t1 - t0));
        c.steps++;
        c.stepMs = r(c.stepMs + t1 - t0);
        if (prev) c[WAIT[prev][1]] += r(t0 - prevAt);
        if (wait) c[WAIT[wait][0]]++;
        [prev, prevAt] = [wait, t0];
        if (!wait) c.shown = r(t1);
      }
    },
    /** A display frame (rAF), or the launch interrupted (`spoil`: the page hidden, the island paused). */
    tick(t: number, spoil = false) {
      if (done) return;
      if (spoil) spoiled = true;
      if (spoiled) return;
      if (lastTick && c.first) c.long = Math.max(c.long, r(t - lastTick));
      lastTick = t;
      if (c.shown && t - c.shown >= settleMs) done = true;
    },
    done: () => done,
    spoiled: () => spoiled,
    marks: (): Clocked => ({ ...c })
  };
}
export type BootClock = ReturnType<typeof createBootClock>;

/** The cache entries storage.use last counted (sync/persist.ts), or nothing. */
function cacheEnts(): Pick<BootReport, 'ents'> {
  const ents = readJson<number>(localKV(), DEVICE.cacheEnts);
  return ents ? { ents } : {};
}

/** The island's alive stamp (DEVICE.alive): set while it is shown and the page in front, cleared at a hide or pagehide,
 *  so one still set at a launch says the page before died in front (a WebContent crash, a jetsam: review T2-01).
 *  `crashed` is read once, before anything sets it; `shown()` marks the island up (the launch's first `shown`). */
export function aliveWatch(kv: KV | null, doc: Pick<Document, 'hidden' | 'addEventListener'>, win: Pick<Window, 'addEventListener'>): { crashed: boolean; shown(): void } {
  // (storage refused: no stamp, nothing reported)
  const put = (on: boolean) => {
    try {
      if (on) kv?.setItem(DEVICE.alive, '1');
      else kv?.removeItem(DEVICE.alive);
    } catch {}
  };
  let crashed = false;
  try {
    crashed = kv?.getItem(DEVICE.alive) === '1';
  } catch {}
  let up = false;
  put(false);
  doc.addEventListener('visibilitychange', () => put(up && !doc.hidden));
  win.addEventListener('pagehide', () => put(false));
  return { crashed, shown: () => ((up = true), put(!doc.hidden)) };
}
const alive = typeof document !== 'undefined' && typeof window !== 'undefined' ? aliveWatch(localKV(), document, window) : null;

/** When the page first stood in front (performance.now(): at this module's load if it was visible then, else at the
 *  first show), or null while it hasn't: a page loaded out of sight (a deploy taken at a hide) counts its resume from
 *  it (perf.resume). */
let frontAt: number | null = null;
const fronts: (() => void)[] = [];
if (typeof document !== 'undefined' && typeof performance !== 'undefined') {
  if (!document.hidden) frontAt = performance.now();
  else {
    const seen = () => {
      if (document.hidden) return;
      frontAt = performance.now();
      document.removeEventListener('visibilitychange', seen);
      fronts.splice(0).forEach((f) => f());
    };
    document.addEventListener('visibilitychange', seen);
  }
}
/** A page loaded out of sight, its island whole at `shown`, in front from `front` (both performance.now()): ms from
 *  front to the island whole (0 when it stood whole first: `shown` true), and the page's age then (perf.resume). */
export function resumeOf(front: number, shown: number): { ms: number; shown: boolean; ageS: number } {
  return { ms: Math.max(0, Math.round(shown - front)), shown: shown <= front, ageS: Math.round(front / 1000) };
}

/** A launch watched already (one a page load: back from a room, the island's mount is no launch), and a return. */
let launched = false, returned = false;
let report: BootReport | null = null;
/** The launch's report once its watch is over (the perf scripts read it: window.__world3d.boot), else null. */
export const bootReport = (): BootReport | null => report;

/**
 * The launch's watch, from the island's mount: its clock for the engine's frames and the marks, the display frames
 * counted here; at the end, the report logged (`perf.boot`) and kept. `extra()` at the end: the programs, the fields'
 * wait and source. Nothing logged when the page was hidden or the island paused meanwhile, or the watch ran past
 * WATCH_MAX_MS. A later mount (`back`: from a room, another screen) is watched the same way once a page load, its marks
 * from the mount (`perf.back`: the return's worst frame); null after that.
 */
export function watchBoot(extra: (m: Clocked) => Pick<BootReport, 'progs' | 'progPre' | 'progHit' | 'prog' | 'fieldsMs' | 'fields' | 'late' | 'lastM' | 'lateF' | 'lateA' | 'lastC' | 'cardF' | 'cardA' | 'tx' | 'txFail' | 'txWebp' | 'txOff' | 'data' | 'garden' | 'farm'>, paused: () => boolean): { clock: BootClock; stop(): void; back: boolean } | null {
  if (returned || typeof requestAnimationFrame === 'undefined') return null;
  const back = launched;
  if (back) returned = true;
  launched = true;
  // (hidden before the mount: a reload out of sight, its marks time away; the watch itself ends at a hide)
  const clock = createBootClock(), sw = swState(), hid = pageHid() || document.hidden, began = performance.now();
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVis);
  };
  const onVis = () => {
    if (!document.hidden) return;
    clock.tick(performance.now(), true);
    stop();
  };
  const loop = (t: number) => {
    // (a sheet over the island before it stood whole: no engine frame comes, so no `shown`; the watch ends there, or
    // it would ask for a frame under the sheet each display frame, e2e/sheet-idle)
    clock.tick(t, paused());
    // (the watch's own age, from its start or the page's front if it began out of sight: `t` is the page's)
    if (clock.spoiled() || t - Math.max(began, frontAt ?? began) > WATCH_MAX_MS) return stop();
    if (!clock.done()) return void (raf = requestAnimationFrame(loop));
    stop();
    if (back) {
      const { mount, first, loaded, shown, long, appear, steps } = clock.marks();
      log('perf.back', { first: first - mount, loaded: loaded - mount, shown: shown - mount, long, appear, steps, progs: extra(clock.marks()).progs });
      return;
    }
    alive?.shown();
    const { n, net } = modelFetches(performance.getEntriesByType?.('resource') ?? []);
    const shell = shellFrom(), base = { ...clock.marks(), ...extra(clock.marks()), sw, warm: n > 0 && net === 0, net, ...shell, ...(hid ? { hid } : {}), ...(alive?.crashed ? { crashed: true } : {}), ...cacheEnts(),
      ...launchSw(clock.marks().mount) };
    // (since the worker's fetch event: on WebKit before the page's clock)
    void swFetches(performance.timeOrigin - Math.max(0, shell.pre ?? 0)).then((swn) => {
      report = { ...base, ...swn, warm: base.warm && !swn.swRoom };
      log('perf.boot', bootFields(report));
    });
    // (loaded out of sight: perf.boot's marks count time away, so the wait the player had is from the page's front)
    if (hid) {
      const shownAt = base.shown;
      const said = () => frontAt !== null && log('perf.resume', resumeOf(frontAt, shownAt));
      if (frontAt !== null) said();
      else fronts.push(said);
    }
  };
  document.addEventListener('visibilitychange', onVis);
  raf = requestAnimationFrame(loop);
  return { clock, stop, back };
}
