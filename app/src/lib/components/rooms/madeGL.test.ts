import { afterEach, describe, expect, it, vi } from 'vitest';
import { madeGL } from './madeGL.ts';

const logged = vi.hoisted(() => ({ n: 0 }));
vi.mock('#lib/sync/log.ts', () => ({ logError: () => void logged.n++ }));

const refused = () => Object.assign(new Error('Error creating WebGL context.'), { name: 'NoWebGL' });
/** A screen's canvas keyed on a generation: renew() puts a new element in its place. */
function keyed() {
  let c = { gen: 0 } as unknown as HTMLCanvasElement & { gen: number };
  return { now: () => c, renew: vi.fn(() => void (c = { gen: c.gen + 1 } as typeof c)) };
}

describe('an engine made on its canvas', () => {
  afterEach(() => vi.useRealTimers());
  it('asks once more a second after a refused context, on a new canvas', async () => {
    vi.useFakeTimers();
    const on = keyed();
    const make = vi.fn().mockImplementationOnce(() => { throw refused(); }).mockReturnValue('engine');
    const p = madeGL(make, on, () => true);
    await vi.advanceTimersByTimeAsync(999);
    expect(make).toHaveBeenCalledTimes(1);
    expect(on.renew).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe('engine');
    expect(on.renew).toHaveBeenCalledTimes(1);
    const [[first], [second]] = make.mock.calls;
    expect(second).not.toBe(first);
    expect([first.gen, second.gen]).toEqual([0, 1]);
  });
  it('fails on a second refusal, on a screen closed meanwhile (no new canvas), and at once on anything else', async () => {
    vi.useFakeTimers();
    const twice = madeGL(() => { throw refused(); }, keyed(), () => true);
    const closed = vi.fn(() => { throw refused(); });
    const shut = keyed();
    const gone = madeGL(closed, shut, () => false);
    const p = Promise.allSettled([twice, gone]);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await p).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(shut.renew).not.toHaveBeenCalled();
    const bug = vi.fn(() => { throw new TypeError('x'); });
    const on = keyed();
    await expect(madeGL(bug, on, () => true)).rejects.toThrow(TypeError);
    expect(bug).toHaveBeenCalledTimes(1);
    expect(on.renew).not.toHaveBeenCalled();
  });
  it('logs a refused context only once it is the screen’s failure, not when the retry gets past it', async () => {
    vi.useFakeTimers();
    logged.n = 0;
    const make = vi.fn().mockImplementationOnce(() => { throw refused(); }).mockReturnValue('engine');
    const ok = madeGL(make, keyed(), () => true);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(ok).resolves.toBe('engine');
    expect(logged.n).toBe(0);
    const twice = madeGL(() => { throw refused(); }, keyed(), () => true);
    const done = Promise.allSettled([twice]);
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(logged.n).toBe(1);
  });
});
