// An act held in memory for its undo banner (held.ts heldFor): done at its time, held, now, never once undone, and
// at once when the page hides.
import { afterEach, describe, expect, it, vi } from 'vitest';

const fresh = async () => {
  vi.resetModules();
  return import('./held.ts');
};
afterEach(() => (vi.unstubAllGlobals(), vi.useRealTimers()));

describe('heldFor', () => {
  it('done at its time, or held (a minute at most), or now with 0; undone, never; once', async () => {
    vi.useFakeTimers();
    const { heldFor, inMemory } = await fresh();
    const go = vi.fn();
    const a = heldFor(4000, go);
    expect(inMemory(a.hold)).toBe(true);
    vi.advanceTimersByTime(3999);
    expect(a.hold(null)).toBe(60_000);
    vi.advanceTimersByTime(59_999);
    expect(go).not.toHaveBeenCalled();
    expect(a.hold(2000)).toBe(2000);
    vi.advanceTimersByTime(2000);
    expect(go).toHaveBeenCalledTimes(1);
    expect([a.undo(), a.hold(0), a.hold(null)]).toEqual([false, 0, 0]);
    const b = heldFor(4000, go);
    expect([b.undo(), b.undo(), b.hold(0), b.hold(null)]).toEqual([true, false, 0, 0]);
    expect(heldFor(4000, go).hold(0)).toBe(0);
    vi.advanceTimersByTime(70_000);
    expect(go).toHaveBeenCalledTimes(2);
    expect(inMemory(() => 0)).toBe(false);
  });
  it('the page hiding (pagehide, or hidden) does every act still held at once; an undone one never', async () => {
    vi.useFakeTimers();
    const on: Record<string, () => void> = {};
    const doc = { visibilityState: 'visible', addEventListener: (type: string, f: () => void) => (on[`doc.${type}`] = f) };
    vi.stubGlobal('addEventListener', (type: string, f: () => void) => (on[type] = f));
    vi.stubGlobal('document', doc);
    const { heldFor } = await fresh();
    const go = vi.fn();
    const a = heldFor(4000, () => go('a'));
    heldFor(4000, () => go('undone')).undo();
    a.hold(null);
    on.pagehide!();
    expect(go.mock.calls).toEqual([['a']]);
    heldFor(4000, () => go('b'));
    on['doc.visibilitychange']!(); // (shown again: nothing)
    expect(go).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'hidden';
    on['doc.visibilitychange']!();
    expect(go.mock.calls).toEqual([['a'], ['b']]);
    vi.advanceTimersByTime(70_000);
    expect(go).toHaveBeenCalledTimes(2);
  });
});
