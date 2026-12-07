// Web Locks in unit tests (vite.config.ts test.setupFiles): Node grants a lock on a later task, which fake timers'
// microtask flushes (advanceTimersByTimeAsync) never reach, so a queue flush (sync/queue.ts, under `island.queue`)
// waited for ever. This stand-in grants in a microtask: exclusive, one holder per name, the rest in order.
const held = new Map<string, Promise<unknown>>();
const request = (name: string, ...a: unknown[]): Promise<unknown> => {
  const f = a.at(-1) as (lock: { name: string; mode: 'exclusive' }) => unknown;
  const before = held.get(name) ?? Promise.resolve();
  const p = before.then(() => f({ name, mode: 'exclusive' }));
  const tail = p.then(
    () => {},
    () => {}
  );
  held.set(name, tail);
  void tail.then(() => held.get(name) === tail && held.delete(name));
  return p;
};
Object.defineProperty(globalThis.navigator, 'locks', { value: { request, query: async () => ({ held: [], pending: [] }) }, configurable: true });
