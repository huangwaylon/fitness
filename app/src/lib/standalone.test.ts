import { afterEach, expect, test, vi } from 'vitest';
import { isStandalone, isWebKit } from './standalone.ts';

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

test('isWebKit: Safari and every iOS browser (Chrome on iOS is WebKit); not Chrome, not Android; false with no navigator', () => {
  const ua = (s: string) => (vi.stubGlobal('navigator', { userAgent: s }), isWebKit());
  expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1')).toBe(true);
  expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1')).toBe(true);
  expect(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe(false);
  expect(ua('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36')).toBe(false);
  vi.stubGlobal('navigator', undefined);
  expect(isWebKit()).toBe(false);
});
