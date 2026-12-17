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
