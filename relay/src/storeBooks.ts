// The record's per-feature rules (store.ts keep): each op judged against the rows its slots hold (decor, board,
// packing, wedding, やること, hikes, food, tallies, island days), and the caps' counts.
import { isWho, type Who } from '../../app/src/lib/contract/api.ts';
import { decorAccept, decorOpOf, type DecorEntry } from '../../app/src/lib/contract/decor.ts';
import { isTentPiece, tentAccept, tentOpOf, type TentEntry } from '../../app/src/lib/contract/tent.ts';
import { isRoomScope, isStanding, layoutAccept, layoutOpOf, type LayoutEntry } from '../../app/src/lib/contract/layout.ts';
import { TodoBook, todoItems, todoRowOf, type TodoItemView, type TodoVerdict } from '../../app/src/lib/contract/todo.ts';
import { HikeBook, hikeRowOf, hikeTrkAccept, type HikeVerdict } from '../../app/src/lib/contract/hike.ts';
import { HikePicBook, hikePicRowOf, type HikePicVerdict } from '../../app/src/lib/contract/hikePic.ts';
import { boardAccept, boardOpOf, type BoardEntry } from '../../app/src/lib/contract/board.ts';
import { PackBook, packRowOf, type PackVerdict } from '../../app/src/lib/contract/pack.ts';
import { WedBook, wedNeeds, wedRowOf, type WedVerdict } from '../../app/src/lib/contract/wedding.ts';
import { foodAccept, foodCustomOp, foodOp, foodRecipeOp, foodRepeatOp, repeatAccept, sharedAccept, type RepeatOpBy } from '../../app/src/lib/contract/food.ts';
import { isTally, mergeTally } from '../../app/src/lib/contract/tally.ts';
import { isIslandDay, mergeIslandDay } from '../../app/src/lib/contract/island.ts';
import { StoreBase } from './storeBase.ts';
import { hikePicBook } from './img.ts';
import type { Rec } from './sql.ts';

/** The meal log's events, each one's latest op per id kept by its owner's rule (contract/food.ts foodAccept; a recipe's
 *  and a custom food's by anyone, under its creator's name: sharedAccept). */
export const FOOD_PARSE = { food: foodOp, food_repeat: foodRepeatOp, food_recipe: foodRecipeOp, food_custom: foodCustomOp } as const;
export type FoodType = keyof typeof FOOD_PARSE;
export const isFoodType = (t: string): t is FoodType => Object.hasOwn(FOOD_PARSE, t);

export class StoreBooks {
  constructor(private readonly b: StoreBase) {}

  /** What a `spend_void` of `spendId` would undo: `missing`, `voided` (already undone) or `ok`. */
  voidTarget(spendId: string): 'missing' | 'voided' | 'ok' {
    let found = false;
    const rows = this.b.io.sql.exec<{ type: string; data: string }>(
      "SELECT type, data FROM events WHERE type IN ('spend', 'spend_void') AND instr(data, ?) > 0", JSON.stringify(spendId)
    ).toArray();
    for (const r of rows) {
      const d = this.b.rowRec(r.data, 'spend');
      if (!d || d.spendId !== spendId) continue;
      if (r.type === 'spend_void') return 'voided';
      found = true;
    }
    return found ? 'ok' : 'missing';
  }

  /** A decor op against the record's (each id's latest op, per scope): `stale`, `full` or `append` (contract/decor.ts
   *  decorAccept, contract/tent.ts tentAccept, contract/layout.ts layoutAccept). Only the op's own slots' rows are read
   *  (the piece's and its light switch's, the layout's reset) and the cap's count is the record's own (decorLive);
   *  until 2026-11-05 every op parsed every decor row. */
  decorTarget(me: Who, d: Rec): 'append' | 'stale' | 'full' {
    const kind = d.sc === undefined ? 'island' : isRoomScope(d.sc) ? 'room' : 'layout';
    const parse = (x: Rec) => (kind === 'room' ? tentOpOf(x) : kind === 'layout' ? layoutOpOf(x) : decorOpOf(x));
    const e = { ...parse(d)!, who: me };
    const sc = typeof d.sc === 'string' ? d.sc : '';
    const slots = kind === 'room' ? [`decor|${sc}|${String(d.id)}`, `decor|${sc}|${String(d.id)}|l`] : kind === 'layout' ? [`decor|${sc}|${String(d.id)}`, 'decor|r|reset'] : [`decor||${String(d.id)}`];
    const held = this.b.rows('decor', `slot IN (${slots.map(() => '?').join(', ')})`, slots, (x, r) => {
      const op = parse(x);
      return op && ({ ...op, who: r.person } as DecorEntry | TentEntry | LayoutEntry);
    });
    const fam = kind === 'island' ? '' : kind === 'room' ? sc : sc === 'o' ? 'o' : null;
    const live = fam === null ? undefined : this.decorLive()[fam] ?? 0;
    if (kind === 'room') return tentAccept(held as TentEntry[], e as TentEntry, live);
    if (kind === 'layout') return layoutAccept(held as LayoutEntry[], e as LayoutEntry, live);
    return decorAccept(held as DecorEntry[], e as DecorEntry, live);
  }

  /** What counts toward a decor cap, per family (`''` the island's decorations, `t` `u` `v` the rooms' pieces, `o` the
   *  outdoors' pieces standing): meta `decor_live`, kept by each decor op (decorNote), counted from the rows when it
   *  isn't there (after a load or a reset). */
  decorLive(): Record<string, number> {
    const kept = this.b.metaJson<Record<string, number>>('decor_live');
    if (kept) return kept;
    const n: Record<string, number> = { '': 0, t: 0, u: 0, v: 0, o: 0 };
    const reset = this.layoutReset();
    for (const r of this.decorRows()) {
      const f = this.decorFamily(r.d, r.person, reset);
      if (f?.live) n[f.fam]++;
    }
    this.b.setMetaJson('decor_live', n);
    return n;
  }

  /** The layout's reset in force (its `at`; 0: none). */
  layoutReset(): number {
    const r = this.b.slotRec('decor|r|reset', 'decor');
    const op = r ? layoutOpOf(r.d) : null;
    return op?.sc === 'r' ? op.at : 0;
  }

  /** A decor row's cap family and whether it counts there (null: no cap of its own: a chunk, a reset, a home's look). */
  decorFamily(d: Rec, who: Who, reset: number): { fam: string; live: boolean } | null {
    if (d.sc === undefined) {
      const op = decorOpOf(d);
      return op ? { fam: '', live: !op.rm } : null;
    }
    if (isRoomScope(d.sc)) {
      const op = tentOpOf(d);
      return op ? { fam: d.sc, live: isTentPiece({ ...op, who } as TentEntry) } : null;
    }
    const op = d.sc === 'o' ? layoutOpOf(d) : null;
    return op ? { fam: 'o', live: isStanding({ ...op, who } as LayoutEntry, reset) } : null;
  }

  /** A kept decor op into the caps' counts (`was`: the row its slot held before): its family's count moves by what it
   *  stands for less what that row did. A reset lets the counts go (counted again, once, at the next op). */
  decorNote(me: Who, d: Rec, was: { person: string; data: string } | null): void {
    // (a reset, or a kept count that isn't one: let go, counted again at the next op; none kept: nothing to move)
    if (d.sc === 'r') return this.b.dropMeta('decor_live');
    if (this.b.meta('decor_live') === null) return;
    const n = this.b.metaJson<Record<string, number>>('decor_live');
    if (!n) return this.b.dropMeta('decor_live');
    const reset = d.sc === 'o' ? this.layoutReset() : 0;
    const now = this.decorFamily(d, me, reset);
    const wx = was ? this.b.rowRec(was.data, 'decor') : null;
    const before = wx && was && isWho(was.person) ? this.decorFamily(wx, was.person, reset) : null;
    const delta = (now?.live ? 1 : 0) - (before?.live ? 1 : 0);
    if (!delta || !now) return;
    n[now.fam] = (n[now.fam] ?? 0) + delta;
    this.b.setMetaJson('decor_live', n);
  }

  /** The admin's `decorcheck`: the caps' kept counts against the rows' (`fix`: the rows' taken). */
  decorCheck(o: Rec = {}): Record<string, unknown> {
    const kept = this.b.meta('decor_live');
    this.b.dropMeta('decor_live');
    const counted = this.decorLive();
    if (kept && o.fix !== true) this.b.setMeta('decor_live', kept);
    return { ok: true, kept: kept ? JSON.parse(kept) : null, counted };
  }

  /** Every board row's op (each post's latest), with who sent it. */
  boardRows(): (BoardEntry & { seq: number })[] {
    return this.b.rows('board', "type = 'board'", [], (x, r) => {
      const op = boardOpOf(x);
      return op && { ...op, who: r.person, seq: r.seq };
    });
  }

  /** A board op against the posts the record holds (contract/board.ts boardAccept): who may, and the cap. */
  boardTarget(me: Who, d: Rec): ReturnType<typeof boardAccept> {
    return boardAccept(this.boardRows(), { ...boardOpOf(d)!, who: me });
  }

  /** A trip's packing rows (its list's ops, everyone's ticks and resets, its note), each slot's latest. */
  packBook(trip: string): PackBook {
    const b = new PackBook();
    // (a trip id is [a-z0-9-]: nothing GLOB reads as a pattern. The slot prefixes say the types: no `type IN`, which
    // without SQLite's statistics made the planner read every pack row of every trip by events_type_person, R9c M5;
    // by the slots alone it's a MULTI-INDEX OR over the slot index, this trip's rows only)
    // (put in the order the type index gave them, type then person then seq: a tie between rows the book keeps by that)
    const rows = this.b.rows('pack', '(slot GLOB ? OR slot GLOB ? OR slot GLOB ? OR slot = ?)',
      [`pack|${trip}|*`, `pack_chk|${trip}|*`, `pack_reset|${trip}|*`, `trip_note|${trip}`], (x, r) => {
        const row = packRowOf(r.type, x, r.person);
        return row && { row, k: `${r.type}\u0000${r.person}`, seq: r.seq };
      });
    rows.sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : x.seq - y.seq));
    for (const { row } of rows) b.put(row);
    return b;
  }

  /** A packing op against the trip's rows the record holds (contract/pack.ts PackBook accept). */
  packTarget(me: Who, type: string, d: Rec): PackVerdict {
    const row = packRowOf(type, d, me);
    return row ? this.packBook(row.op.trip).accept(row) : { v: 'stale' };
  }

  /** A wedding op against the rows of the slots it touches (contract/wedding.ts wedNeeds, WedBook accept) and, for a
   *  task the record doesn't hold, its count of tasks. */
  wedTarget(me: Who, type: string, d: Rec): WedVerdict {
    const row = wedRowOf(type, d, me);
    if (!row) return { v: 'stale' };
    const b = new WedBook();
    const slots = wedNeeds(type, d);
    for (const held of this.b.rows('wedding', `slot IN (${slots.map(() => '?').join(', ')})`, slots, (x, r) => wedRowOf(r.type, x, r.person))) b.put(held);
    const isNew = row.type === 'wtask' && !b.rows.has(slots[0]);
    const tasks = isNew ? Number(this.b.io.sql.exec<{ n: number }>("SELECT count(*) AS n FROM events WHERE type = 'wtask'").toArray()[0]?.n ?? 0) : 0;
    return b.accept(row, tasks);
  }

  /** A `todo` op against every item the record holds (contract/todo.ts TodoBook accept: at most TODO_MAX
   *  standing, so the whole book is small). */
  todoTarget(me: Who, d: Rec): TodoVerdict {
    const row = todoRowOf('todo', d, me);
    return row ? this.todoBook().accept(row) : { v: 'stale' };
  }
  /** The items as the record holds them (やること's reminders: pusher.ts). */
  todoItems(): TodoItemView[] {
    return todoItems(this.todoBook());
  }
  todoBook(): TodoBook {
    const b = new TodoBook();
    for (const row of this.b.rows('todo', "type = 'todo'", [], (x, r) => todoRowOf('todo', x, r.person))) b.put(row);
    return b;
  }

  /** A `hike` op against every hike the record holds (contract/hike.ts HikeBook accept: at most HIKE_MAX standing, so
   *  the whole book is small; their tracks are rows of their own, never read here). */
  hikeTarget(me: Who, d: Rec): HikeVerdict {
    const row = hikeRowOf('hike', d, me);
    if (!row) return { v: 'stale' };
    const b = new HikeBook();
    for (const held of this.b.rows('hike', "type = 'hike'", [], (x, r) => hikeRowOf('hike', x, r.person))) b.put(held);
    return b.accept(row);
  }
  /** A `hike_pic` op against its slot's row and its sender's count (contract/hikePic.ts HikePicBook; hikePicLive): two
   *  rows read, not every photo's (until 2026-12-08 each op read every `hike_pic` row, removed ones too). */
  hikePicTarget(me: Who, d: Rec): HikePicVerdict {
    const row = hikePicRowOf('hike_pic', d, me);
    if (!row) return { v: 'stale' };
    const b = new HikePicBook();
    const h = this.b.slotRec(`hike_pic|${row.op.id}`, 'hike_pic');
    const held = h && isWho(h.person) ? hikePicRowOf('hike_pic', h.d, h.person) : null;
    if (held) b.put(held);
    return b.accept(row, this.hikePicLive()[me] ?? 0);
  }

  /** Each person's standing trail photos (HPIC_MAX's count): meta `hpic_live`, kept by each `hike_pic` op (hikePicNote),
   *  counted from the rows when it isn't there (after a load, or the 03:00 sweep, which lets it go: store.ts imgGc('hike')). */
  hikePicLive(): Partial<Record<Who, number>> {
    const kept = this.b.metaJson<Partial<Record<Who, number>>>('hpic_live');
    if (kept) return kept;
    const n: Partial<Record<Who, number>> = {};
    for (const r of hikePicBook(this.b.io.sql, (d, w) => this.b.rowRec(d, w)).rows.values()) if (!r.op.rm) n[r.who] = (n[r.who] ?? 0) + 1;
    this.b.setMetaJson('hpic_live', n);
    return n;
  }

  /** A `hike_pic` op kept: its sender's count moved (a photo set +1, its removal −1: only its sender removes it). */
  hikePicNote(me: Who, d: Rec): void {
    const n = this.b.metaJson<Partial<Record<Who, number>>>('hpic_live');
    if (!n) return this.b.dropMeta('hpic_live');
    n[me] = Math.max(0, (Number(n[me]) || 0) + (d.rm === true ? -1 : 1));
    this.b.setMetaJson('hpic_live', n);
  }
  /** A `hike_trk` against its hike's row and any track held (contract/hike.ts hikeTrkAccept). */
  hikeTrkTarget(d: Rec): 'append' | 'stale' {
    const h = this.b.slotRec(`hike|${String(d.id)}`, 'hike');
    const had = this.b.io.sql.exec('SELECT 1 AS x FROM events WHERE slot = ?', `hike_trk|${String(d.id)}`).toArray().length > 0;
    return hikeTrkAccept(h && isWho(h.person) ? hikeRowOf('hike', h.d, h.person) : null, had);
  }

  /** A meal, a repeat, a recipe or a custom food op against the entry's (the repeat's, the recipe's) latest op the record holds (its
   *  slot's row, with who sent it): `forbidden`, `stale` (nothing to keep), or the op its slot then keeps (a repeat's
   *  with every op's skipped days: contract/food.ts repeatAccept) and who it is kept under (the sender; a recipe's or a
   *  custom food's creator, whoever edited it: sharedAccept). */
  foodTarget(type: FoodType, me: Who, d: Rec): 'forbidden' | 'stale' | { op: Rec; who: Who } {
    const parse = FOOD_PARSE[type];
    const held = this.foodHeld(type, String(d.id));
    const e = { ...parse(d)!, who: me };
    if (type === 'food_repeat') {
      const { v, keep } = repeatAccept(held as RepeatOpBy | null, e as RepeatOpBy);
      if (v === 'forbidden') return v;
      if (!keep) return 'stale';
      const { who: _who, ...op } = keep;
      return { op, who: me };
    }
    const shared = type === 'food_recipe' || type === 'food_custom';
    const v = (shared ? sharedAccept : foodAccept)(held, e);
    return v === 'append' ? { op: parse(d)!, who: shared && held ? held.who : me } : v;
  }

  /** The op a meal's, a repeat's, a recipe's or a custom food's slot holds, with who sent it, or null. */
  foodHeld(type: FoodType, id: string): (NonNullable<ReturnType<(typeof FOOD_PARSE)[FoodType]>> & { who: Who }) | null {
    const r = this.b.slotRec(`${type}|${id}`, 'food');
    const op = r && isWho(r.person) ? FOOD_PARSE[type](r.d) : null;
    return op ? { ...op, who: r!.person as Who } : null;
  }

  /** A `tally` (or a `tally_back`) of `who`'s as its slot keeps it (JSON): merged with the day's row held
   *  (contract/tally.ts mergeTally). */
  tallyKept(who: Who, d: Rec, type: 'tally' | 'tally_back' = 'tally'): string {
    const h = this.b.slotRec(`${type}|${who}|${String(d.date)}`, 'tally')?.d;
    if (!h || !isTally(h) || !isTally(d)) return JSON.stringify(d);
    return JSON.stringify({ date: d.date, counts: mergeTally(h.counts, d.counts) });
  }

  /** An island day as kept over the row of the same person and day it replaces (contract/island.ts mergeIslandDay:
   *  what only grows, merged). */
  islandKept(who: Who, d: Rec): string {
    const h = this.b.slotRec(`island|${who}|${String(d.date)}`, 'island')?.d;
    if (!h || !isIslandDay(h) || !isIslandDay(d)) return JSON.stringify(d);
    return JSON.stringify(mergeIslandDay(h, d));
  }

  /** A tally slot's counts as held (none: empty). */
  slotTally(slot: string): Record<string, number> {
    const h = this.b.slotRec(slot, 'tally')?.d;
    return h && isTally(h) ? h.counts : {};
  }

  /** Every decor row (its seq, sender and data). */
  decorRows(): { seq: number; person: Who; d: Rec }[] {
    return this.b.rows('decor', "type = 'decor'", [], (d, r) => ({ seq: r.seq, person: r.person, d }));
  }

  /** A layout reset's rows: the objects' and the chunks' ops it voids are dropped (their ids stay known): by their
   *  slots' range and their `at`, no row parsed here (a row that isn't JSON is left). */
  dropVoided(at: number): void {
    this.b.io.sql.exec(
      `DELETE FROM events WHERE type = 'decor' AND ((slot >= 'decor|o|' AND slot < 'decor|o}') OR (slot >= 'decor|c|' AND slot < 'decor|c}'))
       AND (CASE WHEN json_valid(data) THEN json_extract(data, '$.at') END) <= ?`, at
    );
  }
}
