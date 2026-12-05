// The desk table's navigation (EntryTable.svelte), pure: the cursor and the range's anchor kept inside the rows and
// columns as they change, what a key does over the grid (gridKey: an action the component carries out), and the fill
// handle's drag (the range it grows to). The cell geometry and the moves themselves: grid.ts.
import { moveBy, type Pos, type Range } from './grid.ts';

/** The cursor (the cell with the keys) and the range's other corner (the same cell: no range). */
export interface Nav {
  cursor: Pos;
  anchor: Pos;
}

/**
 * The cursor kept inside `n` rows (`editable`: the new-row line at index n too). On the new-row line it stays on it as
 * rows come and go (`was`: the rows before; a row added above moves it down); past the last, on the last. The anchor
 * never past the last (else the cursor's).
 */
export function navInRows(nav: Nav, n: number, was: number, editable: boolean): Nav {
  const max = editable ? n : Math.max(0, n - 1);
  let { cursor, anchor } = nav;
  if (editable && cursor.r === was && n !== was) cursor = anchor = { r: n, c: cursor.c };
  else if (cursor.r > max) cursor = anchor = { r: max, c: cursor.c };
  if (anchor.r > max) anchor = cursor;
  return cursor === nav.cursor && anchor === nav.anchor ? nav : { cursor, anchor };
}

/** The cursor and the anchor kept inside `nc` columns (状態 and the ids come and go). */
export function navInCols(nav: Nav, nc: number): Nav {
  const cursor = nav.cursor.c >= nc ? { ...nav.cursor, c: nc - 1 } : nav.cursor;
  const anchor = nav.anchor.c >= nc ? { ...nav.anchor, c: nc - 1 } : nav.anchor;
  return cursor === nav.cursor && anchor === nav.anchor ? nav : { cursor, anchor };
}

/** A key as the grid reads it. */
export interface KeyIn {
  key: string;
  /** ⌘ or Ctrl. */
  meta: boolean;
  shift: boolean;
  alt: boolean;
  /** An IME's key (keyCode 229, `Process`). */
  ime: boolean;
}

/** What the grid knows as a key comes. */
export interface KeyState {
  cursor: Pos;
  /** The rows the cursor moves over (the new-row line's included in Edit) and the columns shown. */
  rows: number;
  cols: number;
  /** The rows a PageUp / PageDown moves. */
  page: number;
  /** The new-row line's index (one past the last row). */
  newRow: number;
  editable: boolean;
  /** More than one cell selected. */
  multi: boolean;
  /** The shortcuts shown. */
  help: boolean;
  /** The new-row line's entry: typed so far (`fresh`), with an amount (`ready`: it can go). */
  fresh: boolean;
  ready: boolean;
}

/** What a key does: the component carries it out. `keep`: the key's default left to the browser (a paste's ⌘V lands
 *  in the hidden box; an IME's first key composes in the editor), else it's taken (default prevented, not passed on). */
export type GridAction =
  | { do: 'move'; to: Pos; extend: boolean }
  | { do: 'sort' }
  | { do: 'copy' }
  | { do: 'paste'; keep: true }
  | { do: 'fill' }
  | { do: 'all' }
  | { do: 'locked'; keep?: true }
  | { do: 'none' }
  | { do: 'history' }
  | { do: 'edit' }
  | { do: 'add' }
  | { do: 'clear' }
  | { do: 'help'; on: boolean }
  | { do: 'collapse' }
  | { do: 'drop' }
  | { do: 'toggle'; shift: boolean }
  | { do: 'type'; text: string; keep?: true };

/** The grid's keys (docs/finance.md "The desktop"; the shortcuts popover lists them): null for a key the grid
 *  leaves alone. In view only, an edit's key is `locked` (the desk's hint), never done. */
export function gridKey(k: KeyIn, s: KeyState): GridAction | null {
  const { key } = k;
  const to = moveBy(key, k.meta, s.cursor, s.rows, s.cols, s.page);
  if (to) return { do: 'move', to, extend: k.shift };
  // ⌘⇧S: sorted by the cursor's column (again: the other way)
  if (k.meta && k.shift && !k.alt && key.toLowerCase() === 's') return { do: 'sort' };
  if (k.meta && !k.shift && !k.alt) {
    const m = key.toLowerCase();
    if (m === 'c') return { do: 'copy' };
    // (view only: a paste, a fill and the ticks refused; ⌘Z is the desk's, its own rule)
    if (!s.editable && (m === 'v' || m === 'd')) return { do: 'locked' };
    if (!s.editable && m === 'a') return { do: 'none' };
    if (m === 'v') return { do: 'paste', keep: true };
    if (m === 'd') return { do: 'fill' };
    if (m === 'a') return { do: 'all' };
    return null;
  }
  if (key === 'Tab' && !k.alt) {
    const nc = s.cursor.c + (k.shift ? -1 : 1);
    return nc >= 0 && nc < s.cols ? { do: 'move', to: { r: s.cursor.r, c: nc }, extend: false } : null;
  }
  // ⌥Enter: the cursor row's History
  if (key === 'Enter' && k.alt) return { do: 'history' };
  if (key === 'Enter' || key === 'F2') {
    if (!s.editable) return { do: 'locked' };
    return s.cursor.r === s.newRow && key === 'Enter' && s.ready ? { do: 'add' } : { do: 'edit' };
  }
  if (key === 'Delete' || key === 'Backspace') return s.editable ? { do: 'clear' } : { do: 'locked' };
  if (key === 'Escape') {
    if (s.help) return { do: 'help', on: false };
    if (s.multi) return { do: 'collapse' };
    if (s.cursor.r === s.newRow && s.fresh) return { do: 'drop' };
    return null;
  }
  if (key === '?') return { do: 'help', on: !s.help };
  if (key === ' ' && s.cursor.r < s.newRow) return s.editable ? { do: 'toggle', shift: k.shift } : { do: 'locked' };
  // typing: the cell's value replaced ("/" stays the search's); an IME's first key opens the editor and composes there
  if (key === 'Process' || k.ime) return s.editable ? { do: 'type', text: '', keep: true } : { do: 'locked', keep: true };
  if (key.length === 1 && key !== '/' && !k.alt) return { do: 'type', text: key };
  return null;
}

/** The fill handle dragged to `y` (px from the rows' top): the row under it, at least the range's first and at most the
 *  last row (`n` rows of `rowH`). */
export const fillRowAt = (y: number, g0: Range, n: number, rowH: number): number => Math.max(g0.r0, Math.min(n - 1, Math.floor(y / rowH)));

/** The range the fill handle's drag shows down to row `r`: the cursor stays on the range's first row in its column
 *  `c`, the anchor at row `r` in the range's other edge column. */
export function fillNav(g0: Range, c: number, r: number): Nav {
  const other = c === g0.c0 ? g0.c1 : g0.c0;
  return { cursor: { r: g0.r0, c }, anchor: { r, c: other } };
}
