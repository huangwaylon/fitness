import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextureLoader } from 'three';
import { quietSink } from '#lib/quiet.ts';
import { loadTexture } from './textures.ts';
import { soft } from './camera.ts';
import { standsAt } from './pieces.ts';
import { screenSide, seedOf } from './walkers.ts';

afterEach(() => {
  vi.restoreAllMocks();
  quietSink(() => {}, () => {});
});

describe('tent engine parts', () => {
  it('a texture that fails to load is null, counted as swallow:tex.tent, never a rejection', async () => {
    const tags: string[] = [];
    quietSink((t) => tags.push(t), () => {});
    vi.spyOn(TextureLoader.prototype, 'loadAsync').mockRejectedValue(new Error('404'));
    await expect(loadTexture('room/wall/x.webp')).resolves.toBeNull();
    expect(tags).toEqual(['tex.tent']);
  });

  it('the view’s soft limits: inside unchanged, past one a give that never reaches `give` beyond it', () => {
    expect(soft(0.5, 0, 1, 0.06)).toBe(0.5);
    expect(soft(1.01, 0, 1, 0.06)).toBeGreaterThan(1);
    expect(soft(1.1, 0, 1, 0.06)).toBeLessThan(1.06);
    expect(soft(-0.1, 0, 1, 0.06)).toBeGreaterThan(-0.06);
  });

  it('a piece moved is a new spot; its switch alone is not (no shadow pass for a lamp switched)', () => {
    const p = { id: 'a', item: 'f1', x: 1, z: 2, f: 0 as const };
    expect(standsAt({ ...p, l: 0 })).toBe(standsAt({ ...p, l: 1 }));
    expect(standsAt({ ...p, x: 2 })).not.toBe(standsAt(p));
    expect(standsAt({ ...p, y: 6, at: [1, 2] })).not.toBe(standsAt(p));
  });

  it('left or right on screen as the camera looks, none near straight on; the seeds staggered (e2e room-poses)', () => {
    expect(screenSide(0, 1, 0)).toBe(1);
    expect(screenSide(0, -1, 0)).toBe(-1);
    expect(screenSide(0, 0, 1)).toBe(0);
    expect(screenSide(Math.PI, 1, 0)).toBe(-1);
    expect(seedOf('A')).toBeCloseTo(65 * 0.7);
    expect(seedOf('n:mabel')).not.toBe(seedOf('n:sable'));
  });
});
