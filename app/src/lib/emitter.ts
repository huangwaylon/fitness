// A fan-out: listeners added and removed, each told of every value emitted, in the order they came. Imports nothing,
// so any folder may use it.

export interface Emitter<T> {
  /** Hear each value; returns the unsubscribe. */
  on(fn: (v: T) => void): () => void;
  emit(v: T): void;
}

export function emitter<T>(): Emitter<T> {
  const subs = new Set<(v: T) => void>();
  return {
    on: (fn) => (subs.add(fn), () => void subs.delete(fn)),
    emit: (v) => {
      for (const f of subs) f(v);
    }
  };
}
