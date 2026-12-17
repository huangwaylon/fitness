// What the 3D island draws over its characters' heads (Island3D's frame, R4 step 8: they have no DOM): an emote (NH's
// ♪ ♥ ✦ ！ sweat zzz as its model, a reaction or the ？ its picture popping in and out, Emote.svelte's float, at the
// size the visitors' are), what a villager wears a while (Jack's trick's party nose glasses on its face, a birthday hat
// on a card's head), and an angler's 「！」 while its fish bites (world3d/biteMark.ts). Over a model's head (its head
// joint: villagers.ts), else a card's top.
import { Vector3 } from 'three';
import { isMark, reactionArt, villagerEmote } from '#lib/art.ts';
import type { VillagerActor } from '#lib/ui-state/cast.ts';
import { BITE_WINDOW_MS } from '#lib/world/fishing.ts';
import { actors, livePos } from '../motion/director.svelte.ts';
import { VILLAGER } from '#lib/world/scene.ts';
import type { fxLog } from '../island/probe.ts';
import type { Island3 } from './engine.ts';
import type { Villagers3 } from './villagers.ts';
import { anglerOf } from './fishing3d.ts';
import { OVER_U, POP_IN_MS } from './biteMark.ts';
import { withImg } from './fxArt.ts';

/** The marks drawn as NH's models (the rest as pictures). */
const MARK3: Record<string, true> = { sparkle: true, heart: true, note: true, zzz: true, bang: true, sweat: true };

/** A character as the overheads read it (Island3D's Cast). */
interface Who3 {
  id: VillagerActor;
  shown: boolean;
  hat?: string | null;
  tricked?: boolean;
}

export function createOverheads(c: { vil3(): Villagers3 | null; feetOf(x: number, z: number): number; log(): ReturnType<typeof fxLog> | null }) {
  const headV = new Vector3(), biteAt = new Vector3();
  /** An emote's flourish `top` u over the ground at (x, z); `tag` a held one's repeat (ambience). */
  function emote(e: Island3, x: number, z: number, top: number, emoteKey: Parameters<typeof villagerEmote>[0], tag?: string) {
    const em = villagerEmote(emoteKey), m = isMark(em) ? em.slice(5) : null;
    if (m && MARK3[m]) e.fx('mark', x, z, top, { v: m, ms: 2200, tag });
    else e.fx('art', x, z, top + 12, withImg({ v: 'emote', art: m ? `mark:${m}` : reactionArt(em), size: 26, ms: 2200 }));
    c.log()?.add(m && MARK3[m] ? 'mark' : 'art', x, z, m ?? em, performance.now());
  }
  /** How high a slot's head is over the ground at (x, z) (NH's head joint is at the head's base: its top about as high
   *  again), or null for a card. */
  const headTop = (slot: string, x: number, z: number) => {
    const hb = c.vil3()?.head(slot);
    return hb ? (hb.getWorldPosition(headV).y - c.feetOf(x, z)) * 2 : null;
  };
  const markAt: Record<string, { n: number; t: number }> = {}, visEmoteAt: Record<string, number> = {};
  const worn = new Set<string>();
  return {
    headTop,
    /** The e2e's: a villager's 「！」 held up (its anchor as a bite's), whatever its line; null: the anglers' own. */
    pinned: null as string | null,
    /** This frame's cast (villagerCards' read; bites runs after it in the frame: one read a frame, not two). */
    castFrame: [] as readonly Who3[],
    /** What's worn this frame (villagerCards clears it, wear() fills it). */
    wearing: new Set<string>(),
    /** A villager's emote, once each; a held one (a sleeper's, a surprise held) again as the last fades. */
    mark(e: Island3, t: number, slot: string, x: number, z: number) {
      const a = actors[slot as keyof typeof actors];
      if (!a.emote) return;
      const was = markAt[slot];
      if (was && was.n === a.emoteN && !(a.emoteHold && t - was.t > 2000)) return;
      // (a held one's repeats are ambience: they play at the ambient rate)
      const again = !!was && was.n === a.emoteN;
      markAt[slot] = { n: a.emoteN, t };
      emote(e, x, z, (headTop(slot, x, z) ?? VILLAGER.h) + 10, a.emote, again ? 'mark' : undefined);
    },
    /** A visitor's or K.K.'s emote (their DOM's gone, R4 step 7), once each (its emoteN), `lift` its own over the ground. */
    visEmote(e: Island3, slot: string, actor: 'visitor' | 'kk', x: number, z: number, shown: boolean, lift: number) {
      const a = actors[actor];
      if (!a.emote || visEmoteAt[slot] === a.emoteN) return;
      visEmoteAt[slot] = a.emoteN;
      if (shown) emote(e, x, z, (headTop(slot, x, z) ?? VILLAGER.h) + lift + 10, a.emote);
    },
    /** What `w` wears for a while, drawn flat over it: each held while it's worn (effects.ts `art` 'float', following
     *  it), by `<slot>:<what>` (a model wears its own hat: only a card's drawn). */
    wear(e: Island3, w: Who3, card: boolean) {
      const glasses = `${w.id}:glasses`, hat = `${w.id}:hat`, wearing = this.wearing;
      if (w.shown && w.tricked) wearing.add(glasses);
      if (w.shown && card && w.hat) wearing.add(hat);
      for (const key of [glasses, hat]) {
        if (!wearing.has(key)) {
          worn.delete(key);
          continue;
        }
        if (worn.has(key)) continue;
        worn.add(key);
        const isHat = key === hat, held = () => wearing.has(key);
        const follow = (): readonly [number, number, number] => {
          const [px, pz] = livePos(w.id), v = c.vil3(), hb = isHat ? null : v?.head(w.id), yaw = isHat ? null : v?.yaw(w.id);
          // (the glasses at the eyes, a little over the head joint, a step out the way its face looks: from behind, its
          // head hides them; a card's hat on its top, a card faces the camera)
          if (!hb || yaw == null) return [px, pz - 9, isHat ? VILLAGER.h * 0.98 : VILLAGER.h * 0.66];
          // (NH's head joint is at the head's base, the head about as tall again: the eyes ~0.35 up it, its face ~0.3 out)
          const hh = hb.getWorldPosition(headV).y - c.feetOf(px, pz);
          return [px + Math.sin(yaw) * hh * 0.3, pz - Math.cos(yaw) * hh * 0.3, hh * 1.35];
        };
        const [fx, fz, fl] = follow();
        e.fx('art', fx, fz, fl, withImg({ v: 'float', art: isHat ? (w.hat ?? '') : 'trick-glasses', size: VILLAGER.h * (isHat ? 0.24 : 0.15), held, follow }));
        c.log()?.add('art', fx, fz, isHat ? 'hat' : 'glasses', performance.now());
      }
    },
    /** The bite's 「！」 over each angler's head while its fish bites (mine, and the others' as their phones tell it:
     *  fishing3d.ts), on its head as it's posed this frame. */
    bites(e: Island3) {
      const now = performance.now();
      for (const w of this.castFrame) {
        // (while it bites, the window at most; a bite reeled in at once still pops in whole: the others' phones may
        // hear the bite and the reel in one go)
        const a = anglerOf(w.id), since = now - a.bite;
        const on = w.shown && (this.pinned === w.id || (since < BITE_WINDOW_MS && (a.phase === 'bite' || since < POP_IN_MS)));
        if (!on) {
          e.bite(w.id, null);
          continue;
        }
        // its 3D model's head; a card's (no model, or loading): over the card's top
        if (!c.vil3()?.overHead(w.id, biteAt)) {
          const [x, z] = livePos(w.id);
          biteAt.set(x, c.feetOf(x, z) + VILLAGER.h + OVER_U, -z);
        }
        e.bite(w.id, biteAt);
      }
    }
  };
}
