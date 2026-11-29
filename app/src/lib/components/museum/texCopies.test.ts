// The museum's textures as copies of one image a name (texCopies.ts), with a fake loader: copies made before the image
// is in wait for it and are all sent once it is; one that fails to load is counted (`swallow:museum.tex`, a counter the
// log keeps: contract/log.ts) and drawn blank, never black or never.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Texture } from 'three';
import { cleanData } from '#lib/contract/log.ts';
import { textureCopies, type TexLoader } from './texCopies.ts';

const tags = vi.hoisted(() => [] as string[]);
vi.mock('#lib/quiet.ts', async (orig) => ({ ...(await orig<typeof import('#lib/quiet.ts')>()), swallowed: (t: string) => void tags.push(t) }));

/** A loader whose loads settle when the test says (by URL). */
function fakeLoader() {
  const calls = new Map<string, { ok: () => void; fail: () => void; tex: Texture }>();
  const loader: TexLoader = {
    load(url, onLoad, _p, onError) {
      const tex = new Texture();
      calls.set(url, { tex, ok: () => ((tex.image = { width: 1, height: 1 }), (tex.needsUpdate = true), onLoad()), fail: onError });
      return tex;
    }
  };
  return { loader, calls };
}

describe('the museum textures', () => {
  let arrived: number, disposables: { dispose(): void }[];
  beforeEach(() => {
    tags.length = 0;
    arrived = 0;
    disposables = [];
  });
  const make = (loader: TexLoader, blank = { width: 1, height: 1 } as unknown as TexImageSource) =>
    textureCopies({ url: (n) => `tex/${n}.webp`, loader, arrived: () => void arrived++, disposables, blank: () => blank });

  it('one load a name; one copy a name and repeat, its repeat set; the copies wait unsent till the image is in', () => {
    const { loader, calls } = fakeLoader();
    const { tex } = make(loader);
    const a = tex('hall-wall', [4, 2]), b = tex('hall-wall', [4, 2]), c = tex('hall-wall', [8, 1]);
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect([c.repeat.x, c.repeat.y]).toEqual([8, 1]);
    expect([...calls.keys()]).toEqual(['tex/hall-wall.webp']);
    expect([a.version, c.version]).toEqual([0, 0]);
    calls.get('tex/hall-wall.webp')!.ok();
    expect(a.version).toBeGreaterThan(0);
    expect(c.version).toBeGreaterThan(0);
    expect(arrived).toBe(1);
    expect(tags).toEqual([]);
  });

  it('a load that fails: counted, its copies drawn from a blank image (sent, not left waiting), the frame asked for', () => {
    const { loader, calls } = fakeLoader();
    const blank = { width: 1, height: 1 } as unknown as TexImageSource;
    const { tex, texCopy } = make(loader, blank);
    const a = tex('art-floor', [3, 3]), b = texCopy('art-floor');
    calls.get('tex/art-floor.webp')!.fail();
    expect(tags).toEqual(['museum.tex']);
    expect(a.image).toBe(blank);
    expect(b.image).toBe(blank);
    expect(a.version).toBeGreaterThan(0);
    expect(b.version).toBeGreaterThan(0);
    expect(arrived).toBe(1);
  });

  it('what it made is the engine’s to dispose; the counter is one the log keeps', () => {
    const { loader } = fakeLoader();
    make(loader).tex('hall-red');
    // (the base and its copy)
    expect(disposables).toHaveLength(2);
    expect(cleanData('use', { 'swallow:museum.tex': 2, 'swallow:museum.card': 1 })).toEqual({ 'swallow:museum.tex': 2, 'swallow:museum.card': 1 });
  });
});
