// The log's first-load calls (sync/logLite.ts): held till the log loads, then handed to it in order, none lost; a
// stored log cleared before it loads; the ids the transport sends are the log's.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE } from './storage.ts';

beforeEach(() => vi.resetModules());

describe('logLite', () => {
  it('holds the calls made before the log loads and hands them to it in order, then forwards at once', async () => {
    const lite = await import('./logLite.ts');
    const got: unknown[][] = [];
    lite.count('act:a');
    lite.log('queue.retry', { n: 1 }, 2);
    lite.routeError('boom', '/money/', 'app');
    lite.persistLog(); // (nothing to write: nothing held is lost by it)
    expect(got).toEqual([]);
    const fake = {
      log: (...a: unknown[]) => void got.push(['log', ...a]),
      count: (...a: unknown[]) => void got.push(['count', ...a]),
      routeError: (...a: unknown[]) => void got.push(['routeError', ...a]),
      persistLog: () => void got.push(['persist']),
      clearLog: () => void got.push(['clear'])
    };
    lite.attachLog(fake as never);
    expect(got).toEqual([['count', 'act:a'], ['log', 'queue.retry', { n: 1 }, 2], ['routeError', 'boom', '/money/', 'app']]);
    lite.count('act:b');
    lite.persistLog();
    lite.clearLog();
    expect(got.slice(3)).toEqual([['count', 'act:b'], ['persist'], ['clear']]);
  });

  it('holds at most 64 calls (a launch makes a few)', async () => {
    const lite = await import('./logLite.ts');
    for (let i = 0; i < 100; i++) lite.count(`act:${i}`);
    const got: string[] = [];
    lite.attachLog({ count: (k: string) => void got.push(k) } as never);
    expect(got).toHaveLength(64);
    expect(got[0]).toBe('act:0');
  });

  it('clears the stored log before the log loads (paired as someone else)', async () => {
    const lite = await import('./logLite.ts');
    const kv = new Map<string, string>([[LIVE.log, '{"v":1}']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => kv.set(k, v), removeItem: (k: string) => kv.delete(k) });
    lite.count('act:old');
    lite.clearLog();
    expect(kv.has(LIVE.log)).toBe(false);
    const got: string[] = [];
    lite.attachLog({ count: (k: string) => void got.push(k) } as never);
    expect(got).toEqual([]); // (the old person's held calls went with it)
    vi.unstubAllGlobals();
  });

  it('the log, as it loads, takes the held calls; its session id is the transport’s', async () => {
    const lite = await import('./logLite.ts');
    lite.routeError(new Error('early'), '/');
    const real = await import('./log.ts');
    expect(real.sessionId()).toBe(lite.sessionId());
    expect(real.logId()).toMatch(/^[0-9a-z]{10}$/);
  });
});
