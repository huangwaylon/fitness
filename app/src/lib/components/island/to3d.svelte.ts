// What the island's modules tell the 3D island (world3d/Island3D.svelte listens while it's up; nothing while it's
// gone): a thing's echo of a reaction, a thing's other look for a moment, a flourish at a world point, and the
// weather's ambience (Particles.svelte: what's falling, how much).
import { emitter } from '#lib/emitter.ts';

/** A thing (its instance id: a scenery id, `goal-A`, a flower's, a decoration's) moved as a reaction (a tap's
 *  jiggle, a tree's rustle or shake, a rock struck): its model moves with it, `strength` as hard. */
export const echoes3 = emitter<{ id: string; strength: number }>();
export const echo3d = (id: string, strength = 1): void => void (id && echoes3.emit({ id, strength }));

/** A thing takes another look for a moment (the shishi-odoshi tipped: its `-tip` model's key), or its own again (null). */
export const poses3 = emitter<{ id: string; key: string | null }>();
export const pose3d = (id: string, key: string | null): void => poses3.emit({ id, key });

// The 3D island's flourishes (world3d/effects.ts): a tap's dust, a splash, sparkles, a 「！」, … (the island has no DOM
// art of its own: R4 step 7).
export type Fx3 =
  | 'dust' | 'sand' | 'snow' | 'splash' | 'ripple' | 'sparkle' | 'sparks' | 'bang' | 'leaves' | 'drops' | 'hearts'
  | 'ring' | 'notes' | 'zzz' | 'confetti' | 'swing' | 'bubbles' | 'flame' | 'zap' | 'glint' | 'puff' | 'mark'
  | 'art' | 'burst' | 'aura' | 'candle' | 'smoke';
/** A ring's tint on snowy ground (the tap ring's cream, the partner's pale blue and white vanish on it): snow's shadow
 *  blue, mine and the partner's. */
export const SNOW_RING = '#7fa8d6', SNOW_RING_PARTNER = '#a9c4e3';
/** `held`: a held one (a rearing bug's 「！」) stays while it says so; `follow`: where it is each frame (world x, z,
 *  lift: the high five's star in flight); `art`: `v` its art key (an official picture: Island3D draws it) (effects.ts
 *  FxOpts). */
type FxOpts = { v?: string; art?: string; ms?: number; size?: number; dir?: number; held?: () => boolean; follow?: () => readonly [number, number, number?] };
type Fx = { kind: Fx3; x: number; z: number; lift: number; o: FxOpts };
const flourishes = emitter<Fx>();
let fxEars = 0;

/** Hear the flourishes (the 3D island, while it's up); returns the unsubscribe (a second call does nothing: fx3d
 *  counts each listener once). */
export function onFx3(fn: (f: Fx) => void): () => void {
  fxEars++;
  const off = flourishes.on(fn);
  let on = true;
  return () => void (on && ((on = false), fxEars--, off()));
}

/** Play a flourish at a world point (`lift` above the ground): true when the 3D island is there to draw it. */
export function fx3d(kind: Fx3, x: number, z: number, lift = 0, o: FxOpts = {}): boolean {
  if (!fxEars) return false;
  flourishes.emit({ kind, x, z, lift, o });
  return true;
}

/** The season's falling leaves, petals or snow (world3d/effects.ts `fall`): Particles says what (null: none) and how
 *  many (its own rules), the 3D island keeps that many falling in world space round the camera. */
export const ambient3 = $state<{ kind: string | null; count: number }>({ kind: null, count: 0 });
