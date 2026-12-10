// The island's critters on the 3D island (critters.svelte.ts; world3d/things3.ts: Island3D's mirror draws them): each
// critter NH's model where it is, moving by critterMotion3d.ts (its `live`, frame by frame); the bubbles, the floats'
// rings and splashes flourishes given off where they are (fx3d's kinds). What an effect reads to build them makes them
// anew (their ids kept: the same instances); the rest is read each frame by their getters. Called in the critters'
// root: its effects go with it.
import { floatLift } from '../world3d/fishing3d.ts';
import { thing } from '../world3d/things3.ts';
import { livePos } from '../motion/director.svelte.ts';
import type { Line as MyLine } from '#lib/world/fishing.ts';
import type { World } from './camera.svelte.ts';
import type { Bug, Fish, Line } from './critterTypes.ts';
import type { critterMotion3d } from './critterMotion3d.ts';

/** What the 3D island reads of the critters (their state: reading one in an effect tracks it). */
interface Critters3 {
  fish(): Fish[];
  bugs(): Bug[];
  bubbles(): { n: number; x: number; z: number } | null;
  diving(): { n: number; x: number; z: number; ms: number; chase: boolean; gone: boolean } | null;
  /** My line, and its rings so far. */
  line(): MyLine | null;
  rings(): number;
  /** The others' lines. */
  lines(): readonly (Line | undefined)[];
}

const shadowKey = (f: Fish) => (f.shape ? `shadow/${f.shape}` : `shadow/${f.water === 'sea' ? 'sea' : 'fresh'}-${Math.max(1, Math.min(6, Math.round(f.size)))}`);

export function critters3d(w: World, c: Critters3, mo: ReturnType<typeof critterMotion3d>) {
  const { mos, fishId, bugId, mirrorFish, mirrorBug, srcBug, fish3, fishYaw, fishMid, bug3, bugYaw, bugOff, ball3, ballRoll, ballOff } = mo;
  const three = () => w.rest.three;
  /** Where the 3D float is this frame (one array, rewritten: read every frame). */
  const floatXYZ: [number, number, number] = [0, 0, 0];
  const floatAt = (l: MyLine) => ((floatXYZ[0] = l.x), (floatXYZ[1] = l.z), (floatXYZ[2] = floatLift(performance.now())), floatXYZ);
  /** Another's float this frame (world x, z, lift: their line's bob, dips and plunge), an array per line, rewritten. */
  const floats = new WeakMap<Line, [number, number, number]>();
  const floatOf = (l: Line): [number, number, number] => {
    let p = floats.get(l);
    if (!p) floats.set(l, (p = [0, 0, 0]));
    return ((p[0] = l.x), (p[1] = l.z), (p[2] = floatLift(performance.now(), l.slot)), p);
  };
  // (what each frame's reader reads of a fish or a bug, mirrored off its state proxy as its fields change)
  $effect(() => {
    for (const f of c.fish()) mirrorFish(f)();
  });
  $effect(() => {
    for (const b of c.bugs()) mirrorBug(b)();
  });
  $effect(() => {
    if (!three()) return;
    // (its moves, its heading and its nose at the float: fish3, each frame; it fades in and out: world3d/things.ts)
    const offs = c.fish().map((f) => thing(w, { x: f.ax, z: f.az, lift: -2.5, h: 4, live: () => fish3(f),
      m3: { key: shadowKey(f), id: fishId(f), water: true, wet: () => fishMid(f), get off() { return f.gone; }, get yaw() { return fishYaw(f); } } })());
    return () => offs.forEach((off) => off());
  });
  $effect(() => {
    const d = c.diving();
    if (!three() || !d?.chase) return;
    return thing(w, { x: d.x, z: d.z, h: 4, m3: { key: 'shadow/dive', id: `dive-${d.n}`, ms: d.ms, face: 'move', water: true, off: d.gone } })();
  });
  $effect(() => {
    const b = c.bubbles();
    if (!three() || !b) return;
    return thing(w, { x: b.x, z: b.z, h: 4, m3: { key: '', id: `bubbles-${b.n}`, water: true, emit: { kind: 'bubbles', every: 420 } } })();
  });
  /** Each nibble's small ring on the water at a float, and the bite's splash and big ring (once each: a thing of its
   *  own; the landing's ring is the float's own). */
  const ring = (x: number, z: number, id: string, n: number, under: boolean) =>
    n > 1 ? thing(w, { x, z, h: 4, m3: { key: '', id: `ring-${id}`, water: true, emit: under ? { kind: 'splash', every: 60_000 } : { kind: 'ripple', every: 60_000, size: 0.7 } } })() : () => {};
  $effect(() => {
    if (!three()) return;
    // another's float and the line from their villager's rod (or the bank) to it (their phone's steps)
    const offs = c.lines().flatMap((l) => (l ? [
      thing(w, { x: l.x, z: l.z, h: 4, live: () => floatOf(l), m3: { key: 'tools/bobber', id: `bobber-${l.slot}`, water: true, off: !l.landed && !l.under,
        emit: l.landed && !l.under ? { kind: 'ripple', every: 2600, size: 0.45 } : undefined, line: () => [l.sx, l.sz, 4] as const } })(),
      ring(l.x, l.z, `${l.slot}-${l.rings}`, l.rings, l.under)
    ] : []));
    return () => offs.forEach((off) => off());
  });
  $effect(() => {
    const l = c.line();
    if (!three() || !l) return;
    const out = l.phase !== 'flying', under = l.phase === 'bite';
    const rings = c.rings();
    // the float on the water, sinking at the bite (its bob, a nibble's dip and the bite's plunge: fishing3d.ts
    // floatLift, each frame; a soft ring now and then while it waits); the line from my villager's rod to it (from the
    // hand's height at its feet till its model holds the rod)
    const offs = [
      thing(w, { x: l.x, z: l.z, h: 4, live: () => floatAt(l), m3: { key: 'tools/bobber', id: 'bobber', water: true, off: !out,
        emit: out && !under ? { kind: 'ripple', every: 2600, size: 0.45 } : undefined,
        line: () => {
          // (a hand's reach toward the float, however far it is)
          const [mx, mz] = livePos('mine'), d = Math.hypot(l.x - mx, l.z - mz) || 1, k = Math.min(1, 10 / d);
          return [mx + (l.x - mx) * k, mz + (l.z - mz) * k, 34] as const;
        } } })(),
      ring(l.x, l.z, `${rings}`, rings, under)
    ];
    return () => offs.forEach((off) => off());
  });
  $effect(() => {
    if (!three()) return;
    // (its moves and its turns: bug3, each frame; it fades in where it comes, and out over its leave's end)
    const offs = c.bugs().flatMap((b) => [
      thing(w, { x: b.ax, z: b.az, lift: 0, h: 4, live: () => bug3(b), m3: { key: `critters/${b.id}`, id: bugId(b), get yaw() { return bugYaw(b); }, get flap() { return mos.get(srcBug(b).id)?.flap ?? 0; }, get off() { return bugOff(b); },
        // perched on a trunk: flat on its bark, its back to the camera (read each frame, as its yaw)
        get pitch() { return b.sat && (b.place === 'trunk' || b.place === 'palm') ? (b.flip ? -1 : 1) * Math.PI / 2 : 0; } } })(),
      // NH's dung beetle rolls a snowball before it (critterMotion3d.ts ball3)
      ...(b.id === 'dung-beetle' ? [thing(w, { x: b.ax, z: b.az, lift: 0, h: 4, live: () => ball3(b), m3: { key: 'critters/dung-beetle-ball', id: `ball-${b.n}`, get yaw() { return bugYaw(b); }, get pitch() { return ballRoll(b); }, get off() { return ballOff(b); } } })()] : [])
    ]);
    return () => offs.forEach((off) => off());
  });
}
