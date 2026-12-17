// The desk table's clipboard (gridClip.ts): a range copied as TSV through the hidden box (or the async clipboard when
// the browser's copy fails), and a pasted text planned from the range's corner or refused (the export, the new row).
import { describe, expect, it, vi } from 'vitest';
import type { FinEntry } from '#lib/contract/finance.ts';
import { GRID_COLS, rangeOf } from './grid.ts';
import { copyBlock, pastePlan, writeClip, type ClipBox, type ClipDoc } from './gridClip.ts';

const names = { A: 'ウェイ', B: 'うめ' };
const e = (id: string, over: Partial<FinEntry> = {}): FinEntry => ({ id, k: 'x', d: '2026-11-01', amt: 1000, payer: 'A', ps: 6000, desc: 'カフェ', cat: 'Dining', ...over });
const rows = [e('a'), e('b', { desc: 'tab\there', amt: 2500 }), e('c')];

/** A page whose copy event carries what's set on it (`works`: the browser's copy takes it). */
function page(works: boolean) {
  let fn: ((e: ClipboardEvent) => void) | null = null;
  const copied: string[] = [];
  const doc: ClipDoc = {
    addEventListener: (_t, f) => void (fn = f),
    removeEventListener: (_t, f) => void (fn === f && (fn = null)),
    execCommand: () => {
      if (!works) throw new Error('denied');
      const data = new Map<string, string>();
      fn?.({ clipboardData: { setData: (k: string, v: string) => data.set(k, v) }, preventDefault: () => {} } as unknown as ClipboardEvent);
      copied.push(data.get('text/plain') ?? '');
      return true;
    }
  };
  const box: ClipBox & { focused: number; selected: number } = { value: '', focused: 0, selected: 0, focus() { this.focused++; }, select() { this.selected++; } };
  const clipboard = { writeText: vi.fn(async () => {}) };
  return { doc, box, clipboard, copied, listening: () => fn !== null };
}

describe('the clipboard', () => {
  it('a range as TSV over the shown columns (a cell with a tab quoted), its size; only the new-row line: nothing', () => {
    const b = copyBlock(rangeOf({ r: 0, c: 1 }, { r: 1, c: 5 }), rows, names, new Map(), GRID_COLS);
    expect(b).toEqual({ text: 'カフェ\tDining\tウェイ\t60 : 40\t1000\n"tab\there"\tDining\tウェイ\t60 : 40\t2500', rows: 2, cols: 5 });
    expect(copyBlock(rangeOf({ r: 3, c: 0 }, { r: 3, c: 2 }), rows, names, new Map(), GRID_COLS)).toBeNull();
  });

  it('copied through the hidden box: the copy event\'s data the text, the listener gone after; no async clipboard', () => {
    const p = page(true);
    expect(writeClip('a\tb', p.box, p.doc, p.clipboard)).toBe(true);
    expect([p.copied, p.box.value, p.box.focused, p.box.selected, p.listening()]).toEqual([['a\tb'], 'a\tb', 1, 1, false]);
    expect(p.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('the browser\'s copy refused (or no box): the async clipboard instead', () => {
    const p = page(false);
    expect(writeClip('x', p.box, p.doc, p.clipboard)).toBe(false);
    expect(p.clipboard.writeText).toHaveBeenCalledWith('x');
    expect(p.listening()).toBe(false);
    const q = page(true);
    expect(writeClip('y', undefined, q.doc, q.clipboard)).toBe(false);
    expect(q.clipboard.writeText).toHaveBeenCalledWith('y');
  });

  it('a paste: the writes from the range\'s corner (titles dropped, past the edge counted); the export, the new row and nothing refused', () => {
    const g = rangeOf({ r: 1, c: 1 }, { r: 2, c: 3 });
    expect(pastePlan('Memo\tCategory\nほか\tFood\nもう\tRent\nmore\tx', g, 3, rows, GRID_COLS)).toEqual({
      writes: [{ id: 'b', col: 'desc', text: 'ほか' }, { id: 'b', col: 'cat', text: 'Food' }, { id: 'c', col: 'desc', text: 'もう' }, { id: 'c', col: 'cat', text: 'Rent' }],
      beyond: { rows: 1, cols: 0 }
    });
    expect(pastePlan('Date\tShare A (%)\n2026-11-01\t60', g, 3, rows, GRID_COLS)).toEqual({ refused: 'That’s an export: its columns aren’t the grid’s, so it can’t be pasted here' });
    expect(pastePlan('x', rangeOf({ r: 3, c: 1 }, { r: 3, c: 1 }), 3, rows, GRID_COLS)).toEqual({ refused: 'Can’t paste into the new row (type into it instead)' });
    expect(pastePlan('', g, 3, rows, GRID_COLS)).toBeNull();
  });
});
