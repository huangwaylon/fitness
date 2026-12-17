// The 3D island's light at a time of day (engine.ts tod): the fog, the sky's and the ground's light, the sun, the
// water's tint, the models' lamps and their flat lift, the cards' tint; a wet day darker, Halloween night's grade.
import { Color, type DirectionalLight, type Fog, type HemisphereLight } from 'three';
import { DAY_SUN } from './islandCam.ts';
import { NH_LIFT } from './blank.ts';
import { waterU } from './water.ts';
import type { Things } from './things.ts';
import type { Cards } from './cards.ts';
import type { Lights } from './lights.ts';
import type { BuiltGround, Tod } from './island3.ts';

export interface TodLook {
  fog: number;
  hemi: [number, number, number];
  sun: [number, number];
  sunAt: readonly [number, number, number];
  tint: number;
  lamps: number;
  villager: number;
  /** NH's flat, soft look: each model lit a little by its own colour, whatever way its faces turn. */
  lift: number;
}
/** Halloween night's grade (tod's `spooky`): what the sky's, the ground's and the fog's light lean toward. */
const SPOOKY = { sky: new Color(0x9a6ad8), ground: new Color(0xd07a40), fog: new Color(0x4a2a70) };
export const TOD: Record<Tod, TodLook> = {
  day: { fog: 0xd7f0ff, hemi: [0xffffff, 0xe6efd4, 3.0], sun: [0xfff3df, 1.5], sunAt: DAY_SUN, tint: 0xffffff, lamps: 0, villager: 0xffffff, lift: NH_LIFT },
  dusk: { fog: 0xf2b996, hemi: [0xffd2b4, 0xb09ab0, 2.5], sun: [0xffa66a, 1.3], sunAt: [0.9, 0.45, 0.4], tint: 0xffd6c0, lamps: 0.7, villager: 0xffd9c4, lift: 0.22 },
  night: { fog: 0x223463, hemi: [0x7d93d6, 0x3a4570, 1.7], sun: [0xa9bcff, 0.5], sunAt: [-0.3, 1, 0.5], tint: 0x8795c8, lamps: 1, villager: 0x9aa6d6, lift: 0.08 }
};

/** What the time of day lights. */
export interface Lit {
  fog: Fog;
  hemi: HemisphereLight;
  sun: DirectionalLight;
  ground: BuiltGround;
  things: Things;
  lights: Lights;
  cards: Cards;
}
const skyNow = new Color(), sunNow = new Color();
/** The island lit for `t`: a wet day's darkening (0 … 1), its fog's colour (a #rrggbb), Halloween night's grade. */
export function light({ fog, hemi, sun, ground, things, lights, cards }: Lit, t: Tod, wet = 0, fogCss?: string, spooky = false): TodLook {
  const look = TOD[t];
  const dim = 1 - 0.35 * wet;
  fog.color.set(fogCss && /^#[0-9a-f]{6}$/i.test(fogCss) ? fogCss : look.fog);
  hemi.color.set(look.hemi[0]);
  hemi.groundColor.set(look.hemi[1]);
  // (Halloween night: purple from above, a warm orange from below, as the 2D wash's gradient was)
  if (spooky) fog.color.lerp(SPOOKY.fog, 0.4), hemi.color.lerp(SPOOKY.sky, 0.45), hemi.groundColor.lerp(SPOOKY.ground, 0.35);
  hemi.intensity = look.hemi[2] * dim;
  sun.color.set(look.sun[0]);
  sun.intensity = look.sun[1] * (1 - 0.6 * wet);
  const [sx, sy, sz] = look.sunAt;
  ground.light?.(skyNow.copy(hemi.color).multiplyScalar(hemi.intensity), sunNow.copy(sun.color).multiplyScalar(sun.intensity), sy / Math.hypot(sx, sy, sz));
  waterU.uTint.value.set(look.tint).multiplyScalar(dim);
  things.tod(look.lamps, look.lift * dim);
  lights.level(look.lamps);
  cards.tint(new Color(look.villager).multiplyScalar(0.94 + 0.06 * dim).getHex());
  return look;
}
