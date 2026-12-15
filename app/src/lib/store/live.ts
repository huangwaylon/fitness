// The live backend: paints from the IndexedDB cache + the write queue, then syncs in the background (flush the
// queue, fetch rows `since` the last seen server time), with undo windows.
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { FIN_STALE, type EventRow, type EventType } from '#lib/contract/api.ts';
import { isFinType } from '#lib/contract/finSlot.ts';
import { t } from '#lib/i18n/index.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';
import { getKey, getStoredMe, onStorageProblem } from '#lib/sync/storage.ts';
import { ackedEvents, enqueue, enqueueAll, flush, holdEvent, keepAcked, nextRetryAt, queued, releaseHeld, replaceHeld, retryNow, unpark, unqueue, type FlushResult, type QueuedEvent } from '#lib/sync/queue.ts';
import { addOwnRows, addLedgers, addField, loadCache, refreshSnapshot, type SnapshotCache } from '#lib/sync/cache.ts';
import { keyFromHash } from '#lib/sync/pairing.ts';
import { LIVE_URL, liveRelay, type Live, type SheetChange } from '#lib/sync/live.ts';
import type { RecordMark } from '#lib/contract/live-protocol.ts';
import { log, persistLog, sessionId } from '#lib/sync/log.ts';
import { pendingAcked } from './view.ts';
import { world } from './world.svelte.ts';
import { HOLD_MAX_MS, type Backend, type Host, type SendOptions, type SendResult } from './backend.ts';
import { persistOnce, storageDaily } from '#lib/sync/persist.ts';
import { quiet } from '#lib/quiet.ts';

/** Background refreshes (app becoming visible) at most this often. */
const REFRESH_FLOOR_MS = 30_000;
/** Back on screen or the socket back: the write queue's backoff is cut short at most this often (a head the record
 *  keeps failing never retries faster). */
const KICK_FLOOR_MS = 30_000;
/** After acked writes the record stored no row for (a duplicate), re-read so server rows replace the optimistic ones. */
const RECONCILE_MS = 1500;
/** A send within this of the last flush's start waits for one trailing flush, which takes everything gathered meanwhile
 *  (review 5: an editor burst went as one request per op, past the record's 120 a minute for a person, then backed off
 *  `busy`). The first send after a quiet spell goes at once. */
const SEND_PACE_MS = 600;
/** Sheet changes arriving together (a burst of pushes) make one refresh. */
const PUSH_GATHER_MS = 300;
/** My own other device's events while the socket is up (the Mac's /editor: a write every ~13 s, each a push here, 126
 *  fetches in 28 min; its layout ops come live through the room anyway): one trailing fetch this long after the last,
 *  at most MINE_MAX_MS after the first. The welcome and the 15-minute check converge the rest. */
const MINE_WAIT_MS = 30_000;
const MINE_MAX_MS = 120_000;
/** A partner's change of only what the island doesn't draw (the relay's `calm`: a meal, a listen row, a packing list, the
 *  wedding board) while the socket is up: one trailing fetch this long after the last, at most CALM_MAX_MS after the
 *  first (a meal logged every ~5 s was 12 fetches in 80 s; r3 L9). The island's own (a catch, the farm) at once. */
const CALM_WAIT_MS = 10_000;
const CALM_MAX_MS = 30_000;
/** A failed fetch while the socket is up (a push's or a welcome's: the change it would bring waits otherwise for the
 *  next push, show or `online`; review 11-13 B1) is tried again after these, the last repeated while it keeps failing
 *  and the socket stays up; a fetch that works starts over. */
const FAIL_RETRY_MS = [10_000, 30_000, 60_000] as const;
/** How long opening waits for the relay's welcome (its `rec`) before fetching anyway. */
const WELCOME_WAIT_MS = 2000;
/** A cache fetched longer ago than this is fetched again on opening, whatever the welcome says. */
const CURRENT_MAX_MS = 15 * 60_000;

/** A record mark's identity. */
const markOf = (r: RecordMark): string => `${r.rev}|${r.at}`;

/** The words for refused お金 ops (given them: a stale edit's own word), in お金's own language: set by the island's お金 (components/finance/island.svelte.ts)
 *  when it loads; until then (or with any other op refused alongside), the island's. */
export const finRefused: { say: ((evs: readonly { detail?: string }[]) => string) | null } = { say: null };

export class LiveBackend implements Backend {
  #host: Host;
  #cache: SnapshotCache | null = null;
  #lastFetch = 0;
  /** Bumped per refresh; a response is applied only if no newer refresh started meanwhile. */
  #refreshSeq = 0;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  #pushTimer: ReturnType<typeof setTimeout> | null = null;
  /** The retry of a failed fetch (FAIL_RETRY_MS), and the failures in a row. */
  #failTimer: ReturnType<typeof setTimeout> | null = null;
  #fails = 0;
  /** My other device's events waiting (MINE_WAIT_MS), and when the first of them came. */
  #mineTimer: ReturnType<typeof setTimeout> | null = null;
  #mineFirst = 0;
  /** When the last flush started (SEND_PACE_MS), and the trailing flush armed meanwhile. */
  #flushedAt = -Infinity;
  #paceTimer: ReturnType<typeof setTimeout> | null = null;
  /** The relay socket (docs/backend.md#push): the record's changes in. */
  #live: Live | null = null;
  #started = false;
  /** The first refresh of this session (the app opening) has run. */
  #opened = false;
  /** Storage problems already shown this session. */
  #told = new Set<string>();
  /** A fetch of the record is under way (#fetch); a welcome meanwhile is looked at again once it's done. */
  #fetching = false;
  #recheck = false;
  /** The welcome's record mark last fetched for (`rev|at`): one fetch per mark, so a mark the cache never reaches (the
   *  guest's snapshot leaves out rows it may not read) can't fetch at every reconnect. */
  #fetchedFor = '';

  constructor(host: Host) {
    this.#host = host;
  }

  cache(): SnapshotCache | null {
    return this.#cache;
  }

  /**
   * The queue, after the events the server acked but the cache hasn't fetched back yet (persisted: queue.ts
   * `ackedEvents()`). Those stay in the view until a refresh brings their rows, so neither the next tap's recompute
   * nor a cold open before the first fetch undoes them on screen; a fetch that already has them drops them here.
   */
  events(): QueuedEvent[] {
    let sent = ackedEvents();
    if (this.#cache && sent.length) {
      const still = pendingAcked(this.#cache, sent);
      if (still.length !== sent.length) keepAcked(still);
      sent = still;
    }
    return [...sent, ...queued()];
  }

  #start(): void {
    if (this.#started) return;
    this.#started = true;
    // back online: what backed off while offline goes now. A fetch only when needed: after a failed one (offline), else
    // as on a show (the floor, the welcome's record mark): iOS fires `online` on any network change, and the socket's
    // reconnect catches up by itself (#welcomed)
    addEventListener('online', () => {
      this.#kick(true);
      void this.refresh({ background: !this.#host.offline });
    });
    // hidden (the phone locked, another app) or left: the day rows still held go now, in a request that outlives the page
    addEventListener('pagehide', () => this.#hidden());
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && this.#hidden());
    // The relay: while the app is on screen, a change to the record (the partner's tap, a Shortcut's upload) is fetched
    // at once instead of on the next show. The fetches on launch, show and `online` stay, so a relay outage only loses the immediacy.
    if (LIVE_URL) {
      this.#live = liveRelay();
      this.#live.onChange((c) => this.#sheetChanged(c));
      // each welcome (a reconnect: back from the background, the relay restarted) says the record's last change: what
      // was written while the socket was down is fetched now, not at the next open (docs/backend.md#live-sync)
      let up = false;
      this.#live.onStatus((s) => {
        if (s.connected && !up) {
          this.#kick();
          // the pill says offline (a fetch or a send failed) and the network is back without an `online` (iOS skips it
          // after a suspend): fetch now, which clears it once it works; it stayed till the next show (review 11-24 R3)
          if (this.#host.offline && this.#opened && !this.#fetching) void this.refresh({});
          else this.#welcomed();
        }
        up = s.connected;
      });
      // the shared island hears the partner even while another tab of the app is on screen (docs/backend.md#shared-world)
      world.attach(this.#live, getStoredMe());
      this.#live.start();
    }
    // Full storage or private mode: the app works from memory, but say so once.
    onStorageProblem((p, store) => {
      // (logged once per store and kind: an IndexedDB quota isn't localStorage's, review O-05; said once per kind)
      if (this.#told.has(`${store}:${p}`)) return;
      this.#told.add(`${store}:${p}`);
      log('storage.fail', { store, kind: p }, 2);
      if (this.#told.has(p)) return;
      this.#told.add(p);
      toasts.show(t(p === 'full' ? 'state.storageFull' : 'state.storageUnavailable'), 8000, { reaction: 'sheepishness' });
    });
  }

  async refresh(opts: { background?: boolean; fresh?: boolean; unpark?: boolean }): Promise<void> {
    const h = this.#host;
    if (!getKey() || keyFromHash(location.hash)) {
      // Not paired yet, or opened from a `#key=…` link: the pair page takes it from here (and keeps the hash).
      h.status = 'ready';
      // replace: the `/#key=…` entry must not stay in back/forward history
      await goto(resolve('/pair') + (keyFromHash(location.hash) ? location.hash : ''), { replace: true });
      return;
    }
    this.#start();
    if (opts.unpark) unpark();
    if (opts.background) this.#kick();
    if (!this.#cache) {
      const c = await loadCache();
      if (c && !this.#cache) {
        this.#cache = c;
        h.changed();
        h.status = 'ready';
        h.lastSync = new Date(c.fetchedAt);
      }
    }
    // (within the floor, unless the welcome already says the cache is behind)
    if (opts.background && Date.now() - this.#lastFetch < REFRESH_FLOOR_MS && !this.#behind()) return;
    // opening the app, or coming back to it: no fetch when the relay's welcome says the cache has the record's last
    // change (docs/backend.md#the-record "Push-driven"); a sync tap, a push or a retry always fetches
    const opening = !this.#opened;
    this.#opened = true;
    if ((opening || opts.background) && !opts.fresh && (await this.#current())) {
      this.#lastFetch = Date.now();
      await this.#flush(true);
      h.current = true;
      h.status = 'ready';
      return;
    }
    this.#lastFetch = Date.now();
    if (!opts.background) retryNow(); // asked for (sync, reconnect, after an ack): don't sit out a backoff
    const seq = ++this.#refreshSeq;
    h.syncing = true;
    let r: Awaited<ReturnType<typeof refreshSnapshot>>;
    const rec = this.#live?.status().rec;
    this.#fetching = true;
    // a gathered push or welcome waiting: this fetch brings what it would (`fresh`: not one already in flight)
    const gathered = !!this.#pushTimer || !!this.#mineTimer || !!this.#failTimer;
    if (this.#pushTimer) clearTimeout(this.#pushTimer);
    if (this.#mineTimer) clearTimeout(this.#mineTimer);
    if (this.#failTimer) clearTimeout(this.#failTimer);
    this.#pushTimer = this.#mineTimer = this.#failTimer = null;
    try {
      await this.#flush(false);
      r = await refreshSnapshot(Date.now, opts.fresh || gathered);
    } catch (e) {
      // never leave the pill spinning and the sync buttons disabled
      console.warn('refresh failed', e);
      r = { ok: false, error: 'unavailable' };
    } finally {
      if (seq === this.#refreshSeq) h.syncing = false; // else a newer refresh owns `syncing`
      this.#fetching = false;
    }
    if (r.ok && rec) this.#fetchedFor = markOf(rec);
    if (this.#recheck) {
      this.#recheck = false;
      queueMicrotask(() => this.#welcomed());
    }
    if (seq !== this.#refreshSeq) return; // a newer refresh owns the view
    if (r.ok) {
      this.#fails = 0;
      this.#cache = r.cache;
      h.offline = false;
      h.current = true;
      h.lastSync = new Date();
      persistOnce().catch(() => {});
      void quiet(storageDaily(), 'storage.daily');
      h.status = 'ready';
      h.changed();
      return;
    }
    if (r.error === 'unauthorized') {
      h.status = 'ready';
      log('auth.lost', { from: 'refresh' }, 2);
      persistLog();
      // (replacing this page: back never returns to an island that can't load without its key)
      await goto(resolve('/pair'), { replace: true });
      return;
    }
    // offline is the phone's (a train, a lift): info; anything else a warning
    log('sync.fail', { err: r.error, cached: !!this.#cache }, r.error === 'offline' ? 1 : 2);
    if (this.#cache) h.offline = true;
    else h.status = 'error';
    this.#retryLater();
  }

  /** After a failed fetch, while the socket is up: one more after the next FAIL_RETRY_MS step (a push, a welcome or any
   *  refresh meanwhile takes its place). With the socket down the reconnect's welcome, `online` or the next show do. */
  #retryLater(): void {
    if (!this.#live?.status().connected || this.#failTimer) return;
    const ms = FAIL_RETRY_MS[Math.min(this.#fails++, FAIL_RETRY_MS.length - 1)];
    this.#failTimer = setTimeout(() => {
      this.#failTimer = null;
      if (this.#live?.status().connected) void this.refresh({ fresh: true });
    }, ms);
  }

  reset(): void {
    this.#cache = null;
    this.#host.current = false;
    this.#opened = false;
    keepAcked([]);
    this.#lastFetch = 0;
    this.#fetchedFor = '';
    for (const t of [this.#mineTimer, this.#failTimer, this.#pushTimer, this.#reconcileTimer, this.#paceTimer, this.#retryTimer]) if (t) clearTimeout(t);
    this.#mineTimer = this.#failTimer = this.#pushTimer = this.#reconcileTimer = this.#paceTimer = this.#retryTimer = null;
    this.#fails = 0;
    // paired as someone else: the socket speaks for the old key, and the shared world for the old person (its rows,
    // claims and `who` stamped as them: R9c SY-L3; attach clears the day when `me` changes)
    if (this.#live) {
      this.#live.stop();
      this.#live.start();
      world.attach(this.#live, getStoredMe());
    }
  }

  /**
   * The relay says the record changed: refresh now (gathered, `fresh` so a fetch already in flight is followed by one
   * more). Skipped when the cache already holds it, and for this page's own events (the ack's rows are in the cache:
   * flush); my other devices' (their `sid`) are fetched, while the socket is up once they pause (MINE_WAIT_MS), and so
   * is a partner's run of calm ones (CALM_WAIT_MS). A relay from before `sid`: all of mine skipped, as then.
   */
  #sheetChanged(c: SheetChange): void {
    // (a `saved` nudge from an older phone: the relay's own push, `changed` with its `at`, brings every write of the
    // record to every socket, the writer's too, so nudges are neither sent nor heeded: R9c SY-L4)
    if (!c.at) return;
    const cache = this.#cache;
    const mine = !!c.at && !!cache && c.who === cache.me && c.what === 'event';
    if (mine && (!c.sid || c.sid === sessionId())) return;
    if (c.at && cache && c.rev === cache.rev && cache.since !== null && c.at <= cache.since) return;
    if (this.#pushTimer) return;
    if (mine && this.#live?.status().connected) return this.#mineLater();
    if (c.calm && this.#live?.status().connected) return this.#mineLater(CALM_WAIT_MS, CALM_MAX_MS);
    this.#pushTimer = setTimeout(() => {
      this.#pushTimer = null;
      void this.refresh({ fresh: true });
    }, PUSH_GATHER_MS);
  }

  /** My other device's event (or a partner's calm one: CALM_WAIT_MS, CALM_MAX_MS): one trailing fetch `wait` after the
   *  last of a run, by `max` after its first (a fetch meanwhile takes them: refresh). */
  #mineLater(wait = MINE_WAIT_MS, max = MINE_MAX_MS): void {
    const now = Date.now();
    if (this.#mineTimer) clearTimeout(this.#mineTimer);
    else this.#mineFirst = now;
    this.#mineTimer = setTimeout(() => {
      this.#mineTimer = null;
      void this.refresh({ fresh: true });
    }, Math.max(0, Math.min(wait, this.#mineFirst + max - now)));
  }

  /** Whether the welcome's record mark is past the cache (false without a welcome, a mark or a cache). */
  #behind(rec: RecordMark | undefined = this.#live?.status().rec): boolean {
    const c = this.#cache;
    return !!rec && !!c && !(c.rev === rec.rev && c.since !== null && rec.at <= c.since);
  }

  /** A welcome: when its record mark is past the cache, fetch (gathered, as a push), once per mark fetched (refresh
   *  marks it only when the fetch worked: a failed one is tried again, #retryLater, and by the next welcome). The
   *  opening's refresh compares the first welcome itself (#current); a fetch under way looks again when it's done. */
  #welcomed(): void {
    const rec = this.#live?.status().rec;
    if (!this.#opened || !rec || !this.#behind(rec) || markOf(rec) === this.#fetchedFor) return;
    if (this.#waiting) return;
    if (this.#fetching) {
      this.#recheck = true;
      return;
    }
    if (this.#pushTimer) return;
    this.#pushTimer = setTimeout(() => {
      this.#pushTimer = null;
      void this.refresh({ fresh: true });
    }, PUSH_GATHER_MS);
  }
  /** The opening's refresh is waiting for the first welcome (#current). */
  #waiting = false;

  /**
   * Whether the cache already has the record's last change, as the relay's welcome tells it (waited for up to
   * WELCOME_WAIT_MS): the same revision, its `at` not after the cache's `since`, and the cache fetched within
   * CURRENT_MAX_MS (a notice the room missed can't hide a change for longer). False without a socket.
   */
  async #current(): Promise<boolean> {
    const live = this.#live, c0 = this.#cache;
    if (!live || !c0 || Date.now() - c0.fetchedAt > CURRENT_MAX_MS) return false;
    // (offline: no welcome can come, so none waited for)
    if (!live.status().connected && globalThis.navigator?.onLine === false) return false;
    if (!live.status().connected) {
      this.#waiting = true;
      await new Promise<void>((done) => {
        let off: () => void = () => {};
        const timer = setTimeout(() => (off(), done()), WELCOME_WAIT_MS);
        off = live.onStatus((s) => {
          if (!s.connected) return;
          clearTimeout(timer);
          queueMicrotask(() => off());
          done();
        });
      });
      this.#waiting = false;
    }
    const rec = live.status().rec, c = this.#cache;
    return !!rec && !!c && c.rev === rec.rev && c.since !== null && rec.at <= c.since;
  }

  /**
   * Queue an event; the store shows it at once. Never fails for network reasons: the queue retries until the
   * server acks. `holdMs`: an undo window; `undo()` takes back only this event, not others made in the window.
   */
  send(type: EventType, data: Record<string, unknown>, opts: SendOptions): SendResult {
    const holdMs = opts.holdMs ?? 0;
    const ev = enqueue(type, data, Date.now(), holdMs, opts.group, opts.base);
    this.#host.changed();
    this.#paced();
    if (holdMs <= 0) return { ok: true };
    const undo = () => {
      const ok = unqueue(ev.id);
      if (ok) this.#host.changed();
      return ok;
    };
    /** Hold it (capped at HOLD_MAX_MS); returns the ms granted. */
    const hold = (ms: number | null) => {
      const now = Date.now();
      const until = now + Math.max(0, ms ?? HOLD_MAX_MS);
      if (!holdEvent(ev.id, until)) return 0;
      this.#scheduleRetry();
      return until - now;
    };
    const replace = (data: Record<string, unknown>, ms: number) => {
      const now = Date.now();
      if (!replaceHeld(ev.id, data, now, now + Math.max(0, ms))) return false;
      this.#host.changed();
      this.#scheduleRetry();
      return true;
    };
    return { ok: true, undo, hold, replace };
  }

  sendMany(events: readonly { type: EventType; data: Record<string, unknown> }[], group?: string): void {
    if (!enqueueAll(events, Date.now(), group).length) return;
    this.#host.changed();
    this.#paced();
  }

  /** A flush now, or (within SEND_PACE_MS of the last one's start) one trailing flush when the pace allows. */
  #paced(): void {
    const wait = this.#flushedAt + SEND_PACE_MS - Date.now();
    if (wait <= 0) return void this.#flush(true);
    this.#paceTimer ??= setTimeout(() => {
      this.#paceTimer = null;
      void this.#flush(true);
    }, wait);
  }

  /** The flush under way (its outcome shown too: #flushed), and the one trailing flush asked for meanwhile (whatever
   *  came since goes in it; every caller meanwhile waits for it), with whether any of them reconciles. Overlapping
   *  callers each ran #flushed on the one shared result: its toasts, ledgers and rows twice. */
  #flushing: Promise<void> | null = null;
  #trailing: Promise<void> | null = null;
  #trailReconcile = false;

  #flush(reconcile: boolean): Promise<void> {
    if (!this.#flushing) {
      const p = this.#flushOnce(reconcile).finally(() => {
        if (this.#flushing === p) this.#flushing = null;
      });
      this.#flushing = p;
      return p;
    }
    this.#trailReconcile ||= reconcile;
    const next = () => {
      this.#trailing = null;
      const r = this.#trailReconcile;
      this.#trailReconcile = false;
      return this.#flush(r);
    };
    return (this.#trailing ??= this.#flushing.then(next, next));
  }

  async #flushOnce(reconcile: boolean): Promise<void> {
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    // (only a flush with something to send paces: a refresh's over an empty queue sends nothing)
    if (queued().length) this.#flushedAt = Date.now();
    // (paced: a batch short of full ends it; what came meanwhile waits for the next, SEND_PACE_MS on: #scheduleRetry)
    await this.#flushed(await flush(Date.now, { paced: true }), reconcile);
  }

  /** A flush's outcome on screen: the acks, the ledgers, a refusal's toast, the retry. */
  async #flushed(r: FlushResult, reconcile: boolean): Promise<void> {
    // Only events the server acked stay on screen until the snapshot has them (flush keeps them: ackedEvents()). An
    // event that left the queue because it was undone mid-flush must not come back.
    // the stored ledgers' parts the acks moved, at once: the かいがら (a refused buy's too: the number snaps back to the
    // record's), the pocket, the pieces, the ずかん's totals as the record keeps them
    const withLedgers = r.ledgers ? addLedgers(r.ledgers) : null;
    if (withLedgers && withLedgers !== this.#cache) {
      this.#cache = withLedgers;
      this.#host.changed();
    }
    // (and the stored field their farm ops moved)
    const withField = r.field ? addField(r.field) : null;
    if (withField && withField !== this.#cache) {
      this.#cache = withField;
      this.#host.changed();
    }
    if (r.dropped.length) {
      // (a buy or starts the record's かいがら no longer covered, my other phone's spending: its own line;
      // a `listen` row refused, by a relay from before its fields: no toast;
      // a buy of a piece I have already, my other phone's: nothing lost, no toast;
      // 英語すごろく's reward of a game already paid, another phone's: nothing lost)
      // a farm batch the record refused (the field or my pocket wasn't as this phone showed: someone's plant there, my
      // other phone's planting): never "try again", the field as it is now instead (the ack's `field` and pocket, or a
      // fetch for them), and its word;
      const short = (ev: (typeof r.dropped)[number]) => (ev.type === 'buy' || ev.type === 'buy_starts') && ev.detail === 'wallet short';
      const farm = r.dropped.filter((ev) => ev.type === 'farm');
      if (r.dropped.some(short)) toasts.show(t('shop.buyRefused'), undefined, { code: 'buy-refused', reaction: 'sheepishness' });
      if (farm.length) {
        toasts.show(t(farm.every((ev) => ev.detail === 'farm seed') ? 'world.farm.seedGone' : 'world.farm.changed'), undefined, { code: 'farm-refused', reaction: 'surprise' });
        if (!r.field) void this.refresh({ fresh: true });
      }
      // any other refused: the island's word, or お金's in its language when they were all お金's (fin_*)
      const failed = r.dropped.filter((ev) => !short(ev) && ev.type !== 'farm' && ev.type !== 'listen' && ev.type !== 'sg_reward' && !(ev.type === 'buy' && ev.detail === 'owned'));
      const fin = finRefused.say && failed.every((ev) => isFinType(ev.type)) ? finRefused.say : null;
      if (failed.length) toasts.show(fin ? fin(failed) : t('state.saveFailed'), undefined, { code: 'save-failed', reaction: 'sheepishness' });
      // (a money edit made over data since changed, review LM-04: read again, the sheet shows the entry as it stands)
      if (failed.some((ev) => isFinType(ev.type) && ev.detail === FIN_STALE)) void this.refresh({ fresh: true });
      this.#host.changed();
    }
    if (r.error === 'unauthorized') {
      log('auth.lost', { from: 'flush' }, 2);
      persistLog();
      // (replacing this page: back never returns to an island that can't load without its key)
      await goto(resolve('/pair'), { replace: true });
      return;
    }
    if (r.error) this.#host.offline = true;
    // what the record stored is in the cache at once, as its rows (its `at`): no re-read for those
    const cache = this.#cache;
    if (r.stored.length && cache) {
      const c = addOwnRows(r.stored.map(({ ev, at }): EventRow => [at, cache.me, ev.id, ev.type, JSON.stringify(ev.data)]));
      if (c) {
        this.#cache = c;
        this.#host.changed();
      }
    }
    if (r.sent > r.stored.length && reconcile) {
      if (this.#reconcileTimer) clearTimeout(this.#reconcileTimer);
      // fresh: a fetch that started before the ack may not have the rows yet
      this.#reconcileTimer = setTimeout(() => void this.refresh({ fresh: true }), RECONCILE_MS);
    }
    if (r.remaining > 0) this.#scheduleRetry();
  }

  /** The page is being hidden: the held tally and island rows go (queue.ts releaseHeld), what waits for the pace's
   *  trailing flush (a look changed just before the phone locked) and what a flush under way carries, keepalive. */
  #hidden(): void {
    const paced = this.#paceTimer !== null;
    if (paced) clearTimeout(this.#paceTimer!);
    this.#paceTimer = null;
    // (a send in flight goes again too: iOS may cut it as the page sleeps, the record acks a repeat as a duplicate)
    if (!releaseHeld() && !paced && !this.#flushing) return;
    // (its outcome as a flush's: a refusal at hide toasts too, 2026-11-21)
    void flush(Date.now, { keepalive: true }).then((r) => this.#flushed(r, false));
  }

  #kickedAt = -Infinity;
  /** Back on screen or reconnected (iOS often skips `online` after a suspend): what backed off goes now, not after up
   *  to 5 minutes with the network up. At most once per KICK_FLOOR_MS, unless `force` (back online). */
  #kick(force = false): void {
    const now = Date.now();
    if ((!force && now - this.#kickedAt < KICK_FLOOR_MS) || !queued().some((x) => x.tries > 0 && !x.parked && x.nextAt > now)) return;
    this.#kickedAt = now;
    retryNow(now);
    void this.#flush(true);
  }

  /** Wake the queue when its next event is due (a backoff, or the end of an undo window). */
  #scheduleRetry(): void {
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    const next = nextRetryAt();
    if (next === null) return;
    const now = Date.now();
    this.#retryTimer = setTimeout(() => void this.#flush(true), Math.max(250, next - now, this.#flushedAt + SEND_PACE_MS - now));
  }
}
