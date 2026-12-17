// The desk table's navigation (gridNav.ts): the cursor kept inside the rows and columns, what each key does (Edit on
// and in view only), the fill handle's range. The keys as the shortcuts popover lists them (EntryTable.svelte).
import { describe, expect, it } from 'vitest';
import { fillNav, fillRowAt, gridKey, navInCols, navInRows, type KeyIn, type KeyState } from './gridNav.ts';

const k = (key: string, o: Partial<KeyIn> = {}): KeyIn => ({ key, meta: false, shift: false, alt: false, ime: false, ...o });
/** 10 rows and the new-row line (11 in Edit), 7 columns, the cursor at row 3 column 2. */
const st = (o: Partial<KeyState> = {}): KeyState => ({ cursor: { r: 3, c: 2 }, rows: 11, cols: 7, page: 5, newRow: 10, editable: true, multi: false, help: false, fresh: false, ready: false, ...o });
const key = (key: string, o: Partial<KeyIn> = {}, s: Partial<KeyState> = {}) => gridKey(k(key, o), st(s));

describe('the cursor kept inside', () => {
  const nav = (r: number, c = 0, ar = r) => ({ cursor: { r, c }, anchor: { r: ar, c } });
  it('rows: on the new-row line it stays on it as rows come and go; past the last, on the last; unchanged, the same object', () => {
    expect(navInRows(nav(10), 11, 10, true)).toEqual(nav(11));
    expect(navInRows(nav(10), 9, 10, true)).toEqual(nav(9));
    expect(navInRows(nav(12), 9, 12, false)).toEqual(nav(8));
    expect(navInRows(nav(5, 0, 12), 9, 9, true)).toEqual(nav(5));
    const same = nav(4);
    expect(navInRows(same, 9, 9, true)).toBe(same);
    // (view only: no new-row line, the last row the last)
    expect(navInRows(nav(0), 0, 0, false)).toEqual(nav(0));
  });
  it('columns: the cursor and the anchor inside as 状態 goes', () => {
    expect(navInCols({ cursor: { r: 1, c: 7 }, anchor: { r: 0, c: 6 } }, 7)).toEqual({ cursor: { r: 1, c: 6 }, anchor: { r: 0, c: 6 } });
    const same = { cursor: { r: 1, c: 2 }, anchor: { r: 0, c: 3 } };
    expect(navInCols(same, 7)).toBe(same);
  });
});

describe('the keys', () => {
  it('the arrows move (Shift extends; ⌘ to the edge), Home / End, PageUp / PageDown; Tab right and left inside the row', () => {
    expect(key('ArrowDown')).toEqual({ do: 'move', to: { r: 4, c: 2 }, extend: false });
    expect(key('ArrowUp', { shift: true })).toEqual({ do: 'move', to: { r: 2, c: 2 }, extend: true });
    expect(key('ArrowDown', { meta: true })).toEqual({ do: 'move', to: { r: 10, c: 2 }, extend: false });
    expect(key('ArrowLeft', { meta: true })).toMatchObject({ to: { r: 3, c: 0 } });
    expect(key('End')).toMatchObject({ to: { r: 3, c: 6 } });
    expect(key('Home', { meta: true })).toMatchObject({ to: { r: 0, c: 2 } });
    expect(key('PageDown')).toMatchObject({ to: { r: 8, c: 2 } });
    expect(key('PageUp')).toMatchObject({ to: { r: 0, c: 2 } });
    expect(key('Tab')).toEqual({ do: 'move', to: { r: 3, c: 3 }, extend: false });
    expect(key('Tab', { shift: true })).toMatchObject({ to: { r: 3, c: 1 } });
    // (at the row's ends Tab leaves the grid: the browser's)
    expect(key('Tab', {}, { cursor: { r: 3, c: 6 } })).toBeNull();
    expect(key('Tab', { shift: true }, { cursor: { r: 3, c: 0 } })).toBeNull();
  });
  it('⌘C copies, ⌘V pastes (the browser’s paste kept for the hidden box), ⌘D fills, ⌘A ticks all, ⌘⇧S sorts; another ⌘ key is the browser’s', () => {
    expect(key('c', { meta: true })).toEqual({ do: 'copy' });
    expect(key('v', { meta: true })).toEqual({ do: 'paste', keep: true });
    expect(key('D', { meta: true })).toEqual({ do: 'fill' });
    expect(key('a', { meta: true })).toEqual({ do: 'all' });
    expect(key('S', { meta: true, shift: true })).toEqual({ do: 'sort' });
    expect(key('r', { meta: true })).toBeNull();
    expect(key('c', { meta: true, alt: true })).toBeNull();
  });
  it('Enter / F2 edit (keeping the value), typing edits replacing it ("/" the search’s), ⌥Enter the History; Delete clears; Space ticks', () => {
    expect(key('Enter')).toEqual({ do: 'edit' });
    expect(key('F2')).toEqual({ do: 'edit' });
    expect(key('Enter', { alt: true })).toEqual({ do: 'history' });
    expect(key('x')).toEqual({ do: 'type', text: 'x' });
    expect(key('5')).toEqual({ do: 'type', text: '5' });
    expect(key('/')).toBeNull();
    expect(key('x', { alt: true })).toBeNull();
    expect(key('Process')).toEqual({ do: 'type', text: '', keep: true });
    expect(key('a', { ime: true })).toEqual({ do: 'type', text: '', keep: true });
    expect(key('Delete')).toEqual({ do: 'clear' });
    expect(key('Backspace')).toEqual({ do: 'clear' });
    expect(key(' ', { shift: true })).toEqual({ do: 'toggle', shift: true });
    // (on the new-row line: no row to tick, a space typed)
    expect(key(' ', {}, { cursor: { r: 10, c: 0 } })).toEqual({ do: 'type', text: ' ' });
  });
  it('the new-row line: Enter sends an entry with an amount, else edits; Esc drops what was typed', () => {
    const line = { cursor: { r: 10, c: 1 } };
    expect(key('Enter', {}, { ...line, fresh: true, ready: true })).toEqual({ do: 'add' });
    expect(key('Enter', {}, { ...line, fresh: true })).toEqual({ do: 'edit' });
    expect(key('F2', {}, { ...line, fresh: true, ready: true })).toEqual({ do: 'edit' });
    expect(key('Escape', {}, { ...line, fresh: true })).toEqual({ do: 'drop' });
    expect(key('Escape', {}, line)).toBeNull();
  });
  it('Esc: the shortcuts closed first, then a range collapsed; ? shows and hides them', () => {
    expect(key('Escape', {}, { help: true, multi: true })).toEqual({ do: 'help', on: false });
    expect(key('Escape', {}, { multi: true })).toEqual({ do: 'collapse' });
    expect(key('Escape')).toBeNull();
    expect(key('?')).toEqual({ do: 'help', on: true });
    expect(key('?', {}, { help: true })).toEqual({ do: 'help', on: false });
  });
  it('view only: moving, ⌘C, sorting, History and the shortcuts as ever; an edit’s key only says so (locked); ⌘A nothing', () => {
    const view = { editable: false, rows: 10 };
    expect(key('ArrowDown', { meta: true }, view)).toMatchObject({ to: { r: 9, c: 2 } });
    expect(key('c', { meta: true }, view)).toEqual({ do: 'copy' });
    expect(key('S', { meta: true, shift: true }, view)).toEqual({ do: 'sort' });
    expect(key('Enter', { alt: true }, view)).toEqual({ do: 'history' });
    expect(key('?', {}, view)).toEqual({ do: 'help', on: true });
    for (const [kk, o] of [['v', { meta: true }], ['d', { meta: true }], ['Enter', {}], ['F2', {}], ['Delete', {}], [' ', {}]] as const) expect(key(kk, o, view), kk).toEqual({ do: 'locked' });
    expect(key('Process', {}, view)).toEqual({ do: 'locked', keep: true });
    expect(key('a', { meta: true }, view)).toEqual({ do: 'none' });
    // (typing: the editor's start says so itself, EntryTable startEdit)
    expect(key('x', {}, view)).toEqual({ do: 'type', text: 'x' });
  });
});

describe('the fill handle', () => {
  const g0 = { r0: 2, c0: 1, r1: 3, c1: 3 };
  it('the row under the drag, between the range’s first row and the last', () => {
    expect([fillRowAt(0, g0, 10, 30), fillRowAt(5 * 30 + 29, g0, 10, 30), fillRowAt(99 * 30, g0, 10, 30)]).toEqual([2, 5, 9]);
  });
  it('the range shown: the cursor on the first row in its column, the anchor down at the other edge column', () => {
    expect(fillNav(g0, 1, 7)).toEqual({ cursor: { r: 2, c: 1 }, anchor: { r: 7, c: 3 } });
    expect(fillNav(g0, 3, 7)).toEqual({ cursor: { r: 2, c: 3 }, anchor: { r: 7, c: 1 } });
  });
});
