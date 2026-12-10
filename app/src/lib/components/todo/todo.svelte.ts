// やること on this phone (docs/todo.md): the one list folded from the model's `todo` rows by the record's rules
// (contract/todo.ts todoBookOf, todoItems), and my changes, each one `todo` event sent at once (queued offline), its
// texts cleaned as the record keeps them. Anyone changes anything (the guest too). A removal is held for its 取り消す.
//   todo.items                                   the items by ord
//   todo.add / edit / tick / move / removeHeld / clearDoneHeld
// Every write sends the item's whole state: note, due, rem and to carried forward (the latest op wins whole).
import type { Rem } from '#lib/contract/todoDue.ts';
import type { Who } from '#lib/types.ts';
import { newTodoId, TODO_NOTE, TODO_TEXT, todoBookOf, todoItems, type TodoBook, type TodoEntry, type TodoItemView } from '#lib/contract/todo.ts';
import { ordBetween } from '#lib/contract/pack.ts';
import { cleanLine, cleanNote } from '#lib/contract/text.ts';
import type { SendResult } from '#lib/store/backend.ts';
import { week } from '#lib/store/week.svelte.ts';
import { opClock } from '#lib/store/world.svelte.ts';

const EMPTY: readonly TodoEntry[] = [];

/** An item's due, reminder and who gets it, as sent (contract/todo.ts: a `rem` only with a due, `to` only with a rem). */
interface Due { due?: string | null; rem?: Rem | null; to?: readonly Who[] | null }
function dueOp(x: Due): { due?: string; rem?: Rem; to?: Who[] } {
  if (!x.due) return {};
  if (!x.rem || !x.to?.length) return { due: x.due };
  return { due: x.due, rem: x.rem, to: [...x.to] };
}
const sameDue = (a: Due, b: Due): boolean => a.due === b.due && a.rem === b.rem && (a.to ?? []).join() === (b.to ?? []).join();

class Todo {
  #last = 0;
  /** The fold of the rows last read (the model is composed again each minute with its state kept: folded once per
   *  row set, and `items` the same array till they change). */
  #memo: { rows: readonly TodoEntry[]; book: TodoBook; items: TodoItemView[] } | null = null;

  #fold() {
    const rows = week.model?.state.todo ?? EMPTY;
    if (this.#memo?.rows !== rows) {
      const book = todoBookOf(rows);
      this.#memo = { rows, book, items: todoItems(book) };
    }
    return this.#memo;
  }
  get #book(): TodoBook {
    return this.#fold().book;
  }
  get items(): TodoItemView[] {
    return this.#fold().items;
  }
  /** Whether this phone can write yet (the week's view says who I am). */
  get ready(): boolean {
    return !!week.view?.viewer;
  }

  /** A change's time: the relay's clock, never twice the same, after the op it replaces. */
  #now(id?: string): number {
    this.#last = opClock(this.#last, id ? (this.#book.rows.get(`todo|${id}`)?.op.at ?? 0) : 0);
    return this.#last;
  }
  #find(id: string): TodoItemView | null {
    return this.ready ? (this.items.find((i) => i.id === id) ?? null) : null;
  }
  #set(x: TodoItemView, ch: Partial<Omit<TodoItemView, 'id'>>, holdMs = 0): SendResult {
    const v = { ...x, ...ch };
    return week.send('todo', { id: x.id, at: this.#now(x.id), text: v.text, ...(v.note && { note: v.note }), ord: v.ord, done: v.done ? 1 : 0, ...dueOp(v) }, holdMs > 0 ? { holdMs } : {});
  }
  #held(id: string, holdMs: number): SendResult {
    return week.send('todo', { id, at: this.#now(id), rm: true }, holdMs > 0 ? { holdMs } : {});
  }

  /** A new item, last (`due`: the quick chip's date, or 編集's due and reminder kept as a new item: the partner removed
   *  the one edited; `note` its メモ): its id, or null (no text, or can't send). */
  add(text: string, due?: string | Due, note = ''): string | null {
    const t = cleanLine(text, TODO_TEXT), n = cleanNote(note, TODO_NOTE);
    if (!t || !this.ready) return null;
    const at = this.#now(), id = newTodoId(at);
    const d = typeof due === 'string' ? { due } : dueOp(due ?? {});
    return week.send('todo', { id, at, text: t, ...(n && { note: n }), ord: ordBetween(this.items.at(-1)?.ord, undefined), done: 0, ...d }).ok ? id : null;
  }
  /** 編集's 保存: the text, the note ('' none) and the due (`due` null: none; `rem` without a due, or `to` without a
   *  `rem`, dropped). */
  edit(id: string, text: string, note: string, due?: Due): boolean {
    const x = this.#find(id), t = cleanLine(text, TODO_TEXT), n = cleanNote(note, TODO_NOTE);
    if (!x || !t) return false;
    const d = due === undefined ? dueOp(x) : dueOp(due);
    if (t === x.text && n === (x.note ?? '') && sameDue(d, dueOp(x))) return true;
    return this.#set(x, { text: t, note: n || undefined, due: d.due, rem: d.rem, to: d.to }).ok;
  }

  /** Done or not: shared (anyone's tick is everyone's). `holdMs`: sent after it (the peek's 取り消す), else at once. */
  tick(id: string, done: boolean, holdMs = 0): SendResult {
    const x = this.#find(id);
    if (!x) return { ok: false };
    return x.done === done ? { ok: true } : this.#set(x, { done }, holdMs);
  }
  /** An item to `index`, by a fractional `ord` between its new neighbours; none left between them, every item is
   *  renumbered 0, 1, 2 … with it. */
  move(id: string, index: number): boolean {
    const x = this.#find(id);
    if (!x) return false;
    const sibs = this.items.filter((s) => s.id !== id);
    const i = Math.max(0, Math.min(index, sibs.length));
    const ord = ordBetween(sibs[i - 1]?.ord, sibs[i]?.ord);
    if (ord !== null) return ord === x.ord || this.#set(x, { ord }).ok;
    sibs.splice(i, 0, x);
    // (every renumbered one sent, even after a refusal: its neighbours' ords stay apart either way)
    return sibs.map((s, n) => s.ord === n || this.#set(s, { ord: n }).ok).every(Boolean);
  }
  removeHeld(id: string, holdMs: number): SendResult {
    return this.#find(id) ? this.#held(id, holdMs) : { ok: false };
  }
  /** Every done item removed, held `holdMs` as one (one 取り消す for all). */
  clearDoneHeld(holdMs: number): SendResult {
    if (!this.ready) return { ok: false };
    const sent = this.items.filter((i) => i.done).map((i) => this.#held(i.id, holdMs));
    if (!sent.length) return { ok: false };
    // (one refused: the ones already held come back, so nothing goes without its 取り消す)
    if (!sent.every((r) => r.ok)) return (sent.forEach((r) => r.ok && r.undo?.()), { ok: false });
    return {
      ok: true,
      undo: () => sent.map((r) => r.undo?.() ?? false).every(Boolean),
      hold: (ms) => Math.min(...sent.map((r) => r.hold?.(ms) ?? 0))
    };
  }
}

/** やること's one list: one per phone. */
export const todo = new Todo();
