// The record's load and dump (store.ts): rows that already have their `at` taken by the record's rules, every row
// written out as `load` takes them (the backup, docs/ops/runbook.md#6-backups).
import { beatsFlat } from '../../app/src/lib/contract/book.ts';
import { eventSlot } from '../../app/src/lib/contract/record.ts';
import { eventSubject, EVENT_TYPES, isId, isIsoAt, isMetricKey, isPersonId, isWho, PREF_KEYS, PROFILE_PREF_KEYS, SNAPSHOT_PAGE_MAX, type Fail, type Who } from '../../app/src/lib/contract/api.ts';
import { isRec } from '../../app/src/lib/contract/guards.ts';
import { decorOpOf } from '../../app/src/lib/contract/decor.ts';
import { tentOpOf } from '../../app/src/lib/contract/tent.ts';
import { layoutOpOf } from '../../app/src/lib/contract/layout.ts';
import { TodoBook, todoLegacy, todoRowOf, todoSlot } from '../../app/src/lib/contract/todo.ts';
import { HikeBook, hikeRowOf, hikeSlot } from '../../app/src/lib/contract/hike.ts';
import { HikePicBook, hikePicRowOf, hikePicSlot } from '../../app/src/lib/contract/hikePic.ts';
import { boardOpOf } from '../../app/src/lib/contract/board.ts';
import { isPackType, PackBook, packRowOf, packSlot } from '../../app/src/lib/contract/pack.ts';
import { isWedType, WedBook, wedRowOf, wedSlot } from '../../app/src/lib/contract/wedding.ts';
import { ShareCore } from './share.ts';
import { PlacesCore } from './places.ts';
import { LedgerStore } from './ledger.ts';
import type { FinCore } from './finance.ts';
import type { CalCore } from './calendar.ts';
import { imgRows } from './img.ts';
import { StoreBase } from './storeBase.ts';
import { cursorOf, isPageSize, rowsPage, rowsSince, METRIC_COLS, EVENT_COLS, metricRow, eventRow, type MetricCols, type EventCols } from './storeRows.ts';
import { StoreBooks, FOOD_PARSE, isFoodType } from './storeBooks.ts';
import { StoreShop } from './storeShop.ts';
import { type Bind, fail, jsonOf, type Rec } from './sql.ts';
import { DUMP_SPEC, DUMP_TABLES, SIDE_TABLES, type DumpTable, type ImportRows } from './dumpTables.ts';


export interface ImportResult {
  metrics: number; events: number; uploads: number; skipped: number; held?: number; share?: number; share_visit?: number; places?: number; fin_log?: number; cal?: number; cal_mark?: number;
  /** Of `skipped`: fin_log rows whose `seq` the log holds with other content (finance.ts load: never written over). */
  fin_clash?: number;
  /** Of `skipped`: a `pref` row of a key the model no longer reads, a profile row its locked slot already holds. */
  refused?: { prefKey: number; profileLocked: number };
}

/** A dump's rows: the held values only when there are some. */
type DumpRows = Required<Omit<ImportRows, 'held'>> & Pick<ImportRows, 'held'>;
type SideRows = Pick<DumpRows, (typeof SIDE_TABLES)[number] | 'held'>;

/** Rows a page of the backup's dump text (dumpText). */
const DUMP_TEXT_PAGE = 2000;
/** Pictures a page of the dump text, and of the admin's `imgdump`. */
export const IMG_DUMP_PAGE = 20;

export class StoreDump {
  constructor(private readonly b: StoreBase, private readonly books: StoreBooks, private readonly shop: StoreShop, private readonly share: ShareCore, private readonly places: PlacesCore, private readonly ledger: LedgerStore, private readonly fin: FinCore, private readonly cal: CalCore) {}

  // ---------------------------------------------------------------- import

  /**
   * Take rows that already have their `at` (a dump's, restored by the admin `load`), by
   * the same rules as the record's own writes: an event id once, a slot's latest (by `at`) kept, a decor op by the
   * merge's rules, a board post's, a packing list's and the wedding board's row as the record had it (unless its slot's
   * row beats it: a restore is faithful), then what a phone's op would have dropped with them (pruneLoaded); rows the
   * model can't read (an old high-five's) are skipped. Idempotent: an import again adds nothing.
   */
  import(rows: ImportRows): ImportResult {
    // in `at` order across the tables, so a batch is late only where it is older than what the record had
    const all = [
      ...(rows.metrics ?? []).map((r) => ({ tab: 'metrics' as const, r })),
      ...(rows.events ?? []).map((r) => ({ tab: 'events' as const, r })),
      ...(rows.uploads ?? []).map((r) => ({ tab: 'uploads' as const, r })),
      ...(rows.held ?? []).map((r) => ({ tab: 'held' as const, r }))
    ].map((x, i) => ({ ...x, i, at: Array.isArray(x.r) ? String(x.r[0]) : '' }))
      .sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.i - y.i));
    return this.b.io.tx(() => {
      const out: ImportResult = { metrics: 0, events: 0, uploads: 0, skipped: 0, ...(rows.held ? { held: 0 } : {}) };
      // (a late row's arrival on the record's clock, as the `since` a phone compares it with: the wall's may lag it,
      // a clock stepped back, past LATE_MARGIN_MS)
      const arrived = Math.max(this.b.io.now(), this.b.lastAt);
      // (a load into an empty record: its wallets seeded from the loaded rows, shopForget)
      const empty = this.b.io.sql.exec('SELECT 1 AS x FROM events LIMIT 1').toArray().length === 0;
      this.refused = { prefKey: 0, profileLocked: 0 };
      // (the ledger the record's alone, as the dump's was: first, so neither the field's refold nor a clear below
      // rebuilds it from the shop rows a ledger-only record no longer keeps; never unset by a load)
      const lo = rows.ledger_only?.[0]?.[0];
      if (isIsoAt(lo) && !this.shop.ledgerOnly()) this.b.setMeta('ledger_only', lo);
      for (const { tab, r } of all) {
        const v = !Array.isArray(r) ? 'skipped' : tab === 'metrics' ? this.importMetric(r, arrived) : tab === 'events' ? this.importEvent(r, arrived) : tab === 'held' ? this.importHeld(r) : this.importUpload(r);
        if (v === 'added') out[tab] = (out[tab] ?? 0) + 1;
        else if (v === 'skipped') out.skipped++;
      }
      const { prefKey, profileLocked } = this.refused;
      if (prefKey + profileLocked) {
        out.refused = { prefKey, profileLocked };
        console.warn('store', 'load refused', `pref key ${prefKey}`, `profile locked ${profileLocked}`);
      }
      if (rows.share || rows.share_visit) {
        const sh = this.share.load(rows);
        out.share = sh.share;
        out.share_visit = sh.share_visit;
        out.skipped += sh.skipped;
      }
      if (rows.ledger) this.ledger.load(rows.ledger, rows.ledger_log);
      // (the money's log by its seq: what the log has is kept)
      if (rows.fin_log) {
        const f = this.fin.load(rows.fin_log);
        out.fin_log = f.fin_log;
        out.fin_clash = f.clash;
        out.skipped += f.skipped;
      }
      if (rows.places) {
        const pl = this.places.load(rows.places);
        out.places = pl.places;
        out.skipped += pl.skipped;
      }
      // (a calendar before its members' marks: a mark row needs its calendar)
      if (rows.cal || rows.cal_mark) {
        const c = this.cal.load(rows);
        out.cal = c.cal;
        out.cal_mark = c.cal_mark;
        out.skipped += c.skipped;
      }
      // (rows the running shop ledgers and the caps' counts never saw: folded again at the next op)
      if (out.events) {
        this.pruneLoaded();
        // (a record that keeps only the stored ledger has no rows to seed it from: never let go, 2026-12-07)
        if (empty && !rows.ledger && !this.shop.ledgerOnly()) this.ledger.clear();
        this.shop.shopForget();
        this.b.dropMeta('decor_live', 'hpic_live');
      }
      return out;
    });
  }

  importMetric(r: unknown[], arrived: number): 'added' | 'had' | 'skipped' {
    const [at, person, date, metric, value] = r;
    if (!isIsoAt(at) || !isPersonId(person) || typeof date !== 'string' || !isMetricKey(metric) || typeof value !== 'number' || !Number.isFinite(value)) return 'skipped';
    const sql = this.b.io.sql;
    if (sql.exec('SELECT 1 AS x FROM metrics WHERE person = ? AND date = ? AND metric = ? AND at = ?', person, date, metric, at).toArray().length) return 'had';
    this.b.addMetric(at, person, date, metric, value, this.b.seeAt(at) ? arrived : null);
    return 'added';
  }

  /** The current import's refusals (importEvent), counted for its result and its log line. */
  refused = { prefKey: 0, profileLocked: 0 };

  importEvent(r: unknown[], arrived: number): 'added' | 'had' | 'skipped' {
    const [at, person, id, type, raw] = r;
    if (!isIsoAt(at) || !isWho(person) || !isId(id) || typeof type !== 'string' || typeof raw !== 'string') return 'skipped';
    if (!(EVENT_TYPES as readonly string[]).includes(type)) return 'skipped';
    if (this.b.known(id)) return 'had';
    const d = jsonOf(raw || '{}');
    const subject = isRec(d) ? eventSubject(type, d, person) : null;
    if (!isRec(d) || !subject) return 'skipped';
    const sql = this.b.io.sql;
    // A pref of a key the model no longer reads (a dump's from before it went: bmiStd) is never taken back, and the
    // locked profile (keep) covers a load too: a sex or birth row comes in only to a slot that holds none.
    if (type === 'pref' && !PREF_KEYS.includes(d.key as string)) {
      this.refused.prefKey++;
      return 'skipped';
    }
    if (type === 'pref' && PROFILE_PREF_KEYS.includes(d.key as string)) {
      const slot = eventSlot(type, person, subject, d, Date.parse(at));
      if (!slot || this.b.slotRow(slot)) {
        this.refused.profileLocked++;
        return 'skipped';
      }
    }
    // A board post's, a packing list's and the wedding board's rows are taken as the record had them (a dump holds each
    // slot's latest row only: an edited post's first posting, an item's creation, a tick's task may be long gone, so
    // the rules for a phone's op would drop them), kept unless the row its slot holds beats it.
    if (type === 'board') {
      const op = boardOpOf(d);
      if (!op) return 'skipped';
      const h = this.b.slotRec(`board|${op.id}`, 'board');
      const held = h && isWho(h.person) ? boardOpOf(h.d) : null;
      if (held && !beatsFlat({ ...op, who: person }, { ...held, who: h!.person as Who })) {
        this.b.markId(id);
        return 'had';
      }
    }
    // a dump from before やること's one list (2026-11-25): its lists and items kept as they were, for the admin's
    // todo_migrate to make items of (docs/todo.md "The move from lists"); the slot's row kept if it has one
    if (type === 'todo' && todoLegacy(d)) {
      const slot = todoSlot(d);
      if (!slot || this.b.slotRow(slot)) {
        this.b.markId(id);
        return 'had';
      }
      this.b.put(id, at, person, type, raw || '{}', slot, null);
      return 'added';
    }
    // (a book's row: merged by its book, as the record holds them, never by the slot's `at`)
    const book = isPackType(type) || isWedType(type) || type === 'todo' || type === 'hike' || type === 'hike_pic';
    if (book) {
      const v = type === 'hike_pic' ? this.loadBeats(hikePicSlot(d), 'hike_pic', new HikePicBook(), hikePicRowOf, hikePicRowOf(type, d, person))
        : isPackType(type)
        ? this.loadBeats(packSlot(type, person, d), 'pack', new PackBook(), packRowOf, packRowOf(type, d, person))
        : isWedType(type) ? this.loadBeats(wedSlot(type, d), 'wedding', new WedBook(), wedRowOf, wedRowOf(type, d, person))
        : type === 'todo' ? this.loadBeats(todoSlot(d), 'todo', new TodoBook(), todoRowOf, todoRowOf(type, d, person))
        : this.loadBeats(hikeSlot(d), 'hike', new HikeBook(), hikeRowOf, hikeRowOf(type, d, person));
      if (v === 'had') this.b.markId(id);
      if (v !== 'beats') return v;
    }
    let json = raw || '{}';
    let by = person;
    if (isFoodType(type)) {
      if (!FOOD_PARSE[type](d)) return 'skipped';
      const v = this.books.foodTarget(type, person, d);
      if (typeof v === 'string') {
        this.b.markId(id);
        return 'had';
      }
      if (type === 'food_repeat') json = JSON.stringify(v.op); // with the skipped days of the one it replaces
      by = v.who; // (a recipe's or a custom food's edit: under its creator's name)
    }
    if (type === 'decor' && (decorOpOf(d) || tentOpOf(d) || layoutOpOf(d)) && this.books.decorTarget(person, d) !== 'append') {
      this.b.markId(id); // beaten (or past the cap): only its id is kept
      return 'had';
    }
    const slot = eventSlot(type, person, subject, d, Date.parse(at));
    const wasDecor = type === 'decor' && slot ? this.b.slotRow(slot) : null;
    if (slot && !book && type !== 'decor' && type !== 'board' && !isFoodType(type)) {
      const held = sql.exec<{ at: string }>('SELECT at FROM events WHERE slot = ?', slot).toArray()[0];
      if (held && held.at >= at) {
        this.b.markId(id); // a later one of the slot is there already
        return 'had';
      }
      if (type === 'tally' || type === 'tally_back') json = this.books.tallyKept(person, d, type); // with the larger counts of the row it replaces
      if (type === 'island') json = this.books.islandKept(person, d);
    }
    this.b.put(id, at, by, type, json, slot, this.b.seeAt(at) ? arrived : null);
    if (type === 'decor') this.books.decorNote(person, d, wasDecor); // (the caps right within the load's batch)
    return 'added';
  }

  /** A packing or wedding row a load brings against the row its slot holds, by the contract's merge (PackBook,
   *  WedBook): `beats` it (or there's none), `had` (the held one beats it) or `skipped` (unreadable). */
  loadBeats<R>(slot: string | null, kind: string, book: { rows: Map<string, R>; put(r: R): void; merge(r: R): unknown }, rowOf: (type: string, d: Rec, who: Who) => R | null, row: R | null): 'beats' | 'had' | 'skipped' {
    if (!row || !slot) return 'skipped';
    const h = this.b.slotRec(slot, kind);
    const held = h && isWho(h.person) ? rowOf(h.type, h.d, h.person) : null;
    if (held) book.put(held);
    book.merge(row);
    return book.rows.get(slot) === row ? 'beats' : 'had';
  }

  /** What a phone's op would have dropped with a row a load took as it was (the live path's drops, after the whole
   *  batch, so the order its rows came in doesn't matter): a purged wedding task's tick, a removed packing item's
   *  ticks, a removed to-do list's items (an old dump's), a removed hike's track. (A removal's own row is never dropped, 2026-11-08: a phone that cached the post before it would show it for
   *  good, its delta saying nothing of it.) */
  pruneLoaded(): void {
    const sql = this.b.io.sql;
    const gone = (type: string): Rec[] =>
      sql.exec<{ data: string }>('SELECT data FROM events WHERE type = ?', type).toArray()
        .map((r) => this.b.rowRec(r.data, type)).filter((x): x is Rec => x !== null && x.rm === true);
    for (const t of gone('wtask')) sql.exec('DELETE FROM events WHERE slot = ?', `wdone|${String(t.id)}`);
    for (const p of gone('pack')) sql.exec('DELETE FROM events WHERE slot GLOB ?', `pack_chk|${String(p.trip)}|${String(p.id)}|*`);
    // (a removed list's items)
    const lists = new Set(gone('todo').map((x) => String(x.id)));
    if (lists.size) for (const r of sql.exec<{ slot: string; data: string }>("SELECT slot, data FROM events WHERE type = 'todo'").toArray()) {
      const x = this.b.rowRec(r.data, 'todo');
      if (x && typeof x.list === 'string' && lists.has(x.list)) sql.exec('DELETE FROM events WHERE slot = ?', r.slot);
    }
    for (const h of gone('hike')) sql.exec('DELETE FROM events WHERE slot = ?', `hike_trk|${String(h.id)}`);
  }

  importHeld(r: unknown[]): 'added' | 'skipped' {
    const [at, person, date, metric, value, last, n, promoted] = r;
    if (!isIsoAt(at) || !isPersonId(person) || typeof date !== 'string' || !isMetricKey(metric) || typeof value !== 'number' || !Number.isFinite(value)) return 'skipped';
    const lastAt = isIsoAt(last) ? last : at;
    this.b.hold(person, date, metric, value, at, Number.isInteger(n) && (n as number) > 0 ? (n as number) : 1, isIsoAt(promoted) ? promoted : null, lastAt);
    return 'added';
  }

  importUpload(r: unknown[]): 'added' | 'skipped' {
    const [at, person, status, bytes, notes] = r;
    if (!isIsoAt(at) || !isPersonId(person)) return 'skipped';
    this.b.addUpload([at, person, String(status ?? ''), Number(bytes) || 0, String(notes ?? '')]);
    return 'added';
  }

  /** Whether `table` holds a row (one read: the backup's empty check, never a count). */
  holds(table: 'metrics' | 'events'): boolean {
    return this.b.io.sql.exec(`SELECT 1 AS x FROM ${table} LIMIT 1`).toArray().length > 0;
  }

  /** Row counts per table (the admin `counts`: the runbook's check after a restore, asked once): the dumped tables'
   *  (DUMP_SPEC) and the ids'. Each a count(*): every row read, so never on a load's every chunk. */
  counts(): Record<string, number> {
    const n = (t: string) => Number(this.b.io.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${t}`).toArray()[0]?.n ?? 0);
    const out: Record<string, number> = {};
    for (const [k, t] of DUMP_SPEC) if (t) out[k] = n(t);
    return { ...out, ids: n('ids') };
  }

  /** Every row, as `load` takes them (the backup, docs/ops/runbook.md#6-backups): the load of a dump is the record. */
  dump(): { rows: DumpRows } {
    return { rows: { ...rowsSince(this.b.io.sql, ''), uploads: this.b.uploadRows(), ...this.sideRows() } };
  }

  /** The tables after the audit (SIDE_TABLES), as a dump carries them: the held values first, only when there are some
   *  (a dump from before them reads the same). */
  sideRows(): SideRows {
    const lo = this.b.meta('ledger_only'), h = this.b.heldRows(), sh = this.share.dumpRows(), cal = this.cal.dumpRows();
    // (in SIDE_TABLES' order: the dump's)
    const rows: Omit<SideRows, 'held'> = {
      share: sh.share, share_visit: sh.share_visit, places: this.places.dumpRows(),
      ledger: this.ledger.rows(), ledger_log: this.ledger.logRows(), ledger_only: lo ? [[lo]] : [], fin_log: this.fin.dumpRows(),
      cal: cal.cal, cal_mark: cal.cal_mark
    };
    return { ...(h.length ? { held: h.map((x) => [x.at, x.person, x.date, x.metric, x.value, x.last, x.n, x.promoted]) } : {}), ...rows };
  }

  /**
   * The dump as `record.ts dump` writes it (`{ok, rev, rows}`, its pages put together), as text a page of rows at a
   * time (the backup, archive.ts: packed as it comes, so neither the rows nor the text are ever whole in memory). The
   * pages run in (at, seq) order, so a row written between two of them (its `at` after every row handed out) is in a
   * later page or not at all; a new epoch under it (a restore) throws (`epoch`: the run is tried again).
   */
  *dumpText(page = DUMP_TEXT_PAGE, seen?: Partial<Record<string, number>>): Generator<string> {
    const rev = this.b.rev();
    const sql = this.b.io.sql;
    // (the audit by seq, as uploadRows: a load's rows may come in after newer ones)
    function* table<T extends Record<string, Bind>>(tab: string, cols: string, row: (r: T) => unknown[], bySeq = false): Generator<string> {
      let at = '', seq = -1, sep = '';
      for (;;) {
        const rs = (bySeq
          ? sql.exec<T & { seq: number; at: string }>(`SELECT seq, ${cols} FROM ${tab} WHERE seq > ? ORDER BY seq LIMIT ?`, seq, page)
          : sql.exec<T & { seq: number; at: string }>(`SELECT seq, ${cols} FROM ${tab} WHERE at >= ? AND (at > ? OR seq > ?) ORDER BY at, seq LIMIT ?`, at, at, seq, page)).toArray();
        if (!rs.length) return;
        if (seen) seen[tab] = (seen[tab] ?? 0) + rs.length;
        yield sep + rs.map((r) => JSON.stringify(row(r))).join(',');
        sep = ',';
        ({ at, seq } = rs[rs.length - 1]);
        if (rs.length < page) return;
      }
    }
    // (the money log's digest head at the last check, finance.ts head: an anchor outside the record; none before one)
    const head = this.fin.head();
    yield `{"ok":true,"rev":${JSON.stringify(rev)},${head ? `"finHead":${JSON.stringify(head)},` : ''}"rows":{"metrics":[`;
    yield* table<MetricCols>('metrics', METRIC_COLS, metricRow);
    yield '],"events":[';
    yield* table<EventCols>('events', EVENT_COLS, eventRow);
    yield '],"uploads":[';
    yield* table<{ at: string; person: string; status: string; bytes: number; notes: string }>('uploads', 'at, person, status, bytes, notes', (r) => [r.at, r.person, r.status, r.bytes, r.notes], true);
    // the rest in DUMP_TABLES' order, `held` always (`[]`: none); the places (~3,400, ~1.5 MB) a page of rows at a time,
    // the pictures a few at a time (~87 kB each as base64)
    const side: Partial<Record<DumpTable, unknown[][]>> = this.sideRows();
    for (const k of DUMP_TABLES.slice(DUMP_TABLES.indexOf('uploads') + 1)) {
      yield `],"${k}":[`;
      if (k === 'img') {
        for (let after = '', sep = ''; ;) {
          const rs = imgRows(sql, after, IMG_DUMP_PAGE);
          if (rs.length) yield sep + rs.map((r) => JSON.stringify(r)).join(',');
          sep = ',';
          if (rs.length < IMG_DUMP_PAGE) break;
          after = String(rs[rs.length - 1][2]);
        }
        continue;
      }
      const rs = side[k] ?? [];
      for (let i = 0; i < rs.length; i += page) yield (i ? ',' : '') + rs.slice(i, i + page).map((r) => JSON.stringify(r)).join(',');
    }
    yield ']}}\n';
    if (this.b.rev() !== rev) throw Object.assign(new Error('a new epoch under the dump'), { name: 'epoch' });
  }

  /** The admin's `dump {limit?, after?, all?}`: a page of the dump (`limit` rows, SNAPSHOT_PAGE_MAX by default: the
   *  metrics and events as rowsPage pages them, the audit and the held values on the first page, `next` the `after` of
   *  the next; the money log's digest head on the first, finance.ts head); `all: true`, every row at once (dump). */
  dumpPage(o: Rec): { ok: true; rows: DumpRows; next?: string; finHead?: { seq: number; h: string } } | Fail {
    // paged by default (SNAPSHOT_PAGE_MAX rows): a whole year at once is past what one reply should carry; `all: true`
    // the whole at once (record.ts always pages)
    const head = this.fin.head(), finHead = head ? { finHead: head } : {};
    if (o.all === true) return { ok: true, ...finHead, ...this.dump() };
    const after = o.after === undefined ? null : cursorOf(o.after);
    const limit = o.limit === undefined ? SNAPSHOT_PAGE_MAX : o.limit;
    if (after === undefined || !isPageSize(limit)) return fail('bad_request');
    const p = rowsPage(this.b.io.sql, '', after, limit);
    const side = after ? (Object.fromEntries(SIDE_TABLES.map((k) => [k, []])) as unknown as Omit<SideRows, 'held'>) : this.sideRows();
    return { ok: true, ...(after ? {} : finHead), rows: { ...p.rows, uploads: after ? [] : this.b.uploadRows(), ...side }, ...(p.next ? { next: p.next } : {}) };
  }
}
