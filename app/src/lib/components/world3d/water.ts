// The 3D island's water uniforms, one set for every water shader (the layout's ground, terrain.ts; the ponds put down,
// pond.ts; the editor's preview): the water's clock, the time of day's tint and the scene's fog.
import { Color, type Fog } from 'three';

export const waterU = {
  uTime: { value: 0 },
  uTint: { value: new Color(1, 1, 1) },
  uFog: { value: new Color(0xcfeaff) },
  uFogNear: { value: 1200 },
  uFogFar: { value: 3000 }
};

const shown = new Color();
/** The water's fog follows the scene's. Its shaders write their colour as it is (no linear-to-sRGB step), so the fog's
 *  linear colour reads darker there than on the scene's own materials: the island's far haze, kept as it looks; at the
 *  eyes (`eyes`, their blend) eased to the colour as the scene shows it, so the sea's far edge is the sky's horizon colour
 *  as the horizon sea and the sky are (no band where they meet). */
export function waterFog(f: Fog, eyes = 0) {
  waterU.uFog.value.copy(f.color);
  if (eyes > 0) waterU.uFog.value.lerp(shown.copy(f.color).convertLinearToSRGB(), eyes);
  waterU.uFogNear.value = f.near;
  waterU.uFogFar.value = f.far;
}
