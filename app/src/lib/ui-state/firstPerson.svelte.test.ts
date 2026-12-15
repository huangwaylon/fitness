// firstPerson.svelte.ts: this phone's kept choice as it loads, off by default; the key before 12-15's reset never
// carries over.
import { beforeEach, describe, expect, it, vi } from 'vitest';

let m: Map<string, string>;
/** The state as a fresh page loads it over these kept keys (no storage: null). */
async function load(init: Record<string, string> | null): Promise<boolean> {
  vi.resetModules();
  m = new Map(Object.entries(init ?? {}));
  const st = await import('#lib/sync/storage.ts');
  st.configureStorage({ local: init && { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }, session: null });
  return (await import('./firstPerson.svelte.ts')).firstPerson.on;
}
beforeEach(() => vi.resetModules());

describe('firstPerson: the kept choice', () => {
  it('an old phone’s on (island.fpv, no island.fpv2): off, and the old key dropped', async () => {
    expect(await load({ 'island.fpv': '1' })).toBe(false);
    expect(m.has('island.fpv')).toBe(false);
  });
  it('chosen since: kept, on or off', async () => {
    expect(await load({ 'island.fpv2': '1' })).toBe(true);
    expect(await load({ 'island.fpv': '1', 'island.fpv2': '0' })).toBe(false);
  });
  it('nothing kept, or no storage: off', async () => {
    expect(await load({})).toBe(false);
    expect(await load(null)).toBe(false);
  });
});
