// The maps' one lifecycle (map/host.svelte.ts MapHost): the loading rule, a view gone before its chunk lands, the
// e2e's stub, start once (vitest runs Svelte's server build: the state and the getters do).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapHost } from './host.svelte.ts';

const test = vi.hoisted(() => ({ stub: false }));
vi.mock('#lib/ui-state/testMode.ts', () => ({ mapStub: () => test.stub, testHooks: () => false }));

beforeEach(() => {
  test.stub = false;
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', {});
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
});
afterEach(() => vi.unstubAllGlobals());

type On = { mode(m: 'ready' | 'offline'): void; tile(): void };
/** A host on a chunk that lands when `land` is called; `made` its engines, `on` the hooks the last was given. */
function host() {
  let land!: (c: string) => void;
  const chunk = new Promise<string>((r) => (land = r));
  const load = vi.fn(() => chunk);
  const made: { destroy: ReturnType<typeof vi.fn> }[] = [];
  let on!: On;
  const h = new MapHost(load, (_c, hooks) => {
    on = hooks;
    const e = { destroy: vi.fn() };
    made.push(e);
    return e;
  });
  return { h, load, made, land: (c = 'chunk') => land(c), on: () => on };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('MapHost', () => {
  it('loading till its style is ready and a first tile is in, whichever comes first', async () => {
    const { h, land, on, made } = host();
    expect([h.mode, h.loading]).toEqual(['loading', true]);
    h.start('__testMap', null);
    land();
    await settle();
    expect(h.engine).toBe(made[0]);
    expect(h.loading).toBe(true);
    on().mode('ready');
    expect([h.mode, h.loading]).toEqual(['ready', true]);
    on().tile();
    expect(h.loading).toBe(false);
  });

  it('a tile before ready: still loading till ready', async () => {
    const { h, land, on } = host();
    h.start('__testMap', null);
    land();
    await settle();
    on().tile();
    expect(h.loading).toBe(true);
    on().mode('ready');
    expect(h.loading).toBe(false);
  });

  it('destroyed before the chunk lands: no engine made', async () => {
    const { h, land, made } = host();
    h.start('__testMap', null);
    h.destroy();
    land();
    await settle();
    expect(made).toEqual([]);
    expect(h.engine).toBeNull();
  });

  it('destroy lets the engine go', async () => {
    const { h, land, made } = host();
    h.start('__testMap', null);
    land();
    await settle();
    h.destroy();
    expect(made[0].destroy).toHaveBeenCalledOnce();
    expect(h.engine).toBeNull();
  });

  it('the stub never draws', async () => {
    test.stub = true;
    const { h, load } = host();
    expect(h.mode).toBe('stub');
    h.start('__testMap', null);
    await settle();
    expect(load).not.toHaveBeenCalled();
    expect([h.mode, h.loading, h.engine]).toEqual(['stub', false, null]);
  });

  it('starts once', async () => {
    const { h, load, land, made } = host();
    h.start('__testMap', null);
    h.start('__testMap', null);
    land();
    await settle();
    expect(load).toHaveBeenCalledOnce();
    expect(made).toHaveLength(1);
  });
});
