// A character's flourishes on the 3D island: the director's fx (sparkles, hearts, notes, confetti, a puff, a sleeper's
// zzz; a visitor's sweat drop), each played once while it's in its actor's list, none off screen.
import { actors, livePos } from '../motion/director.svelte.ts';
import { FX_MS } from '../motion/reactions.ts';
import { VILLAGER } from '#lib/world/scene.ts';
import type { FxKind } from './effects.ts';
import type { Island3 } from './engine.ts';

const FX3: Record<string, FxKind> = { sparkles: 'sparkle', hearts: 'hearts', notes: 'notes', confetti: 'confetti', puff: 'dust', glint: 'sparkle', zzz: 'zzz' };
/** A character's small in-place flourishes, drawn at the ambient rate (effects.ts calm); confetti and a walk's dust
 *  as before. */
const CALM_FX: Partial<Record<FxKind, true>> = { sparkle: true, hearts: true, notes: true };
/** How far toward the camera a character's sparkles start (u): clear of its head. */
const SPARKLE_NEAR = 12;
const FX_ACTORS = ['mine', 'partner', 'third', 'visitor', 'kk'] as const;

/** The flourishes' player (Island3D's frame: actorFx(e, t)); `onScreen` a character in view, `headTop` its head's top. */
export function createActorFx(o: { onScreen: (e: Island3, x: number, z: number) => boolean; headTop: (id: string, x: number, z: number) => number | null }) {
  /** The fx played (or passed off screen), by their number (the director's, page-wide): each plays once while it's in
   *  its actor's list (the director drops it after its FX_MS), the gone ones forgotten. */
  const fxSeen = new Set<number>(), zzzAt: Record<string, number> = {};
  return function actorFx(e: Island3, t: number) {
    for (const id of FX_ACTORS) {
      const a = actors[id];
      if (!a.fx.length) continue;
      const [x, z] = livePos(id);
      // (one off screen: nothing to see, and each of a walk's dust puffs held the full rate a while: seen, not played)
      const shown = o.onScreen(e, x, z);
      for (const f of a.fx) {
        if (f.kind === 'sweat' && shown && !fxSeen.has(f.n)) {
          fxSeen.add(f.n);
          e.fx('mark', x + 7, z, VILLAGER.h * 0.85, { v: 'sweat', ms: FX_MS.sweat, size: 0.7 });
          continue;
        }
        const k = FX3[f.kind];
        if (!k) continue;
        if (!shown) {
          if (f.kind !== 'zzz') fxSeen.add(f.n);
          continue;
        }
        if (f.kind === 'zzz') {
          // a sleeper's zzz: one every couple of seconds while it sleeps
          if (t - (zzzAt[id] ?? -Infinity) < 1900) continue;
          zzzAt[id] = t;
          e.fx('zzz', x + 8, z, VILLAGER.h * 0.75, { tag: 'zzz' });
          continue;
        }
        if (fxSeen.has(f.n)) continue;
        fxSeen.add(f.n);
        const lift = VILLAGER.h * (f.kind === 'confetti' ? 0.6 : f.kind === 'puff' ? 0 : 0.7);
        if (k === 'sparkle') {
          // round the top of the head (as its marks: villagerFrame.ts), a step toward the camera, a little bigger: from
          // the head's middle the 3D head hid them (depth tested), but for one now and then
          const ht = o.headTop(id, x, z), top = ht !== null ? ht - 6 : lift;
          const near = e.at(x, z - 1, top).depth < e.at(x, z + 1, top).depth ? -1 : 1;
          e.fx(k, x, z + near * SPARKLE_NEAR, Math.max(lift, top), { size: 1.25, calm: true });
        } else e.fx(k, x, z, lift, { calm: CALM_FX[k] });
      }
    }
    if (fxSeen.size > 40) {
      const now = new Set(FX_ACTORS.flatMap((id) => actors[id].fx.map((f) => f.n)));
      for (const n of fxSeen) if (!now.has(n)) fxSeen.delete(n);
    }
  };
}
