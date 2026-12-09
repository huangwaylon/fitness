// The calendar board's state and its saving (docs/calendar.md "Saving"), the friends' viewer's and the app's alike:
// the calendar as last read with the unsent marks laid over it; who is marking and the mode; taps sent in batches.
//   - A tap (or a set, a fill) is shown at once and kept as pending (date → mark); 1,200 ms after the last one the
//     pending cells go out, CAL_CELLS_MAX at a time, one request in flight. The reply's calendar replaces the one shown,
//     the still unconfirmed cells over it; a cell leaves pending only if it's unchanged since it went.
//   - The page hidden: a keepalive write of the pending cells that aren't in the request in flight (one of those changed
//     since stays pending, in the store, and goes first next time): a keepalive never overtakes an older value of a
//     cell. Pending and the name live in the store (CalStore: the viewer's under a hash of the token); a reload sends
//     them first.
//   - Offline: retried after 5 s, 15 s, 60 s (then every 60 s) and at online / focus; busy: after 60 s; gone: pending
//     dropped (the host shows its card: its CalIO sees the reply); stale: read again once, the cells whose member or
//     date went dropped, the rest sent again (a second stale for the same cells is bad); bad: those cells dropped,
//     status `failed`. None of them loops.
//   - Read again (refresh) on visible / pageshow / focus / online at most every 15 s, and every 60 s while visible and
//     touched in the last 3 minutes; a write's reply counts as a read. Never while a write is pending or in flight; a
//     read older than a write's reply is dropped.
// The same person on two phones: the last write wins per cell.
import { CAL_CELLS_MAX, calDates, inCalRange, markAt, withCells, type CalCell, type CalData, type CalMark } from '#lib/contract/calendar.ts';
import { dayCol } from './grid.ts';

export type CalIOResult = { ok: true; data: CalData } | { ok: false; error: 'gone' | 'busy' | 'stale' | 'bad' | 'offline' };
/** The board's relay: the viewer's (`POST /share`, `POST /share/mark` with the token), the app's (`cal_get`, `cal_mark`). */
export interface CalIO {
  read(): Promise<CalIOResult>;
  write(m: string, cells: CalCell[], keepalive?: boolean): Promise<CalIOResult>;
}
/** What is kept between visits: the name picked (null: 見るだけ) and its unsent cells. */
export interface CalSaved { me: string | null; pending: Record<string /*date*/, CalMark | ''> }
export interface CalStore { load(): CalSaved | null; save(s: CalSaved): void }
export type CalFill = 'empty-o' | 'weekdays-o' | 'weekends-o' | 'clear';
export interface CalSync {
  readonly data: CalData; readonly me: string | null; readonly mode: 'input' | 'results';
  readonly status: 'idle' | 'saving' | 'saved' | 'offline' | 'failed'; readonly unsent: number;
  setMe(id: string | null): void; setMode(m: 'input' | 'results'): void;
  tap(date: string): void; set(date: string, v: CalMark | ''): void;
  fill(kind: CalFill, month: string): void; undo(): void;
  refresh(): Promise<void>; retry(): void; dispose(): void;
}

const SEND_MS = 1_200, RETRY_MS = [5_000, 15_000, 60_000] as const, BUSY_MS = 60_000;
const POLL_MS = 60_000, IDLE_MS = 180_000, WAKE_GAP_MS = 15_000;
/** A tap's next mark: blank → ○ → △ → ✕ → blank. */
const NEXT: Record<CalMark | '', CalMark | ''> = { '': 'o', o: 'a', a: 'x', x: '' };
const MARK = /^[oax]?$/;

type Cells = Map<string, CalMark | ''>;

/** The calendar with the unsent cells over it (the members still in it). */
function overlay(d: CalData, pend: ReadonlyMap<string, Cells>): CalData {
  if (!pend.size) return d;
  const marks = { ...d.marks };
  for (const [m, cells] of pend) {
    if (!d.members.some((x) => x.id === m)) continue;
    const row = withCells(marks[m] ?? {}, d.months, [...cells]);
    if (Object.keys(row).length) marks[m] = row;
    else delete marks[m];
  }
  return { ...d, marks };
}

const hasMarks = (d: CalData, id: string) => Object.keys(d.marks[id] ?? {}).length > 0;
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

class Sync implements CalSync {
  #server = $state.raw<CalData>(null as unknown as CalData);
  /** Bumped on every change to the pending cells (a Map isn't reactive). */
  #ver = $state(0);
  #me = $state<string | null>(null);
  #mode = $state<'input' | 'results'>('results');
  #status = $state<CalSync['status']>('idle');
  /** The unsent cells per member: the name's, and a name switched from with some still unsent (those go first). */
  #pend = new Map<string, Cells>();
  #flight: { m: string; cells: Cells } | null = null;
  /** Keepalive writes out (the next send waits for them: never two of the same cell racing). */
  #keeping = 0;
  /** `m date` of the cells a stale reply came back for once. */
  #staled = new Set<string>();
  #undo: { m: string; cells: CalCell[] } | null = null;
  #send: ReturnType<typeof setTimeout> | null = null;
  #retry: ReturnType<typeof setTimeout> | null = null;
  #poll: ReturnType<typeof setTimeout> | null = null;
  #tries = 0;
  #seq = 0;
  #read = 0;
  #touched = Date.now();
  #gone = false;
  #off: () => void = () => {};
  readonly #io: CalIO;
  readonly #store: CalStore | undefined;

  readonly data: CalData = $derived.by(() => {
    void this.#ver;
    return overlay(this.#server, this.#pend);
  });
  readonly unsent: number = $derived.by(() => {
    void this.#ver;
    return [...this.#pend.values()].reduce((s, c) => s + c.size, 0);
  });
  get me() { return this.#me; }
  get mode() { return this.#mode; }
  get status() { return this.#status; }

  constructor(io: CalIO, first: CalData, store?: CalStore) {
    this.#io = io;
    this.#store = store;
    this.#server = first;
    this.#read = Date.now();
    const s = store?.load() ?? null;
    const me = s?.me && first.members.some((x) => x.id === s.me) ? s.me : null;
    if (me && s) {
      const cells: Cells = new Map();
      for (const [d, v] of Object.entries(s.pending ?? {})) if (inCalRange(first.months, d) && MARK.test(v)) cells.set(d, v);
      if (cells.size) this.#pend.set(me, cells);
    }
    this.#me = me;
    // (a remembered name with marks opens on the results, one without on its input; no name: the results)
    this.#mode = me && !hasMarks(this.data, me) ? 'input' : 'results';
    if (s && s.me !== me) this.#save();
    this.#listen();
    this.#armPoll();
    if (this.#pend.size) void this.#out();
  }

  setMe(id: string | null): void {
    if (id !== null && !this.#server.members.some((x) => x.id === id)) return;
    const was = this.#me;
    this.#me = id;
    this.#mode = id ? 'input' : 'results';
    this.#undo = null;
    this.#save();
    this.#touch();
    // (the name left with cells unsent: they go now)
    if (was && was !== id && this.#pend.get(was)?.size) void this.#out();
  }

  setMode(m: 'input' | 'results'): void {
    if (m === 'input' && !this.#me) return;
    this.#mode = m;
    this.#touch();
  }

  tap(date: string): void {
    if (this.#me) this.set(date, NEXT[markAt(this.data.marks[this.#me] ?? {}, date)]);
  }

  set(date: string, v: CalMark | ''): void {
    if (!this.#me || !inCalRange(this.#server.months, date)) return;
    this.#undo = null;
    this.#put(this.#me, [[date, v]]);
  }

  fill(kind: CalFill, month: string): void {
    const me = this.#me;
    if (!me || !this.#server.months.includes(month)) return;
    const row = this.data.marks[me] ?? {};
    const was: CalCell[] = [], cells: CalCell[] = [];
    for (const d of calDates([month])) {
      const cur = markAt(row, d), wk = dayCol(d) < 5;
      const v = kind === 'clear' ? '' : kind === 'empty-o' ? (cur || 'o') : (kind === 'weekdays-o') === wk ? 'o' : cur;
      if (v === cur) continue;
      was.push([d, cur]);
      cells.push([d, v]);
    }
    this.#undo = cells.length ? { m: me, cells: was } : null;
    if (cells.length) this.#put(me, cells);
  }

  undo(): void {
    const u = this.#undo;
    this.#undo = null;
    if (u) this.#put(u.m, u.cells);
  }

  async refresh(): Promise<void> {
    if (this.#gone || this.#flight || this.#keeping || this.unsent) return;
    const seq = ++this.#seq;
    this.#read = Date.now();
    const r = await this.#io.read();
    if (seq !== this.#seq || this.#gone) return;
    if (r.ok) this.#adopt(r.data);
    else if (r.error === 'gone') this.#end();
  }

  retry(): void {
    if (this.#gone) return;
    this.#tries = 0;
    this.#clear('retry');
    if (this.#status === 'failed') this.#status = this.unsent ? 'saving' : 'idle';
    if (this.unsent) void this.#out();
    else void this.refresh();
  }

  dispose(): void {
    this.#off();
    this.#clear('send');
    this.#clear('retry');
    this.#clear('poll');
    this.#gone = true;
  }

  // ---- pending and sending

  #put(m: string, cells: readonly CalCell[]) {
    let c = this.#pend.get(m);
    if (!c) this.#pend.set(m, (c = new Map()));
    for (const [d, v] of cells) c.set(d, v);
    this.#ver++;
    this.#save();
    this.#touch();
    if (this.#status !== 'offline') this.#status = 'saving';
    this.#clear('send');
    this.#send = setTimeout(() => ((this.#send = null), void this.#out()), SEND_MS);
  }

  /** Send the next batch: a name switched from first, then the name's; CAL_CELLS_MAX cells. */
  async #out(): Promise<void> {
    this.#clear('send');
    if (this.#flight || this.#keeping || this.#gone) return;
    const m = [...this.#pend.keys()].find((k) => k !== this.#me) ?? (this.#me && this.#pend.has(this.#me) ? this.#me : null);
    if (!m) return;
    const cells: Cells = new Map([...this.#pend.get(m)!].slice(0, CAL_CELLS_MAX));
    this.#flight = { m, cells };
    if (this.#status !== 'offline') this.#status = 'saving';
    const r = await this.#io.write(m, [...cells]);
    this.#flight = null;
    if (this.#gone) return;
    // (a read sent before this reply is older than it)
    this.#seq++;
    if (r.ok) {
      this.#tries = 0;
      this.#settle(m, cells);
      this.#adopt(r.data);
      this.#read = Date.now();
      this.#armPoll();
      return this.#next();
    }
    if (r.error === 'offline') {
      this.#status = 'offline';
      return this.#later(RETRY_MS[Math.min(this.#tries++, RETRY_MS.length - 1)]);
    }
    if (r.error === 'busy') return this.#later(BUSY_MS);
    if (r.error === 'gone') return this.#end();
    if (r.error === 'stale') {
      const keys = [...cells.keys()].map((d) => `${m} ${d}`);
      if (!keys.some((k) => this.#staled.has(k))) {
        for (const k of keys) this.#staled.add(k);
        const rr = await this.#io.read();
        if (this.#gone) return;
        this.#seq++;
        if (rr.ok) {
          this.#adopt(rr.data);
          this.#read = Date.now();
          return this.#next();
        }
        if (rr.error === 'gone') return this.#end();
        this.#status = 'offline';
        return this.#later(RETRY_MS[Math.min(this.#tries++, RETRY_MS.length - 1)]);
      }
    }
    // bad, or stale twice: those cells dropped
    this.#settle(m, cells);
    this.#status = 'failed';
    this.#next();
  }

  /** More to send now (the rest past CAL_CELLS_MAX, a name's left behind), unless a tap's wait is on; else settled. */
  #next() {
    if (this.unsent) {
      if (!this.#send) void this.#out();
    } else if (this.#status !== 'failed') this.#status = 'saved';
  }

  /** The cells that went, unchanged since, leave pending. */
  #settle(m: string, cells: Cells) {
    const c = this.#pend.get(m);
    for (const [d, v] of cells) {
      if (c?.get(d) === v) c.delete(d);
      this.#staled.delete(`${m} ${d}`);
    }
    if (c && !c.size) this.#pend.delete(m);
    this.#ver++;
    this.#save();
  }

  /** A calendar read (or a write's reply): shown; the pending cells of a member or a month that went dropped, the
   *  name too when it went (back to 見るだけ). */
  #adopt(d: CalData) {
    this.#server = d;
    for (const [m, c] of this.#pend) {
      if (!d.members.some((x) => x.id === m)) this.#pend.delete(m);
      else for (const day of c.keys()) if (!inCalRange(d.months, day)) c.delete(day);
      if (!c.size) this.#pend.delete(m);
    }
    if (this.#me && !d.members.some((x) => x.id === this.#me)) {
      this.#me = null;
      this.#mode = 'results';
    }
    this.#ver++;
    this.#save();
  }

  /** The link went (gone): nothing more is sent or read. */
  #end() {
    this.#pend.clear();
    this.#ver++;
    this.#save();
    this.#status = 'idle';
    this.dispose();
  }

  #later(ms: number) {
    this.#clear('retry');
    this.#retry = setTimeout(() => ((this.#retry = null), void this.#out()), ms);
  }

  #clear(k: 'send' | 'retry' | 'poll') {
    const t = k === 'send' ? this.#send : k === 'retry' ? this.#retry : this.#poll;
    if (t) clearTimeout(t);
    if (k === 'send') this.#send = null;
    else if (k === 'retry') this.#retry = null;
    else this.#poll = null;
  }

  #save() {
    const c = this.#me ? this.#pend.get(this.#me) : undefined;
    this.#store?.save({ me: this.#me, pending: c ? Object.fromEntries(c) : {} });
  }

  // ---- the page's life

  /** Hidden: the pending cells not in flight go as keepalive writes. */
  #keepalive() {
    this.#clear('send');
    if (this.#gone) return;
    for (const [m, c] of this.#pend) {
      const free = [...c].filter(([d]) => !(this.#flight?.m === m && this.#flight.cells.has(d)));
      for (let i = 0; i < free.length; i += CAL_CELLS_MAX) {
        const chunk: Cells = new Map(free.slice(i, i + CAL_CELLS_MAX));
        this.#keeping++;
        void this.#io.write(m, [...chunk], true).then((r) => {
          this.#keeping--;
          if (this.#gone) return;
          if (r.ok) this.#settle(m, chunk);
          else if (r.error === 'gone') return this.#end();
          if (!this.#keeping) this.#next();
        });
      }
    }
  }

  /** Shown again, focus, online: what waits to be retried goes now; read again if the last read is 15 s old. */
  #wake = () => {
    if (hidden() || this.#gone) return;
    if (this.#retry && this.#status === 'offline') this.retry();
    if (Date.now() - this.#read >= WAKE_GAP_MS) void this.refresh();
    this.#armPoll();
  };

  #listen() {
    if (typeof document === 'undefined') return;
    const vis = () => (hidden() ? (this.#keepalive(), this.#clear('poll')) : this.#wake());
    document.addEventListener('visibilitychange', vis);
    for (const e of ['pageshow', 'focus', 'online']) addEventListener(e, this.#wake);
    this.#off = () => {
      document.removeEventListener('visibilitychange', vis);
      for (const e of ['pageshow', 'focus', 'online']) removeEventListener(e, this.#wake);
    };
  }

  #touch() {
    this.#touched = Date.now();
    if (!this.#poll) this.#armPoll();
  }

  /** The next read in 60 s, while shown and touched in the last 3 minutes (decided as it's armed: a late timer never
   *  drops the last one). */
  #armPoll() {
    this.#clear('poll');
    if (this.#gone || hidden() || Date.now() - this.#touched >= IDLE_MS) return;
    this.#poll = setTimeout(() => {
      this.#poll = null;
      void this.refresh();
      this.#armPoll();
    }, POLL_MS);
  }
}

/** The board's state over `io`, from the calendar first read; `store` keeps the name and the unsent cells. */
export function calSync(io: CalIO, first: CalData, store?: CalStore): CalSync {
  return new Sync(io, first, store);
}
