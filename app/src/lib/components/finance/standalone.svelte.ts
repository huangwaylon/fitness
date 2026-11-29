// お金's own app (/money/, docs/finance.md "The /money app"): the member's money from the record's money slice alone
// (`snapshot {kinds: 'fin'}`, paged, then polled `since`), kept in its own IndexedDB copy (moneyCache.ts: it opens on
// it, offline too), with this phone's queue over it (sync/queue.ts: an add made offline waits there, 保存中…, and goes
// when the phone is back). Its key: redeemed from a one-time code (pairredeem) or pasted (whoami); the guest's refused
// (メンバー専用). 「この端末を外す」 wipes the money (the key too where it is this app's alone: unpair). `?demo` (test mode only): the made-up ledger
// (store/demo/fin.ts), nothing sent.
import type { EventRow, Who } from '#lib/contract/api.ts';
import { SNAPSHOT_PAGE } from '#lib/contract/api.ts';
import type { FinType } from '#lib/contract/finance.ts';
import { localDateAt } from '#lib/contract/tokyo.ts';
import { finFold, mergeFinRows, type FinQueued } from '#lib/finance/fold.ts';
import { PEOPLE } from '#lib/config/people.ts';
import { LIVE, getKey, getStoredMe, localKV, remove, storeMe, writeRaw } from '#lib/sync/storage.ts';
import { ackedEvents, clearQueue, dropEvents, enqueue, flush, keepAcked, nextRetryAt, queued } from '#lib/sync/queue.ts';
import { post, relayUrl, whoami } from '#lib/sync/transport.ts';
import { testModeAsked } from '#lib/ui-state/testMode.ts';
import { now as sceneNow } from '#lib/time/clock.ts';
import type { PersonId } from '#lib/types.ts';
import { toasts } from '#lib/ui-state/toast.svelte.ts';
import { t } from '#lib/i18n/index.ts';
import { swallowed } from '#lib/quiet.ts';
import { dropMoney, readMoney, writeCursor, writeMoney, type MoneyCache } from './moneyCache.ts';
import type { MoneySource } from './source.ts';

/** A pairing's answer, as the page says it: kept and ready; the code or key refused; the relay busy or its reply
 *  unreadable; the relay unreachable; the guest's key (メンバー専用). */
type PairResult = 'ok' | 'wrong' | 'wait' | 'offline' | 'guest';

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
  #reading: Promise<void> | null = null;
  #retry: ReturnType<typeof setTimeout> | null = null;
  #started = false;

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
    return (this.#reading ??= this.#readOnce().finally(() => (this.#reading = null)));
  }
  async #readOnce(): Promise<void> {
    const started = Date.now();
    let since = this.#cache?.since ?? null;
    for (let again = 0; again < 2; again++) {
      const got: EventRow[] = [];
      let after: string | undefined, head: Reply | null = null;
      for (;;) {
        const r = await post<Omit<Reply, 'ok'>>('snapshot', { kinds: 'fin', page: SNAPSHOT_PAGE, ...(since ? { since } : {}), ...(after ? { after } : {}) });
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
      // nothing new (most polls: each show, ≤ every 30 s): the rows kept as they are (the fold's own memo holds), only
      // the cursor stored; it re-parsed every row, recomputed the ledger and rewrote the whole copy (~890 KB at 5k)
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

  /** A one-time code from the island app (`ABCD-EFGH`): this member's key. The relay unreachable is `offline`, a
   *  reply not JSON (a proxy's page) `wait`: each counted for IslandLog (`swallow:fin.pair.net` / `.reply`). */
  async redeem(code: string): Promise<PairResult> {
    const url = relayUrl('/api');
    if (!url) return 'wait';
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'pairredeem', code }) });
    } catch {
      swallowed('fin.pair.net');
      return 'offline';
    }
    let r: { ok?: boolean; me?: unknown; key?: unknown; error?: unknown };
    try {
      r = (await res.json()) as typeof r;
    } catch {
      swallowed('fin.pair.reply');
      return 'wait';
    }
    if (r.ok && typeof r.key === 'string' && (r.me === 'A' || r.me === 'B')) return this.#paired(r.key, r.me);
    return r.error === 'forbidden' || r.error === 'bad_request' ? 'wrong' : 'wait';
  }

  /** The old way: the key pasted (whoami says whose). */
  async pairKey(key: string): Promise<PairResult> {
    const r = await whoami(key);
    if (!r.ok) return r.error === 'unauthorized' || r.error === 'bad_request' ? 'wrong' : r.error === 'offline' ? 'offline' : 'wait';
    if (r.me === 'G') return (this.state = 'guest');
    return this.#paired(key, r.me);
  }

  async #paired(key: string, me: PersonId): Promise<'ok'> {
    if (getStoredMe() !== me) {
      clearQueue();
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

  /** この端末を外す: this app's money gone (its queued and acked ops, its copy), back to pairing. The key goes only where
   *  it is this app's alone (ownStorage: the home-screen app's own container); in a browser tab the storage is the
   *  island's too, and clearing the key there signed the island out and lost its unsent events, so the island's key,
   *  queue, live outbox and snapshot stay and only this page lets go (LIVE.moneyOff: it asks for a code again). */
  async unpair(): Promise<void> {
    dropEvents((e) => e.type.startsWith('fin_'));
    this.#cache = null;
    this.#rows = [];
    await dropMoney();
    if (ownStorage()) {
      remove(localKV(), LIVE.key);
      remove(localKV(), LIVE.me);
      remove(localKV(), LIVE.outbox);
      // (the island's snapshot cache, its money rows with it: none in this container unless the island was opened here;
      // loaded only for this, its module the island's, and skipped offline)
      await import('#lib/sync/cache.ts').then((m) => m.clearCache(), () => {});
    } else writeRaw(localKV(), LIVE.moneyOff, '1');
    // (the worker's cache stays: the app's own public files only, no money in it, and it fills only as a new version
    // installs, so a phone paired again would launch offline to nothing until the next deploy)
    this.#tick++;
    this.state = 'pair';
  }
}

/** Whether this page's storage is its own: an iOS home-screen app (`navigator.standalone`, Safari's alone: its own
 *  container). Not `display-mode: standalone` alone: a desktop browser's installed app shares the browser's storage. */
const ownStorage = (): boolean => (globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone === true;

export const standaloneMoney = new StandaloneMoney();
