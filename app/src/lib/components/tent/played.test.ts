import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { createEffects } from './effects.ts';
import { createWalkers } from './walkers.ts';
import { MIRROR_MS } from './toggles.ts';
import type { Ctx, Walker } from './ctx.ts';

// (the shadows' and the flourishes' textures are drawn on a canvas: a stand-in, node has none)
const had = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  // (a 2D context whose every call does nothing; a gradient's too)
  const g: object = new Proxy({}, { get: () => () => g, set: () => true });
  (globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => g }) };
});
afterAll(() => ((globalThis as { document?: unknown }).document = had));

/** A room with one villager (a card, no model): its effects (plays) and its walkers (walks, frames). */
function room() {
  const villagers = new Map<string, Walker>();
  const c = { scene: new Group(), camera: new PerspectiveCamera(), live: new Map(), villagers, invalidate() {}, az: 0, lean: 0, model: async () => null } as unknown as Ctx;
  const fx = createEffects(c, { uses: {} as never, pieces: { react() {} } as never, headPoint: () => null });
  const walkers = createWalkers(c, { hold: {} as never, v3Lift: () => 0, night() {}, eyes: () => undefined });
  const w = {
    look: { card: { url: 'a', aspect: 1, looksRight: true } }, card: new Mesh(), mat: new MeshBasicMaterial(), shadow: new Mesh(),
    pos: [0, 0], face: 1, path: null, hop: 0, alpha: null, pose: null, v3: null, was: [0, 0], yaw: 0, posing: true, heading: 0, upAt: 0
  } as unknown as Walker;
  villagers.set('A', w);
  return { fx, walkers, w };
}

describe('a play begun, as すがた reads it after a mirror’s look (TentRoom: its timer due 150 ms before the look ends)', () => {
  test('over by itself (a frame past its end before a late timer): still the last play begun', () => {
    const t0 = 1000;
    vi.spyOn(performance, 'now').mockReturnValue(t0);
    const { fx, walkers, w } = room();
    fx.play('A', 'mirror', 'p1');
    walkers.step(t0 + MIRROR_MS - 150, 16);
    expect(w.play?.fam).toBe('mirror');
    walkers.step(t0 + MIRROR_MS + 1, 16); // the timer late: the frame's clock ended the look first
    expect(w.play).toBeNull();
    expect(w.played).toBe('mirror');
    vi.restoreAllMocks();
  });

  test('put down by a walk, or by another play: not the look any more', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { fx, walkers, w } = room();
    fx.play('A', 'mirror', 'p1');
    walkers.walk('A', [[10, 0]]);
    expect(w.play).toBeNull();
    expect(w.played).toBeNull();
    fx.play('A', 'mirror', 'p1');
    fx.play('A', 'toss', 'bin');
    expect(w.played).toBe('toss');
    vi.restoreAllMocks();
  });
});
