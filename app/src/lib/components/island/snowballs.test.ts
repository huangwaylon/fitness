// The snowballs' rolls on this phone (snowballs.svelte.ts): another's push walk heard while a glide of theirs is on
// takes the ball over; the glide's end timer must not end the push (review ISL-02). The island's world, its 3D and
// the ball's spawn are stubbed; the clock is the fake timers' own. vitest compiles .svelte.ts for the server (no
// effects run, $effect.root's body neither), so the module is compiled for Svelte's client beside itself here (as
// hiking/map/feed.test.ts does), its imports the same modules (and mocks) as the original's.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { compileModule } from 'svelte/compiler';
import { transformWithOxc } from 'vite';
import type { World } from './camera.svelte.ts';

const BALL = { id: 'sb1', x: 300, z: 300, s: 0.3 };
vi.mock('./ambientClock.ts', () => ({ islandDay: () => '2026-12-17' }));
vi.mock('../world3d/things3.ts', () => ({ probe: () => () => {}, thing: () => () => () => {} }));
vi.mock('./snowboys.svelte.ts', () => ({ BALL_KEY: 'k', BALL_U: 13.9, useSnowboys: () => ({ claims: () => null, tap: () => false, built: () => {} }) }));
vi.mock('./mount.svelte.ts', () => ({ mount: (fn: () => void) => void fn() }));
vi.mock('#lib/sound/cues.ts', () => ({ cue: () => {} }));
vi.mock('./hitbox.ts', async (orig) => ({ ...(await orig<typeof import('./hitbox.ts')>()), propBox: () => ({ left: 0, top: 0, width: 1, height: 1 }) }));
vi.mock('#lib/world/snowball.ts', async (orig) => {
  const m = await orig<typeof import('#lib/world/snowball.ts')>();
  return { ...m, spawnsOn: () => [BALL], ballsNow: (sp: typeof BALL[]) => sp, stackedOf: () => null };
});

const gen = new URL(`./snowballs.client-${process.pid}.gen.ts`, import.meta.url);
afterAll(() => rmSync(gen, { force: true }));
const src = (await transformWithOxc(readFileSync(new URL('./snowballs.svelte.ts', import.meta.url), 'utf8'), 'snowballs.svelte.ts', { lang: 'ts' })).code;
writeFileSync(gen, compileModule(src, { generate: 'client', filename: 'snowballs.svelte.js' }).js.code);
const runtime = 'svelte/internal/client'; // (the generated module's own; untyped)
const $ = (await import(/* @vite-ignore */ runtime)) as { flush(): void };
const flushSync = () => $.flush();
const { world } = await import('#lib/store/world.svelte.ts');
const { useSnowballs } = (await import(/* @vite-ignore */ gen.href)) as typeof import('./snowballs.svelte.ts');
type WorldNews = Parameters<Parameters<typeof world.on>[0]>[0];

describe('snowballs: one roll per ball at a time', () => {
  let heard: (n: WorldNews) => void = () => {};
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-17T03:00:00Z') });
    vi.spyOn(world, 'on').mockImplementation((fn) => ((heard = fn), () => {}));
    vi.spyOn(world, 'serverNow').mockImplementation(() => Date.now());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a push heard during the same player’s glide rolls on past the glide’s end (review ISL-02)', () => {
    const w = { moveStart: () => () => {}, screenAt: () => ({ sx: 0, sy: 0 }), clientAt: () => [0, 0], inView: () => true } as unknown as World;
    const s = useSnowballs(w, { enabled: () => true });
    flushSync();
    expect(s.rows().map((r) => [r.id, r.rolling])).toEqual([['sb1', false]]);
    // B kicked it: their roll glides it here (~100 u: 667 ms)
    heard({ e: { kind: 'roll', id: 'sb1', who: 'B', at: [400, 300], s: 30, end: 'ok', t: Date.now() }, live: true } as unknown as WorldNews);
    expect(s.rows()[0].rolling).toBe(true);
    vi.advanceTimersByTime(300);
    // ...and B pushes it on at once: a 2 s walk naming the ball
    heard({ e: { kind: 'walk', who: 'B', b: 'sb1', from: [330, 300], to: [600, 300], s: Date.now(), ms: 2000 }, live: true } as unknown as WorldNews);
    const x0 = s.rows()[0].x;
    vi.advanceTimersByTime(700); // past the glide's end (+40)
    expect(s.rows()[0].rolling).toBe(true);
    expect(s.rows()[0].x).toBeGreaterThan(x0);
    vi.advanceTimersByTime(1500); // past the push's own end
    expect(s.rows()[0].rolling).toBe(false);
    s.stop();
  });
});
