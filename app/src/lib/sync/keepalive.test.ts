// The page's keepalive budget (keepalive.ts): holds add up, each given back once.
import { expect, it } from 'vitest';
import { keepaliveHold, keepaliveLeft } from './keepalive.ts';

it('holds add up against 64 KiB; each is given back once, a second give a no-op', () => {
  const a = keepaliveHold(40_000), b = keepaliveHold(20_000);
  expect(keepaliveLeft()).toBe(64 * 1024 - 60_000);
  a();
  a();
  expect(keepaliveLeft()).toBe(64 * 1024 - 20_000);
  b();
  expect(keepaliveLeft()).toBe(64 * 1024);
});
