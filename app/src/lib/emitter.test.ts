// emitter.ts: each listener told of each value, in order; an unsubscribed one no more.
import { expect, test } from 'vitest';
import { emitter } from './emitter.ts';

test('emit reaches every listener; the unsubscribe stops one', () => {
  const e = emitter<number>(), a: number[] = [], b: number[] = [];
  const offA = e.on((v) => a.push(v));
  e.on((v) => b.push(v));
  e.emit(1);
  offA();
  e.emit(2);
  expect([a, b]).toEqual([[1], [1, 2]]);
});
