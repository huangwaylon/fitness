import { describe, expect, it } from 'vitest';
import { ROW_H, rowWindow } from './window.ts';

describe('a list drawn a window at a time', () => {
  it('draws the rows in view and 12 either side, never past the ends', () => {
    expect(rowWindow(0, 600, 5000)).toEqual({ first: 0, last: Math.ceil(600 / ROW_H) + 12 });
    expect(rowWindow(100 * ROW_H, 10 * ROW_H, 5000)).toEqual({ first: 88, last: 122 });
    expect(rowWindow(4990 * ROW_H, 20 * ROW_H, 5000)).toEqual({ first: 4978, last: 5000 });
    expect(rowWindow(0, 600, 0)).toEqual({ first: 0, last: 0 });
  });
});
