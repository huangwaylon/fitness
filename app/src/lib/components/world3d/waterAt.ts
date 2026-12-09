// The island's water as the 3D island reads it (Island3D: a fishing line's sag, a swimmer's lift, a fish's shadow,
// where the ambience plays): the sea's level, a stream's or a pond's surface on the layout (layout/height.ts), a pond
// put down (pond.ts) its own water and bed. Per layout, cached.
import type { Layout } from '#lib/layout/model.ts';
import { GRASS_Y, SEA_Y as LAYOUT_SEA_Y, WATER_DROP as LAYOUT_DROP, fieldOf } from '#lib/layout/height.ts';
import { TIER_H } from '#lib/layout/grid.ts';
import { pondOval, pondPlaces } from '#lib/layout/ponds.ts';
import { inOval } from '#lib/world/world.ts';
import { POND_Y } from './pond.ts';

/** The water of the scene's layout (`layout`, read at each call) over its ground (`heightOf`). */
export function islandWaters(layout: () => Layout, heightOf: (x: number, z: number) => number) {
  /** What a line passes over at (x, z): the ground, or the water's surface over it (a sag never dips into the sea). */
  const overOf = (x: number, z: number) => Math.max(heightOf(x, z), waterY(x, z));
  /** The water's surface at (x, z): the sea's level, or a stream's or a pond's (its banks less the drop). */
  const waterY = (x: number, z: number) => {
    const l = layout();
    // a pond put down (pond.ts): its water POND_Y over the grass it stands on
    const pd = pondIn(l, x, z);
    if (pd) return heightOf(pd.x, pd.z) + POND_Y + 0.2;
    // the layout's: the sea's level, or a fresh water's (its tier's banks less the drop: layout/mesh.ts)
    const f = fieldOf(l);
    return f.surfaceAt(x, z) === 'sea' ? LAYOUT_SEA_Y + 0.2 : f.tierAt(x, z) * TIER_H + GRASS_Y - LAYOUT_DROP + 0.2;
  };
  /** Water at (x, z) (the engine draws its ambience only while some is in view): the sea's, a river's or a pond's
   *  surface over the ground there. */
  const isWater = (x: number, z: number) => waterY(x, z) > heightOf(x, z) + 0.1;
  /** The ponds put down on a layout (their water's ovals), once a layout; a pond's own a little past its rim (a
   *  shadow's model is placed by its head, which noses up to the stones). */
  const pondsOf = new WeakMap<Layout, ReturnType<typeof pondOval>[]>();
  const pondIn = (l: Layout, x: number, z: number) => {
    let ps = pondsOf.get(l);
    if (!ps) pondsOf.set(l, (ps = pondPlaces(l).map(pondOval)));
    return ps.find((o) => inOval(o, x, z, 6)) ?? null;
  };
  /** What's under the water at (x, z): a put-down pond's bed (pond.ts: 0.4 under its water, over the grass), else the
   *  ground (a river's or a pond's bed, the seabed). A fish's shadow keeps above it: under a pond put down, the shadow's
   *  2.5 under the water was under the grass, hidden. */
  const bedY = (x: number, z: number) => {
    const pd = pondIn(layout(), x, z);
    return pd ? heightOf(pd.x, pd.z) + POND_Y - 0.4 : heightOf(x, z);
  };
  return { waterY, isWater, bedY, overOf };
}
