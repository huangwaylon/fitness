import { describe, expect, it } from 'vitest';
import { partWay, type Saved } from './session.ts';

const at = (n: number, ids = ['g1', 'n1', 'x1']): Saved => ({ v: 'v', ids, at: n, st: [], unsent: 0, perQ: {}, sent: null, t: 0 });

describe('partWay (home’s 続きから)', () => {
  it('is a question of the play, never the watch card or its まとめ', () => {
    expect(partWay(null)).toBe(false);
    expect(partWay(at(-1))).toBe(false);
    expect(partWay(at(0))).toBe(true);
    expect(partWay(at(2))).toBe(true);
    // まとめ: the play's own length (3 here, drawn from a bank of 21), not the bank's
    expect(partWay(at(3))).toBe(false);
  });
  it('is never a play whose まとめ was reached, even one gone back from after it (its next opening draws the next)', () => {
    expect(partWay({ ...at(1), sent: '2026-11-16' })).toBe(false);
  });
});

describe('the places kept, each player\'s (R9b E-L6)', () => {
  it('B saving on A\'s phone keeps A\'s; the old one-player shape read as its player\'s till a save', async () => {
    const { configureStorage, DEVICE } = await import('#lib/sync/storage.ts');
    const { loadSaved, save } = await import('./session.ts');
    const m = new Map<string, string>();
    configureStorage({ local: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } });
    m.set(DEVICE.englishLesson, JSON.stringify({ who: 'A', clips: { c1: { ...at(1), t: 1 } } }));
    expect(loadSaved('A', 'c1', 'v')?.at).toBe(1);
    expect(loadSaved('B', 'c1', 'v')).toBeNull();
    save('B', 'c2', { ...at(0), t: 2 });
    expect([loadSaved('A', 'c1', 'v')?.at, loadSaved('B', 'c2', 'v')?.at, loadSaved('B', 'c1', 'v')]).toEqual([1, 0, null]);
    expect(Object.keys(JSON.parse(m.get(DEVICE.englishLesson)!)).sort()).toEqual(['A', 'B']);
  });
});
