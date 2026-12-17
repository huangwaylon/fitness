// What the island's modules tell the 3D island (island/to3d.svelte.ts): a flourish is drawn only while someone hears.
import { describe, expect, it } from 'vitest';
import { fx3d, onFx3 } from './to3d.svelte.ts';

describe('onFx3 / fx3d', () => {
  it('counts each listener once: an unsubscribe called twice takes off only its own', () => {
    expect(fx3d('dust', 0, 0)).toBe(false);
    const heard: string[] = [];
    const offA = onFx3((f) => heard.push(`a:${f.kind}`)), offB = onFx3((f) => heard.push(`b:${f.kind}`));
    offA();
    offA();
    expect(fx3d('splash', 1, 2)).toBe(true);
    expect(heard).toEqual(['b:splash']);
    offB();
    expect(fx3d('dust', 0, 0)).toBe(false);
  });
});
