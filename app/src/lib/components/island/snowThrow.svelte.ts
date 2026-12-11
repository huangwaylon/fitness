// The snowball throw (docs/design.md "Snowballs", world/snowThrow.ts): in winter, a still hold on another character
// (the partner's villager, the guest's, the visitor: world3d/gestures.ts Hold, HOLD_MS) throws a snowball at them. My
// villager turns and throws (its cast), the ball flies an arc from my hand to their chest, clear of what's between, a
// puff where it hits and their start (a visitor's line about it on my phone). Too far, or something tall right in front:
// no ball, a head shake and a word over my villager. It goes over the relay as `snow` (presence only): every phone flies
// it between the two as it has them, so a hit is a hit everywhere. A quick tap keeps its meaning (the chain's: a
// high-five, a chat); a hold on what the tap would give to something else (a snowball at their feet, a plot, my line
// out, K.K.) does nothing. Nothing runs at rest: a flight's frames are its own (moveStart) and stop with it.
// SceneTaps loads this chunk in winter; the phrase picker's ❄ chip (SayPicker) is its VoiceOver path (throwUi.svelte.ts).
import { mount } from './mount.svelte.ts';
import type { World } from './camera.svelte.ts';
import { probe, thing, things3 } from '../world3d/things3.ts';
import type { Hold } from '../world3d/gestures.ts';
import type { Visitor } from './visitor.svelte.ts';
import { actors, livePos, setEmote, setMotion } from '../motion/director.svelte.ts';
import type { ActorId } from '../motion/reactions.ts';
import { turnTo } from './avatar.ts';
import { actorOf, whoOf, type VillagerActor } from '#lib/ui-state/cast.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { fx3d } from './to3d.svelte.ts';
import { popAt } from './farmUi.svelte.ts';
import { cue } from '#lib/sound/cues.ts';
import { t } from '#lib/i18n/index.ts';
import { CHEST_Y, HAND_Y, arcAt, lob, nearest, throwArc, type P3 } from '#lib/world/snowThrow.ts';
import { SNOW_GAP_MS } from '#lib/contract/live-protocol.ts';
import type { Who } from '#lib/types.ts';
import { throwUi, type Throw } from './throwUi.svelte.ts';

/** The shipped snowball's model (snowballs.svelte.ts: ±4.96 model units × 1.403 across), the thrown one's size (u) and
 *  its blob of shadow on the ground under it as it flies (radius, u: white on the snow, the shadow is what reads at the
 *  default zoom; one disc, things3.ts M3 `blob`). */
const KEY = 'critters/dung-beetle-ball', MODEL_U = 13.9, BALL_U = 14, BLOB_U = 9;
/** Another's throw heard this late (ms: a page that stalled) is let go; heard after its flight, it only lands. */
const STALE_MS = 10_000;

/** Who a throw is at: a villager's actor (its person) or the visitor. */
type Target = { id: VillagerActor | 'visitor'; to: Who | 'vis' };
/** A throw as the e2e reads it: from and to (actors), mine, its plan length, flying now, landed. */
export interface ThrowRow { from: string; to: string; mine: boolean; plan: number; flying: boolean; hit: boolean }

export function useSnowThrow(w: World, o: { enabled: () => boolean; visitor: () => Visitor | undefined; nameOf: (w: Who) => string }): { stop: () => void } {
  const { enabled } = o;
  const stop = $effect.root(() => {
    const flights = new Map<string, { off: () => void; stop: () => void; land: ReturnType<typeof setTimeout> }>();
    const log: ThrowRow[] = [];
    let last = -Infinity, seq = 0;

    const p3 = () => w.three;
    const height = (x: number, z: number) => p3()?.height?.(x, z) ?? 0;
    const over = (x: number, z: number) => p3()?.over?.(x, z) ?? height(x, z);
    const hand = (id: ActorId): P3 => ((x, z) => [x, height(x, z) + HAND_Y, z] as const)(...livePos(id));
    const chest = (id: ActorId): P3 => ((x, z) => [x, height(x, z) + CHEST_Y, z] as const)(...livePos(id));
    const targetOf = (to: Who | 'vis'): Target => (to === 'vis' ? { id: 'visitor', to } : { id: actorOf(to), to });

    /** A ball flying from `from`'s hand to `to`'s chest, started `ago` ms back; lands with their start. */
    function fly(from: ActorId, to: Target, ago: number, mine: boolean) {
      const a = hand(from), b = chest(to.id), arc = throwArc(a, b, over, p3()?.blocks?.() ?? []);
      // (another's throw: a hit there is a hit here, whatever stands between on this phone)
      const { lift, ms } = arc.ok ? arc : lob(arc.plan);
      const row: ThrowRow = { from, to: to.id, mine, plan: Math.round(arc.plan), flying: ago < ms, hit: ago >= ms };
      log.push(row);
      if (log.length > 8) log.shift();
      // (heard late, a hidden page's: landed already)
      if (ago >= ms) return land(to, mine);
      const key = `${from}>${seq++}`, t0 = performance.now() - ago;
      // (each frame of the flight: the ball between the two where they are now, in arrays of its own, nothing made)
      const pa: [number, number, number] = [0, 0, 0], pb: [number, number, number] = [0, 0, 0], p: [number, number, number] = [0, 0, 0];
      const out: [number, number, number] = [a[0], a[2], HAND_Y];
      const put = (q: [number, number, number], id: ActorId, dy: number) => {
        const [x, z] = livePos(id);
        (q[0] = x), (q[1] = height(x, z) + dy), (q[2] = z);
      };
      const at = () => {
        put(pa, from, HAND_Y);
        put(pb, to.id, CHEST_Y);
        arcAt(pa, pb, lift, Math.min(1, (performance.now() - t0) / ms), p);
        (out[0] = p[0]), (out[1] = p[2]), (out[2] = p[1] - height(p[0], p[2]));
        return out;
      };
      const off = thing(w, { x: a[0], z: a[2], h: 20, live: at, m3: { key: KEY, id: `snowthrow-${key}`, size: BALL_U / MODEL_U, blob: BLOB_U, pop: true } })();
      const end = setTimeout(() => {
        done(key);
        row.flying = false;
        row.hit = true;
        land(to, mine);
      }, ms - ago);
      flights.set(key, { off, stop: w.moveStart('other'), land: end });
    }
    function done(key: string) {
      const f = flights.get(key);
      if (!f) return;
      flights.delete(key);
      f.off();
      f.stop();
      clearTimeout(f.land);
    }

    /** The hit: a puff of snow on them, a crunch, their start (asleep: a twitch). */
    function land(to: Target, mine: boolean) {
      const [x, , z] = chest(to.id);
      fx3d('puff', x, z, CHEST_Y - 14, { size: 0.6 });
      fx3d('snow', x, z, CHEST_Y - 10, { size: 1.2 });
      cue('footstep-snow', { gain: 2, ...(mine ? {} : { at: [x, z] as const }) });
      if (to.id === 'visitor') return o.visitor()?.snowHit(mine);
      const asleep = actors[to.id].asleep;
      setMotion(to.id, asleep ? 'twitch' : 'surprise');
      if (!asleep) setEmote(to.id, 'surprise');
      cue('emote-surprise', mine ? {} : { at: [x, z] as const });
    }

    /** My throw at `to`: turned to them, a throw or (too far, in the way) a head shake and a word. */
    function throwAt(to: Target): boolean {
      if (!enabled() || actors.mine.asleep || performance.now() - last < SNOW_GAP_MS) return false;
      const a = hand('mine'), b = chest(to.id), arc = throwArc(a, b, over, p3()?.blocks?.() ?? []);
      turnTo(b[0]);
      if (!arc.ok) {
        setMotion('mine', 'headshake');
        const p = w.screenAt(a[0], a[2], 70);
        popAt(t(arc.why === 'far' ? 'world.throw.far' : 'world.throw.blocked'), p.sx, p.sy);
        cue('boop');
        return false;
      }
      last = performance.now();
      setMotion('mine', 'throw');
      cue('footstep-snow', { gain: 1.4 });
      shared.tell({ kind: 'snow', to: to.to, s: Math.round(shared.serverNow()) });
      fly('mine', to, 0, true);
      return true;
    }

    // another's throw, heard: flown from where it left the hand (their villager here), at whoever it's for
    mount(() =>
      shared.hear((m) => {
        if (m.kind !== 'snow') return;
        const to = targetOf(m.to), from = actorOf(m.who), ago = Math.max(0, shared.serverNow() - m.s);
        // (a visitor gone on this phone, or never come: nothing to fly at)
        if (from === 'mine' || to.id === from || ago > STALE_MS || (to.id === 'visitor' && !o.visitor()?.name)) return;
        turnFrom(from, chest(to.id)[0]);
        setMotion(from, 'throw');
        fly(from, to, ago, false);
      })
    );
    /** Their villager faces the way it throws. */
    function turnFrom(id: VillagerActor, x: number) {
      actors[id].face = x < livePos(id)[0] ? 'l' : 'r';
    }

    /** The character a hold at client (x, y) is on, as the tap there would go (the scene's chain first: a snowball at
     *  their feet, a plot, my line out, K.K. are theirs), or null. */
    function heldOn(x: number, y: number): Target | null {
      const r3 = things3(w), r = r3.route?.(x, y);
      if (!r || typeof r === 'string') return null;
      const c = r3.claims?.(x, y, r.under, r.onHouse) ?? null;
      if (c) return c.kind === 'visitor' && o.visitor()?.name ? { id: 'visitor', to: 'vis' } : null;
      const id = r.under?.kind === 'villager' ? r.under.id : null;
      return id === 'partner' || id === 'third' ? { id, to: whoOf(id) } : null;
    }
    const hold = (x: number, y: number): Hold | null => {
      if (!enabled() || actors.mine.asleep) return null;
      const to = heldOn(x, y);
      if (!to) return null;
      return {
        charge: () => ((tx, tz) => fx3d('ring', tx, tz, 0, { size: 2.2, v: '#ffffff' }))(...livePos(to.id)),
        fire: () => void throwAt(to)
      };
    };
    $effect(() => {
      const r = things3(w);
      r.hold = hold;
      return () => void (r.hold === hold && (r.hold = undefined));
    });

    // the chip's: the nearest in reach (the partner, the guest, the visitor), else a word that none is
    const inReach = (): (Target & { x: number; z: number; name: string })[] => {
      const out: (Target & { x: number; z: number; name: string })[] = [];
      // (the villagers out on the island: each with its tap area, asleep or not)
      for (const t of things3(w).taps.values()) {
        const id = t.kind === 'villager' && (t.id === 'partner' || t.id === 'third') ? t.id : null;
        if (id) out.push({ id, to: whoOf(id), name: o.nameOf(whoOf(id)), ...((p) => ({ x: p[0], z: p[1] }))(livePos(id)) });
      }
      const vn = o.visitor()?.name;
      if (vn) out.push({ id: 'visitor', to: 'vis', name: vn, ...((p) => ({ x: p[0], z: p[1] }))(livePos('visitor')) });
      return out;
    };
    const api: Throw = {
      target: () => nearest(livePos('mine'), inReach()),
      throwNearest() {
        const n = nearest(livePos('mine'), inReach());
        if (n) return void throwAt(n);
        const [x, z] = livePos('mine'), p = w.screenAt(x, z, 70);
        popAt(t('world.throw.far'), p.sx, p.sy);
      }
    };
    throwUi.api = api;
    $effect(() => probe(w, { probes: { throws: () => log.map((r) => ({ ...r })) } }));

    return () => {
      for (const k of [...flights.keys()]) done(k);
      if (throwUi.api === api) throwUi.api = null;
    };
  });
  return { stop };
}
