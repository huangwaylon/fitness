import { afterEach, expect, test, vi } from 'vitest';
import { isStandalone } from './standalone.ts';

afterEach(() => vi.unstubAllGlobals());

test('isStandalone: false with no window (a worker, the server); the display mode or iOS\'s navigator.standalone', () => {
  expect(isStandalone()).toBe(false);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)' }));
  expect(isStandalone()).toBe(true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('navigator', { standalone: true });
  expect(isStandalone()).toBe(true);
  vi.stubGlobal('navigator', {});
  expect(isStandalone()).toBe(false);
});
