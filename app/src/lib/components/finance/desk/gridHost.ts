// The desk table's controllers (EntryTable.svelte renders, these act): what they read of the table, the host. The one
// cell's edit is cellEdit.svelte.ts; the range's clipboard, ticks and many-cell plans gridOps.svelte.ts.
import type { FinConfig, FinEntry, FinType } from '#lib/contract/finance.ts';
import type { PersonId } from '#lib/types.ts';
import type { Batch } from './batches.ts';
import type { GridCol, Pos, Range } from './grid.ts';

/** The table as its controllers see it: its props and layout (getters: read live), its cursor (set through it), and
 *  the DOM it draws. */
export interface GridHost {
  readonly rows: FinEntry[];
  readonly all: readonly FinEntry[];
  readonly bal: ReadonlyMap<string, number>;
  readonly names: Record<PersonId, string>;
  readonly cats: readonly string[];
  readonly config: FinConfig;
  readonly me: PersonId;
  readonly today: string;
  readonly selected: Set<string>;
  readonly editable: boolean;
  /** The columns shown, the new-row line's index (one past the last row), a page of rows. */
  readonly cols: readonly GridCol[];
  readonly NEW: number;
  readonly page: number;
  cursor: Pos;
  anchor: Pos;
  readonly range: Range;
  readonly multi: boolean;
  /** The cursor moved (`extend`: the range's anchor kept), scrolled to and focused. */
  setCursor(p: Pos, extend?: boolean): void;
  /** A row scrolled into view (and drawn). */
  reveal(r: number): void;
  /** A refusal on the desk's status line (DeskApp's say). */
  say(text: string): void;
  onsend(b: Batch): Promise<void>;
  onselect(next: Set<string>): void;
  onlocked(): void;
  current(type: FinType, id: string): Record<string, unknown> | null;
  /** The control last pressed (DeskApp's: WebKit focuses no clicked button). */
  pressed(): HTMLElement | null;
  /** The table's root, its scrolling body, the hidden box the browser's paste lands in. */
  readonly wrap: HTMLElement | undefined;
  readonly scroller: HTMLElement | undefined;
  readonly clip: HTMLTextAreaElement | undefined;
}
