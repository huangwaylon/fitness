// The museum's light (look.ts): the room one is in its own look (only it is drawn), under Neutral tone mapping, set
// before anything compiles (each program takes its define). What else the look lights: the baked floors and walls
// (their light maps' strength), NH's lamps (their glow), the lamps' halo cards, the tint over the floors and walls
// (amber at night) and the doorways' cards (the look's `out`).
import { AmbientLight, Color, DirectionalLight, HemisphereLight, type MeshBasicMaterial, type MeshLambertMaterial } from 'three';
import { applyLook, lookAt, type Look as Light } from './look.ts';
import { wingOfRoom, type Wing } from './plan.ts';
import type { Ctx } from './types.ts';

export function museumLights(c: Ctx) {
  const { scene, renderer, room } = c;
  const hemi = new HemisphereLight(), key = new DirectionalLight(), amb = new AmbientLight();
  scene.add(hemi, key, amb);
  /** The baked floors and walls, NH's lamps' glowing materials, the halo cards' strengths. */
  const baked: MeshLambertMaterial[] = [], lampMats = new Set<MeshLambertMaterial>(), halos: ((k: number) => void)[] = [];
  /** The floors' and walls' materials and their own colours (the look's tint over them: amber at night); a wall's
   *  copies (its fade's) follow theirs (retint, once the walls are up). */
  const tinted = new Map<MeshLambertMaterial, { c: Color; k: number; out: number }>(), lampTint = new Color(), white = new Color(1, 1, 1), tintBy = new Color();
  /** The doorways' cards and their day colours (the look's `out` over them). */
  const portalMats: { m: MeshBasicMaterial; c: Color }[] = [];
  const L = {
    /** The night's depth (0 day … 1), and each wing's look's tuning (the dev hook's). */
    night: 0,
    tuned: {} as Partial<Record<Wing, Partial<Light>>>,
    baked, lampMats, halos, tinted, portalMats,
    /** What follows the tint (the walls' copies of their materials: walls.ts). */
    retint: () => {},
    lookNow: () => lookAt(wingOfRoom(room()), L.night, L.tuned[wingOfRoom(room())]),
    /** `k` of the tint (a floor half: its pools the warm ones, the walls all of it); `out` 1: outside the room (the
     *  floor past its front edge: the look's `out` over it). */
    tintable: (m: MeshLambertMaterial, k = 1, out = 0) => (tinted.set(m, { c: m.color.clone(), k, out }), m),
    relight() {
      const l = L.lookNow();
      applyLook({ hemi, key, amb }, renderer, scene, l);
      for (const m of baked) m.lightMapIntensity = l.lm;
      for (const m of lampMats) m.emissiveIntensity = l.lamp;
      for (const h of halos) h(l.cards);
      lampTint.setHex(l.tint);
      for (const [m, { c, k, out }] of tinted) m.color.copy(c).multiply(tintBy.copy(white).lerp(lampTint, k)).multiplyScalar(out ? l.out : 1);
      for (const { m, c } of portalMats) m.color.copy(c).multiplyScalar(l.out);
      L.retint();
    }
  };
  L.relight();
  return L;
}
export type MuseumLights = ReturnType<typeof museumLights>;
