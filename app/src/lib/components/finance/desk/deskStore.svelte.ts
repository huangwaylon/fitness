// The desk's money (DeskApp.svelte): the record's `fin_*` rows read whole (`snapshot {kinds: 'fin'}`, paged), the
// changes sent as batches (batches.ts: one `events` group each, all or none) and kept on an undo stack, a row's
// history (`finlog`). Online only, unlike the phones' queue: a desk change is a deliberate act, previewed, and either
// the record took it or the badge says 未送信 with 再送 (the same event ids: a resend the record took is a duplicate).
// The key: this session's or the device's (deskParts.ts deskKey); members only, the guest told so before anything.
import type { FinType } from '#lib/contract/finance.ts';
import { ledgerOf, type FinRow, type Ledger } from '#lib/finance/ledger.ts';
import { post, type ApiError } from '#lib/sync/transport.ts';
import { newId } from '../source.ts';
import { localKV, sessionKV, LIVE } from '#lib/sync/storage.ts';
import type { Who } from '#lib/types.ts';
import { swallowed } from '#lib/quiet.ts';
import { LOG_LIMIT, logError, type LogFilter, type LogPage } from '../history.ts';
import { cleanBatch, eventsOf, inverseOf, type Batch } from './batches.ts';
import { deskKey, forgetDevice, keepForSession, keepPaired, pairPlace, replaceAsk, sessionOnly } from './deskParts.ts';
import { redeemCode } from '../pair.ts';

type Data = Record<string, unknown>;

/** A snapshot page's rows at most (the record's own cap is higher; a year's money is ~2k rows). */
const PAGE = 2000;
/** The undo stack's depth. */
const UNDO_MAX = 50;
/** A read on the window's return at most this often (ms): focus and visibilitychange both fire, and a desk
 *  switched to and from often read everything since each time. */
const BACK_GAP_MS = 30_000;

export class DeskStore {
  status = $state<'loading' | 'ready' | 'nokey' | 'guest' | 'error'>('loading');
  me = $state<Who | null>(null);
  error = $state<ApiError | null>(null);
  /** The slots' latest data (`type|id` → row), the record's and this desk's sent over it. */
  #slots = $state.raw(new Map<string, FinRow>());
  ledger: Ledger = $derived(ledgerOf(this.#slots.values()));
  /** The slots as they are: replaced (the ledger rebuilt) only when a read or a send changed them. */
  get slots(): ReadonlyMap<string, FinRow> {
    return this.#slots;
  }
  /** Batches sent and not yet taken (offline, the record away). */
  unsent = $state.raw<Batch[]>([]);
  /** The last send found the record out of reach (offline, unavailable): the badge says オフライン, never ライブ, till a
   *  send or a read gets through. */
  away = $state(false);
  undoStack = $state.raw<Batch[]>([]);
  sessionOnly = $state(sessionOnly(localKV(), sessionKV()));
  #since = '';
  /** The record's epoch the rows are of (a new one: it was rebuilt, everything read again). */
  #rev: unknown = null;
  #reading: Promise<void> | null = null;
  /** When the last read ended well (ms). */
  #readAt = 0;

  key(): string | null {
    return deskKey(localKV(), sessionKV());
  }

  /** Who the key is, then every money row. */
  async load(): Promise<void> {
    const key = this.key();
    if (!key) return void (this.status = 'nokey');
    const who = await post<{ me: Who }>('whoami', {}, { key });
    if (!who.ok) return this.#fail(who.error);
    this.me = who.me;
    if (who.me === 'G') return void (this.status = 'guest');
    await this.refresh(true);
  }

  /** The rows since the last read (`full`: all of them again). One read at a time: a second ask while one runs
   *  waits for it (a full one after it). */
  refresh(full = false): Promise<void> {
    const run = (): Promise<void> => (this.#reading = this.#read(full).finally(() => (this.#reading = null)));
    if (!this.#reading) return run();
    return full ? this.#reading.then(run) : this.#reading;
  }

  /** The window shown or focused again (both fire for one return): a read unless one runs or ended within
   *  BACK_GAP_MS. */
  refreshBack(now = Date.now()): Promise<void> {
    if (this.#reading) return this.#reading;
    if (now - this.#readAt < BACK_GAP_MS) return Promise.resolve();
    return this.refresh();
  }

  async #read(full: boolean): Promise<void> {
    const key = this.key();
    if (!key || this.me === 'G' || !this.me) return;
    const since = full ? '' : this.#since;
    const got: { type: FinType; d: Data }[] = [];
    let after: string | undefined;
    let head: { now: string; rev?: unknown } | null = null;
    for (;;) {
      const r = await post<{ now: string; rev?: unknown; rows: { events: [string, string, string, string, string][] }; next?: string }>(
        'snapshot', { kinds: 'fin', page: PAGE, ...(since ? { since } : {}), ...(after ? { after } : {}) }, { key });
      if (!r.ok) return this.#fail(r.error);
      head ??= r;
      for (const [, , , type, data] of r.rows.events) {
        try {
          got.push({ type: type as FinType, d: JSON.parse(data) as Data });
        } catch {
          swallowed('fin.row.json'); // (a row not JSON: the ledger counts none)
        }
      }
      // (a page may come back empty with a `next`: keep paging till none)
      if (!r.next) break;
      after = r.next;
    }
    // another epoch than the rows' (the record rebuilt): everything again
    if (!full && head.rev !== this.#rev) return this.#read(true);
    this.#rev = head.rev;
    this.#since = head.now;
    this.#readAt = Date.now();
    this.status = 'ready';
    this.error = null;
    this.away = false;
    // nothing new (most reads on the window's return): the rows kept as they are, nothing rebuilt
    if (!full && !got.length) return;
    const slots = full ? new Map<string, FinRow>() : new Map(this.#slots);
    for (const { type, d } of got) slots.set(`${type}|${String(d.id)}`, { type, d });
    // what this desk sent and the record hasn't taken stays over the record's
    for (const b of this.unsent) for (const op of b.ops) slots.set(`${op.type}|${String(op.after.id)}`, { type: op.type, d: op.after });
    this.#slots = slots;
  }

  #fail(e: ApiError): void {
    if (e === 'forbidden' && this.me !== 'A' && this.me !== 'B') this.status = 'guest';
    else if (e === 'unauthorized') this.status = 'nokey';
    else if (this.status === 'loading') this.status = 'error';
    this.error = e;
  }

  /** A slot's data now (null: empty). */
  current = (type: FinType, id: string): Data | null => this.#slots.get(`${type}|${id}`)?.d ?? null;

  #apply(b: Batch): void {
    const s = new Map(this.#slots);
    for (const op of b.ops) s.set(`${op.type}|${String(op.after.id)}`, { type: op.type, d: op.after });
    this.#slots = s;
  }

  /** A batch sent (shown at once); true once the record took all of it. `undoable`: on the ⌘Z stack. */
  async send(sent: Batch, undoable = true): Promise<{ ok: boolean; error?: string }> {
    if (!sent.ops.length) return { ok: true };
    const b = cleanBatch(sent);
    this.#apply(b);
    this.unsent = [...this.unsent, b];
    const r = await this.#post(b);
    if (r.ok) {
      this.unsent = this.unsent.filter((x) => x !== b);
      if (undoable) this.undoStack = [...this.undoStack.slice(1 - UNDO_MAX), b];
    } else if (r.refused) {
      // the record said no (all or none: nothing of it kept): the desk shows the record's again (read whole: putting
      // `before` back would undo a later unsent batch's change of the same slot)
      this.unsent = this.unsent.filter((x) => x !== b);
      await this.refresh(true);
    } else if (undoable) this.undoStack = [...this.undoStack.slice(1 - UNDO_MAX), b];
    return r;
  }

  async #post(b: Batch): Promise<{ ok: boolean; refused?: boolean; error?: string }> {
    const key = this.key();
    if (!key) return { ok: false, error: 'unauthorized' };
    const r = await post<{ results: { ok: boolean; error?: string; detail?: string }[] }>('events', { events: eventsOf(b) }, { key });
    const out = ((): { ok: boolean; refused?: boolean; error?: string } => {
      if (!r.ok) return { ok: false, refused: r.error === 'bad_request' || r.error === 'forbidden', error: r.error };
      const bad = r.results.find((x) => !x.ok && x.detail !== 'group');
      if (!bad) return { ok: true };
      return { ok: false, refused: bad.error !== 'unavailable', error: bad.detail ?? bad.error };
    })();
    // the record answered (took it or said no) or was out of reach: the badge says which
    this.away = !out.ok && !out.refused;
    return out;
  }

  /** 再送: every unsent batch again, in order (the same ids). */
  async resend(): Promise<boolean> {
    for (const b of [...this.unsent]) {
      const r = await this.#post(b);
      if (!r.ok && !r.refused) return false;
      this.unsent = this.unsent.filter((x) => x !== b);
      if (r.refused) await this.refresh(true);
    }
    return true;
  }

  /** ⌘Z: the last batch put back (what's changed since by someone else left alone). */
  async undo(): Promise<{ label: string; skipped: number; ok: boolean } | null> {
    const last = this.undoStack.at(-1);
    if (!last) return null;
    this.undoStack = this.undoStack.slice(0, -1);
    const { batch, skipped } = inverseOf(last, this.current, Date.now(), newId('dku'));
    const r = await this.send(batch, false);
    return { label: last.label, skipped, ok: r.ok };
  }

  /** A page of the history (変更履歴, a row's 履歴), newest first, past `after`; `id` / `who` / `type` the record's filters. The
   *  record's refusal comes back as it said it (`budget`: the account's reads are tight). */
  async feed(f: LogFilter, after?: number): Promise<LogPage | { error: string }> {
    const key = this.key();
    if (!key) return { error: 'unauthorized' };
    const r = await post<LogPage>('finlog', { ...f, desc: true, limit: LOG_LIMIT, ...(after !== undefined ? { after } : {}) }, { key });
    return r.ok ? { rows: r.rows, ...(r.next !== undefined ? { next: r.next } : {}) } : { error: logError(r) };
  }

  /** A pairing code (from a member's phone) redeemed for this device; `session`: kept for this tab only (nothing in
   *  localStorage). This browser's island key of another person (the guest's, the other member's) is replaced only
   *  when `confirmReplace` says so; else this key is kept for this tab alone, theirs left as it was. */
  async pair(code: string, session: boolean, confirmReplace: (message: string) => boolean = (m) => globalThis.confirm?.(m) ?? false): Promise<string | null> {
    const r = await redeemCode(code);
    if (!r.ok) return r.error;
    const where = pairPlace(localKV(), r.key, r.me, session);
    // (the browser's key as whoami found it: the guest's, say, which the island may never have stored as `me`)
    const held = this.me && this.key() === localKV()?.getItem(LIVE.key) ? this.me : null;
    const keep = where === 'ask' ? (confirmReplace(replaceAsk(localKV(), held)) ? 'device' : 'session') : where;
    keepPaired(localKV(), sessionKV(), r.key, r.me, keep);
    this.sessionOnly = keep === 'session';
    this.status = 'loading';
    await this.load();
    return null;
  }

  /** "This session only" on or off. */
  setSessionOnly(on: boolean): void {
    keepForSession(localKV(), sessionKV(), on);
    this.sessionOnly = sessionOnly(localKV(), sessionKV());
  }

  /** 忘れる: the key off this device, the money off the page. */
  forget(): void {
    forgetDevice(localKV(), sessionKV());
    this.#slots = new Map();
    this.undoStack = [];
    this.unsent = [];
    this.away = false;
    this.me = null;
    this.status = 'nokey';
  }
}
