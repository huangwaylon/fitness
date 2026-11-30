// Ambient life's critters on the island (critters.svelte.ts; island/ambient.ts, docs/backend.md#ambient-life): each
// 10-second slot of the day brings the same on both phones, on the relay's clock: a sea shadow or bubbles, a
// fresh-water shadow or a bug, its species from the slot's seed, staying to the same boundary. This phone shows each
// where its camera sees that water or patch (none in view, or the place taken: not here). While the island is live and
// visible; under a sheet or in a hidden tab the critters leave, and coming back shows the ones still staying. Called in
// the critters' root: its effect goes with it.
import { now } from '#lib/time/clock.ts';
import { hookFlag, islandSeed } from '#lib/world/devHooks.ts';
import { skyAt } from './weatherNow.svelte.ts';
import { bugRivals, crittersAt, msToNextSlot, slotAt, slotStart, spawnRand, type Spawn } from './ambient.ts';
import { relayOffset } from './ambientClock.ts';
import { coasts } from '#lib/world/coast.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { caught, lyingAt } from '#lib/sync/world-day.ts';
import { digSpots } from '#lib/world/beach.ts';
import { offBuildingsAt } from '#lib/world/world.ts';
import { pickBug, type BugId } from '#lib/world/critters.ts';
import type { Water } from '#lib/world/critterBits.ts';
import type { Sky } from '#lib/world/weather.ts';
import { bugPath, clearOf, critterId, freshWater, type BugOpts, type P3 } from './critterPath.ts';
import { seaPool, type Pool, type Shared } from './critterTypes.ts';

/** A visit's dice and its shared itinerary. */
type Visit = Shared & { month: number; hour: number; sky: Sky };

/** What the visits ask of the critters. */
export interface Visited {
  scene(): HTMLElement | undefined;
  /** Live, not covered by a sheet, page visible. */
  enabled(): boolean;
  later(fn: () => void, ms: number): void;
  /** All the critters gone, their timers cleared. */
  clearAll(): void;
  hasFish(pool: Pool): boolean;
  hasBubbles(): boolean;
  diving(): boolean;
  hasBug(cid: string): boolean;
  fish(water: Water, stay: number, r: () => number, o: Visit & { coast?: number }): void;
  bubbles(stay: number, r: () => number, o: Visit): void;
  bug(id: BugId | null, o: Visit & { stay: number; taken: P3[]; keep: BugOpts['keep'] }): void;
  /** The white flowers' ids (the orchid mantis's). */
  whiteHeads(): string[];
}

/** The first look at the slots after the island shows (ms): the scene measured and the camera placed by then. */
const FIRST_LOOK_MS = 3000;

export function critterVisits(c: Visited) {
  /** `?critter=` (dev or test mode) shows that one alone: no ambient visits around it, so it can be looked at and tested. */
  const pinned = hookFlag('critter') || hookFlag('sea');
  /** What lies on the ground to be tapped at `t` (a slot's start), as the shared day has it on both phones (world x,
   *  z): the puts lying then (presents, wood: lyingAt, never what each phone has heard since) where they're drawn, and
   *  the day's dig spots (dug or not: the same on both). */
  function tapSpots(date: string, t: number): { x: number; z: number }[] {
    const puts = lyingAt(shared.day, t).filter((p) => !p.what.startsWith('bug:')).map((p) => {
      const [x, z] = offBuildingsAt(p.at[0], p.at[1]);
      return { x, z };
    });
    return [...puts, ...digSpots(date, new Set(), islandSeed()).map((d) => ({ x: d.x, z: d.y }))];
  }
  /** A slot's critter comes now, staying until the end of its last slot (`end`, the relay's ms), where its seed puts it
   *  in the world (critterPath.ts: the same on both phones; this camera shows it if it sees it), unless one of us has
   *  caught it (or it got away) today. */
  function visit(s: Spawn, date: string, end: number) {
    const stay = end - shared.now();
    if (stay < 1000) return;
    const cid = critterId(s);
    if (caught(shared.day, cid)) return;
    const t0 = slotStart(date, s.slot) + s.at;
    // (the sky at its start: the same species on both phones across a change of weather)
    const o = { cid, path: { seed: s.seed, t0, total: end - t0 }, month: +date.slice(5, 7), hour: Math.floor(s.slot / 360), sky: skyAt(t0) };
    const r = spawnRand(s);
    if (s.kind === 'fish') {
      // (off its stretch of coast; the front's waits on a dive there, never on its bubbles: every stretch's shadow alike)
      if (!c.hasFish(seaPool(s.coast)) && (s.coast || !c.diving())) c.fish('sea', stay, r, { ...o, coast: s.coast });
    } else if (s.kind === 'bubbles') {
      if (!c.hasBubbles() && !c.diving()) c.bubbles(stay, r, o);
    } else if (s.kind === 'fresh') {
      const wt = freshWater(s);
      if (!c.hasFish(wt)) c.fish(wt, stay, r, o);
    } else if (!c.hasBug(cid)) {
      // (the second lane's spot keeps off the first lane's bugs about in its stay: ambient.ts bugRivals)
      // (clear of what lies to be tapped: a bug hovering over a present took the finger meant for it; its rivals' too)
      const keep = clearOf(tapSpots(date, t0));
      const taken = bugRivals(date, s).flatMap((q) => {
        const id = pickBug(o.month, Math.floor(q.slot / 360), spawnRand(q), skyAt(slotStart(date, q.slot) + q.at));
        const p = id && bugPath(id, q.seed, 0, { white: c.whiteHeads(), keep });
        return p ? [p.spot] : [];
      });
      c.bug(pickBug(o.month, o.hour, r, o.sky), { stay, ...o, taken, keep });
    }
  }
  $effect(() => {
    if (!c.scene() || !c.enabled() || pinned) return;
    let id: ReturnType<typeof setTimeout>;
    /** The slot now: those coming in it (at their `at`) and, the first time, those still staying from before. */
    const slotNow = (first: boolean) => {
      const t = slotAt(now().getTime(), relayOffset());
      for (const s of crittersAt(t.date, t.slot, coasts().length)) {
        const end = slotStart(t.date, s.slot + s.slots);
        if (s.slot === t.slot && s.at > t.into) c.later(() => visit(s, t.date, end), s.at - t.into);
        else if (first || s.slot === t.slot) visit(s, t.date, end);
      }
      // a moment past the boundary, so the next reading is in the next slot
      id = setTimeout(() => slotNow(false), msToNextSlot(now().getTime(), relayOffset()) + 20);
    };
    // the first look once the scene has settled (measured, the camera placed), as the old first visit after 3–6 s
    id = setTimeout(() => slotNow(true), FIRST_LOOK_MS);
    return () => {
      clearTimeout(id);
      c.clearAll();
    };
  });
}
