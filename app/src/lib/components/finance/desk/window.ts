// The desk's long lists drawn a window at a time (EntryTable, ImportPanel): rows of a fixed height, a few dozen drawn of
// thousands. Pure.
/** ImportPanel's staging rows (two lines of why). */
export const ROW_H = 36;
/** The entry table's rows (Sheets' height). */
export const GRID_ROW_H = 28;
/** Rows drawn above and below the visible ones (a fast scroll never shows a gap). */
const OVERSCAN = 12;

/** The rows to draw, [first, last), of `n` rows of `rowH` px in a scroller at `top` showing `height` px. */
export function rowWindow(top: number, height: number, n: number, rowH = ROW_H): { first: number; last: number } {
  return { first: Math.max(0, Math.floor(top / rowH) - OVERSCAN), last: Math.min(n, Math.ceil((top + height) / rowH) + OVERSCAN) };
}
