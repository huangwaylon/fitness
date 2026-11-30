// お金's own app (/money/, docs/finance.md "The /money app"): the record's money slice (`snapshot {kinds: 'fin'}`,
// paged, then polled `since`) kept in its own IndexedDB copy (moneyCache.ts), this phone's queue over it
// (sync/queue.ts). Its key: from a one-time code (pair.ts) or pasted (whoami); the guest's refused (メンバー専用).
// `?demo` (test mode only): the made-up ledger (store/demo/fin.ts), nothing sent.
import type { EventRow, Who } from '#lib/contract/api.ts';
import { SNAPSHOT_PAGE } from '#lib/contract/api.ts';
import type { FinType } from '#lib/contract/finance.ts';
import { localDateAt } from '#lib/contract/tokyo.ts';
import { finFold, mergeFinRows, type FinQueued } from '#lib/finance/fold.ts';
import { PEOPLE } from '#lib/config/people.ts';
import { LIVE, getKey, getStoredMe, localKV, remove, storeMe, writeRaw } from '#lib/sync/storage.ts';
import { ackedEvents, clearQueue, dropEvents, enqueue, flush, keepAcked, nextRetryAt, queued } from '#lib/sync/queue.ts';
import { post, whoami } from '#lib/sync/transport.ts';
import { testModeAsked } from '#lib/ui-state/testMode.ts';
import { now as sceneNow } from '#lib/time/clock.ts';
import type { PersonId } from '#lib/types.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';
import { t } from '#lib/i18n/index.ts';
import { dropMoney, readMoney, writeCursor, writeMoney, type MoneyCache } from './moneyCache.ts';
import type { MoneySource } from './source.ts';
import { redeemCode } from './pair.ts';

/** A pairing's answer, as the page says it: kept and ready; the code or key refused; the relay busy or its reply
 *  unreadable; the relay unreachable; the guest's key (メンバー専用); another person's island key kept (not replaced). */
type PairResult = 'ok' | 'wrong' | 'wait' | 'offline' | 'guest' | 'kept';
/** Asks before a browser tab's island key of another person is replaced (true: replace). */
type Confirm = (message: string) => boolean;
const confirmBox: Confirm = (m) => globalThis.confirm?.(m) ?? false;

type Reply = { ok: true; me: Who; now: string; rev: string; rows: { events: EventRow[] }; next?: string };
/** A background read's floor (a phone shown again, back online). */
const READ_FLOOR_MS = 30_000;

class StandaloneMoney implements MoneySource {
  /** `pair`: no key yet; `guest`: the guest's key (メンバー専用). */
  state = $state<'loading' | 'pair' | 'guest' | 'ready'>('loading');
  offline = $state(typeof navigator !== 'undefined' && navigator.onLine === false);
  /** The last read failed (the copy shown). */
  failed = $state(false);
  #me = $state<PersonId>('A');
  #rows = $state.raw<EventRow[]>([]);
  /** Bumped as the queue changes (it lives in localStorage, unseen by the signals). */
  #tick = $state(0);
  #demo = false;
  #demoEvents: FinQueued[] = [];
  #cache: MoneyCache | null = null;
  #readAt = 0;
  #reading: { gen: number; p: Promise<void> } | null = null;
  #retry: ReturnType<typeof setTimeout> | null = null;
  #started = false;
  /** Bumped as the pairing changes (paired, この端末を外す): a read begun before writes nothing. */
  #gen = 0;

  #folded = $derived.by(() => {
    void this.#tick;
    const mine: FinQueued[] = this.#demo ? this.#demoEvents : [...ackedEvents(), ...queued()].filter((e) => e.type.startsWith('fin_'));
    return finFold(this.#rows, mine, this.#demo);
  });

  get me(): PersonId {
    return this.#me;
  }
  get names() {
    return { A: PEOPLE.A.villager, B: PEOPLE.B.villager };
  }
  get today(): string {
    void this.#tick;
    return localDateAt(this.#demo ? sceneNow().getTime() : Date.now());
  }
  get ledger() {
    return this.#folded.ledger;
  }
  get pending() {
    return this.#folded.pending;
  }

  /** Once, as the page mounts: the demo, or the kept key and copy, then a read. */
  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    addEventListener('online', () => ((this.offline = false), void this.sync()));
    addEventListener('offline', () => (this.offline = true));
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void this.sync(true));
    if (testModeAsked(new URLSearchParams(location.search))) return this.#startDemo();
    await this.#open();
  }

  async #startDemo(): Promise<void> {
    this.#demo = true;
    const as = new URLSearchParams(location.search).get('as');
    if (as === 'G') return void (this.state = 'guest');
    this.#me = as === 'B' ? 'B' : 'A';
    const { demoFinRows } = await import('#lib/store/demo/fin.ts');
    this.#rows = demoFinRows(sceneNow().getTime());
    this.state = 'ready';
  }

  async #open(): Promise<void> {
    const key = getKey();
    let me = getStoredMe();
    if (!key || localKV()?.getItem(LIVE.moneyOff)) return void (this.state = 'pair');
    // (a key kept without its person: whoami says whose; unreachable, the pairing waits for a retry)
    if (!me) {
      const r = await whoami(key);
      if (!r.ok) return void (this.state = 'pair');
      storeMe((me = r.me));
    }
    if (me === 'G') return void (this.state = 'guest');
    this.#me = me;
    const c = await readMoney();
    this.#cache = c && c.me !== 'G' ? c : null;
    this.#rows = this.#cache?.rows ?? [];
    this.state = 'ready';
    void this.sync();
  }

  send(type: FinType, data: Record<string, unknown>): boolean {
    if (this.state !== 'ready') return false;
    if (this.#demo) this.#demoEvents = [...this.#demoEvents, { id: `demo-${this.#demoEvents.length}`, type, data }];
    else enqueue(type, data);
    this.#tick++;
    if (!this.#demo) void this.#flush();
    return true;
  }

  /** The header's ↻: the queue sent, then the rows read on. */
  refresh(): Promise<void> {
    return this.sync();
  }

  /** The queue sent (what can go), then the rows read on (`background`: not within READ_FLOOR_MS of the last). */
  async sync(background = false): Promise<void> {
    if (this.#demo || this.state !== 'ready') return;
    await this.#flush();
    if (background && Date.now() - this.#readAt < READ_FLOOR_MS) return;
    await this.#read();
  }

  async #flush(): Promise<void> {
    if (!queued().length) return;
    const r = await flush();
    this.#tick++;
    if (r.error === 'offline') this.offline = true;
    else if (r.sent) this.offline = false;
    // an op the record refused (left the queue: it would be refused every time) is said, as the island's are
    // (store/live.ts state.saveFailed): its 追加しました was only the queue's
    if (r.dropped.some((e) => e.type.startsWith('fin_'))) toasts.show(t('fin.toast.failed'), 4000);
    if (r.sent) void this.#read();
    // the next try when the queue says (a backoff), never a loop of our own
    if (this.#retry) clearTimeout(this.#retry);
    const at = nextRetryAt();
    if (at !== null) this.#retry = setTimeout(() => void this.#flush(), Math.max(1000, at - Date.now()));
  }

  /** The money slice since the copy's last read (all of it on a new epoch), page by page; the copy kept. */
  #read(): Promise<void> {
    if (this.#reading?.gen === this.#gen) return this.#reading.p;
    const r = { gen: this.#gen, p: this.#readOnce().finally(() => this.#reading === r && (this.#reading = null)) };
    this.#reading = r;
    return r.p;
  }
  async #readOnce(): Promise<void> {
    const started = Date.now(), gen = this.#gen;
    let since = this.#cache?.since ?? null;
    for (let again = 0; again < 2; again++) {
      const got: EventRow[] = [];
      let after: string | undefined, head: Reply | null = null;
      for (;;) {
        const r = await post<Omit<Reply, 'ok'>>('snapshot', { kinds: 'fin', page: SNAPSHOT_PAGE, ...(since ? { since } : {}), ...(after ? { after } : {}) });
        if (gen !== this.#gen) return;
        if (!r.ok) {
          this.failed = r.error !== 'offline';
          if (r.error === 'offline') this.offline = true;
          // the guest's key (pasted before this app refused it, or rotated): never the money
          if (r.error === 'forbidden') this.state = 'guest';
          return;
        }
        head ??= r as Reply;
        got.push(...(r.rows?.events ?? []));
        // (a page may come back empty with a `next`: keep going)
        if (!r.next) break;
        after = r.next;
      }
      // another epoch than the copy's (the record rebuilt): everything again
      if (since && this.#cache && head.rev !== this.#cache.rev) {
        since = null;
        this.#cache = null;
        continue;
      }
      // nothing new (most polls): the rows kept as they are, only the cursor stored
      if (since && this.#cache && !got.length) {
        this.#cache = { ...this.#cache, since: head.now };
        this.#readAt = Date.now();
        this.failed = false;
        this.offline = false;
        const acked = ackedEvents(), kept = acked.filter((e) => !e.type.startsWith('fin_') || (e.ackedAt ?? 0) >= started);
        if (kept.length !== acked.length) (keepAcked(kept), this.#tick++);
        await writeCursor(head.rev, head.now);
        return;
      }
      const rows = mergeFinRows(since ? (this.#cache?.rows ?? []) : [], got);
      this.#cache = { v: 1, me: head.me, rev: head.rev, since: head.now, rows };
      this.#rows = rows;
      this.#readAt = Date.now();
      this.failed = false;
      this.offline = false;
      // the acked events this read began after: their rows are in (an older ack's row came with an earlier read)
      keepAcked(ackedEvents().filter((e) => !e.type.startsWith('fin_') || (e.ackedAt ?? 0) >= started));
      this.#tick++;
      await writeMoney(this.#cache);
      return;
    }
  }

  /** A one-time code from the island app (`ABCD-EFGH`): this member's key. */
  async redeem(code: string, confirm: Confirm = confirmBox): Promise<PairResult> {
    const r = await redeemCode(code);
    return r.ok ? this.#paired(r.key, r.me, confirm) : r.error;
  }

  /** The key pasted (whoami says whose). */
  async pairKey(key: string, confirm: Confirm = confirmBox): Promise<PairResult> {
    const r = await whoami(key);
    if (!r.ok) return r.error === 'unauthorized' || r.error === 'bad_request' ? 'wrong' : r.error === 'offline' ? 'offline' : 'wait';
    if (r.me === 'G') return (this.state = 'guest');
    return this.#paired(key, r.me, confirm);
  }

  /** The key kept. In a browser tab (the island's storage too) another person's island key is replaced only when
   *  `confirm` says so; replaced, that person's unsent island events and outbox go with it (as the island's own
   *  pairing drops them). */
  async #paired(key: string, me: PersonId, confirm: Confirm): Promise<'ok' | 'kept'> {
    // (the desk's pairPlace `ask`: a key kept, not this one, and not known to be this person's)
    const held = getKey();
    if (!ownStorage() && held && held !== key && getStoredMe() !== me && !confirm(this.#replaceAsk())) return 'kept';
    this.#gen++;
    if (getStoredMe() !== me) {
      clearQueue();
      remove(localKV(), LIVE.outbox);
      await dropMoney();
      this.#cache = null;
      this.#rows = [];
    }
    writeRaw(localKV(), LIVE.key, key);
    storeMe(me);
    remove(localKV(), LIVE.moneyOff);
    this.#me = me;
    this.state = 'ready';
    void this.sync();
    return 'ok';
  }

  /** The question before the island's key of another person is replaced, naming whose it is. */
  #replaceAsk(): string {
    const held = getStoredMe();
    const name = held === 'A' || held === 'B' ? this.names[held] : t(held === 'G' ? 'fin.pair.guestName' : 'fin.pair.someoneName');
    return t('fin.pair.replaceAsk', { name });
  }

  /** この端末を外す: this app's money gone (its queued and acked ops, its copy), back to pairing. The key goes only where
   *  it is this app's alone (ownStorage); in a browser tab the island's key, queue, outbox and snapshot stay and this
   *  page asks for a code again (LIVE.moneyOff). */
  async unpair(): Promise<void> {
    this.#gen++;
    dropEvents((e) => e.type.startsWith('fin_'));
    this.#cache = null;
    this.#rows = [];
    await dropMoney();
    if (ownStorage()) {
      remove(localKV(), LIVE.key);
      remove(localKV(), LIVE.me);
      remove(localKV(), LIVE.outbox);
      // (the island's snapshot cache, if the island was ever opened in this container)
      await import('#lib/sync/cache.ts').then((m) => m.clearCache(), () => {});
    } else writeRaw(localKV(), LIVE.moneyOff, '1');
    // (the worker's cache stays: public files only, no money)
    this.#tick++;
    this.state = 'pair';
  }
}

/** Whether this page's storage is its own: an iOS home-screen app (`navigator.standalone`, Safari's alone: its own
 *  container). Not `display-mode: standalone` alone: a desktop browser's installed app shares the browser's storage. */
const ownStorage = (): boolean => (globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone === true;

export const standaloneMoney = new StandaloneMoney();
