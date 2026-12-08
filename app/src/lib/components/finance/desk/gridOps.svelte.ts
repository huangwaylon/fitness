// The desk table's range at once (EntryTable.svelte; docs/finance.md "The desktop"): the rows ticked (a click, a
// shift-click range), the clipboard (gridClip.ts: ⌘C a range as TSV, ⌘V a block, the hidden box taking the browser's
// own paste), and the many-cell changes, each previewed (gridPlan.ts, GridPreview.svelte) and sent as ONE batch: a
// paste, a fill down (⌘D, the fill handle's drag: fillDrag.ts), a column filled (⌘Enter), a clear (one row's sent at
// once: memos and categories move no balance).
import { stalePlan } from './batches.ts';
import { idFor } from './batchKind.ts';
import { fillDrag } from './fillDrag.ts';
import { CLEARABLE } from './grid.ts';
import { copyBlock, pastePlan, writeClip } from './gridClip.ts';
import type { GridHost } from './gridHost.ts';
import { clearWrites, extendWrites, fillWrites, planWrites, sendable, type GridKind, type GridPlan, type Write } from './gridPlan.ts';
import { entryTitle } from './labels.ts';
import { GRID_ROW_H as ROW_H } from './window.ts';

export class GridOps {
  /** The many-cell change previewed (null: none), and the cells it couldn't read as the person fixes them. */
  plan = $state<GridPlan | null>(null);
  fixes = $state<Write[]>([]);
  /** The last row ticked (a shift-click ranges from it). */
  #checkAnchor = -1;
  readonly #h: GridHost;
  /** The new-row line's entry, cleared in place by Delete (cellEdit.svelte.ts's). */
  readonly #clearFresh: (col: string) => void;

  constructor(host: GridHost, clearFresh: (col: string) => void) {
    this.#h = host;
    this.#clearFresh = clearFresh;
  }

  /** A row ticked or unticked (`shift`: every row from the last ticked). */
  toggle(r: number, shift: boolean): void {
    const { rows, selected } = this.#h;
    const next = new Set(selected);
    const id = rows[r].id;
    const on = !next.has(id);
    if (shift && this.#checkAnchor >= 0) for (let i = Math.min(this.#checkAnchor, r); i <= Math.max(this.#checkAnchor, r); i++) on ? next.add(rows[i].id) : next.delete(rows[i].id);
    else on ? next.add(id) : next.delete(id);
    this.#checkAnchor = r;
    this.#h.onselect(next);
  }

  copy(): void {
    const h = this.#h;
    const block = copyBlock(h.range, h.rows, h.names, h.bal, h.cols);
    if (!block) return;
    writeClip(block.text, h.clip);
    h.setCursor(h.cursor, true);
    h.say(`Copied ${block.rows} × ${block.cols} cells`);
  }
  /** ⌘V: the hidden box focused, so the browser's own paste lands in it (onpaste). */
  armPaste(): void {
    const clip = this.#h.clip;
    if (!clip) return;
    clip.value = '';
    clip.focus({ preventScroll: true });
  }
  /** The browser's paste (in the grid or the hidden box; `editing`: a cell's editor takes its own). */
  onpaste(ev: ClipboardEvent, editing: boolean): void {
    if (editing) return;
    const h = this.#h;
    const text = ev.clipboardData?.getData('text/plain') ?? '';
    ev.preventDefault();
    ev.stopPropagation();
    h.setCursor(h.cursor, true);
    if (!h.editable) return h.onlocked();
    const p = pastePlan(text, h.range, h.NEW, h.rows, h.cols);
    if (!p) return;
    if ('say' in p) return h.say(p.say);
    this.open('paste', p.writes, p.beyond);
  }

  /** A many-cell change previewed (its unreadable cells to fix). */
  open(kind: GridKind, writes: Write[], beyond = { rows: 0, cols: 0 }): void {
    const h = this.#h;
    const p = planWrites(kind, writes, h.all, h.names, h.cats, idFor(kind === 'clear' ? 'clear' : 'grid'), beyond);
    this.fixes = p.issues.map(({ error: _e, ...w }) => w);
    this.plan = p;
    h.say(`${p.batch.ops.length} ${p.batch.ops.length === 1 ? 'row changes' : 'rows change'}${p.issues.length ? `; ${p.issues.length} ${p.issues.length === 1 ? 'cell can’t' : 'cells can’t'} be read` : ''}`);
  }
  /** An unreadable cell fixed in the preview: planned again. */
  fix(w: Write, text: string): void {
    const { plan } = this;
    if (!plan) return;
    const h = this.#h;
    const writes = plan.writes.map((x) => (x.id === w.id && x.col === w.col ? { ...x, text } : x));
    this.plan = planWrites(plan.kind, writes, h.all, h.names, h.cats, plan.batch.id, plan.beyond);
  }
  async send(p: GridPlan): Promise<void> {
    const h = this.#h;
    // (a row changed since, by another device: planned again over it and shown again, never written over it)
    if (stalePlan(p, (t, id) => h.current(t, id))) {
      this.plan = planWrites(p.kind, p.writes, h.all, h.names, h.cats, idFor(p.kind === 'clear' ? 'clear' : 'grid'), p.beyond);
      return h.say('Changed elsewhere, so the preview was updated');
    }
    this.plan = null;
    await h.onsend(p.batch);
    h.say(p.batch.label);
  }
  /** ⌘D: the range's first row down through it. */
  fill(): void {
    const h = this.#h;
    const writes = fillWrites(h.range, h.rows, h.names, h.cols);
    if (!writes.length) return h.say('Nothing to fill down');
    this.open('fill', writes);
  }
  /** Delete: one row's memo / category emptied at once, more rows' previewed first. */
  clear(): void {
    const h = this.#h;
    if (h.cursor.r === h.NEW && !h.multi) {
      const col = h.cols[h.cursor.c];
      if (CLEARABLE.includes(col)) this.#clearFresh(col);
      return;
    }
    const writes = clearWrites(h.range, h.rows, h.cols);
    if (!writes.length) return h.say('Only memos and categories can be cleared');
    const p = planWrites('clear', writes, h.all, h.names, h.cats, idFor('clear'));
    if (!sendable(p)) return h.say('Nothing to clear');
    if (p.batch.ops.length > 1) return this.open('clear', writes);
    void h.onsend(p.batch);
    h.say(`Cleared memos and categories in ${p.batch.ops.length} ${p.batch.ops.length === 1 ? 'row' : 'rows'}`);
  }
  /** The preview's name for a row (its entry's title). */
  rowLabel = (id: string): string => {
    const e = this.#h.rows.find((x) => x.id === id);
    return e ? entryTitle(e) : id;
  };

  /** The fill handle dragged down: the range grows down; let go, the block repeated into the rows below, previewed. */
  fillStart(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const h = this.#h;
    const g0 = h.range;
    fillDrag({
      g0, c: h.cursor.c, n: h.rows.length, rowH: ROW_H,
      body: () => (h.scroller ? { top: h.scroller.getBoundingClientRect().top, height: h.scroller.clientHeight, scrollTop: h.scroller.scrollTop } : null),
      onmove: (n) => ((h.cursor = n.cursor), (h.anchor = n.anchor)),
      onend: (last) => {
        const writes = last > g0.r1 ? extendWrites(g0, last, h.rows, h.names, h.cols) : [];
        if (writes.length) this.open('fill', writes);
        else if (last > g0.r1) h.say('Nothing to fill down');
        else h.setCursor(h.cursor, true);
      }
    });
  }
}
