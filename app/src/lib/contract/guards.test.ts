import { expect, test } from 'vitest';
import { numOrNull, strOrNull, strs } from './guards.ts';

test('numOrNull a finite number; strOrNull a string; strs an array\'s strings', () => {
  expect([numOrNull(3), numOrNull(0), numOrNull(NaN), numOrNull(Infinity), numOrNull('3'), numOrNull(null)]).toEqual([3, 0, null, null, null, null]);
  expect([strOrNull('a'), strOrNull(''), strOrNull(1), strOrNull(undefined)]).toEqual(['a', '', null, null]);
  expect([strs(['a', 1, null, 'b']), strs('a'), strs(undefined)]).toEqual([['a', 'b'], [], []]);
});
