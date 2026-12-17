// Playing a schedule's track on an actor (ambientPlan.ts; the visitor's strolls, visitorLife.ts strollTrack): joined
// where it is by now, so a phone that skipped its start (hidden, under a sheet, the slow mode) has the actor where
// every other phone has it. Shown, a late join walks from where the actor stands along the rest of the leg, arriving
// when the schedule does (a big gap: glided off, a little later); back from hidden (`jump`), it's put there and goes
// on. Each later leg starts at its time on the director's timers (one that fires late joins the leg as it is by
// then), so a reaction that cancels the actor drops them too, and the next sync joins again. Cheap: a few timers.
import { actors, later, livePos, place, setMotion, walkTo, type Facing } from '../motion/director.svelte.ts';
import type { ActorId } from '../motion/reactions.ts';
import { glideMs } from '#lib/world/speed.ts';
import { along } from '#lib/world/walk.ts';
import { dist } from '#lib/math.ts';
import { trackAt, type Leg, type Track } from './ambientPlan.ts';
import type { Pt } from '#lib/world/world.ts';

/** A gap this big (u) from where a walk has its walker by now glides off (no slower than the brisk walk, within
 *  GLIDE_MS); nearer, it's walked off within the walk. */
const JUMP_U = 160;
/** Nearer than this (u) to where it should stand: there. */
const NEAR_U = 3;

/** The track each actor is on here, and its pending leg timers. */
const on: Partial<Record<ActorId, { key: string; timers: Set<() => void> }>> = {};

/** The actor is on that track here (its timers intact). */
export const following = (id: ActorId, key: string): boolean => on[id]?.key === key && (on[id]!.timers.size > 0 || actors[id].walking);

/** Off its track (another walk took it, or the track is over). */
export function drop(id: ActorId): void {
  for (const c of on[id]?.timers ?? []) c();
  delete on[id];
}

/** Join a walk already under way (`elapsed` ms after it set off from `from` along `pts`, taking `ms`): `visible`, from
 *  where the actor stands here along the rest of the way, arriving when the walk does (a big gap: glided off, a little
 *  later); else put where it is by now and walked on. `remote`: the partner's walk (director setRemote). Returns how
 *  it was joined, or null when the walk is over by now (the caller settles it at the end). */
export function joinWalk(
  id: ActorId,
  w: { from: Pt; pts: readonly Pt[]; ms: number; elapsed: number; face?: Facing; remote?: boolean; then?: () => void },
  visible: boolean
): 'walk' | 'glide' | 'jump' | null {
  const { at, rest, left } = along(w.from, w.pts, w.ms, w.elapsed);
  if (!left) return null;
  const go = { face: w.face, remote: w.remote, then: w.then };
  if (!visible) {
    place(id, at[0], at[1], w.remote);
    walkTo(id, rest, { ms: left, from: at, ...go });
    return 'jump';
  }
  const here = livePos(id), gap = dist(here, at);
  walkTo(id, rest, { ms: gap > JUMP_U ? Math.max(left, glideMs(gap)) : left, from: here, ...go });
  return gap > JUMP_U ? 'glide' : 'walk';
}

/** What an actor does on arriving at a leg's end: faces us (a seat, the bar, the shore), else a look around (a tree:
 *  a stretch, the rock: a nod). */
function arrive(id: ActorId, l: Leg): void {
  if (l.face) actors[id].face = l.face;
  if (l.kind === 'seat' || l.kind === 'bar' || !l.kind) return;
  setMotion(id, l.kind === 'tree' ? 'stretch' : l.kind === 'rock' ? 'nod' : 'turn');
}

/** Put `id` on `tr` as of `now` (the track's clock; legs start at `t0 − now` ms from here). `jump`: not on screen
 *  meanwhile (back from hidden or a sheet): put where it is by now. */
export function playTrack(id: ActorId, tr: Track, now: number, jump: boolean, onArrive: (id: ActorId, l: Leg) => void = arrive): void {
  drop(id);
  const timers = new Set<() => void>();
  on[id] = { key: tr.key, timers };
  const at = trackAt(tr, now);
  const walkLeg = (l: Leg) => walkTo(id, l.pts, { ms: l.ms, from: l.from, face: l.face, then: () => onArrive(id, l) });
  if (at.leg >= tr.legs.length) {
    // over: where it ended
    const end = tr.legs[tr.legs.length - 1], to = end.pts.at(-1) ?? end.from;
    settle(id, to, jump, end.face);
    delete on[id];
    return;
  }
  const cur = at.leg >= 0 ? tr.legs[at.leg] : null;
  const joined = cur && at.walking && joinWalk(id, { from: cur.from, pts: cur.pts, ms: cur.ms, elapsed: now - cur.t0, face: cur.face, then: () => onArrive(id, cur) }, !jump);
  if (!joined) {
    settle(id, at.at, jump, cur?.face);
    // (a leg under way too short to walk, under 1u: arrived all the same)
    if (cur && at.walking) onArrive(id, cur);
  }
  // each later leg at its time on the track's clock: a timer that fires late (a busy main thread's, a stepped test
  // clock's) joins the leg where it is by now, arriving when it does, so the actor never falls behind other phones'
  const c0 = performance.now();
  for (let i = Math.max(0, at.leg + 1); i < tr.legs.length; i++) {
    const l = tr.legs[i];
    const c = later(id, Math.max(0, l.t0 - now), () => {
      timers.delete(c);
      const late = now + (performance.now() - c0) - l.t0;
      if (late <= 0) return void walkLeg(l);
      if (!joinWalk(id, { from: l.from, pts: l.pts, ms: l.ms, elapsed: late, face: l.face, then: () => onArrive(id, l) }, true)) {
        settle(id, l.pts.at(-1) ?? l.from, false, l.face);
        onArrive(id, l);
      }
    }, () => timers.delete(c));
    timers.add(c);
  }
}

/** Stand `id` at `to`: there already, else walked off briskly (shown) or put there (`jump`). */
export function settle(id: ActorId, to: Pt, jump: boolean, face?: 'home'): void {
  const here = livePos(id), d = dist(here, to);
  if (d <= NEAR_U && !actors[id].walking) return;
  if (jump) {
    place(id, to[0], to[1]);
    if (face) actors[id].face = face;
  } else walkTo(id, [to], { ms: glideMs(d), from: here, face });
}
