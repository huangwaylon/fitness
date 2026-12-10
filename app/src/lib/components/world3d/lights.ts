// The 3D island's night lights (docs/design.md "World: lights"): every lamp and lit thing stays lit the whole time it's
// on screen, and nothing pops.
//   - Each light is always-on emissive (its model's own _Emi map, things.ts) plus a halo: an additive, camera-facing
//     glow sprite, depth-tested (a tree in front covers it) but never writing depth, a little toward the camera so its
//     own lamp doesn't cut it.
//   - Each has a pool of light on the ground under it: a flat additive decal, always there while lamps are on.
//   - The few real point lights (POINTS) go to the lights nearest the view's centre, with hysteresis (a lit one keeps
//     its light until another is clearly nearer), each fading in and out over FADE_MS: a light never snaps on or off.
// All of it scales with the time of day's lamp level (0 by day), eased so dusk comes on softly.
import {
  Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, PointLight,
  ShaderMaterial, type Scene
} from 'three';
import { hermite } from '#lib/math.ts';
import { BEND_GLSL, bendPoint, bendU, glow, pointsU } from './bend.ts';
/** The halos' and pools' haze: the land's (engine.ts), so a far lamp still glows where the land shows. */
export const lampFog = { near: { value: 1200 }, far: { value: 3000 } };

export interface LampSpot {
  id: string;
  /** World x, z and the light's height (world y, absolute). */
  x: number;
  z: number;
  y: number;
  /** The ground's height under it (its pool). */
  gy: number;
  /** A fire flickers; a window is a softer, wider glow. */
  kind: 'lamp' | 'fire' | 'window';
  colour: number;
  /** The halo's radius and the pool's (u). */
  glow: number;
  pool: number;
}

/** The real point lights in the scene (always there, so a change of time never recompiles a shader). */
const POINTS = 6;
/** At most this many lit at once (the rest of the slots carry the ones fading out). */
const TARGET = 4;
const FADE_MS = 400;
const MAX = 96;

const HALO_VERT = /* glsl */ `
${BEND_GLSL}
attribute vec3 aAt;
attribute float aSize;
attribute vec3 aCol;
attribute float aI;
varying vec2 vUv;
varying vec3 vCol;
varying float vDepth;
void main() {
  vUv = uv;
  vCol = aCol * aI;
  vec4 mv = viewMatrix * bendW(vec4(aAt, 1.0));
  mv.xy += position.xy * aSize;
  // toward the camera a little: its own lamp's glass doesn't cut it
  mv.z += aSize * 0.6;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const POOL_VERT = /* glsl */ `
${BEND_GLSL}
attribute vec3 aAt;
attribute float aSize;
attribute vec3 aCol;
attribute float aI;
varying vec2 vUv;
varying vec3 vCol;
varying float vDepth;
void main() {
  vUv = uv;
  vCol = aCol * aI;
  vec4 wp = vec4(aAt.x + position.x * aSize, aAt.y, aAt.z - position.y * aSize, 1.0);
  vec4 mv = viewMatrix * bendW(wp);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = (power: number) => /* glsl */ `
uniform float uFogNear;
uniform float uFogFar;
varying vec2 vUv;
varying vec3 vCol;
varying float vDepth;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), ${power.toFixed(1)});
  a *= 1.0 - smoothstep(uFogNear, uFogFar * 1.1, vDepth);
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

function sprites(vert: string, frag: string, order: number): { mesh: Mesh; geo: InstancedBufferGeometry; at: Float32Array; size: Float32Array; col: Float32Array; i: Float32Array } {
  const geo = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(2, 2);
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const at = new Float32Array(MAX * 3), size = new Float32Array(MAX), col = new Float32Array(MAX * 3), i = new Float32Array(MAX);
  geo.setAttribute('aAt', new InstancedBufferAttribute(at, 3));
  geo.setAttribute('aSize', new InstancedBufferAttribute(size, 1));
  geo.setAttribute('aCol', new InstancedBufferAttribute(col, 3));
  geo.setAttribute('aI', new InstancedBufferAttribute(i, 1));
  geo.instanceCount = 0;
  const mat = glow(new ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, depthTest: true,
    uniforms: { ...bendU, uFogNear: lampFog.near, uFogFar: lampFog.far }
  }));
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return { mesh, geo, at, size, col, i };
}

export interface Lights {
  /** The lights on the island now (models' and the decor's). */
  set(list: readonly LampSpot[]): void;
  /** The time of day's lamp level (0 day … 1 night), eased to. */
  level(v: number): void;
  /** One frame: true while something still fades. `cx, cz`: the view's centre on the ground (world). */
  frame(t: number, cx: number, cz: number, R: number, pivotZ: number): boolean | 'ambient';
  /** How many point lights are lit (any share) and the lights' count (stats). */
  stats(): { points: number; lamps: number };
  /** The ids of the lights lit now (their halos on: the level over 0; a stand-in's `s:` prefixed). */
  lit(): string[];
  dispose(): void;
}

export function createLights(scene: Scene): Lights {
  const n = POINTS;
  const target = Math.min(TARGET, n);
  const halo = sprites(HALO_VERT, FRAG(2.0), 6), pool = sprites(POOL_VERT, FRAG(1.6), 3);
  // the pools under every upright thing, over the ground and the water
  (pool.mesh.material as ShaderMaterial).polygonOffset = true;
  (pool.mesh.material as ShaderMaterial).polygonOffsetFactor = -2;
  scene.add(halo.mesh, pool.mesh);
  const points = Array.from({ length: n }, () => {
    const l = new PointLight(0xffc77a, 0, 170, 1.3);
    l.castShadow = false;
    scene.add(l);
    return { l, lamp: null as Spot | null };
  });
  // (the point lights' mask, bend.ts maskedLights: every slot off till it's lit)
  const on = (pointsU.uPointOn.value = Array.from({ length: n }, () => 0));
  interface Spot extends LampSpot {
    /** Its share of a point light now and where it's heading (0 / 1). */
    w: number;
    want: number;
    seed: number;
  }
  let spots: Spot[] = [];
  let lvl = 0, lvlTo = 0, last = 0;
  const c = new Color();

  function set(list: readonly LampSpot[]) {
    const was = new Map(spots.map((s) => [s.id, s]));
    spots = list.slice(0, MAX).map((s, n) => {
      const o = was.get(s.id);
      return { ...s, w: o?.w ?? 0, want: o?.want ?? 0, seed: o?.seed ?? n * 1.7 + 0.3 };
    });
    for (const p of points) if (p.lamp && !spots.includes(p.lamp)) p.lamp = spots.find((s) => s.id === p.lamp!.id) ?? null;
    halo.geo.instanceCount = pool.geo.instanceCount = spots.length;
    spots.forEach((s, k) => {
      halo.at.set([s.x, s.y, -s.z], k * 3);
      pool.at.set([s.x, s.gy + 0.35, -s.z], k * 3);
      halo.size[k] = s.glow;
      pool.size[k] = s.pool;
      c.set(s.colour);
      halo.col.set([c.r, c.g, c.b], k * 3);
      pool.col.set([c.r, c.g * 0.92, c.b * 0.8], k * 3);
    });
    rankX = rankZ = NaN;
    for (const a of ['aAt', 'aSize', 'aCol'] as const) {
      halo.geo.getAttribute(a).needsUpdate = true;
      pool.geo.getAttribute(a).needsUpdate = true;
    }
  }

  /** The view's centre at the last ranking (NaN: none since the lamps changed or the dark went). */
  let rankX = NaN, rankZ = NaN;
  /** The centre moving less than this (u) keeps the ranking. */
  const RANK_STILL = 2;
  const dist = new Float64Array(MAX);
  /** The `target` nearest within 700 u get want 1 (a scan per pick: no objects, no sort). */
  function rank(cx: number, cz: number) {
    const n = spots.length;
    for (let k = 0; k < n; k++) {
      const s = spots[k];
      dist[k] = Math.hypot(s.x - cx, (s.z - cz) * 0.85) * (s.want ? 0.8 : 1);
      s.want = 0;
    }
    for (let pick = 0; pick < target; pick++) {
      let best = -1;
      for (let k = 0; k < n; k++) if (!spots[k].want && dist[k] < 700 && (best < 0 || dist[k] < dist[best])) best = k;
      if (best < 0) break;
      spots[best].want = 1;
    }
  }
  const hasPoint = (s: Spot) => {
    for (const p of points) if (p.lamp === s) return true;
    return false;
  };

  /** A fire this near the view's centre (u, as the lights' ranking measures) flickers on screen. */
  const FIRE_SEEN = 650;
  function frame(t: number, cx: number, cz: number, R: number, pivotZ: number): boolean | 'ambient' {
    const dt = last ? Math.min(100, t - last) : 16;
    last = t;
    let moving = false;
    if (lvl !== lvlTo) {
      const step = dt / 900;
      lvl = Math.abs(lvlTo - lvl) <= step ? lvlTo : lvl + Math.sign(lvlTo - lvl) * step;
      moving = true;
    }
    // which lights get a real one: the nearest the view's centre, a lit one counted a fifth nearer (hysteresis);
    // ranked again only when the view's centre moved or the lamps changed (an idle night frame ranked all 96 anew)
    if (lvl > 0) {
      if (!(Math.abs(cx - rankX) < RANK_STILL && Math.abs(cz - rankZ) < RANK_STILL)) {
        rankX = cx;
        rankZ = cz;
        rank(cx, cz);
      }
    } else if (rankX === rankX) {
      rankX = rankZ = NaN;
      for (const s of spots) s.want = 0;
    }
    // a fading-in light needs a free point light (one fading out keeps its own until it's dark)
    for (const s of spots) {
      if (s.want && !hasPoint(s)) {
        const free = points.find((p) => !p.lamp);
        if (free) free.lamp = s;
        else continue;
      }
      const to = s.want, step = dt / FADE_MS;
      if (s.w !== to) {
        s.w = Math.abs(to - s.w) <= step ? to : s.w + Math.sign(to - s.w) * step;
        moving = true;
      }
    }
    points.forEach((p, k) => {
      const s = p.lamp;
      if (!s || (s.w <= 0 && !s.want)) {
        p.lamp = null;
        p.l.intensity = on[k] = 0;
        return;
      }
      const flick = s.kind === 'fire' ? 0.82 + 0.18 * Math.sin(t / 90 + s.seed) * Math.sin(t / 37 + s.seed) : 1;
      const ease = hermite(s.w);
      p.l.intensity = (s.kind === 'fire' ? 2600 : s.kind === 'window' ? 1100 : 1500) * lvl * ease * flick;
      p.l.color.set(s.colour);
      const [x, y, z] = bendPoint(s.x, s.y, -s.z, pivotZ, R);
      p.l.position.set(x, y, z);
      on[k] = p.l.intensity > 0 ? 1 : 0;
    });
    pointsU.uPointN.value = on.lastIndexOf(1) + 1;
    // the halos and the pools: always on with the lamps (a fire's breathe with it)
    let fire = false, dirty = false;
    spots.forEach((s, k) => {
      const flick = s.kind === 'fire' ? 0.85 + 0.15 * Math.sin(t / 110 + s.seed) : 1;
      // (a fire in reach of the view keeps the ambience going: one at the island's far end needs no frames)
      if (s.kind === 'fire' && !fire && Math.hypot(s.x - cx, (s.z - cz) * 0.85) < FIRE_SEEN) fire = true;
      const h = lvl * (s.kind === 'window' ? 0.55 : 0.8) * flick, q = lvl * (s.kind === 'window' ? 0.35 : 0.5) * flick;
      if (halo.i[k] !== h || pool.i[k] !== q) (dirty = true), (halo.i[k] = h), (pool.i[k] = q);
    });
    // (uploaded only when one changed: a lamp's and a window's are still once the night's level has settled)
    if (dirty) halo.geo.getAttribute('aI').needsUpdate = pool.geo.getAttribute('aI').needsUpdate = true;
    halo.mesh.visible = pool.mesh.visible = lvl > 0 && spots.length > 0;
    // (a fire's flicker is ambience)
    return moving ? true : fire && lvl > 0 ? 'ambient' : false;
  }

  return {
    set,
    level: (v) => void (lvlTo = v),
    frame,
    stats: () => ({ points: points.filter((p) => p.l.intensity > 0).length, lamps: spots.length }),
    lit: () => (lvl > 0 ? spots.map((s) => s.id) : []),
    dispose() {
      for (const m of [halo, pool]) {
        m.geo.dispose();
        (m.mesh.material as ShaderMaterial).dispose();
      }
      for (const p of points) p.l.dispose();
    }
  };
}
