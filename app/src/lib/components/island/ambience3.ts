// The island's ambience in 3D: the season's fall round the camera (Particles' rules: to3d.svelte.ts ambient3) and the
// petals or maple leaves on the stream in their weeks (floats3d.ts), on the water's surface.
import { ambient3 } from './to3d.svelte.ts';
import { site } from './site.svelte.ts';
import { assetFor } from '../world3d/assets.ts';
import { floats as floatsNow, floatAt, type Float } from '../world3d/floats3d.ts';
import type { Island3 } from '../world3d/engine.ts';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Island3D's frame calls fall and floats; floatsOn: the stream's floats out (the frame's ambient rate). */
export function createAmbience3(o: { floating: () => 'petal' | 'maple' | null; waterY: (x: number, z: number) => number; heightOf: (x: number, z: number) => number }) {
  let fallNext = 0;
  function fall(e: Island3, t: number) {
    const { kind, count } = ambient3;
    if (!kind || t < fallNext || e.fxCount('fall') >= count) return;
    fallNext = t + 900;
    const z = e.view().camZ + rnd(40, 420), drop = rnd(90, 140);
    e.fx('fall', site.midX + rnd(-190, 190), z, drop, { v: kind, tag: 'fall', ms: (drop / 18) * 1000, size: kind === 'snowflake' ? 1.1 : 1.3 });
  }

  let floatsOn: string | null = null, floatList: readonly Float[] = [];
  function floats(e: Island3, t: number) {
    const fl = o.floating(), key = fl ? `season/${fl === 'petal' ? 'petal' : 'maple-leaf'}` : null;
    const a = key ? assetFor(key) : null;
    // (on the layout its river and pond: a new list when the layout changes)
    const list = key ? floatsNow() : floatList;
    if (key !== floatsOn || list !== floatList) {
      void e.things.remove(floatList.map((f) => f.id));
      floatsOn = key;
      floatList = list;
      if (a) void e.things.set(list.map((f) => ({ id: f.id, model: a.m, x: f.x, z: f.z, scale: a.s * 1.4, pitch: -Math.PI / 2 })));
    }
    if (!a) return;
    for (const f of floatList) {
      const p = floatAt(f, t);
      // (the water's surface there: the layout's levels on the layout)
      const y = o.waterY(p.x, p.z) + 0.2;
      e.things.over(f.id, { x: p.x, z: p.z, yaw: p.yaw, lift: y - o.heightOf(p.x, p.z), size: Math.max(0.01, p.show) }, false);
    }
  }
  return { fall, floats, floatsOn: () => floatsOn };
}
