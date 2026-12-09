// A fan-out: listeners added and removed, each told of every value emitted, in the order they came. With a `tag`, a
// listener that throws is reported (quiet.ts caught: the log's js.error, its src the tag) and the rest are told still.
// A leaf (quiet.ts its only import), so any folder may use it.
import { caught } from './quiet.ts';

export interface Emitter<T> {
  /** Hear each value; returns the unsubscribe. */
  on(fn: (v: T) => void): () => void;
  emit(v: T): void;
}

export function emitter<T>(tag?: string): Emitter<T> {
  const subs = new Set<(v: T) => void>();
  return {
    on: (fn) => (subs.add(fn), () => void subs.delete(fn)),
    emit: (v) => {
      for (const f of subs) {
        if (tag === undefined) f(v);
        else
          try {
            f(v);
          } catch (e) {
            caught(e, tag);
          }
      }
    }
  };
}

/** `e.on` for a listener of the tuple's parts (`fn(a, b, c)`): the same wrapper for the same `fn`, so one added twice
 *  is told once, as with `on`. */
export function spreadOn<A extends unknown[]>(e: Emitter<A>): (fn: (...a: A) => void) => () => void {
  const wrapped = new WeakMap<(...a: A) => void, (v: A) => void>();
  return (fn) => {
    let w = wrapped.get(fn);
    if (!w) wrapped.set(fn, (w = (v) => fn(...v)));
    return e.on(w);
  };
}
