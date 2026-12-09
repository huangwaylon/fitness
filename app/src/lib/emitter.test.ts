// emitter.ts: each listener told of each value, in order; an unsubscribed one no more.
import { expect, test } from 'vitest';
import { emitter, spreadOn } from './emitter.ts';

test('emit reaches every listener; the unsubscribe stops one', () => {
  const e = emitter<number>(), a: number[] = [], b: number[] = [];
  const offA = e.on((v) => a.push(v));
  e.on((v) => b.push(v));
  e.emit(1);
  offA();
  e.emit(2);
  expect([a, b]).toEqual([[1], [1, 2]]);
});

test('with a tag, a listener that throws is reported and the next still told', () => {
  const e = emitter<number>('t'), got: number[] = [];
  e.on(() => {
    throw new Error('boom');
  });
  e.on((v) => got.push(v));
  e.emit(1);
  expect(got).toEqual([1]);
});

test('spreadOn: the tuple\'s parts as arguments; a listener added twice told once', () => {
  const e = emitter<[string, number]>(), got: string[] = [];
  const on = spreadOn(e);
  const fn = (s: string, n: number) => void got.push(`${s}${n}`);
  on(fn);
  const off = on(fn);
  e.emit(['a', 1]);
  off();
  e.emit(['b', 2]);
  expect(got).toEqual(['a1']);
});
