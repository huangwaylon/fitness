// The high-five (docs/design.md "The guest"): a tap on another's villager (NH's reaction, in place): both woken, a
// sparkle flies from mine to them, both hop, hearts as it lands; sent over the relay so their phone plays the same
// moment (`highfive`, at the tap's relay time), or, closed then, the banner and hearts once it opens. One at a time a pair.
import { cue } from '#lib/sound/cues.ts';
import { castMe, actorOf, whoOf, type VillagerActor } from '#lib/ui-state/cast.ts';
import { HIGHFIVE_LIVE_MS, heardHighFive } from '#lib/world/highFives.ts';
import { VILLAGER } from '#lib/world/scene.ts';
import type { Who } from '#lib/types.ts';
import { actors, addFx, livePos, place, react, setEmote, setMotion, wake } from '../motion/director.svelte.ts';
import { turnTo } from './avatar.ts';
import type { World } from './camera.svelte.ts';
import type { IslandLife } from './islandLife.svelte.ts';
import { fx3d } from './to3d.svelte.ts';

/** IslandScene's: the island, covered or not, whether a villager's in the tent, its life's timers, the live room and
 *  its clock, the banners' hooks (sent: mine to `to`; got: theirs from `from`). */
export interface FiveCtx {
  world: World;
  covered: () => boolean;
  inTent: (id: VillagerActor) => boolean;
  life: IslandLife;
  wire: () => { send(m: { kind: 'highfive'; at: number; to: Who }): void } | null;
  relayNow: () => number;
  sent: (to: Who) => void;
  got: (from: Who) => void;
}

export function createHighFive(o: FiveCtx) {
  const { world, life } = o;
  const fiving = new Set<VillagerActor>();
  const FIVE_MS = 2400;
  /** The two hop face to face with sparkles: R4 for the partner (both actors), by hand for the third. */
  function fiveHop(id: VillagerActor) {
    if (id === 'partner') return void react('R4');
    const [mx] = livePos('mine'), [tx] = livePos(id);
    for (const a of ['mine', id] as const) {
      actors[a].face = (a === 'mine' ? tx : mx) < livePos(a)[0] ? 'l' : 'r';
      setMotion(a, 'hop');
      setEmote(a, 'mark-sparkle');
      addFx(a, 'sparkles');
    }
    cue('emote-joy');
  }
  function highFiveTap(id: VillagerActor = 'partner') {
    if (o.covered() || fiving.has(id) || o.inTent(id)) return;
    fiving.add(id);
    cue('villager-tap');
    for (const a of ['mine', id] as const) if (actors[a].asleep) wake(a);
    const [px, pz] = livePos(id);
    if (actors[id].walking) place(id, px, pz);
    turnTo(px);
    actors[id].busyUntil = Math.max(actors[id].busyUntil, Date.now() + FIVE_MS);
    zapStart('mine', 0, id);
    life.later(() => addFx(id, 'hearts'), ZAP_MS);
    const to = whoOf(id);
    o.wire()?.send({ kind: 'highfive', at: Math.round(o.relayNow()), to });
    o.sent(to);
    if (id !== 'partner') fiveHop(id); // (the partner's: the page's R4)
    life.later(() => fiving.delete(id), FIVE_MS);
  }
  /** The partner's high-five (the relay's): heard once (a resend or the room's held copy is no news), the banner; just
   *  tapped, the same moment as on their phone, from where it is by now: mine stops (and says so) and turns to them,
   *  their sparkle flies to mine, both hop, hearts on mine. Older (held while this phone was closed), or covered: the
   *  banner and my villager's hearts (R5) once the island shows. */
  function partnerHighFive(at: number, from: Who = whoOf('partner')) {
    if (!heardHighFive(castMe(), at, undefined, from)) return;
    o.got(from);
    const id = actorOf(from);
    if (id === 'mine') return;
    const ago = Math.max(0, o.relayNow() - at);
    if (fiving.has(id)) return; // one at a time: both tapped at once, mine is the one playing
    if (ago > HIGHFIVE_LIVE_MS || o.covered() || life.hidden) return void life.later(() => react('R5'), 700);
    fiving.add(id);
    for (const a of ['mine', id] as const) if (actors[a].asleep) wake(a, { remote: true });
    const [mx, mz] = livePos('mine');
    if (actors.mine.walking) place('mine', mx, mz);
    turnTo(livePos(id)[0]);
    actors.mine.busyUntil = Math.max(actors.mine.busyUntil, Date.now() + FIVE_MS);
    zapStart(id, ago, 'mine');
    fiveHop(id);
    life.later(() => addFx('mine', 'hearts'), Math.max(0, ZAP_MS - ago));
    life.later(() => fiving.delete(id), Math.max(400, FIVE_MS - ago));
  }
  /** The high-five's sparkle, flying from one villager's hands to the other's in an arc (ZAP_MS); `ago`: started that
   *  long ago (the partner's tap, heard a moment later). The 3D island draws it (effects.ts' `zap`: its star in code,
   *  unlit, warmed with the island, following zapPos every frame; the e2e's fxLog). */
  const ZAP_MS = 520;
  function zapStart(from: VillagerActor, ago = 0, to: VillagerActor = from === 'mine' ? 'partner' : 'mine') {
    const left = ZAP_MS - ago;
    if (left <= 60) return;
    const t0 = performance.now() - ago, stop = world.moveStart('zap');
    const [x, z, h] = zapPos(t0, from, to);
    fx3d('zap', x, z, h, { ms: left, follow: () => zapPos(t0, from, to) });
    life.later(stop, left + 60);
  }
  function zapPos(t0: number, from: VillagerActor, to: VillagerActor): readonly [number, number, number] {
    const k = Math.min(1, (performance.now() - t0) / ZAP_MS);
    const [ax, az] = livePos(from), [bx, bz] = livePos(to);
    return [ax + (bx - ax) * k, az + (bz - az) * k, VILLAGER.h * (0.55 + Math.sin(Math.PI * k) * 0.35)];
  }
  return { highFiveTap, partnerHighFive };
}
