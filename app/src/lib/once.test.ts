import { describe, expect, it } from 'vitest';
import { memo, once } from './once.ts';

describe('once', () => {
  it('loads once while it holds, again after a failure', async () => {
    let n = 0;
    const fail = [true];
    const get = once(() => (n++, fail.shift() ? Promise.reject(new Error('offline')) : Promise.resolve(n)));
    await expect(get()).rejects.toThrow('offline');
    const [a, b] = [get(), get()];
    expect(a).toBe(b);
    expect(await a).toBe(2);
    expect(await get()).toBe(2);
    expect(n).toBe(2);
  });
});

describe('memo', () => {
  it('one promise a key; a rejection let go of, made again on the next call', async () => {
    const cache = new Map<string, Promise<number>>();
    let n = 0;
    const ok = () => memo(cache, 'a', async () => ++n);
    expect([await ok(), await ok()]).toEqual([1, 1]);
    let fails = 0;
    const bad = () => memo(cache, 'b', () => (++fails === 1 ? Promise.reject(new Error('x')) : Promise.resolve(9)));
    await expect(bad()).rejects.toThrow('x');
    expect(await bad()).toBe(9);
    expect(fails).toBe(2);
  });
});
