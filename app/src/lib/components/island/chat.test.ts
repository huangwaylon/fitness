import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Node has no DOM: just what the director and the avatar touch.
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a chat on the island (avatar.ts chat): the one turned to laugh faces as it did after (T3-16)', () => {
  it('turned toward the other for the laugh, then back the way it faced (a phone that never saw the chat agrees)', async () => {
    const { actors, resetAll } = await import('../motion/director.svelte.ts');
    const { chat } = await import('./avatar.ts');
    resetAll();
    Object.assign(actors.partner, { x: 300, y: 400, face: 'r' });
    Object.assign(actors.mine, { x: 100, y: 400, face: 'l' });
    chat('partner', 'mine');
    vi.advanceTimersByTime(1000);
    expect(actors.mine.face).toBe('r');
    vi.advanceTimersByTime(3000);
    expect(actors.mine.face).toBe('l');
  });
  it('turned meanwhile by something else (a walk, another turn): left as it is now', async () => {
    const { actors, resetAll } = await import('../motion/director.svelte.ts');
    const { chat } = await import('./avatar.ts');
    resetAll();
    Object.assign(actors.partner, { x: 300, y: 400, face: 'r' });
    Object.assign(actors.mine, { x: 100, y: 400, face: 'l' });
    chat('partner', 'mine');
    vi.advanceTimersByTime(1000);
    actors.mine.face = 'home';
    vi.advanceTimersByTime(3000);
    expect(actors.mine.face).toBe('home');
  });
});
