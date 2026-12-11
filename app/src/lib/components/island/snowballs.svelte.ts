// Snowballs on the island (docs/design.md "Snowballs", world/snowball.ts): winter's two shared balls drawn as NH's
// SnowBall (the dung beetle's, critters/dung-beetle-ball, scaled to its size and turning as it rolls), their tap boxes,
// a kick (a tap on a small one within reach: it rolls on away from my villager) and a push (touching one, a tap on the
// ground beyond it: my villager walks behind it at the push's pace, the walk naming the ball, avatar.ts pushWalk). The
// end of each goes over the relay as a `roll` (the shared day keeps the last per ball); the partner's phone rolls the
// ball along their walk (its `b`) and glides it to their roll. Nothing moves at rest: a roll's frames are its own
// (moveStart) and stop with it. SceneTaps loads this chunk in winter; SnowCard.svelte is its VoiceOver path.
import { untrack } from 'svelte';
import { mount } from './mount.svelte.ts';
import { timers } from './timers.ts';
import { islandSeed } from '#lib/world/devHooks.ts';
import type { World } from './camera.svelte.ts';
import { probe, thing } from '../world3d/things3.ts';
import { minuteNow } from '#lib/time/clock.ts';
import { islandDay } from './ambientClock.ts';
import { digSpots } from '#lib/world/beach.ts';
import { mushroomsOn } from '#lib/world/mushrooms.ts';
import { SNOWFLAKE, buildGift, snowboyId, snowboyStage } from '#lib/contract/snow.ts';
import { week } from '#lib/store/week.svelte.ts';
import { recordGoods, sendSnowboy } from '#lib/store/actions.ts';
import { BALL_KEY as KEY, BALL_U as MODEL_U, useSnowboys } from './snowboys.svelte.ts';
import type { SaySpeaker } from '#lib/world/say.ts';
import { mdOf, snowGround } from '#lib/ui-state/season.ts';
import { DECOR_SLOTS, FLOWERS, GOAL_TREES, surfaceAt, worldGen, type Pt } from '#lib/world/world.ts';
import { walkNav } from '#lib/world/nav.ts';
import { blockBox, levelAt, reachable, walkable } from '#lib/layout/nav.ts';
import { BALL_IDS, KICK_S, KICK_SPEED, SPAWN_S, ballR, ballsNow, kickPlan, kicks, pushPlan, pushes, respawnAt, rollAt, spawnsOn, stackOf, stackedOf, wireS, type Ball, type Ground, type KeepOff, type Roll } from '#lib/world/snowball.ts';
import { actors, livePos, walkGen } from '../motion/director.svelte.ts';
import { cameOutAt, partnerTurnTo, pushWalk, sendTo, turnTo } from './avatar.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { SHOWN, bareRect, hitRect, hitSources, pick, propBox, type Seen } from './hitbox.ts';
import { echo3d, fx3d } from './to3d.svelte.ts';
import { site } from './site.svelte.ts';
import { cue } from '#lib/sound/cues.ts';
import { popAt } from './farmUi.svelte.ts';
import { t } from '#lib/i18n/index.ts';
import { dist } from '#lib/math.ts';
import type { RollEnd } from '#lib/contract/live-protocol.ts';
import type { Who } from '#lib/types.ts';

/** The crunch under a rolling ball (ms apart). */
const CRUNCH_MS = 380;
/** A broken ball comes back after a building's exit within this long of the island opening (ms). */
const EXIT_MS = 20_000;

/** A ball as the e2e and SnowCard read it: where it is now, its size (0–1), gone (`back`: when it returns), rolling. */
export interface SnowRow { id: string; x: number; z: number; s: number; gone: boolean; rolling: boolean; id3: string; foot: [number, number]; box: { left: number; top: number; width: number; height: number } }
/** What SceneTaps (and SnowCard) ask of the snowballs. */
export type Snow = {
  tap(px: number, py: number, seen?: Seen, bare?: boolean): boolean;
  claims(px: number, py: number, seen?: Seen, bare?: boolean): string | null;
  /** A ground tap at world (x, z): true when it pushed a ball (or bumped one it can't). */
  push(x: number, z: number): boolean;
  /** SnowCard's buttons: ball `id` forward (away from my villager) or toward the other ball; my villager walks up behind
   *  it first when it isn't touching it. Returns what happened, for the card's live line. */
  act(id: string, how: 'fwd' | 'other'): 'kick' | 'push' | 'walk' | 'none';
  rows(): SnowRow[];
};
/** The VoiceOver card's state and the snowballs' instance while the island has one (SnowCard.svelte reads it). */
export const snowUi = $state<{ api: Snow | null; open: string | null; rev: number }>({ api: null, open: null, rev: 0 });

interface Anim { roll: Roll; t0: number; ms: number; mine: boolean; who: Who; gen?: number; cut?: number; walkS?: number; stop: () => void; crunch: ReturnType<typeof setInterval> }

export function useSnowballs(w: World, o: { enabled: () => boolean; say?: (name: string, parts: string | string[], from: SaySpeaker, o?: { colour?: string }) => void }): Snow & { stop: () => void } {
  const { enabled } = o;
  let api!: Snow;
  const stop = $effect.root(() => {
    const seed = islandSeed();
    const { later, clear } = timers();
    $effect(() => clear);
    const date = $derived(islandDay());
    const winter = $derived(snowGround(mdOf(date)));
    let ground: { gen: number; g: Ground } | null = null;
    const g = (): Ground => {
      if (ground?.gen === worldGen()) return ground.g;
      const nav = walkNav();
      return (ground = { gen: worldGen(), g: { surface: surfaceAt, walkable: (x, z) => walkable(nav, x, z), level: (x, z) => levelAt(nav, x, z), reach: (x, z) => reachable(nav, x, z) } }).g;
    };
    /** The snowboys built before today still standing (a ball lies clear of them; today's never moves today's spawns). */
    const standingKey = $derived((week.model?.state.snowboys ?? []).filter((r) => r.d < date && snowboyStage(r.d, date) !== null).map((r) => r.at.join(',')).join(';'));
    const standing = $derived(standingKey ? standingKey.split(';').map((p) => p.split(',').map(Number) as [number, number]) : []);
    /** Today's snowboy is on the record (the day's balls are his). */
    const builtToday = $derived((week.model?.state.snowboys ?? []).some((r) => r.d === date));
    /** The day's finds a ball keeps clear of, the snowboys standing, the goal trees (their crowns and buttons over what's
     *  behind them), the flowers (in front of a small ball) and the named spots (the villagers' homes, the doors, the
     *  seats, centre stage) and the layout's pieces. */
    const keepOff = $derived.by<KeepOff[]>(() => {
      void site.rev;
      return [
        ...digSpots(date, new Set(), seed).map((d) => [d.x, d.y] as const), ...mushroomsOn(date, seed).map((m) => [m.x, m.y] as const),
        ...standing.map((p) => [p[0], p[1], 60] as const), ...Object.values(GOAL_TREES).map((p) => [p[0], p[1] + 30, 110] as const),
        ...FLOWERS.map((f) => [f.x, f.z, 50] as const), ...Object.values(walkNav().named).map((p) => [p[0], p[1], 40] as const),
        // (and every piece of the layout, a little behind it most: its tap area stands up over what's behind it)
        ...[...(site.layout?.objects.values() ?? [])].flatMap((ob) => ((b) => (b ? [[(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2 + 15, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + 30] as const] : []))(blockBox(site.layout!, ob)))
      ];
    });
    const spawns = $derived.by<Ball[]>(() => {
      void site.rev;
      if (!winter) return [];
      const slot = DECOR_SLOTS.find((s) => s.id === 'snowboy');
      return spawnsOn(date, seed, g(), slot ? [slot.x, slot.z] : [300, 300], keepOff);
    });
    const respawn = (b: Ball, at: Pt): Pt => respawnAt(date, seed, g(), b, at, spawns.filter((x) => x.id !== b.id).map((x) => [x.x, x.z] as Pt), keepOff);
    /** Each ball where it is, a stacked one where it touched the other; the day's stack (the snowboy) of them. */
    const pre = $derived.by(() => {
      minuteNow();
      return ballsNow(spawns, shared.day.balls, shared.now(), respawn);
    });
    const stack = $derived(winter ? stackedOf(pre, shared.day.balls) : null);
    /** The balls on the island: none once they're the day's snowboy (stacked, or his row on the record). */
    const base = $derived(stack || builtToday ? [] : pre);
    const boys = useSnowboys(w, { enabled, say: o.say, today: () => stack });

    const anims = new Map<string, Anim>();
    let animRev = $state(0);
    /** Each ball as last drawn (its rest when no roll is on), its heading and how far it has turned. */
    const view: Record<string, { x: number; z: number; s: number; yaw: number; pitch: number; d: number; gone: boolean }> = {};
    const restOf = (id: string) => base.find((b) => b.id === id);

    /** Ball `id` now: its roll's point (a cut push's where it was cut), else its rest. */
    function now(id: string) {
      const v = (view[id] ??= { x: 0, z: 0, s: SPAWN_S, yaw: 0, pitch: 0, d: 0, gone: true });
      const a = anims.get(id);
      if (a) {
        const tn = shared.serverNow();
        // my push cut short (another tap, a put): the ball stops where it is
        if (a.mine && a.gen !== undefined && a.cut === undefined && walkGen('mine') !== a.gen) a.cut = tn;
        const f = Math.max(0, Math.min(1, (Math.min(tn, a.cut ?? Infinity) - a.t0) / Math.max(1, a.ms)));
        const p = rollAt(a.roll, f * a.roll.len), d = f * a.roll.len;
        v.pitch += (d - v.d) / ballR(p.s);
        v.d = d;
        if (d > 0.5) v.yaw = p.yaw;
        Object.assign(v, { x: p.x, z: p.z, s: p.s, gone: false });
        return v;
      }
      const b = restOf(id);
      v.d = 0;
      if (b) Object.assign(v, { x: b.x, z: b.z, s: b.s, gone: b.back !== undefined });
      return v;
    }

    function start(id: string, roll: Roll, a: Omit<Anim, 'roll' | 'stop' | 'crunch'>) {
      end(id, false);
      if (view[id]) view[id].d = 0;
      const crunch = setInterval(() => {
        const v = view[id];
        if (v && surfaceAt(v.x, v.z) === 'grass') cue('footstep-snow', { step: -5, gain: 1.4, ...(a.mine ? {} : { at: [v.x, v.z] as const }) });
      }, CRUNCH_MS);
      anims.set(id, { ...a, roll, stop: w.moveStart('other'), crunch });
      animRev++;
      later(() => end(id), Math.max(0, a.t0 + a.ms - shared.serverNow()) + 40);
    }

    /** A roll over (or cut): mine goes to the relay as the ball's `roll`; another's glides to its roll if it differs. */
    function end(id: string, settle = true) {
      const a = anims.get(id);
      if (!a) return;
      const v = now(id);
      anims.delete(id);
      a.stop();
      clearInterval(a.crunch);
      animRev++;
      if (!settle) return;
      const done = a.cut === undefined || a.cut >= a.t0 + a.ms;
      const how: RollEnd = done ? a.roll.end : 'ok';
      const at: Pt = [Math.round(v.x), Math.round(v.z)];
      if (a.mine) {
        const other = otherOf(id);
        shared.share({ kind: 'roll', id, at, s: wireS(v.s), end: how });
        if (how === 'stacked' && other) build(stackOf({ id, x: at[0], z: at[1], s: v.s }, other));
        else landed(id, at, v.s, how, true);
      } else {
        const r = shared.day.balls[id];
        if (r && r.t >= a.t0 - 1000 && dist(at, r.at) > 2) glide(id, at, v.s, r.at, r.s / 100, r.end, r.who);
        else if (how === 'broke') landed(id, at, v.s, how, false);
      }
    }

    /** My stack: the day's snowboy on the record; a perfect one (or my first) a large snowflake for me (the day's claim,
     *  `sf:<me>:b`, the goal fruit's way into the pocket). */
    function build(s: ReturnType<typeof stackOf>) {
      const me = shared.me;
      const mine = (week.model?.state.snowboys ?? []).filter((r) => r.who === me).length;
      sendSnowboy({ id: snowboyId(date), d: date, ...s });
      const gift = buildGift(s.perfect, mine) && !!me && shared.share({ kind: 'pick', id: `sf:${me}:b`, what: SNOWFLAKE, at: s.at }).fresh;
      if (gift) recordGoods(SNOWFLAKE, `pick:sf:${me}:b`);
      cue('footstep-snow', { gain: 2 });
      boys.built(s, gift);
    }

    /** Where a roll ended: a broken ball's puff (and on my phone its line), a stacked one's snow, a ring of its size. */
    function landed(id: string, at: Pt, s: number, how: RollEnd, mine: boolean) {
      if (how === 'stacked') fx3d('snow', at[0], at[1], 0, { size: 2 });
      else if (how === 'broke') {
        fx3d('puff', at[0], at[1]);
        fx3d('snow', at[0], at[1], 0, { size: 1.6 });
        cue('footstep-snow', { gain: 2, ...(mine ? {} : { at }) });
        if (mine) pop(at, t('world.snow.broke'));
      } else ring(at[0], at[1], s);
      echo3d(`snowball-${id}`, 0.5);
    }
    const ring = (x: number, z: number, s: number) => void fx3d('ring', x, z, 0, { size: (ballR(s) + 8) / 17, v: '#ffffff' });
    const pop = (at: Pt, text: string) => {
      const p = w.screenAt(at[0], at[1], 30);
      popAt(text, p.sx, p.sy);
    };

    /** Another's roll heard with no roll of theirs on here (a kick, a drift): it rolls from where it's drawn. */
    function glide(id: string, from: Pt, s0: number, to: Pt, s1: number, how: RollEnd, who: Who) {
      const d = dist(from, to);
      const roll: Roll = { pts: [from, [to[0], to[1]]], sizes: [s0, s1], len: d, end: how };
      start(id, roll, { t0: shared.serverNow(), ms: Math.round(Math.min(1500, Math.max(250, (d / KICK_SPEED) * 1000))), mine: false, who });
    }

    // Another's walk pushing a ball (its `b`): the ball rolls along it here, from where this phone has it; a walk of
    // theirs without one cuts their push short. Their roll: glided to (now, or as their push here ends).
    mount(() =>
      shared.on(({ e, live }) => {
        if (!winter) return;
        if (e.kind === 'walk') {
          for (const a of anims.values()) if (!a.mine && a.who === e.who && a.walkS !== e.s && a.cut === undefined && a.walkS !== undefined) a.cut = shared.serverNow();
          if (!live || !e.b || !e.from || e.s === undefined || !e.ms || !Array.isArray(e.to)) return;
          if (anims.get(e.b)?.walkS === e.s) return; // (said again: a resay)
          const b = restOf(e.b), other = base.find((x) => x.id !== e.b && x.back === undefined);
          if (!b || b.back !== undefined) return;
          const p = pushPlan(g(), e.from, [...(e.via ?? []), e.to as Pt], b, other);
          start(e.b, p.roll, { t0: e.s, ms: e.ms, mine: false, who: e.who, walkS: e.s });
        } else if (e.kind === 'roll') {
          if (anims.has(e.id) || !live) return void (animRev++);
          const v = view[e.id];
          if (!v || v.gone || e.end === 'broke' && dist([v.x, v.z], e.at) < 2) return landed(e.id, e.at, e.s / 100, e.end, false);
          partnerTurnTo(v.x, e.who, e.t);
          glide(e.id, [v.x, v.z], v.s, e.at, e.s / 100, e.end, e.who);
        }
      })
    );

    // A broken ball is back once someone comes out of a building (NH): mine says so (a roll at its new spot).
    const backed = new Set<string>();
    $effect(() => {
      const list = base;
      if (!winter || Date.now() - cameOutAt() > EXIT_MS) return;
      for (const b of list) {
        if (b.back === undefined || backed.has(b.id)) continue;
        backed.add(b.id);
        const r = shared.day.balls[b.id];
        if (!r) continue;
        const [x, z] = respawn(b, r.at);
        shared.share({ kind: 'roll', id: b.id, at: [x, z], s: wireS(SPAWN_S), end: 'ok' });
      }
    });

    const me = (): Pt => {
      const [x, z] = livePos('mine');
      return [Math.round(x), Math.round(z)];
    };
    const present = () => base.filter((b) => b.back === undefined && !anims.has(b.id));
    const otherOf = (id: string) => pre.find((x) => x.id !== id && x.back === undefined) ?? null;

    function kick(b: Ball) {
      const from = me(), k = kickPlan(g(), from, b, actors.mine.face === 'l' ? -1 : 1, otherOf(b.id));
      turnTo(b.x);
      if (k.roll.len < 1) return bump(b);
      start(b.id, k.roll, { t0: shared.serverNow(), ms: Math.max(150, k.ms), mine: true, who: shared.me ?? 'A' });
      cue('footstep-snow', { gain: 1.6 });
    }
    function bump(b: Ball) {
      echo3d(`snowball-${b.id}`, 0.6);
      ring(b.x, b.z, b.s);
      cue('boop');
    }
    /** Push ball `b` toward world (x, z) (a tap beyond it): false when there's no way there. */
    function pushOn(b: Ball, x: number, z: number): boolean {
      let plan: ReturnType<typeof pushPlan> | null = null;
      const r = pushWalk(x, z, b.id, (from, pts) => ((plan = pushPlan(g(), from, pts, b, otherOf(b.id))), plan.roll.len >= 1 ? plan : null));
      const p = plan as ReturnType<typeof pushPlan> | null;
      if (!p) return false;
      if (!r) return bump(b), true;
      start(b.id, p.roll, { t0: shared.serverNow(), ms: Math.max(1, p.ms), mine: true, who: shared.me ?? 'A', gen: walkGen('mine') });
      return true;
    }

    function push(x: number, z: number): boolean {
      if (!winter || !enabled() || actors.mine.asleep) return false;
      const from = me(), b = present().find((b) => pushes(from, b, [x, z]));
      return !!b && pushOn(b, x, z);
    }

    function tapBall(b: Ball) {
      const from = me();
      if (kicks(from, b)) return kick(b);
      turnTo(b.x);
      bump(b);
      // touching a big one: how to push it; else: come closer (a word over it)
      const touching = dist(from, [b.x, b.z]) <= ballR(b.s) + 30;
      pop([Math.round(b.x), Math.round(b.z)], t(b.s >= KICK_S && touching ? 'world.snow.push' : 'world.snow.near'));
    }

    function act(id: string, how: 'fwd' | 'other'): 'kick' | 'push' | 'walk' | 'none' {
      const b = present().find((x) => x.id === id);
      if (!b || !enabled() || actors.mine.asleep) return 'none';
      const from = me(), o2 = otherOf(id);
      const away = dist(from, [b.x, b.z]);
      const [ux, uz] = how === 'other' && o2 ? ((d) => [(o2.x - b.x) / d, (o2.z - b.z) / d])(dist([b.x, b.z], [o2.x, o2.z]) || 1)
        : away >= 1 ? [(b.x - from[0]) / away, (b.z - from[1]) / away] : [actors.mine.face === 'l' ? -1 : 1, 0];
      if (how === 'fwd' && kicks(from, b)) return kick(b), 'kick';
      const target: Pt = how === 'other' && o2 ? [o2.x, o2.z] : [b.x + ux * 90, b.z + uz * 90];
      if (pushes(from, b, target)) return pushOn(b, target[0], target[1]) ? 'push' : 'none';
      // behind it first (a walk like a tap's: the next press pushes)
      const r = ballR(b.s) + 12;
      return sendTo(b.x - ux * r, b.z - uz * r) ? 'walk' : 'none';
    }

    // ---------- tap boxes ----------
    const shownBalls = () => (void animRev, base.filter((b) => b.back === undefined || anims.has(b.id)));
    const targets = () => shownBalls().flatMap((b) => {
      const v = now(b.id);
      if (v.gone || !w.inView(v.x, v.z, 20)) return [];
      const r = ballR(v.s), box = propBox(w, `snowball-${b.id}`, v.x, v.z, r * 2, r * 2);
      const rr = { ...box, right: box.left + box.width, bottom: box.top + box.height };
      return [{ box: hitRect(rr), body: bareRect(rr), x: v.x, z: v.z, id: b.id }];
    });
    $effect(() => {
      const list = () => targets().flatMap((x) => (x.box ? [{ box: x.box, kind: 'snowball' }] : []));
      hitSources.add(list);
      return () => void hitSources.delete(list);
    });
    const hit = (px: number, py: number, seen: Seen, bare = false) => (enabled() && winter ? pick(targets().filter((x) => seen(x.x, x.z) && !anims.has(x.id)), px, py, bare) : null);
    const claims = (px: number, py: number, seen: Seen = SHOWN, bare = false): string | null => hit(px, py, seen, bare)?.id ?? boys.claims(px, py, seen, bare);
    function tap(px: number, py: number, seen: Seen = SHOWN, bare = false): boolean {
      const best = hit(px, py, seen, bare), b = best && present().find((x) => x.id === best.id);
      if (!b) return boys.tap(px, py, seen, bare);
      tapBall(b);
      return true;
    }

    // ---------- the 3D island: each ball's model, scaled and turning as it rolls ----------
    let wasGone: Record<string, boolean> = {};
    $effect(() => {
      const list = shownBalls();
      const offs = list.map((b) => {
        const id3 = `snowball-${b.id}`, v = () => now(b.id);
        // (a ball back while the island is open: a puff where it comes)
        if (wasGone[b.id] && b.back === undefined && enabled()) fx3d('puff', b.x, b.z);
        return thing(w, { x: b.x, z: b.z, h: 40, live: () => ((p) => [p.x, p.z, ballR(p.s)] as const)(v()), m3: { key: KEY, id: id3, get size() { return (ballR(v().s) * 2) / MODEL_U; }, get blob() { return ballR(v().s) * 1.15; }, get yaw() { return view[b.id]?.yaw ?? 0; }, get pitch() { return view[b.id]?.pitch ?? 0; } } })();
      });
      wasGone = Object.fromEntries(BALL_IDS.map((id) => [id, !list.some((b) => b.id === id && b.back === undefined)]));
      return () => offs.forEach((off) => off());
    });

    const rows = (): SnowRow[] => base.map((b) => {
      const v = now(b.id), r = ballR(v.s), box = propBox(w, `snowball-${b.id}`, v.x, v.z, r * 2, r * 2);
      return { id: b.id, x: Math.round(v.x), z: Math.round(v.z), s: Math.round(v.s * 100) / 100, gone: v.gone && !anims.has(b.id), rolling: anims.has(b.id), id3: `snowball-${b.id}`, foot: [...w.clientAt(v.x, v.z)] as [number, number], box: { left: box.left, top: box.top, width: box.width, height: box.height } };
    });
    $effect(() => probe(w, { probes: { snowballs: rows }, boxes: { snowball: (id: string) => ((r) => (r && !r.gone ? { ...r.box, foot: r.foot } : null))(rows().find((r) => r.id === id)) } }));
    // (SnowCard's list follows the balls)
    $effect(() => {
      void base;
      void animRev;
      untrack(() => snowUi.rev++);
    });

    api = { tap, claims, push, act, rows };
    snowUi.api = api;
    return () => {
      for (const id of [...anims.keys()]) end(id, false);
      if (snowUi.api === api) (snowUi.api = null), (snowUi.open = null);
    };
  });
  return { ...api, stop };
}
