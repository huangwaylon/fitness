// Stale-build recovery: after a deploy, a PWA left resident still runs the old build. Its lazy chunks
// (きろく, the harvest) can 404, and a remembered rejected import() would fail forever. A chunk that isn't fetched
// forgets the import and, when the deployed build is a newer one, reloads once into it (Safari also keeps a failed
// import for the page's life, so only a reload retries it); a detected new version is taken at a safe moment (ui-state/update.svelte.ts). Each
// only once the new build's service worker controls the page, so the reload is its shell, not the old one again. Not
// on a page that is leaving: Safari fails every load of a page navigating away, and the reload then took the
// navigation over (back to this page); leaving, version.json isn't fetched either.
// The send queue and the key live in storage, so a reload loses nothing but an open sheet.

import { version } from '$app/env';
import { leavingNow, log, markLeaving, persistLog } from '#lib/sync/logLite.ts';
import { quiet } from '#lib/quiet.ts';
import { toasts } from './toast.svelte.ts';
import { t } from '#lib/i18n/index.ts';
import { SESSION, sessionKV } from '#lib/sync/storage.ts';

/** One automatic reload per this window: a build that still fails after reloading shows its error instead of looping. */
export const RELOAD_WINDOW_MS = 30_000;

/** Reloads the page unless it already reloaded itself in the last RELOAD_WINDOW_MS. Returns whether it did. `why`: the
 *  log's `app.reload` (written before the page goes: a reload fires no hidden event). */
export function safeReload(now = Date.now(), why: Why = 'other'): boolean {
  const kv = sessionKV();
  try {
    if (!kv || now - Number(kv.getItem(SESSION.reloadAt) ?? 0) < RELOAD_WINDOW_MS) return false;
    kv.setItem(SESSION.reloadAt, String(now));
  } catch {
    return false; // no storage: no loop guard, so no automatic reload
  }
  reloadNow(why);
  return true;
}

/** A retry that failed again (`tries` > 0: the player's もう一度), online: resolves true when it reloaded the page.
 *  Into a newer deployed build whatever failed (reloadUnlessLeaving). With this build still the deployed one, only for
 *  a module (`module`: a lazy chunk, Lazy.svelte, lazySheet): WebKit keeps a failed import for the page's life, so a
 *  chunk not precached (the wedding board's, すごろく's, English Study's, the scanner's) that failed on a weak signal
 *  fails at every もう一度 till the app is killed, and only a reload asks again. A data fetch (a bank, a deck file)
 *  never reloads then: asking again is enough, and two failed loads on a weak signal reloaded the whole app under
 *  the player. The one rule for every もう一度. */
export async function reloadOnRepeat(tries: number, o: { module?: boolean; deployedNow?: () => Promise<string | null> } = {}): Promise<boolean> {
  if (tries <= 0 || !navigator.onLine) return false;
  if (await reloadUnlessLeaving(o.deployedNow)) return true;
  return !!o.module && !leavingNow() && navigator.onLine && safeReload(Date.now(), 'chunk');
}

/** Whether this engine keeps a failed import() for the page's life (WebKit: Safari and every iOS browser): there an
 *  import asked again in place fails the same, and only a reload asks again (reloadOnRepeat). */
export const keepsFailedImports = (): boolean => /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

/** A chunk a tap asked for didn't load (a sheet's: Lazy's `floating`, lazySheet): on a repeat online the page reloaded
 *  into a newer build (reloadOnRepeat), else the island's banner with もう一度 (`retry`), offline's or a failure's.
 *  Whether it reloaded. */
export async function chunkFailed(tries: number, retry: () => void): Promise<boolean> {
  if (await reloadOnRepeat(tries, { module: true })) return true;
  toasts.show(t(navigator.onLine ? 'common.loadFailed' : 'panel.sheetOffline'), 6000, { action: { label: t('state.retry'), run: retry } });
  return false;
}

type Why = 'update' | 'stale' | 'chunk' | 'other';
/** The page reloaded now, no loop guard, `why` logged first. */
function reloadNow(why: Why): void {
  log('app.reload', { why });
  persistLog();
  markLeaving();
  location.reload();
}

const waits = new WeakMap<ServiceWorkerContainer, Promise<boolean>>();
/** How long a claiming worker's activation is waited for: past it, not now (the next newWorker asks again). */
export const ACTIVATE_WAIT_MS = 10_000;
/** The worker that just claimed the page (`controllerchange`: its activate still running past clients.claim()) once
 *  activated: a reload sooner is a navigation the browser holds until the activate event is over (the font trim, the
 *  preload's enable), the page meanwhile neither the old one nor the new. True at once with no state to wait on; false
 *  past ACTIVATE_WAIT_MS. */
function activated(w: ServiceWorker | null, signal: AbortSignal, waitMs = ACTIVATE_WAIT_MS): Promise<boolean> {
  if (!w || w.state !== 'activating') return Promise.resolve(true);
  return new Promise((ok) => {
    const timer = setTimeout(() => ok(false), waitMs);
    const seen = () => w.state !== 'activating' && (clearTimeout(timer), ok(w.state === 'activated'));
    w.addEventListener('statechange', seen, { signal });
    signal.addEventListener('abort', () => clearTimeout(timer));
    seen();
  });
}
/**
 * A new deploy seen: resolves true once the page's service worker is the new build's, so a reload is served its shell
 * (the worker serves navigations from its own cache first: service-worker/index.ts). Asks for the update (a deploy
 * changes the worker) and waits for the new one to install, skip waiting and claim the page (`controllerchange`),
 * however long its install takes: a reload before it would be served the old build's cached shell again. False when
 * it can't be had now (offline, its script not fetched, its install failed): no reload, and the next call asks again
 * (the next time the app comes to the front). True at once with no worker in control (a first visit, the e2e: the
 * reload goes to the network) or when the worker in control is already the newest. One ask in flight a page; a call
 * after it settled asks again (a second deploy in the page's life has a worker of its own: a kept `true` reloaded into
 * the first one's shell).
 */
export function newWorker(sw: ServiceWorkerContainer | undefined = globalThis.navigator?.serviceWorker): Promise<boolean> {
  if (!sw?.controller) return Promise.resolve(true);
  let w = waits.get(sw);
  if (!w) {
    const mine = (async () => {
      const t0 = Date.now();
      const reg = await sw.getRegistration().catch(() => undefined);
      if (!reg) return false;
      // (every listener goes with the ask, whatever its end: one left per failed ask, an offline one, kept its promise)
      const ask = new AbortController(), signal = ask.signal;
      try {
        const changed = new Promise<boolean>((ok) => sw.addEventListener('controllerchange', () => ok(true), { once: true, signal }));
        try {
          await reg.update();
        } catch {
          return false;
        }
        let next = reg.installing ?? reg.waiting;
        if (!next) return await activated(sw.controller, signal);
        const redundant = (w: ServiceWorker) =>
          new Promise<false>((ok) => {
            const gone = () => w.state === 'redundant' && ok(false);
            w.addEventListener('statechange', gone, { signal });
            gone();
          });
        // (one gone redundant for a newer one, a deploy landing during its install: that one's waited for)
        for (;;) {
          if (await Promise.race([changed, redundant(next)])) return await activated(sw.controller, signal);
          const after = reg.installing ?? reg.waiting;
          // (its install failed: said, so a phone stuck on an old build shows in the log: the report's 「stuck」)
          if (!after || after === next) return void log('sw.installFail', { ms: Math.round(Date.now() - t0) }, 2), false;
          next = after;
        }
      } finally {
        ask.abort();
      }
    })();
    waits.set(sw, (w = mine));
    void mine.then(() => {
      if (waits.get(sw) === mine) waits.delete(sw);
    });
  }
  return w;
}

/** The deployed build's _app/version.json (Kit's `version`, our `compat`: scripts/version-compat.ts), past every
 *  cache, or null when the site can't be asked (a page that is leaving, offline). */
async function deployedJson(): Promise<{ version?: unknown; compat?: unknown } | null> {
  const { resolve } = await import('$app/paths');
  const res = await fetch(`${resolve('/')}_app/version.json`, { cache: 'no-store' });
  return res.ok ? ((await res.json()) as { version?: unknown; compat?: unknown }) : null;
}
/** The deployed build's version, or null. */
async function deployed(): Promise<string | null> {
  const v = (await deployedJson())?.version;
  return typeof v === 'string' ? v : null;
}
/** The deployed build's version.json (its `version` and `compat`: ui-state/update.svelte.ts), or null: not asked, offline. */
export const deployedInfo = (): Promise<{ version?: unknown; compat?: unknown } | null> => quiet(deployedJson(), 'update.compat', null);

/** Whether a failed import is its file not fetched (a chunk a deploy removed, the network gone), not a module that
 *  threw as it ran (a reload doesn't cure that): the browsers' TypeErrors for a module script that didn't load
 *  (Chrome "Failed to fetch dynamically imported module", Safari "Importing a module script failed.", Firefox "error
 *  loading dynamically imported module") and Vite's preload helper's for a chunk's CSS. */
export function isChunkError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : '';
  return (e instanceof TypeError && /dynamically imported module|importing a module script|module script failed/i.test(m)) || /^Unable to preload CSS/.test(m);
}

/** The deployed version a reload of this kind was last made for (SESSION.updateFor at a safe moment and staleFor at a
 *  hide, ui-state/update.svelte.ts; chunkReloadFor a chunk's failure): one reload a deployed version a session, so a reload
 *  served an older shell again (slow, offline, an install that failed) waits for the next launch rather than looping.
 *  No storage: done (no loop guard, so no automatic reload). */
export type ReloadKind = 'updateFor' | 'staleFor' | 'chunkReloadFor';
export function doneFor(kind: ReloadKind, version: string): boolean {
  try {
    const kv = sessionKV();
    return !kv || kv.getItem(SESSION[kind]) === version;
  } catch {
    return true;
  }
}
/** Marks it done; false when it can't be kept (then no reload either). */
export function markDone(kind: ReloadKind, version: string): boolean {
  try {
    sessionKV()?.setItem(SESSION[kind], version);
    return true;
  } catch {
    return false;
  }
}

/**
 * A chunk failed to load: reload into the deployed build, once, and only if it isn't this one (a reload into the very
 * build whose chunk fails cures nothing: it reloaded on every failure, forever). Not on a page that is leaving or
 * offline (version.json not fetched: the next open retries), not before the new build's worker controls the page
 * (newWorker: else the reload is the old build's cached shell again), and once a deployed version a session.
 */
export async function reloadUnlessLeaving(deployedNow: () => Promise<string | null> = deployed, running: string = version): Promise<boolean> {
  // (leaving, the ask dies with the page: it only counted swallow:reload.version, ~4 a launch's reload)
  if (leavingNow()) return false;
  const v = await quiet(deployedNow(), 'reload.version', null);
  if (!v || v === running) return false;
  if (doneFor('chunkReloadFor', v) || !(await newWorker()) || !markDone('chunkReloadFor', v)) return false;
  return safeReload(Date.now(), 'chunk');
}

/** A memoised lazy import that forgets a failed load (the next call retries) and, for a chunk not fetched, reloads
 *  into a newer deployed build (reloadUnlessLeaving). `quiet`: a prefetch ahead of any tap (sheetChunks), whose
 *  failure never reloads the page under the player: the tap's own load reports it. A tap that joins a quiet load still
 *  on its way (the HUD's touch-down prefetch, the tap just after: a slow phone's 404 lands after it) makes it the tap's
 *  own: its failure reloads. */
export function lazy<T>(load: () => Promise<T>, deployedNow?: () => Promise<string | null>): (quiet?: boolean) => Promise<T> {
  let mod: Promise<T> | null = null;
  let loud = false;
  return (quiet = false) => {
    if (!mod) loud = false;
    loud ||= !quiet;
    return (mod ??= load().catch((e: unknown) => {
      mod = null;
      if (isChunkError(e) && loud) void reloadUnlessLeaving(deployedNow);
      throw e;
    }));
  };
}
