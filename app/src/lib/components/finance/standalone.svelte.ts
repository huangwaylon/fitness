// お金's own app (/money/, docs/finance.md "The /money app"): the record's money slice (`snapshot {kinds: 'fin'}`, paged,
// then polled `since`) in its own IndexedDB copy (moneyCache.ts) under this phone's queue (sync/queue.ts), with /money's
// key (pair.ts; the guest's refused). `?demo` (test mode only): the made-up ledger (store/demo/fin.ts), nothing sent.
import { FIN_LINKED, FIN_NOT_CAT, FIN_STALE, type EventRow } from '#lib/contract/api.ts';
import { finEntryOf, type FinEntry, type FinType } from '#lib/contract/finance.ts';
import { localDateAt } from '#lib/time/dates.ts';
import { finFold, mergeFinRows, type FinQueued } from '#lib/finance/fold.ts';
import { PEOPLE } from '#lib/config/people.ts';
import { getKey, getStoredMe, storeMe } from '#lib/sync/storage.ts';
import { ackedEvents, enqueue, flush, keepAcked, nextRetryAt, queued, retryNow, unpark, type FlushOnly } from '#lib/sync/queue.ts';
import { whoami } from '#lib/sync/transport.ts';
import { testModeAsked } from '#lib/ui-state/testMode.ts';
import { now as sceneNow } from '#lib/time/clock.ts';
import type { PersonId } from '#lib/types.ts';
import { readMoney, writeCursor, writeMoney, type MoneyCache } from './moneyCache.ts';
import { finToast, isFinOp, type MoneySource } from './source.ts';
import { readFin } from './readFin.ts';
import { keepKey, letGo, moneyKey, redeemCode, type Confirm, type PairResult } from './pair.ts';
import { onReturn } from '#lib/onReturn.ts';
import { online } from '#lib/ui-state/online.svelte.ts';

/** A background read's floor (a phone shown again, back online). */
const READ_FLOOR_MS = 30_000;
/** What this app sends of the queue it shares with the island's page (a tab of it open beside): お金's own ops only, the
 *  island's left to it (its flush shows their acks: ledgers, rows). */
const isFin: FlushOnly = isFinOp;

class StandaloneMoney implements MoneySource {
  /** `pair`: no key yet; `guest`: the guest's key (メンバー専用). */
  state = $state<'loading' | 'pair' | 'guest' | 'ready'>('loading');
  /** The phone offline (ui-state/online), or the relay not reached by the last send or read. */
  get offline(): boolean {
    return !online.current || this.#unreached;
  }
  /** The last send or read didn't reach the relay ('offline'); cleared by one that did. */
  #unreached = $state(false);
  /** The key stopped working (the record answered `unauthorized`: rotated, docs/finance-runbooks.md): the pairing asks
   *  for a new code, saying why; the queue and the copy are kept, so pairing again as the same member sends them. */
  rekey = $state(false);
  /** The adds the record refused for their category (FIN_NOT_CAT: Settings removed or renamed it after this phone's last
   *  read, adds made offline), oldest first: what was typed, for MoneyView to open its form on again, one at a time, to
   *  pick one, never lost (several go in one flush; another can be refused while a form is up). */
  #refused = $state.raw<FinEntry[]>([]);
  /** No copy kept and the first read on its way (MoneySource.loading). */
  loading = $state(false);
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
  /** The key the state is for (null: none usable here). */
  #key: string | null = null;

  #folded = $derived.by(() => {
    void this.#tick;
    const mine: FinQueued[] = this.#demo ? this.#demoEvents : [...ackedEvents(), ...queued()].filter(isFinOp);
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

  /** As the page mounts: the demo, or the kept key and copy, then a read. Mounted again (the window narrowed from the
   *  desk view): opened again if /money's key changed there. */
  async start(): Promise<void> {
    if (this.#started) {
      if (!this.#demo && usableKey() !== this.#key) (this.#gen++, await this.#open());
      return;
    }
    this.#started = true;
    // back online, or shown again with the relay unreached (the network came back while hidden: no 'online' then):
    // the queue and the rows at once; shown again otherwise: the queue, the rows past READ_FLOOR_MS
    onReturn((why) => void this.sync(why !== 'online' && !this.#unreached));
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
    const key = (this.#key = usableKey());
    let me = getStoredMe();
    this.#cache = null;
    this.#rows = [];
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
    this.#firstRead();
  }

  /** A read, said as loading while there's no copy to show (a first launch, another person's pairing). */
  #firstRead(): void {
    this.loading = !this.#cache;
    void this.sync().finally(() => (this.loading = false));
  }

  send(type: FinType, data: Record<string, unknown>, base?: Record<string, unknown>): boolean {
    if (this.state !== 'ready' || this.#moved()) return false;
    if (this.#demo) this.#demoEvents = [...this.#demoEvents, { id: `demo-${this.#demoEvents.length}`, type, data }];
    else enqueue(type, data, Date.now(), 0, undefined, base);
    this.#tick++;
    if (!this.#demo) void this.#flush();
    return true;
  }

  /** The header's ↻: the queue sent (what was set aside too, as the island's sync tap: queue.ts unpark), then the rows
   *  read on. */
  refresh(): Promise<void> {
    if (!this.#demo && this.state === 'ready') unpark();
    return this.sync();
  }

  /** The queue sent (what can go), then the rows read on (`background`: not within READ_FLOOR_MS of the last). Asked
   *  for (↻, back online, shown again with the relay unreached): a backoff not sat out (queue.ts retryNow: minutes
   *  offline grow it to 5 min, and 保存中… stayed that long with the network back). */
  async sync(background = false): Promise<void> {
    if (this.#demo || this.state !== 'ready' || this.#moved()) return;
    if (!background) retryNow();
    await this.#flush();
    if (this.state !== 'ready') return;
    if (background && Date.now() - this.#readAt < READ_FLOOR_MS) return;
    await this.#read();
  }

  async #flush(): Promise<void> {
    if (!queued().some(isFin) || this.#moved()) return;
    const r = await flush(Date.now, { only: isFin });
    this.#tick++;
    if (r.error === 'offline') this.#unreached = true;
    else if (r.sent) this.#unreached = false;
    // an op the record refused (left the queue: it would be refused every time) is said, as the island's are
    // (store/live.ts state.saveFailed): its 追加しました was only the queue's
    // (an edit made over a copy the other phone had changed meanwhile, FIN_STALE: said, never silent, and the
    // entry read again, so the form shows it as it now stands)
    // (an add refused for its category: its form again, MoneyView; an edit refused for a bank line's link, why)
    const stale = r.dropped.some((e) => isFin(e) && e.detail === FIN_STALE);
    const adds = r.dropped.flatMap((e) => (e.type === 'fin_e' && !e.base && e.detail === FIN_NOT_CAT ? (finEntryOf(e.data) ?? []) : []));
    if (adds.length) this.#refused = [...this.#refused, ...adds];
    if (stale) finToast('fin.stale', 6000);
    else if (adds.length) finToast('fin.refused.cat', 6000);
    else if (r.dropped.some((e) => isFin(e) && e.detail === FIN_LINKED)) finToast('fin.refused.linked', 6000);
    else if (r.dropped.some(isFin)) finToast('fin.toast.failed', 4000);
    if (r.sent || stale) void this.#read();
    // (the queue leaves an op refused `unauthorized` due at once: retried, it'd go every second for as long as the page
    // is open; the code screen instead)
    if (r.error === 'unauthorized') return this.#keyGone();
    // the next try when the queue says (a backoff), never a loop of our own
    if (this.#retry) clearTimeout(this.#retry);
    const at = nextRetryAt(Date.now(), isFin);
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
      const head = await readFin(['fin'], since, { stop: () => gen !== this.#gen });
      if (!head) return;
      if ('error' in head) {
        if (head.error === 'unauthorized') return this.#keyGone();
        if (head.error === 'offline') this.#unreached = true;
        // the guest's key (pasted before this app refused it, or rotated): never the money
        if (head.error === 'forbidden') this.state = 'guest';
        return;
      }
      const got = head.rows;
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
        this.#unreached = false;
        const acked = ackedEvents(), kept = acked.filter((e) => !isFinOp(e) || (e.ackedAt ?? 0) >= started);
        if (kept.length !== acked.length) (keepAcked(kept), this.#tick++);
        await writeCursor(head.rev, head.now);
        return;
      }
      const rows = mergeFinRows(since ? (this.#cache?.rows ?? []) : [], got);
      this.#cache = { v: 1, me: head.me, rev: head.rev, since: head.now, rows };
      this.#rows = rows;
      this.#readAt = Date.now();
      this.#unreached = false;
      // the acked events this read began after: their rows are in (an older ack's row came with an earlier read)
      keepAcked(ackedEvents().filter((e) => !isFinOp(e) || (e.ackedAt ?? 0) >= started));
      this.#tick++;
      await writeMoney(this.#cache);
      return;
    }
  }

  /** The oldest add refused for its category, next for its form (null: none). */
  get refusedAdd(): FinEntry | null {
    return this.#refused[0] ?? null;
  }
  /** The oldest refused add, taken: its form opens on it (the next one once it closes, MoneyView). */
  takeRefused(): FinEntry | null {
    const [e = null, ...rest] = this.#refused;
    this.#refused = rest;
    return e;
  }

  /** The device's key changed under this ready view (another tab of this browser paired as the other member, or let
   *  go): opened again on it, true. The queue sends with the device's key (getKey), and nothing ever compared it with
   *  the one the view is for: an add made here went out under the other member's key. */
  #moved(): boolean {
    if (this.#demo || this.state !== 'ready' || usableKey() === this.#key) return false;
    this.#gen++;
    void this.#open();
    return true;
  }

  /** The key refused (rotated): the code screen, saying why; nothing dropped (unpair's letGo would drop the queue). */
  #keyGone(): void {
    if (this.#retry) clearTimeout(this.#retry);
    this.#retry = null;
    this.#gen++;
    this.#key = null;
    this.rekey = true;
    this.state = 'pair';
  }

  /** A one-time code from the island app (`ABCD-EFGH`): this member's key. */
  async redeem(code: string, confirm?: Confirm): Promise<PairResult> {
    const r = await redeemCode(code);
    return r.ok ? this.#paired(r.key, r.me, confirm) : r.error;
  }

  /** The key pasted (whoami says whose). */
  async pairKey(key: string, confirm?: Confirm): Promise<PairResult> {
    const r = await whoami(key);
    if (!r.ok) return r.error === 'unauthorized' || r.error === 'bad_request' ? 'wrong' : r.error === 'offline' ? 'offline' : 'wait';
    if (r.me === 'G') return (this.state = 'guest');
    return this.#paired(key, r.me, confirm);
  }

  /** The key kept on this device (pair.ts keepKey: another person's island key replaced only when `confirm` says so). */
  async #paired(key: string, me: PersonId, confirm?: Confirm): Promise<'ok' | 'kept'> {
    const other = getStoredMe() !== me;
    if ((await keepKey(key, me, { confirm })) === 'kept') return 'kept';
    this.#gen++;
    this.#key = key;
    if (other) {
      this.#cache = null;
      this.#rows = [];
    }
    this.#me = me;
    this.rekey = false;
    this.state = 'ready';
    this.#firstRead();
    return 'ok';
  }

  /** この端末を外す: this app's money gone, back to pairing (pair.ts letGo: in a browser tab the island stays signed in). */
  async unpair(): Promise<void> {
    this.#gen++;
    this.#key = null;
    this.#cache = null;
    this.#rows = [];
    this.#tick++;
    this.state = 'pair';
    await letGo();
    this.#tick++;
  }
}

/** The key this view can send with: /money's, when it is the device's (the queue sends with that; a desk tab's own
 *  key, このセッションだけ, isn't). */
const usableKey = (): string | null => {
  const key = moneyKey();
  return key && key === getKey() ? key : null;
};

export const standaloneMoney = new StandaloneMoney();
