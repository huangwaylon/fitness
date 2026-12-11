// The desk table's clipboard (EntryTable.svelte, docs/finance.md "The desktop"): ⌘C a range as TSV (grid.ts toBlock),
// ⌘V a block planned into the rows under the range's corner (gridPlan.ts pasteWrites). A cell isn't a text box and
// Safari copies and pastes only in one: the table's hidden box takes the browser's own copy and paste.
import type { FinEntry } from '#lib/contract/finance.ts';
import type { PersonId } from '#lib/types.ts';
import { isExport, parseBlock, rangeText, toBlock, withoutTitles, type GridCol, type Range } from './grid.ts';
import { pasteWrites, type Write } from './gridPlan.ts';

/** The range's cells as the copy writes them (none: the range only on the new-row line). */
export function copyBlock(g: Range, rows: readonly FinEntry[], names: Record<PersonId, string>, bal: ReadonlyMap<string, number>, cols: readonly GridCol[]): { text: string; rows: number; cols: number } | null {
  const cells = rangeText(g, rows, names, bal, cols);
  return cells.length ? { text: toBlock(cells), rows: cells.length, cols: cells[0].length } : null;
}

/** What the copy needs of the page (the document, its hidden box, the async clipboard): a test's fakes. */
export interface ClipDoc {
  addEventListener(type: 'copy', fn: (e: ClipboardEvent) => void, opts: { capture: boolean }): void;
  removeEventListener(type: 'copy', fn: (e: ClipboardEvent) => void, opts: { capture: boolean }): void;
  execCommand(cmd: 'copy'): boolean;
}
export interface ClipBox {
  value: string;
  focus(opts: { preventScroll: boolean }): void;
  select(): void;
}

/** `text` onto the clipboard: the browser's own copy from the hidden box (its event's data set to `text`, so Safari
 *  copies it as typed), else the async clipboard. Whether the browser's copy took it. */
export function writeClip(text: string, box: ClipBox | undefined, doc: ClipDoc = document, clipboard: Pick<Clipboard, 'writeText'> | undefined = navigator.clipboard): boolean {
  const set = (e: ClipboardEvent) => (e.clipboardData?.setData('text/plain', text), e.preventDefault());
  doc.addEventListener('copy', set, { capture: true });
  let ok = false;
  if (box) {
    box.value = text;
    box.focus({ preventScroll: true });
    box.select();
    try {
      ok = doc.execCommand('copy');
    } catch { /* the clipboard API below */ }
  }
  doc.removeEventListener('copy', set, { capture: true });
  if (!ok) void clipboard?.writeText(text).catch(() => {});
  return ok;
}

/** A pasted text as the writes it makes from the range's top-left corner (`beyond`: rows and columns past the table's
 *  edge, left out), the refusal to show instead (the desk's export, the new-row line), or null (nothing in it). */
export function pastePlan(text: string, g: Range, newRow: number, rows: readonly FinEntry[], cols: readonly GridCol[]): { writes: Write[]; beyond: { rows: number; cols: number } } | { refused: string } | null {
  const cells = parseBlock(text);
  // (the export's columns aren't the grid's: its rows would land in the wrong cells)
  if (isExport(cells)) return { refused: 'That’s an export: its columns aren’t the grid’s, so it can’t be pasted here' };
  const block = withoutTitles(cells);
  if (!block.length) return null;
  if (g.r0 >= newRow) return { refused: 'Can’t paste into the new row (type into it instead)' };
  return pasteWrites(block, { r: g.r0, c: g.c0 }, rows, cols);
}
