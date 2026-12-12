// When a deployed build is taken (docs/backend.md "Service worker" › Updates). A launch is always the cached shell of
// the worker in control, every chunk of it cached (service-worker/launch.ts checkShell: a deploy's page booted under the
// older worker missed its cache for each new chunk, 48 % of launches ~650 ms slower, the launch review 11-21); the
// deploy's worker installs meanwhile and claims the page (watchClaims: Kit's check then), so the next cold launch is
// the new build's own shell. A page left open takes it only at a safe moment (review 11-24 R2: 15 reloads a day, three
// in four minutes as the app was switched away from and back): shown again after AWAY_MS hidden, before its first
// touch (FRESH_MS at most), with nothing in hand (inUse). Never at a hide: a quick switch away came back to a reloaded
// app. A build it can't work with (version.json's `compat` past its own: contract/compat.ts) or whose chunks it lost
// (a lazy part not fetched) is taken at a hide too, never in front. A lazy chunk tapped for that won't load still
// reloads it (reload.ts reloadUnlessLeaving).
import { updated } from '$app/state';
import { COMPAT } from '#lib/contract/compat.ts';
import { DEVICE, localKV, SESSION, sessionKV } from '#lib/sync/storage.ts';
import { queued } from '#lib/sync/queue.ts';
import { noteHiddenReload } from '#lib/sync/log.ts';
import { claimed } from './claims.ts';
import { deployedInfo, doneFor, isChunkError, markDone, newWorker, safeReload, type ReloadKind } from './reload.ts';

export interface UpdateState {
  /** A newer build is deployed (Kit's `updated`). */
  updated: boolean;
  /** Its worker controls the page (reload.ts newWorker): a reload is served its shell. */
  ready: boolean;
  /** It can't work with this build (incompatible). */
  incompatible: boolean;
  /** Something is in hand (inUse). */
  busy: boolean;
  /** The app is hidden. */
  hidden: boolean;
  /** Shown again after AWAY_MS hidden, not yet touched (freshUntil). */
  fresh: boolean;
}

/** Whether to reload into the deployed build now: in a fresh return; a build it can't work with as it hides, too. */
export const takeUpdate = (s: UpdateState): boolean => s.updated && s.ready && !s.busy && (s.fresh || (s.hidden && s.incompatible));

/** Hidden this long, the app's return is a safe moment for a deploy (a quick switch away isn't). */
export const AWAY_MS = 5 * 60_000;
/** A return stays safe till its first touch or key, this long at most (the new worker's install may take seconds). */
export const FRESH_MS = 20_000;
/** The app hidden now (SESSION.hiddenAt). */
export function noteHidden(now = Date.now()): void {
  try {
    sessionKV()?.setItem(SESSION.hiddenAt, String(now));
  } catch {
    /* no storage: no return counts as fresh */
  }
}
/** The app shown: until when this return is safe (now + FRESH_MS after AWAY_MS hidden), else 0. */
export function freshUntil(now = Date.now()): number {
  try {
    const kv = sessionKV();
    const at = Number(kv?.getItem(SESSION.hiddenAt) ?? 0);
    kv?.removeItem(SESSION.hiddenAt);
    return at > 0 && now - at >= AWAY_MS ? now + FRESH_MS : 0;
  } catch {
    return 0;
  }
}

/** What the player has in hand: a sheet or overlay open (a lesson, a hike's map, the harvest, pairing), a page other
 *  than the island or the tent (すごろく, the shop, the editor…), a hike on, a keyboard up, rows not yet sent. */
export interface InHand {
  open: boolean;
  route: string;
  hike: boolean;
  typing: boolean;
  queued: number;
}
export const inUse = (h: InHand): boolean => h.open || !(h.route === '/' || h.route === '/tent') || h.hike || h.typing || h.queued > 0;
/** A keyboard is up: the focus in a text field. */
export const typingIn = (el: Element | null): boolean =>
  !!el && (el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true || (el.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color|image)$/i.test((el as HTMLInputElement).type)));

/** Whether the deployed build's compatibility epoch (version.json `compat`) is past this build's. */
export const incompatible = (deployed: unknown, own = COMPAT): boolean => typeof deployed === 'number' && deployed > own;

/** The send queue empty (every row acked), or DRAIN_MS passed: a reload at a hide never cuts the hide's send off. */
const DRAIN_MS = 1500;
const drained = (t0 = Date.now()) =>
  new Promise<void>((ok) => {
    const look = () => (queued().length === 0 || Date.now() - t0 >= DRAIN_MS ? ok() : void setTimeout(look, 100));
    look();
  });

/** The deploy updates started: `stop`, and `stale(e)` for each Vite `vite:preloadError` (AppShell listens from its
 *  mount, before this chunk is in, and hands on the ones it kept meanwhile). */
export interface Updates {
  stop(): void;
  stale(e: Event): void;
}

/** The app shell's deploy updates (routes/AppShell.svelte, after its mount): Kit's `updated`, the new worker's
 *  control, the safe moments. `open`: a sheet or an overlay up (inUse's); `route`: the app's route now. */
export function startUpdates(o: { open(): boolean; route(): string }): Updates {
  let workerReady = $state(false);
  /** The deployed build's compatibility epoch (version.json `compat`, as askWorker last read it). */
  let deployedCompat = $state<unknown>(undefined);
  /** A chunk this page asked for in the background wasn't fetched (a deploy removed it): taken like an incompatible build. */
  let chunkLost = $state(false);
  /** Until when this return is a safe moment (freshUntil); 0 once touched. */
  let freshTill = $state(0);
  /** The deployed version (version.json's, as askWorker last read it): each reload's once-a-version guard, and the
   *  one workerReady is for. */
  let deployedV = '?';
  let tick: ReturnType<typeof setInterval> | undefined;
  /** The deployed version read, then its worker asked for. A newer deploy since the last read (a second one while
   *  the app was busy) waits for its own worker: the one in control is the first's, whose shell a reload would get,
   *  marked done for the newer version, which was then never taken till the app was killed. */
  function askWorker() {
    if (!updated.current) return;
    void deployedInfo().then((d) => {
      deployedCompat = d?.compat;
      if (typeof d?.version !== 'string') return;
      if (d.version !== deployedV) (deployedV = d.version), (workerReady = false);
      const v = deployedV;
      if (!workerReady) void newWorker().then((ok) => void (deployedV === v && (workerReady = ok)));
    });
  }
  const busy = () => inUse({ open: o.open(), route: o.route(), hike: (localKV()?.getItem(DEVICE.hikeNow) ?? null) !== null, typing: typingIn(document.activeElement), queued: queued().length });
  /** Whether to reload into the deployed build now. */
  const takeNow = (hidden: boolean) =>
    takeUpdate({ updated: updated.current, ready: workerReady, incompatible: incompatible(deployedCompat) || chunkLost, busy: busy(), hidden, fresh: !hidden && freshTill > 0 });
  /** Reloads into the deployed build for `why`, once a deployed version a session (reload.ts doneFor). */
  function take(kind: ReloadKind, why: 'update' | 'stale', before?: () => void) {
    if (doneFor(kind, deployedV)) return;
    before?.();
    if (safeReload(Date.now(), why)) markDone(kind, deployedV);
  }
  const stopEffects = $effect.root(() => {
    $effect(askWorker);
    $effect(() => {
      if (takeNow(false)) take('updateFor', 'update');
    });
  });
  const onVisible = () => {
    if (document.visibilityState === 'hidden') {
      freshTill = 0;
      noteHidden();
      // (the hide's own keepalive send just took the queue's rows: their ack waited for, DRAIN_MS at most, so the
      // reload never cuts it off and the next open resends nothing; rows still unacked keep the page: inUse)
      if (incompatible(deployedCompat) || chunkLost) void drained().then(() => document.visibilityState === 'hidden' && takeNow(true) && take('staleFor', 'stale', noteHiddenReload));
    } else {
      const till = freshUntil();
      if (till) {
        freshTill = till;
        // (asked each second too: what isn't reactive, a queue row sent or a keyboard down, can free the moment)
        clearInterval(tick);
        tick = setInterval(() => {
          if (freshTill !== till || Date.now() >= till) return void (clearInterval(tick), freshTill === till && (freshTill = 0));
          if (takeNow(false)) take('updateFor', 'update');
        }, 1000);
      }
      askWorker();
    }
  };
  document.addEventListener('visibilitychange', onVisible);
  // a newer worker's claim before this runs (+layout.ts watchClaims counts them from the start): Kit asked again now it
  // surely can
  if (claimed()) void updated.check().catch(() => {});
  // Any other chunk that fails to load (Vite's preload helper reports it): a stale build. Only a chunk not fetched: the
  // helper reports every lazy import that rejects, a module that threw as it ran too (the sound's renderer, the
  // villagers' birthdays, K.K.'s songs), which a reload doesn't cure. Taken at a safe moment (a background import's
  // failure reloaded the island in front, 11-24 19:44); a tap's own failure still reloads at once (reload.ts lazy).
  const stale = (e: Event) => {
    if (!isChunkError((e as Event & { payload?: unknown }).payload)) return;
    chunkLost = true;
    void updated.check().catch(() => {});
  };
  // the first touch or key ends a fresh return: from then on the player is using the app (none is fresh before this
  // runs: freshTill starts at 0)
  const touched = () => void (freshTill = 0);
  addEventListener('pointerdown', touched, { capture: true, passive: true });
  addEventListener('keydown', touched, { capture: true });
  return {
    stale,
    stop: () => {
      stopEffects();
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      removeEventListener('pointerdown', touched, { capture: true });
      removeEventListener('keydown', touched, { capture: true });
    }
  };
}
