// The launch's race and its logs in the worker: the cached shell or the network's (checkShell), what each launch learnt
// and fetched (checkLog, netLog, marked), the first launch's warm-up (warmable, roomFiles).
import { isVillagerArt, isCritterArt, isDecorArt, isRoomAsset, PRECACHED_VILLAGERS } from './paths.ts';
import { isShellOf } from './caches.ts';

/** A launch online reads the network's page in the background, this long at most (ms from the fetch event), only to
 *  learn whether this build is still the deployed one (FRESH_KEY; perf.boot `shell`); the page is this version's cached
 *  shell at once, whatever it says. Till the launch round 11-23 the answer waited on it up to 400 ms (RACE_MS), which
 *  every launch on a slow network or lie-fi paid for a label: a deploy is learnt by the browser's worker update check
 *  and Kit's version check, and taken at a safe moment (ui-state/update.svelte.ts). */
export const CHECK_MS = 10_000;
/** No check at all when the network said this build was the deployed one this recently (ms; FRESH_KEY): the network's
 *  round trip saved on a quick relaunch (a third of cold opens come within minutes of a hide), a deploy in between taken
 *  at the next safe moment. */
export const FRESH_MS = 5 * 60_000;
/** The shell cache's entry saying when the network last named this build the deployed one (ms since the epoch). */
export const FRESH_KEY = '__fresh';
/** What a launch learnt of the deployed build, its page always this version's cached shell: `new` the network's page
 *  another build's (taken at the next safe moment: ui-state/update.svelte.ts); `same` the network's page this build's (confirmed);
 *  `skip` confirmed within FRESH_MS (no check); `cache` the network late (CHECK_MS), failed or offline.
 *  Till the launch review 11-21 a newer build's page in time booted (`net`) under this worker, which missed its own
 *  cache for each of the new build's chunks while the new worker installed: 48 % of launches, shown 2,343 vs 1,695 ms
 *  (no phone has said `net` since 11-25). */
type ShellFrom = 'new' | 'same' | 'skip' | 'cache';

/** Whether a navigation's network answer is a page of ours: HTML, our origin, and either the page or the SPA
 *  fallback (404.html is index.html: build script). */
const bootable = (res: Response): boolean => (res.ok || res.status === 404) && res.type === 'basic' && (res.headers.get('content-type') ?? '').includes('text/html');

export interface Checked {
  from: ShellFrom;
  /** ms from the navigation's fetch event (`t0`) to the network's whole page, or to the check given up (0: none; no
   *  answer waits on it). The network's page is the navigation preload's, asked as the navigation starts. */
  ms: number;
}
export interface Raced extends Checked {
  res: Response;
}

/** What the network's page (`net`: null offline) says if all of it is in within `checkMs` of `t0`: this build
 *  (`same`) or another (`new`); a late or unusable answer is let go (`cache`). */
export async function checkShell(net: Promise<Response | null | undefined> | null, version: string, checkMs = CHECK_MS, now: () => number = Date.now, t0 = now()): Promise<Checked> {
  if (!net) return { from: 'cache', ms: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(r, Math.max(0, checkMs - (now() - t0)), null)));
  // (the whole body: a page whose headers came but whose body never does is `cache` at CHECK_MS, review 11-14 #1)
  const read = net.then(async (r) => {
    if (!r) return null;
    if (!bootable(r)) return void r.body?.cancel().catch(() => {}), null;
    return await r.text();
  }).catch(() => null);
  const html = await Promise.race([read, late]);
  clearTimeout(timer);
  const ms = Math.round(now() - t0);
  if (html === null) return { from: 'cache', ms };
  return { from: isShellOf(html, version) ? 'same' : 'new', ms };
}

/** The launches' checks by their fetch event's clock (`t0`, the page's Server-Timing t0), the last `keep`: the page
 *  asks its own at its report (index.ts `net`; world3d/boot.ts swFetches), waiting `waitMs` at most (then `cache`, the
 *  network not in yet). */
export function checkLog(keep = 8) {
  const rows = new Map<number, Promise<Checked>>();
  return {
    add(t0: number, c: Promise<Checked>): void {
      rows.set(t0, c);
      for (const k of rows.keys()) if (rows.size > keep) rows.delete(k);
    },
    async of(t0: unknown, waitMs = 300, now: () => number = Date.now): Promise<{ shell: ShellFrom; raceMs: number } | Record<string, never>> {
      const c = typeof t0 === 'number' ? rows.get(t0) : undefined;
      if (!c) return {};
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((r) => (timer = setTimeout(r, waitMs, null)));
      const got = await Promise.race([c, late]);
      clearTimeout(timer);
      return got ? { shell: got.from, raceMs: got.ms } : { shell: 'cache', raceMs: Math.round(now() - (t0 as number)) };
    },
  };
}

/** Whether the network named this build the deployed one within FRESH_MS (FRESH_KEY's time, `at`). */
export const freshNow = (at: number | null, now = Date.now()): boolean => at !== null && now - at >= 0 && now - at < FRESH_MS;

/** A navigation's steps in the worker (ms): from its start to the fetch event (`up`), from the event to the shell's
 *  lookup (`own`) and FRESH_KEY's (`fresh`), each once it's over. */
export type Steps = { up?: number; own?: number; fresh?: number };
/** A shell's answer saying where it came from and the check's ms (Server-Timing `shell`: perf.boot's, world3d/boot.ts
 *  shellFrom; `cache` for a check still on its way, the page asks its outcome later: checkLog); with `at`, its fetch event's clock (ms since the epoch: `t0`, `desc` 1 when the worker had just started
 *  for it), the page's `pre`: on WebKit the page's clock starts only once this answer is in; and its steps (`sw`:
 *  `up`, `own`, `fresh` and `ans`, the answer made, ms from the event: perf.boot swUp, swOwn, swFresh, swAns). */
export function marked({ res, from, ms }: Raced, at?: { t0: number; cold: boolean; steps?: Steps }, now = Date.now()): Response {
  const headers = new Headers(res.headers);
  headers.append('Server-Timing', `shell;desc=${from};dur=${ms}`);
  if (at) headers.append('Server-Timing', `t0;desc=${at.cold ? 1 : 0};dur=${at.t0}`);
  if (at?.steps) for (const [k, v] of [...Object.entries(at.steps), ['ans', now - at.t0]] as const) if (v !== undefined) headers.append('Server-Timing', `sw;desc=${k};dur=${Math.max(0, Math.round(v))}`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The worker's own network fetches lately (perf.boot's `swNet`, `swRoom`, `swKB`: the page's resource timings read a
 *  transfer size of 0 for every answer the worker gives, one it fetched too): when each started, a room file or not,
 *  its bytes: its Content-Length, else the size its cache's index takes (`sized`: the room's, the art's;
 *  Pages sends the models brotli'd, with none), else 0 (never a copy of the body read for it); the last `keep`. The
 *  navigation preload isn't one (the browser's). */
/** A worker's fetch during a launch this big or more is named in perf.boot (`swBig`): what competed with the launch
 *  (the phones' first launches after a deploy fetched 465-820 KB in one request, 11-23..24, unexplained). */
export const BIG_FETCH = 64 * 1024;
/** A fetched URL as a log token (contract/log.ts isToken): its path's last two parts, a hash-like run (12+ letters and
 *  digits) as `h`, other characters as `_`, the last 40. */
export const bigFetchName = (url: string): string =>
  new URL(url, 'https://x/').pathname.split('/').filter(Boolean).slice(-2).join('/').replace(/[^A-Za-z0-9_.:/-]/g, '_').replace(/[0-9A-Za-z]{12,}/g, 'h').slice(-40) || '/';

export function netLog(keep = 600) {
  const rows: [t: number, room: boolean, bytes: number, url: string][] = [];
  return {
    track(res: Promise<Response>, url: string, t = Date.now()): Promise<Response> {
      const row: [number, boolean, number, string] = [t, isRoomAsset(url), 0, url];
      if (rows.push(row) > keep) rows.shift();
      return res.then((r) => ((row[2] = Number(r.headers.get('content-length')) || 0), r));
    },
    /** `url`'s newest fetch without a Content-Length is `bytes` long (the size its index was given). */
    sized(url: string, bytes: number): void {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i][3] === url) return void (rows[i][2] ||= bytes);
    },
    /** …and the biggest of them when BIG_FETCH or more (`swBig`: its path's last two parts, bigFetchName; `swBigKB`). */
    since(t0: number): { swNet: number; swRoom: number; swKB: number; swBig?: string; swBigKB?: number } {
      let n = 0, room = 0, b = 0, big: (typeof rows)[number] | null = null;
      for (const row of rows) {
        const [t, r, x] = row;
        if (t < t0) continue;
        n++;
        room += +r;
        b += x;
        if (x >= BIG_FETCH && x > (big?.[2] ?? 0)) big = row;
      }
      return { swNet: n, swRoom: room, swKB: Math.round(b / 1024), ...(big ? { swBig: bigFetchName(big[3]), swBigKB: Math.round(big[2] / 1024) } : {}) };
    }
  };
}

/** The most files a first launch's warm-up keeps (a cold launch to the island asks for ~370, ~250 of them these). */
export const WARM_MAX = 800;
/** The room's files of a page's `used` message (world3d/ktx2.ts usedFile: KTX2s read back from its own cache): ours,
 *  under /room/, each once, at most WARM_MAX. */
export function roomFiles(urls: readonly unknown[], origin: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (typeof u !== 'string' || out.size >= WARM_MAX) continue;
    try {
      const url = new URL(u);
      if (url.origin === origin && isRoomAsset(url.pathname)) out.add(url.href);
    } catch {
      /* not a URL */
    }
  }
  return [...out];
}
/** A first launch's files the worker keeps once it's in (the page's, fetched before it was: ui-state/swLate.ts, the
 *  `warm` message): the room's (models, KTX2 packs, the players' packs, the transcoder) and the art cached on first
 *  use, ours only, each once, at most WARM_MAX. Not the precached villager art (the install has it). */
export function warmable(urls: readonly unknown[], origin: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (typeof u !== 'string' || out.size >= WARM_MAX) continue;
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      continue;
    }
    const p = url.pathname;
    if (url.origin !== origin || PRECACHED_VILLAGERS.test(p)) continue;
    if (isRoomAsset(p) || isVillagerArt(p) || isCritterArt(p) || isDecorArt(p)) out.add(url.href);
  }
  return [...out];
}
