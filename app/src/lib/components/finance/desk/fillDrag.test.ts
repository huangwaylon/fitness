// The desk table's fill handle (fillDrag.ts): the pointer's y held inside the rows' box, the range shown as the drag
// reaches another row, the last row handed back on let go (or cancel) and the listeners gone.
import { describe, expect, it } from 'vitest';
import { rangeOf } from './grid.ts';
import type { Nav } from './gridNav.ts';
import { bodyY, fillDrag } from './fillDrag.ts';

type FillBody = Parameters<typeof bodyY>[1];

const ROW_H = 30;
const at = (type: string, clientY = 0) => Object.assign(new Event(type), { clientY });

function drag(body: FillBody | null = { top: 100, height: 300, scrollTop: 0 }) {
  const target = new EventTarget();
  const moves: Nav[] = [];
  const ends: number[] = [];
  const g0 = rangeOf({ r: 2, c: 1 }, { r: 3, c: 3 });
  fillDrag({ g0, c: 1, n: 20, rowH: ROW_H, body: () => body, onmove: (n) => moves.push(n), onend: (r) => ends.push(r) }, target);
  return { target, moves, ends };
}

describe('the fill handle', () => {
  it('the pointer\'s y within the rows: held inside the box\'s visible part, scrolled', () => {
    const b = { top: 100, height: 300, scrollTop: 600 };
    expect([bodyY(250, b), bodyY(0, b), bodyY(9999, b)]).toEqual([750, 600, 899]);
  });

  it('dragged down: the range shown to each new row (the cursor on the range\'s first row), the last row on let go, then deaf', () => {
    const d = drag();
    d.target.dispatchEvent(at('pointermove', 100 + 5 * ROW_H + 4));
    d.target.dispatchEvent(at('pointermove', 100 + 5 * ROW_H + 20));
    d.target.dispatchEvent(at('pointermove', 100 + 7 * ROW_H));
    expect(d.moves).toEqual([{ cursor: { r: 2, c: 1 }, anchor: { r: 5, c: 3 } }, { cursor: { r: 2, c: 1 }, anchor: { r: 7, c: 3 } }]);
    d.target.dispatchEvent(at('pointerup'));
    expect(d.ends).toEqual([7]);
    d.target.dispatchEvent(at('pointermove', 100 + 9 * ROW_H));
    d.target.dispatchEvent(at('pointerup'));
    expect([d.moves.length, d.ends]).toEqual([2, [7]]);
  });

  it('never above the range\'s first row; cancelled where it started: the range\'s own last row; the table gone: moves ignored', () => {
    const d = drag();
    d.target.dispatchEvent(at('pointermove', 0));
    expect(d.moves).toEqual([{ cursor: { r: 2, c: 1 }, anchor: { r: 2, c: 3 } }]);
    d.target.dispatchEvent(at('pointermove', 100 + 3 * ROW_H));
    d.target.dispatchEvent(at('pointercancel'));
    expect(d.ends).toEqual([3]);
    const gone = drag(null);
    gone.target.dispatchEvent(at('pointermove', 100 + 9 * ROW_H));
    gone.target.dispatchEvent(at('pointerup'));
    expect([gone.moves, gone.ends]).toEqual([[], [3]]);
  });
});
