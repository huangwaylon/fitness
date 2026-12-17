// The wedding board on this phone (docs/wedding.md): the model's wedding rows (the record's, then this phone's queued
// ones, marked) folded by the record's rules (contract/wedding.ts wedFold), read as the old board read its Sheet
// (lib/wedding/progress.ts, its today in the board's time zone, turning at its midnight), and my changes (each one
// event stamped on the relay's clock, sent at once; the record's notice brings them to every open phone). The guest
// reads it all and changes nothing: its methods refuse.
//   board.tasks / overall / countdown / today      the plan: live top-level tasks with their subtasks and progress
//   board.config / note / conflict / deleted       the settings, the notes (both versions when two saves crossed), the
//                                                  deleted tasks (restorable)
//   board.addTask / editTask / addSub / tick / remove / restore / purge / setConfig / saveNote
import { createSubscriber } from 'svelte/reactivity';
import {
  newTaskId, wedBookOf, wedClean, wedConfig, wedNote, wedOpOf, wedTasks, WNOTE_DATA_CHARS, type WConfKey, type WedBook,
  type WedEntry, type WedTask, type WTaskSet
} from '#lib/contract/wedding.ts';
import { overallProgress, withProgress, type Overall, type WithProgress } from '#lib/wedding/progress.ts';
import { todayIn, untilMidnight } from '#lib/time/zone.ts';
import { daysBetween } from '#lib/time/dates.ts';
import { boardConfig, type BoardConfig } from '#lib/wedding/config.ts';
import { week } from '#lib/store/week.svelte.ts';
import { opClock, world } from '#lib/store/world.svelte.ts';
import type { Who } from '#lib/types.ts';

/** A version of the notes: its text, when it was saved and by whom (`imported`: the old Sheet's, never saved since). */
interface NoteVersion { md: string; at: number; who: Who; imported?: true }

const EMPTY: readonly WedEntry[] = [];

/** One fold of the rows: the book, its tasks and settings. */
interface Fold { rows: readonly WedEntry[]; book: WedBook; all: WedTask[]; config: BoardConfig }

class WeddingBoard {
  #last = 0;
  /** The fold of the rows last read (the model is composed again each minute with its state kept, and a render reads
   *  several getters: folded once per row set), and the plan on it per day. */
  #memo: Fold | null = null;
  #plan: { all: WedTask[]; today: string; tasks: WithProgress<WedTask>[]; overall: Overall } | null = null;
  /** My last note save as sent (its `at` and text): the record may keep it restamped (saveNote). */
  #sentNote: { at: number; md: string } | null = null;
  /** `today` read again at the board's midnight while something reads it (one timer, cleared when nothing does). */
  #midnight = createSubscriber((update) => {
    let timer: ReturnType<typeof setTimeout>;
    const day = (): string => todayIn(this.config.tz, world.now());
    const arm = (): void => {
      const was = day();
      timer = setTimeout(() => {
        if (day() !== was) update();
        arm();
      }, untilMidnight(this.config.tz, world.now()) + 50);
    };
    arm();
    return () => clearTimeout(timer);
  });

  /** Who I am (the guest's phone: G). */
  get me(): Who {
    return week.view?.viewer ?? 'A';
  }

  /** A phone with its week loaded edits (one with nothing loaded yet: read only). */
  get canEdit(): boolean {
    return !!week.view;
  }

  #fold(): Fold {
    const rows = week.model?.state.wedding ?? EMPTY;
    if (this.#memo?.rows !== rows) {
      const book = wedBookOf(rows);
      this.#memo = { rows, book, all: wedTasks(book), config: boardConfig(wedConfig(book)) };
    }
    return this.#memo;
  }
  get #book(): WedBook {
    return this.#fold().book;
  }

  /** Every task held but the purged (the deleted too), as the old board's rows. */
  get #all(): WedTask[] {
    return this.#fold().all;
  }

  get config(): BoardConfig {
    return this.#fold().config;
  }

  /** The board's day (its time zone's), 'YYYY-MM-DD': a reader is told when it turns. */
  get today(): string {
    this.#midnight();
    return todayIn(this.config.tz, world.now());
  }

  /** The live top-level tasks, each with its subtasks (in the order typed) and progress, by due date. */
  get tasks(): WithProgress<WedTask>[] {
    return this.#planned().tasks;
  }

  /** The headline: the mean of the tasks' percents and a count per state. */
  get overall(): Overall {
    return this.#planned().overall;
  }
  #planned() {
    const all = this.#all, today = this.today;
    if (this.#plan?.all !== all || this.#plan.today !== today) {
      const tasks = withProgress(all, today);
      this.#plan = { all, today, tasks, overall: overallProgress(tasks) };
    }
    return this.#plan;
  }

  /** Days to the wedding in the board's time zone (null: no date). */
  get countdown(): number | null {
    const date = this.config.date;
    return date ? daysBetween(this.today, date) : null;
  }

  /** The notes (null: none yet). */
  get note(): NoteVersion | null {
    const n = wedNote(this.#book);
    return n ? { md: n.md, at: n.at, who: n.who, ...(n.imported ? { imported: true as const } : {}) } : null;
  }

  /** Two saves crossed (the held one was saved over a version its writer hadn't seen): both, to choose from. Gone once
   *  someone saves from the held one (saveNote). */
  get conflict(): { current: NoteVersion; other: NoteVersion } | null {
    const n = wedNote(this.#book);
    if (!n?.was) return null;
    return { current: this.note!, other: { md: n.was.md, at: n.was.at, who: n.was.who } };
  }

  /** The deleted tasks and subtasks, the latest deleted first (Restore, Purge). */
  get deleted(): WedTask[] {
    return this.#all.filter((t) => t.deletedAt).sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : a.deletedAt > b.deletedAt ? -1 : 0));
  }

  /** A change's time: the relay's own clock (never a `?date=` preview's), never twice the same, after the op it
   *  replaces. */
  #now(after = 0): number {
    this.#last = opClock(this.#last, after);
    return this.#last;
  }
  #set(id: string): WTaskSet | null {
    const op = this.#book.task(id);
    return op && !op.rm ? op : null;
  }
  /** An op cleaned and checked as the record will, the note's size as JSON too (refused here: never queued to fail
   *  there), then sent. */
  #send(type: 'wtask' | 'wdone' | 'wconf' | 'wnote', data: Record<string, unknown>): boolean {
    if (!this.canEdit) return false;
    const d = wedClean(type, data);
    if (!wedOpOf(type, d, { now: world.serverNow() })) return false;
    if (type === 'wnote' && JSON.stringify(d).length > WNOTE_DATA_CHARS) return false;
    return week.send(type, d).ok;
  }
  /** A task's whole state again with `ch` (no longer marked `imported`: a phone changed it). */
  #put(op: WTaskSet, ch: Partial<Pick<WTaskSet, 'title' | 'cat' | 'due' | 'start' | 'parent' | 'del'>>): boolean {
    const { imported: _i, rm: _rm, ...rest } = op;
    const next: Record<string, unknown> = { ...rest, ...ch, at: this.#now(op.at) };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    return this.#send('wtask', next);
  }

  /** A new task (a title and a due day; a start day optional): its id, or null. */
  addTask(t: { title: string; cat?: string; due: string; start?: string }): string | null {
    const at = this.#now(), id = newTaskId(at);
    const ok = this.#send('wtask', { id, at, c: at, title: t.title, cat: t.cat ?? '', due: t.due, ...(t.start ? { start: t.start } : {}) });
    return ok ? id : null;
  }

  /** A subtask under a live top-level task (a title, no date): its id, or null. */
  addSub(parent: string, title: string): string | null {
    const p = this.#set(parent);
    if (!p || p.parent !== undefined || p.del !== undefined) return null;
    const at = this.#now(), id = newTaskId(at);
    return this.#send('wtask', { id, at, c: at, title, cat: '', parent }) ? id : null;
  }

  /** Change a task's title, category or days (a subtask: its title only; `start: ''` clears the start day). */
  editTask(id: string, ch: { title?: string; cat?: string; due?: string; start?: string }): boolean {
    const op = this.#set(id);
    if (!op) return false;
    return this.#put(op, {
      ...(ch.title !== undefined ? { title: ch.title } : {}),
      ...(ch.cat !== undefined ? { cat: ch.cat } : {}),
      ...(ch.due !== undefined ? { due: ch.due } : {}),
      ...(ch.start !== undefined ? { start: ch.start || undefined } : {})
    });
  }

  /** Tick (or untick; omitted: toggle) a task or subtask. */
  tick(id: string, on?: boolean): boolean {
    if (!this.#set(id)) return false;
    const held = this.#book.rows.get(`wdone|${id}`);
    const was = held?.type === 'wdone' ? held.op : null;
    const v = (on ?? !(was?.v === 1)) ? 1 : 0;
    return this.#send('wdone', { id, at: this.#now(was?.at ?? 0), v });
  }

  /** Delete a task (its live subtasks with it): restorable. */
  remove(id: string): boolean {
    const op = this.#set(id);
    if (!op || op.del !== undefined) return false;
    const del = this.#now();
    let ok = this.#put(op, { del });
    for (const t of this.#all) {
      const sub = t.parentId === id && !t.deletedAt ? this.#set(t.id) : null;
      if (sub) ok = this.#put(sub, { del }) && ok;
    }
    return ok;
  }

  /** Restore a deleted task (and the subtasks deleted with it). */
  restore(id: string): boolean {
    const op = this.#set(id);
    if (!op || op.del === undefined) return false;
    const del = op.del;
    let ok = this.#put(op, { del: undefined });
    for (const t of this.#all) {
      const sub = t.parentId === id ? this.#set(t.id) : null;
      if (sub?.del === del) ok = this.#put(sub, { del: undefined }) && ok;
    }
    return ok;
  }

  /** Remove every deleted task for good (final). A live subtask of one (added while it was deleted, or restored alone)
   *  loses its parent: a task of its own, as it shows. */
  purge(): boolean {
    const gone = this.deleted;
    const ids = new Set(gone.map((t) => t.id));
    let ok = gone.length > 0;
    for (const t of gone) ok = this.#send('wtask', { id: t.id, at: this.#now(this.#book.task(t.id)?.at ?? 0), rm: true }) && ok;
    for (const t of this.#all) {
      const sub = ids.has(t.parentId) ? this.#set(t.id) : null;
      if (sub) ok = this.#put(sub, { parent: undefined }) && ok;
    }
    return ok;
  }

  /** One setting ('' clears a text one; [] the categories: the starter list again). */
  setConfig(k: WConfKey, v: string | string[]): boolean {
    const held = this.#book.rows.get(`wconf|${k}`);
    return this.#send('wconf', { k, at: this.#now(held?.op.at ?? 0), v });
  }

  /** Save the notes. `from`: the `at` of the version the edit began from (note.at when the editor opened; null: there
   *  was none; omitted: the held one). A save that crossed another's is kept with that one beside it (conflict), both
   *  shown until the next save, which settles it. */
  saveNote(md: string, from?: number | null): boolean {
    const n = wedNote(this.#book);
    let base = from === undefined ? n?.at : from ?? undefined;
    // an edit begun on my own save before the record's copy came back: that copy is the version it began from, at
    // whatever `at` the record kept it (restamped just after a note it crossed), never a conflict with myself
    const mine = this.#sentNote;
    if (n && mine && base === mine.at && n.at !== mine.at && n.who === this.me && n.md === mine.md) base = n.at;
    if (n && n.md === md && !n.was && base === n.at) return true;
    const at = this.#now(n?.at ?? 0);
    const ok = this.#send('wnote', { at, md, ...(base !== undefined ? { base } : {}) });
    if (ok) this.#sentNote = { at, md };
    return ok;
  }
}

/** The wedding board: one per phone. */
export const board = new WeddingBoard();
