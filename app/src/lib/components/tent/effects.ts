// What the tent's pieces do with a villager at them (engine.ts): an instrument played (its ♪ over it, or over its
// player's head when it's held), a mirror's look, a toss into a bin; a flourish over a piece (confetti, bubbles,
// twinkles); a one-off at a piece stood at (poses-stand.ts, standFx.ts: what's in the hands and what flies); and what a
// piece used moves of itself (tent/uses.ts: a held piece, the bench's bar, the stall's door, a bath's steam).
import { Vector3 } from 'three';
import { TILE } from './grid.ts';
import { ITEMS } from './items.ts';
import { PLAY_MS, actMs, isInstrument, type Act, type Spark } from './toggles.ts';
import { notesOf, sparksOf } from './pieceFx.ts';
import { HELD_PLAY } from './heldPlay.ts';
import { createStandFx, type ActOn, type StandOn } from './standFx.ts';
import type { OnPiece, Uses } from './uses.ts';
import type { Once } from '../villager3d/poses-stand.ts';
import { loopNow } from '../villager3d/loopClock.ts';
import { seedOf } from '../rooms/roomCore.ts';
import { now, type Ctx } from './ctx.ts';
import type { Pieces } from './pieces.ts';
import type { Who } from './types.ts';

/** `uses`: what a piece used moves of itself (made with the room: tent/uses.ts); `headPoint`: over a villager's head
 *  (walkers.ts). */
export function createEffects(c: Ctx, d: { uses: Uses; pieces: Pieces; headPoint: (who: Who) => [number, number, number] | null }) {
  const { scene, live, villagers } = c;
  const { uses, pieces } = d;
  /** The ♪ over what's played (one instrument at a time on this phone), its piece's top. */
  const notes = notesOf(scene);
  /** (`who`: a small instrument held while played: the ♪ over its player's head, not where it stood) */
  let played: { id: string; t0: number; ms: number; who?: Who } | null = null;
  function play(who: Who, fam: Act, id: string) {
    const w = villagers.get(who);
    if (!w) return;
    w.play = { fam, t0: now(), ms: actMs(fam), id };
    w.played = fam;
    if (isInstrument(fam)) {
      const held = !!HELD_PLAY[live.get(id)?.spot.item ?? ''];
      played = { id, t0: now(), ms: PLAY_MS, ...(held ? { who } : {}) };
      if (!held) pieces.react(id, 'play');
    } else if (fam === 'toss') pieces.react(id, 'gulp');
    c.invalidate();
  }
  /** Confetti, bubbles or twinkles over a piece (pieceFx.ts sparksOf), the ♪ over a radio. */
  const sparks = sparksOf(scene);
  function spark(id: string, kind: Spark) {
    const l = live.get(id);
    if (!l) return;
    if (kind === 'notes') played = { id, t0: now(), ms: 2400 };
    else {
      l.root.updateWorldMatrix(true, false);
      const p = l.root.getWorldPosition(new Vector3()), m = ITEMS[l.spot.item];
      sparks.start(kind, [p.x, p.y, p.z], m?.h ?? 8, ((m?.w ?? 1) + (m?.d ?? 1)) * 0.5 * TILE, now());
    }
    c.invalidate();
  }
  /** A one-off at a piece stood at: its pose held (poses-stand.ts actPose), its prop and what flies (standFx.ts). */
  function act(who: Who, a: Once, id: string) {
    const w = villagers.get(who);
    if (!w) return;
    w.act = { a, id, t0: now() };
    c.invalidate();
  }
  const standFx = createStandFx(scene, c.camera, c.model, () => (c.shadowsDirty = true));

  /** A frame of the flourishes and the ♪ (`t` now). True while any shows. */
  function stepSparks(t: number): boolean {
    let more = sparks.step(t);
    if (played) {
      const l = live.get(played.id);
      const top = !l ? null : played.who ? d.headPoint(played.who) : pieces.pieceTop(played.id);
      if (!top || !notes.step(top, played.t0, played.ms, t)) {
        notes.hide();
        played = null;
      } else more = true;
    }
    return more;
  }
  /** A frame of the uses (`t` now): what the pieces used move of themselves (tent/uses.ts), the uses stood at (their
   *  props and fx: standFx.ts, a one-off's flight at the full rate), the baths soaked in, who's hidden in a stall.
   *  True while any wants frames. */
  function stepUses(t: number): boolean {
    let more = false;
    const on: OnPiece[] = [];
    for (const [who, w] of villagers) {
      if (w.pose?.id) on.push({ key: who, v: w.v3, id: w.pose.id, use: w.pose.a?.use });
      // (a small instrument played: off its stand into the hands, heldPlay.ts)
      else if (w.play) {
        const item = live.get(w.play.id)?.spot.item, hold = item ? HELD_PLAY[item] : undefined;
        if (hold) on.push({ key: who, v: w.v3, id: w.play.id, hold });
      }
    }
    if (uses.step(on, pieces.drawn, t, pieces.animated().size)) more = true;
    const stood: StandOn[] = [], acts: ActOn[] = [];
    for (const [who, w] of villagers) {
      if (w.pose?.id) stood.push({ key: who, v: w.v3, id: w.pose.id, use: w.pose.a?.use, seed: seedOf(who) });
      if (w.act) acts.push({ key: who, v: w.v3, id: w.act.id, act: w.act.a, t0: w.act.t0 });
    }
    if (standFx.step(stood, acts, pieces.drawn, t, loopNow())) more = true;
    pieces.soak(on.filter((o) => o.use === 'soak').map((o) => o.id));
    for (const [who, w] of villagers) {
      const hid = uses.hidden(who);
      if (hid === c.stalled.has(who) || !w.v3) continue;
      if (hid) c.stalled.add(who);
      else c.stalled.delete(who);
      w.v3.show(!hid && !(who === c.fpWho && c.fp.mix > 0.5));
    }
    return more;
  }
  return {
    play, spark, act, stepSparks, stepUses,
    sparking: () => sparks.kind() ?? (played && ![...villagers.values()].some((w) => w.play) ? 'notes' : null),
    stand: (who: Who, id?: string) => standFx.state(who, id),
    dispose() {
      uses.dispose();
      standFx.dispose();
      notes.dispose();
      sparks.dispose();
    }
  };
}
