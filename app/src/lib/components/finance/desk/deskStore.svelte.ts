// The desk's money (DeskApp.svelte): the record's `fin_*` rows read whole (../readFin.ts: `snapshot {kinds: 'fin'}`
// and the member's own bank lines, `{kinds: 'bank'}`, paged), the
// changes sent as batches (batches.ts: one `events` group each, all or none) and kept on an undo stack, a row's
// history (`finlog`). Online only, unlike the phones' queue: a desk change is a deliberate act, previewed, and either
// the record took it or the badge says 未送信 with 再送 (the same event ids: a resend the record took is a duplicate).
// The key: /money's (../pair.ts moneyKey, the phone view's too); members only, the guest told so before anything.
import type { RowsToday } from '#lib/contract/api.ts';
import type { FinLogRow, FinType } from '#lib/contract/finance.ts';
import { finBankOf, type FinBank } from '#lib/contract/finBank.ts';
import { finSlot, isFinType, isOwnerType } from '#lib/contract/finSlot.ts';
import { finRulesOf, rulesId, type FinRules } from '#lib/contract/finRules.ts';
import { finRowsOf } from '#lib/finance/fold.ts';
import { ledgerOf, type FinRow, type Ledger } from '#lib/finance/ledger.ts';
import { post, whoami, type ApiError } from '#lib/sync/transport.ts';
import { idFor } from './batchKind.ts';
import { getKey } from '#lib/sync/storage.ts';
import type { Who } from '#lib/types.ts';
import type { LogFilter, LogPage } from '../history.ts';
import { finlogPage } from '../history.svelte.ts';
import { readFin } from '../readFin.ts';
import { cleanBatch, eventsOf, inverseOf, type Batch } from './batches.ts';
import { keepKey, letGo, moneyKey, redeemCode, tabOnly, type Confirm, type PairResult } from '../pair.ts';

type Data = Record<string, unknown>;

/** A snapshot page's rows at most (the record's own cap is higher; a year's money is ~2k rows). */
const PAGE = 2000;
/** The undo stack's depth. */
const UNDO_MAX = 50;
/** A read on the window's return at most this often (ms): focus and visibilitychange both fire, and a desk
 *  switched to and from often read everything since each time. */
const BACK_GAP_MS = 30_000;

/** A slot's key (contract/finSlot.ts finSlot: `type|id`; null for a malformed id). */
const slotKey = (type: string, d: Data): string | null => (isFinType(type) ? finSlot(type, d) : null);
/** An op's data over its slot (one the record would refuse for its id: left out, the record's answer says so). */
function setOp(slots: Map<string, FinRow>, op: Batch['ops'][number]): void {
  const k = slotKey(op.type, op.after);
  if (k) slots.set(k, { type: op.type, d: op.after });
}

/** A slot's bank line, read again only when the row is another (the Bank tab keeps each line's memo text by it). */
const linesKept = new WeakMap<FinRow, FinBank | null>();
/** The bank lines among the slots, by key (a line the contract doesn't read left out). */
function bankOf(rows: Iterable<FinRow>): Map<string, FinBank> {
  const out = new Map<string, FinBank>();
  for (const r of rows) {
    if (r.type !== 'fin_b') continue;
    let b = linesKept.get(r);
    if (b === undefined) linesKept.set(r, (b = finBankOf(r.d)));
    if (b) out.set(b.id, b);
  }
  return out;
}

/** The rules of a slot's row, read again only when the row is another (the import's preparation keeps by them). */
const rulesKept = new WeakMap<FinRow, FinRules | null>();
function rulesOf(r: FinRow | undefined): FinRules | null {
  if (!r) return null;
  if (!rulesKept.has(r)) rulesKept.set(r, finRulesOf(r.d));
  return rulesKept.get(r)!;
}

export class DeskStore {
  status = $state<'loading' | 'ready' | 'nokey' | 'guest' | 'error'>('loading');
  me = $state<Who | null>(null);
  error = $state<ApiError | null>(null);
  /** The slots' latest data (`type|id` → row), the record's and this desk's sent over it. */
  #slots = $state.raw(new Map<string, FinRow>());
  /** The ledger (each slot's row read by the contract once: ledger.ts readRow keeps it by the row). */
  ledger: Ledger = $derived(ledgerOf([...this.#slots.values()].filter((r) => !isOwnerType(r.type))));
  /** This member's bank lines by key (contract/finBank.ts: theirs alone, the record never sends another's). */
  bank: ReadonlyMap<string, FinBank> = $derived(bankOf(this.#slots.values()));
  /** This member's import rules (contract/finRules.ts; null: none written, or unreadable). */
  rules: FinRules | null = $derived(rulesOf(this.me === 'A' || this.me === 'B' ? this.#slots.get(`fin_r|${rulesId(this.me)}`) : undefined));
  /** Each entry linked by a live line, to that line's key (an entry linked twice: the nightly check's drift). */
  linked: ReadonlyMap<string, string> = $derived(new Map([...this.bank.values()].filter((b) => b.x && b.gone === undefined).map((b) => [b.x!, b.id])));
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
  /** このセッションだけ: the key is this tab's only. */
  sessionOnly = $state(tabOnly());
  #since = '';
  /** The record's epoch the rows are of (a new one: it was rebuilt, everything read again). */
  #rev: unknown = null;
  #reading: Promise<void> | null = null;
  /** When the last read ended well (ms). */
  #readAt = 0;

  key(): string | null {
    return moneyKey();
  }

  /** Who the key is, then every money row. */
  async load(): Promise<void> {
    const key = this.key();
    if (!key) return void (this.status = 'nokey');
    const who = await whoami(key);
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
    // (the members' rows, then this member's bank lines: the first reply's time the next read's `since`)
    const head = await readFin(['fin', 'bank'], full ? null : this.#since, { key, page: PAGE });
    if (!head) return;
    if ('error' in head) return this.#fail(head.error);
    const got = finRowsOf(head.rows);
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
    // (a row without a readable slot left out, as the phones' copy does: fold.ts mergeFinRows)
    for (const row of got) {
      const k = slotKey(row.type, row.d);
      if (k) slots.set(k, row);
    }
    // what this desk sent and the record hasn't taken stays over the record's
    for (const b of this.unsent) for (const op of b.ops) setOp(slots, op);
    this.#slots = slots;
  }

  #fail(e: ApiError): void {
    if (e === 'forbidden' && this.me !== 'A' && this.me !== 'B') this.status = 'guest';
    else if (e === 'unauthorized') this.status = 'nokey';
    else if (this.status === 'loading') this.status = 'error';
    this.error = e;
  }

  /** A slot's data now (null: empty). */
  current = (type: FinType, id: string): Data | null => {
    const k = slotKey(type, { id });
    return k ? (this.#slots.get(k)?.d ?? null) : null;
  };

  #apply(b: Batch): void {
    const s = new Map(this.#slots);
    for (const op of b.ops) setOp(s, op);
    this.#slots = s;
  }

  /** The sends' posts one after another, in the order their batches were made. */
  #line: Promise<unknown> = Promise.resolve();

  /** A batch sent (shown at once); true once the record took all of it. `undoable`: on the ⌘Z stack. */
  async send(sent: Batch, undoable = true): Promise<{ ok: boolean; error?: string }> {
    if (!sent.ops.length) return { ok: true };
    const b = cleanBatch(sent);
    this.#apply(b);
    this.unsent = [...this.unsent, b];
    const turn = this.#line.then(() => this.#postAfter(b));
    this.#line = turn.catch(() => {});
    const r = await turn;
    // taken, or unsent (kept to resend): on the ⌘Z stack
    if (undoable && !r.refused) this.undoStack = [...this.undoStack.slice(1 - UNDO_MAX), b];
    if (r.ok || r.refused) this.unsent = this.unsent.filter((x) => x !== b);
    // the record said no (all or none: nothing of it kept): the desk shows the record's again (read whole: putting
    // `before` back would undo a later unsent batch's change of the same slot)
    if (r.refused) await this.refresh(true);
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

  /** `b` posted after the batches before it the record hasn't taken, those first, in order (the same ids again): `b`'s
   *  base is their change (batches.ts eventsOf), so posted alone it was refused stale, the record still without them,
   *  and the desk blamed another device. One of them still out of reach: `b` waits unsent too, not posted. */
  async #postAfter(b: Batch): Promise<{ ok: boolean; refused?: boolean; error?: string }> {
    for (const x of this.unsent) {
      if (x === b) break;
      const r = await this.#post(x);
      if (!r.ok && !r.refused) return r;
      this.unsent = this.unsent.filter((y) => y !== x);
      if (r.refused) await this.refresh(true);
    }
    return this.#post(b);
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

  /** ⌘Z: the last batch put back (what's changed since by someone else left alone). One the record never took (unsent:
   *  offline) is dropped instead: taken off the unsent list and its slots put back as they were here, nothing sent (an
   *  inverse sent first would write its `before` over slots the record never changed, then 再送 the original over it). */
  async undo(): Promise<{ label: string; skipped: number; ok: boolean } | null> {
    const last = this.undoStack.at(-1);
    if (!last) return null;
    this.undoStack = this.undoStack.slice(0, -1);
    if (this.unsent.includes(last)) return this.#drop(last), { label: last.label, skipped: 0, ok: true };
    const { batch, skipped } = inverseOf(last, this.current, Date.now(), idFor('undo'));
    const r = await this.send(batch, false);
    return { label: last.label, skipped, ok: r.ok };
  }

  /** An unsent batch dropped: its slots back to their `before` (a slot it filled emptied), the other unsent over them. */
  #drop(b: Batch): void {
    this.unsent = this.unsent.filter((x) => x !== b);
    const s = new Map(this.#slots);
    for (const op of [...b.ops].reverse()) {
      const k = slotKey(op.type, op.after);
      if (!k) continue;
      if (op.before) s.set(k, { type: op.type, d: op.before });
      else s.delete(k);
    }
    for (const u of this.unsent) for (const op of u.ops) setOp(s, op);
    this.#slots = s;
  }

  /** Today's rows written against the bulk guard (a keyed `health`, contract/api.ts RowsToday); null: not known. */
  async rowsToday(): Promise<RowsToday | null> {
    const key = this.key();
    if (!key) return null;
    const r = await post<{ rows?: RowsToday }>('health', {}, { key });
    return r.ok ? (r.rows ?? null) : null;
  }

  /** A page of the history (変更履歴, a row's 履歴), newest first, past `after`; `id` / `who` / `type` the record's filters. The
   *  record's refusal comes back as it said it (`budget`: the account's reads are tight). */
  async feed(f: LogFilter, after?: number): Promise<LogPage | { error: string }> {
    const key = this.key();
    if (!key) return { error: 'unauthorized' };
    return finlogPage(f, after, key);
  }

  /** Every fin_log row of a run (`finlog {run}`: the bank import's groups, `run-<ts>-<i>`), oldest first: Undo import's. */
  async runRows(run: string): Promise<FinLogRow[] | { error: string }> {
    const key = this.key();
    if (!key) return { error: 'unauthorized' };
    const out: FinLogRow[] = [];
    let after: number | undefined;
    for (;;) {
      const r = await post<{ rows: FinLogRow[]; next?: number }>('finlog', { run, limit: 100, ...(after !== undefined ? { after } : {}) }, { key });
      if (!r.ok) return { error: r.error };
      out.push(...r.rows);
      if (r.next === undefined) return out;
      after = r.next;
    }
  }

  /** A pairing code (from a member's phone) redeemed: kept for this tab (`session`) or on the device (pair.ts keepKey:
   *  another person's island key replaced only when `confirm` says so; refused, `kept` and nothing kept). */
  async pair(code: string, session: boolean, confirm?: Confirm): Promise<PairResult> {
    const r = await redeemCode(code);
    if (!r.ok) return r.error;
    // (the browser's key as whoami found it: the guest's, say, which the island may never have stored as `me`)
    const held = this.me && this.key() === getKey() ? this.me : null;
    if ((await keepKey(r.key, r.me, { tab: session, held, confirm })) === 'kept') return 'kept';
    this.sessionOnly = tabOnly();
    this.status = 'loading';
    await this.load();
    return 'ok';
  }

  /** このセッションだけ on: the key in effect copied to this tab, the device's let go of by /money. Off: the tab's key
   *  kept on the device (keepKey's question over another person's island key; refused, it stays the tab's). */
  async setSessionOnly(on: boolean, confirm?: Confirm): Promise<void> {
    const key = this.key();
    if (key && (this.me === 'A' || this.me === 'B') && on !== tabOnly()) await keepKey(key, this.me, { tab: on, confirm });
    this.sessionOnly = tabOnly();
  }

  /** 忘れる: /money let go of on this device (pair.ts letGo, as the phone's この端末を外す), the money off the page. */
  forget(): Promise<void> {
    const gone = letGo();
    this.#slots = new Map();
    this.undoStack = [];
    this.unsent = [];
    this.away = false;
    this.me = null;
    this.status = 'nokey';
    this.sessionOnly = false;
    return gone;
  }
}
