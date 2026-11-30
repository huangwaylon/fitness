// The desk's long lists drawn a window at a time (EntryTable, ImportPanel): rows of ROW_H px, a few dozen drawn of
// thousands. Pure.
export const ROW_H = 36;
/** Rows drawn above and below the visible ones (a fast scroll never shows a gap). */
const OVERSCAN = 12;

/** The rows to draw, [first, last), of `n` rows in a scroller at `top` showing `height` px. */
export function rowWindow(top: number, height: number, n: number): { first: number; last: number } {
  return { first: Math.max(0, Math.floor(top / ROW_H) - OVERSCAN), last: Math.min(n, Math.ceil((top + height) / ROW_H) + OVERSCAN) };
}
