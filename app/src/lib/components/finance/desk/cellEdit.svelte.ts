// The desk table's one cell edited in place (EntryTable.svelte; docs/finance.md "The desktop"): opened by a key, a
// double-click or the formula bar (FormulaBar.svelte), saved when changed (one batch: batches.ts opBatch, ⌘Z undoes
// it), a value the cell can't take refused in place (grid.ts cellWrite); the new-row line's entry typed field by field
// and sent once it has an amount and Enter is pressed or the cursor leaves the line; ⌘Enter puts the value in the
// range's whole column (previewed: gridOps.svelte.ts).
import { flushSync, tick } from 'svelte';
import type { FinEntry } from '#lib/contract/finance.ts';
import { sameData } from '#lib/contract/sameData.ts';
import { formatYen } from '#lib/finance/money.ts';
import { defaultSplitFor } from '#lib/finance/split.ts';
import { newDraft } from '../entryDraft.ts';
import { newEntryId } from '../source.ts';
import { opBatch } from './batches.ts';
import { idFor } from './batchKind.ts';
import { cellWrite, moveBy, writable, type CellCol } from './grid.ts';
import { columnWrites } from './gridPlan.ts';
import type { GridHost } from './gridHost.ts';
import type { GridOps } from './gridOps.svelte.ts';
import { entryTitle, fieldLabel } from './labels.ts';

/** A cell's value as its editor starts with it (and cellWrite reads it back). */
function valueOf(e: FinEntry, col: CellCol): string {
  switch (col) {
    case 'd': return e.d;
    case 'desc': return e.desc;
    case 'cat': return e.cat;
    case 'payer': return e.payer;
    // (exact: 33.33 kept, so an edit left unchanged writes nothing back)
    case 'ps': return String(e.ps / 100);
    case 'amt': return e.amt ? String(e.amt) : '';
  }
}

/** The new-row line's entry has an amount (cellWrite took it: an expense's, a refund's negative too), so it can go. */
export const hasAmount = (e: FinEntry | null): e is FinEntry => !!e && e.amt !== 0;

export class CellEdit {
  /** The open editor: its row (NEW: the new-row line), column, whether typing opened it (a text box replacing the
   *  value, any column), and whether it's the formula bar's (the cell then shows the draft as text). */
  editing = $state<{ r: number; id: string | null; col: CellCol; typed: boolean; bar?: boolean } | null>(null);
  draft = $state('');
  refused = $state<{ value: string; error: string } | null>(null);
  cellError = $derived(this.refused && this.refused.value === this.draft ? this.refused.error : null);
  /** The new-row line's entry as typed so far (kept till it's valid and sent, or Esc). */
  fresh = $state<FinEntry | null>(null);
  /** Its share typed (else the payer's default follows the payer). */
  #psSet = false;
  readonly #h: GridHost;
  #ops: GridOps | null = null;

  constructor(host: GridHost) {
    this.#h = host;
  }
  /** The range's controller (⌘Enter's column plan). */
  set ops(o: GridOps) {
    this.#ops = o;
  }

  // newDraft's defaults, as the 追加 dialog and the phone open (the old app's form: the first category, only a guess)
  #blank(): FinEntry {
    const { today, me, config } = this.#h;
    return { id: '', k: 'x', d: today, amt: 0, payer: me, ps: defaultSplitFor(config, me), desc: '', cat: newDraft(me, today, config).cat };
  }
  newRow = $derived(this.fresh ?? this.#blank());
  /** Row `r`'s entry (the new-row line's in Edit). */
  entryAt(r: number): FinEntry | undefined {
    const h = this.#h;
    return r === h.NEW ? (h.editable ? this.newRow : undefined) : h.rows[r];
  }

  start(r: number, c: number, typed?: string): void {
    const h = this.#h;
    const e = this.entryAt(r);
    const col = h.cols[c];
    if (!e) return;
    if (!h.editable) return h.onlocked();
    if (!writable(e, col)) return h.say(`${fieldLabel(col)} is read-only`);
    h.cursor = { r, c };
    h.reveal(r);
    this.editing = { r, id: r === h.NEW ? null : e.id, col, typed: typed !== undefined };
    this.draft = typed ?? valueOf(e, col);
    this.refused = null;
    // (focused at once, inside the key's own event: an IME's first key then composes in the editor)
    flushSync();
    const el = h.scroller?.querySelector<HTMLInputElement | HTMLSelectElement>('[data-desk-edit]');
    el?.focus();
    if (el instanceof HTMLInputElement && el.type === 'text') {
      if (typed === undefined) el.select();
      else el.setSelectionRange(el.value.length, el.value.length);
    }
  }

  /** The edit saved (when changed), then the cursor moved by `dir` (an arrow key's name). `every` (⌘Enter, a range):
   *  the value into every selected cell of the column, previewed. A refused value keeps the editor (focused again
   *  unless the focus left it: `blur`). */
  commit(dir: string | null = null, blur = false, every = false): void {
    const h = this.#h;
    if (!this.editing) return;
    const { r, id, col } = this.editing;
    // (from every entry: a row another device's change moved out of the view still takes the edit)
    const e = r === h.NEW ? this.newRow : h.all.find((x) => x.id === id);
    if (!e) return void (this.editing = null);
    const out = cellWrite(e, col, this.draft, h.names, h.cats);
    if ('skip' in out) return void (this.editing = null);
    if ('error' in out) {
      this.refused = { value: this.draft, error: out.error };
      if (!blur) void tick().then(() => h.wrap?.querySelector<HTMLElement>('[data-desk-edit]')?.focus());
      return;
    }
    this.editing = null;
    this.refused = null;
    if (every && h.multi && r !== h.NEW) return this.#ops?.open('multi', columnWrites(h.range, h.cursor.c, this.draft, h.rows, h.cols));
    if (r === h.NEW) {
      const next = { ...out };
      if (col === 'ps') this.#psSet = true;
      if (col === 'payer' && !this.#psSet && next.k === 'x') next.ps = defaultSplitFor(h.config, next.payer);
      this.fresh = next;
      if (dir === 'ArrowDown') {
        if (hasAmount(next)) return (this.addFresh(), h.setCursor({ r: h.NEW, c: h.cursor.c }));
        h.say('Enter an amount to add it');
        return h.setCursor({ r, c: h.cursor.c });
      }
    } else if (!sameData(e, out)) void h.onsend(opBatch(idFor('edit'), `Edited: ${entryTitle(e)}`, 'fin_e', e, out));
    if (blur) return;
    h.setCursor((dir && moveBy(dir, false, { r, c: h.cursor.c }, h.NEW + 1, h.cols.length, h.page)) || { r, c: h.cursor.c });
  }
  cancel(): void {
    this.editing = null;
    this.refused = null;
    this.#h.setCursor(this.#h.cursor, true);
  }

  /** The new-row line's entry sent as a new 支出 (or 精算), the line empty again. */
  addFresh(): void {
    if (!hasAmount(this.fresh)) return;
    const e: FinEntry = { ...this.fresh, id: newEntryId() };
    this.drop();
    void this.#h.onsend(opBatch(idFor('line'), `Added: ${e.desc || '(no memo)'}`, 'fin_e', null, e));
    this.#h.say(`Added: ${e.d} ${e.desc} ${formatYen(e.amt)}`);
  }
  /** The new-row line emptied (Esc, or sent). */
  drop(): void {
    this.fresh = null;
    this.#psSet = false;
  }
  /** One of the new-row line's memo or category emptied (Delete on it). */
  clearFresh = (col: string): void => {
    if (this.fresh) this.fresh = { ...this.fresh, [col]: '' };
  };

  keys = (ev: KeyboardEvent): void => {
    ev.stopPropagation();
    // (an IME's key: Safari ends the composition before the Return that picks a candidate, isComposing false, keyCode 229;
    // its Esc too: neither saves nor drops the cell)
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter') (ev.preventDefault(), this.commit(ev.shiftKey ? 'ArrowUp' : 'ArrowDown', false, ev.metaKey || ev.ctrlKey));
    else if (ev.key === 'Escape') (ev.preventDefault(), this.cancel());
    else if (ev.key === 'Tab') (ev.preventDefault(), this.commit(ev.shiftKey ? 'ArrowLeft' : 'ArrowRight'));
  };

  /** An editing control focused and its text chosen as it appears (a typed start keeps the caret at the end). */
  grab = (el: HTMLInputElement | HTMLSelectElement): void => {
    queueMicrotask(() => {
      if (document.activeElement === el) return;
      el.focus();
      if (el instanceof HTMLInputElement && el.type === 'text' && !this.editing?.typed) el.select();
    });
  };

  /** The bar focused on a writable cell (`text` its text): its edit opens (the draft the cell's text, as a copy writes
   *  it); a cell's refused value open, that editor stays. */
  barFocus(writableNow: boolean, text: string): void {
    const h = this.#h;
    if (!writableNow || this.editing?.bar) return;
    if (this.editing) {
      this.commit(null, true);
      if (this.editing) return;
    }
    const e = this.entryAt(h.cursor.r)!;
    this.editing = { r: h.cursor.r, id: h.cursor.r === h.NEW ? null : e.id, col: h.cols[h.cursor.c] as CellCol, typed: false, bar: true };
    this.draft = text;
    this.refused = null;
  }
  /** The bar left: saved, unless a toolbar control took the press (Undo, Add, a filter, a tab: the draft dropped, never
   *  sent under it; WebKit focuses no clicked button, so the press says where). */
  barBlur(ev: FocusEvent): void {
    if (!this.editing?.bar) return;
    const to = (ev.relatedTarget as Element | null) ?? (document.activeElement === ev.currentTarget ? null : this.#h.pressed());
    if (to?.closest('[data-desk-tools], [data-desk-top], footer.status')) return void ((this.editing = null), (this.refused = null));
    this.commit(null, true);
  }

  /** Edit turned off (Done editing, ⌘E, idle): an open cell saved as leaving it saves (refused: dropped), the new-row
   *  line's valid entry sent. */
  close(): void {
    if (this.editing) this.commit(null, true);
    this.editing = null;
    this.refused = null;
    if (hasAmount(this.fresh)) this.addFresh();
    this.drop();
  }
}
