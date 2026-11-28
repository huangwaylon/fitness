// お金's own app (/money/, docs/finance.md "The /money app"): the member's money from the record's money slice alone
// (`snapshot {kinds: 'fin'}`, paged, then polled `since`), kept in its own IndexedDB copy (moneyCache.ts: it opens on
// it, offline too), with this phone's queue over it (sync/queue.ts: an add made offline waits there, 保存中…, and goes
// when the phone is back). Its key: redeemed from a one-time code (pairredeem) or pasted (whoami); the guest's refused
// (メンバー専用). A redeemed code gives a device token (devices.ts), removable from the members' lists: refused
// (`unauthorized`), this app wipes itself back to pairing. 「この端末を外す」 removes its token on the relay (a device
// token's) and wipes the key, the queue and the copy. `?demo` (test mode only): the made-up ledger
// (store/demo/fin.ts), nothing sent.
import type { EventRow, Who } from '#lib/contract/api.ts';
import { SNAPSHOT_PAGE } from '#lib/contract/api.ts';
import type { FinType } from '#lib/contract/finance.ts';
import { localDateAt } from '#lib/contract/tokyo.ts';
import { finFold, mergeFinRows, type FinQueued } from '#lib/finance/fold.ts';
import { PEOPLE } from '#lib/config/people.ts';
import { LIVE, getKey, getStoredMe, localKV, remove, storeMe, writeRaw } from '#lib/sync/storage.ts';
import { ackedEvents, clearQueue, enqueue, flush, keepAcked, nextRetryAt, queued } from '#lib/sync/queue.ts';
import { post, relayUrl, whoami } from '#lib/sync/transport.ts';
import { testModeAsked } from '#lib/ui-state/testMode.ts';
import { now as sceneNow } from '#lib/time/clock.ts';
import type { PersonId } from '#lib/types.ts';
import { dropMoney, readMoney, writeMoney, type MoneyCache } from './moneyCache.ts';
import type { MoneySource } from './source.ts';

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
    if (!key) return void (this.state = 'pair');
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
          // this device removed (a member's list) or its key rotated: back to pairing, nothing kept
          if (r.error === 'unauthorized') await this.#wipe();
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

  /** A one-time code from the island app (`ABCD-EFGH`): a device token of this member's; `label` its name in the
   *  members' list (MoneyPair: devices.ts deviceLabel). */
  async redeem(code: string, label = ''): Promise<'ok' | 'wrong' | 'wait' | 'guest'> {
    const url = relayUrl('/api');
    if (!url) return 'wait';
    let r: { ok?: boolean; me?: unknown; key?: unknown; error?: unknown };
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'pairredeem', code, label }) });
      r = (await res.json()) as typeof r;
    } catch {
      return 'wait';
    }
    if (r.ok && typeof r.key === 'string' && (r.me === 'A' || r.me === 'B')) return this.#paired(r.key, r.me);
    return r.error === 'forbidden' || r.error === 'bad_request' ? 'wrong' : 'wait';
  }

  /** The old way: the key pasted (whoami says whose). */
  async pairKey(key: string): Promise<'ok' | 'wrong' | 'wait' | 'guest'> {
    const r = await whoami(key);
    if (!r.ok) return r.error === 'unauthorized' || r.error === 'bad_request' ? 'wrong' : 'wait';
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
    this.#me = me;
    this.state = 'ready';
    void this.sync();
    return 'ok';
  }

  /** この端末を外す: a device token removed on the relay (not waited for), then #wipe. */
  async unpair(): Promise<void> {
    const key = getKey();
    // (devices.ts loaded on use: /money's first load stays in its budget; offline, the wipe goes on regardless)
    if (key) void import('./devices.ts').then((d) => d.isDeviceToken(key) && d.revokeDevice(undefined, key)).catch(() => {});
    await this.#wipe();
  }

  /** The key, the queue, the copy and the app's caches gone; back to pairing. */
  async #wipe(): Promise<void> {
    clearQueue();
    remove(localKV(), LIVE.key);
    remove(localKV(), LIVE.me);
    this.#cache = null;
    this.#rows = [];
    await dropMoney();
    try {
      for (const k of await caches.keys()) if (k.startsWith('island-money-')) await caches.delete(k);
    } catch {
      /* no Cache API */
    }
    this.#tick++;
    this.state = 'pair';
  }
}

export const standaloneMoney = new StandaloneMoney();
