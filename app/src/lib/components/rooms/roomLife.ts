// What the rooms' screens (the tent's and the homes', the shop's, the museum's: RoomShell.svelte their frame) do alike:
// the engine made and set up (a throw the room's failure), the door out, my walk as the relay's `tent` intent, the
// relay's presence, what covers the canvas, and the door the iris opens on.
import { leave } from '#lib/ui-state/leave.ts';
import type { Intent, Relayed, Pt as WirePt } from '#lib/contract/live-protocol.ts';
import type { Live } from '#lib/sync/live.ts';
import { logError } from '#lib/sync/log.ts';
import { cue } from '#lib/sound/cues.ts';
import { where } from '#lib/store/where.svelte.ts';
import { provideDoor } from '#lib/ui-state/doorTransition.ts';
import { staticUrl } from '#lib/staticUrl.ts';
import { art, artUrl, villagerArt } from '#lib/art.ts';
import { resolveLook } from '#lib/villagers/look.ts';
import { lookOf as wornOf } from '#lib/store/look.ts';
import type { WeekView, Who } from '#lib/types.ts';
import { villagerOf } from '#lib/ui-state/viewer.ts';
import type { RoomLook } from './roomCore.ts';
import { person3, type Dirs } from '../person3d/person3d.ts';
import { madeGL, type GLCanvas } from './madeGL.ts';
import { thinWay } from './thinWay.ts';
import { hook } from '#lib/world/devHooks.ts';

/** The villagers' GLBs and the players' parts (person3d). */
export const ROOM_DIRS: Dirs = { villagers: staticUrl('room/villagers3d/'), player: staticUrl('room/player/') };

/** Who draws `w` in a room (roomCore.ts RoomLook): person3d with the look worn, its villager's render, a human player
 *  cardless. */
export function roomLook(w: Who, view: WeekView): RoomLook {
  const { villager } = villagerOf(view, w);
  const person = person3(w, wornOf(w), villager, ROOM_DIRS);
  const l = resolveLook({ villager: person.villager, person: w });
  const key = villagerArt(l.id), a = art(key), url = artUrl(key);
  return { person, card: a && url ? { url, aspect: a.w / a.h, looksRight: l.looksRight, noMirror: l.noMirror } : null, cardless: person.kind === 'player' };
}

/** The engine made on its canvas (madeGL: a second ask on a new one, RoomShell's `gen`) and `setup` on it: null and
 *  `fail()` (the door opens on the stand-in) if either throws (a setup's throw logged, its renderer let go of: before
 *  eng, nothing else would). */
export async function startRoom<E extends { dispose(): void }>(make: (canvas: HTMLCanvasElement) => E, on: GLCanvas, open: () => boolean, setup: (e: E) => void, fail: () => void): Promise<E | null> {
  let e: E;
  try {
    e = await madeGL(make, on, open);
  } catch {
    fail();
    return null;
  }
  try {
    setup(e);
  } catch (err) {
    logError('error', err);
    e.dispose();
    fail();
    return null;
  }
  return e;
}

/** The door out: `out()` (on the island just out of this door, on every phone: island/doorOut.ts, then the presence
 *  ended: the others' islands show it there, not where it went in), then the island (ui-state/leave.ts: back to its own
 *  entry when the room was entered from it, else in this one's place, with the URL's query but `drop`). */
export function roomExit(out: () => void, drop?: string): () => void {
  let leaving = false;
  return () => {
    if (leaving) return;
    leaving = true;
    cue('scene-bench');
    out();
    const q = new URLSearchParams(location.search);
    if (drop) q.delete(drop);
    leave({ query: q.toString() });
  };
}

/** My walk under way (where it set off, by way of, to, when, how long). */
export type MyWalk = { from: WirePt; via: WirePt[]; to: WirePt; s: number; ms: number };
/** Where my villager is, as the `tent` intent says it: its last walk (its points rounded, within ±`lim`, or the rect
 *  [x0, x1, z0, z1]; a long way's corners thinned to VIA_MAX: thinWay), under way or over while it still stands at its
 *  end (the way it ended facing is the walk's: replayWalk), else where it stands. */
export function walkIntent(walk: MyWalk | null, at: WirePt, now: number, lim: number | readonly [x0: number, x1: number, z0: number, z1: number]): Extract<Intent, { kind: 'tent' }> {
  const [x0, x1, z0, z1] = typeof lim === 'number' ? [-lim, lim, -lim, lim] : lim;
  const r = (p: WirePt): WirePt => [Math.round(Math.max(x0, Math.min(x1, p[0]))), Math.round(Math.max(z0, Math.min(z1, p[1])))];
  const w = walk && (now < walk.s + walk.ms || Math.hypot(at[0] - walk.to[0], at[1] - walk.to[1]) < 0.5) ? walk : null;
  if (!w) return { kind: 'tent', in: true, to: r(at) };
  const from = r(w.from), way = thinWay(from, [...w.via, w.to].map(r)), via = way.slice(0, -1);
  return { kind: 'tent', in: true, from, ...(via.length ? { via } : {}), to: way[way.length - 1], s: Math.round(w.s), ms: Math.round(w.ms) };
}

/** The relay's presence in a room: each of `others` there or not (store/where.svelte.ts: gone, out by the relay's leave
 *  time + goneMs; while my own socket is down nobody knows, so they stay: the island's rule), then `heard(here, came)`
 *  (`came`: someone arrived, or one here said hello again, sync/live.ts onRejoin: to be told where I am). Its off. */
export function onPresence(relay: Live, others: readonly Who[], heard: (here: readonly Who[], came: boolean) => void): () => void {
  let was: readonly Who[] = [];
  // (`?quietafter=<ms>`: how long one gone quiet inside stays, the e2e's: as the island's)
  if (hook('quietafter')) where.goneMs = Number(hook('quietafter'));
  const off = relay.onStatus((st) => {
    const here = st.connected ? st.here : [], came = here.some((w) => !was.includes(w));
    was = here;
    for (const w of others) {
      const left = st.connected ? st.gone?.[w] : undefined;
      where.presence(w, here.includes(w), !st.connected ? null : left === undefined ? where.goneMs : left + where.goneMs - relay.serverNow());
    }
    heard(here, came);
  });
  const offRe = relay.onRejoin?.((w) => void (others.includes(w) && heard(was, true)));
  return () => (off(), offRe?.());
}

/** A `tent` heard (store/where.svelte.ts), and `say()` (where my villager is, as on an arrival: onPresence's `came`)
 *  when it brings its sender into this room (`inHere`): walking in from the island keeps one socket, so neither the
 *  presence nor the relay's replay tells them where anyone in here is. */
export function heardRoom(m: Extract<Relayed, { kind: 'tent' }>, inHere: (m: Extract<Relayed, { kind: 'tent' }>) => boolean, say: () => void): void {
  if (where.heard(m) && inHere(m)) say();
}

/** What covers the canvas at its top (`top`'s box) and foot (from `foot`'s top, or that line): the room fits between. */
export function insetsOf(canvas: HTMLElement | undefined, top: HTMLElement | undefined, foot: HTMLElement | number | undefined): { top: number; bottom: number } {
  const rc = canvas?.getBoundingClientRect();
  if (!rc) return { top: 0, bottom: 0 };
  const tb = top?.getBoundingClientRect(), fy = typeof foot === 'number' ? foot : foot?.getBoundingClientRect().top;
  return { top: tb ? Math.max(0, tb.bottom - rc.top) : 0, bottom: fy !== undefined ? Math.max(0, rc.bottom - fy) : 0 };
}

interface Drawn<L> {
  at(who: Who): WirePt | null | undefined;
  villager(who: Who, look: L | null): void;
  put(who: Who, p: WirePt, face?: number): void;
}
/** Each of `others` drawn while they're in this `place` (store/where.svelte.ts `home`), put at `at`'s spot as it
 *  comes (none yet: not drawn till their room says where they are); one already drawn stays as it is, walking, sitting
 *  or standing. One not here (gone out, in another place, timed out) is `off(w)`: their seat let go of
 *  (rooms/seating.ts gone). */
export function showOthers<L>(eng: Drawn<L> | null, others: readonly Who[], place: string, look: (w: Who) => L | null, at: Map<Who, WirePt>, face?: (w: Who) => number, off?: (w: Who) => void): void {
  for (const w of others) {
    const on = where.inTent[w] && where.home[w] === place;
    if (!on) off?.(w);
    if (!eng) continue;
    const fresh = on && !eng.at(w);
    if (fresh && !at.has(w)) continue;
    eng.villager(w, on ? look(w) : null);
    if (fresh) eng.put(w, at.get(w)!, face?.(w));
  }
}

interface Seen {
  inView(x: number, y: number, z: number): boolean;
  client(x: number, y: number, z: number): [number, number];
}
/** The room's door (a floor point) for the iris (ui-state/doorTransition.ts), while it's in view. Its off. */
export function roomDoor(eng: () => Seen | null, x: number, z: number): () => void {
  return provideDoor(() => {
    const e = eng();
    return e?.inView(x, 0, z) ? (([cx, cy]) => ({ x: cx, y: cy }))(e.client(x, 0, z)) : null;
  });
}
