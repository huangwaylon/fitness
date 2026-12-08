// The others' lines (critters.svelte.ts; docs/design.md "Shared world"). Each step of my line goes to the others'
// phones (`fish`: presence only), and theirs come here: their villager's rod, the line to their float, its dips and
// plunge and the reel, and the shadow at their float swims up to it, theirs while it's at it (it never notices mine). A
// `cast` step again at the same float says which shadow is at it now (one noticed it, or it got away: none). Someone
// coming while my line is out hears its step again; someone whose phone goes is no longer fishing. Called in the
// critters' root: its effects go with it.
import { untrack } from 'svelte';
import { angle, nibbled } from '../world3d/fishing3d.ts';
import { actorOf } from '#lib/ui-state/cast.ts';
import { hooksOn } from '#lib/world/devHooks.ts';
import { world as shared } from '#lib/store/world.svelte.ts';
import { livePos } from '../motion/director.svelte.ts';
import { clamp } from '#lib/math.ts';
import { theirs } from './critterShare.ts';
import type { Line as MyLine } from '#lib/world/fishing.ts';
import type { Who } from '#lib/types.ts';
import type { FishPhase, Relayed } from '#lib/contract/live-protocol.ts';
import type { Fish, Line } from './critterTypes.ts';

/** What the lines ask of the critters. */
export interface Lined {
  /** My line (null: none out). */
  line(): MyLine | null;
  fish(): Fish[];
  fishByKey(k: string | null | undefined): Fish | null;
  fishId(f: Fish): string;
  fishNow(f: Fish): { x: number; z: number };
  sizeU(f: Fish): number;
  swimTo(f: Fish, x: number, z: number, ms: number): void;
  /** A line let go of it: its stay over meanwhile, it leaves now. */
  letGo(f: Fish | null | undefined): void;
  later(fn: () => void, ms: number): void;
}

export function critterLines(c: Lined) {
  /** The last step of mine told (`off` and `reel` end it). */
  let told: FishPhase | null = null;
  /** A step of my line told the others' phones. */
  function tell(ph: FishPhase, l: MyLine | null = c.line()) {
    if (ph === 'off' ? told === null || told === 'reel' || told === 'off' : !l) return;
    told = ph;
    // (the line runs from my villager's rod: `from` its feet, where a phone draws it from when the rod isn't in)
    const [mx, mz] = livePos('mine'), cid = c.fishByKey(l?.fish)?.cid;
    shared.tell({
      kind: 'fish', ph,
      ...(l ? { pt: [Math.round(l.x), Math.round(l.z)] as const, from: [Math.round(mx), Math.round(mz)] as const, s: lineS, ...(cid ? { id: cid } : {}) } : {})
    });
  }
  /** When my line went out (the relay's clock: the others' phones hear it). */
  let lineS = 0;
  let lines = $state<Partial<Record<Who, Line>>>({});
  let seq = 0;
  /** The others' bites heard (the e2e's `__fish.bites()`). */
  const bitesHeard: Who[] = [];
  const lineFish = (l: Line) => (l.id ? (c.fish().find((f) => !f.gone && f.cid === l.id) ?? null) : null);
  /** The shadow another's line is at: theirs, swimming up to their float (never one at my line). */
  function takeFor(l: Line) {
    const f = lineFish(l);
    if (!f || !f.cid || theirs(f.cid) || c.line()?.fish === c.fishId(f) || f.taken === l.who) return;
    f.taken = l.who;
    const p = c.fishNow(f), d = Math.hypot(p.x - l.x, p.z - l.z) || 1, gap = Math.min(d, c.sizeU(f) / 2 + 2);
    Object.assign(f, { x: p.x, z: p.z, ms: 0 });
    c.swimTo(f, l.x + ((p.x - l.x) / d) * gap, l.z + ((p.z - l.z) / d) * gap, clamp(d * 12, 600, 2400));
  }
  /** A step of another's line. */
  function theirLine(m: Extract<Relayed, { kind: 'fish' }>) {
    const slot = actorOf(m.who);
    if (slot === 'mine') return;
    const was = lines[m.who];
    if (m.ph === 'reel' || m.ph === 'off') {
      if (!was) return;
      angle(m.ph === 'reel' ? 'reel' : null, undefined, slot);
      const f = lineFish(was);
      if (f?.taken === m.who) (f.taken = undefined), c.letGo(f); // (a catch or its getting away comes as their `catch`)
      const { [m.who]: _gone, ...rest } = lines;
      lines = rest;
      return;
    }
    if (!m.pt) return;
    if (!was || was.x !== m.pt[0] || was.z !== m.pt[1]) {
      // the line goes out (or a phone coming late hears where it is): their villager's rod swings it out, the float
      // lands a moment later (cast again elsewhere, its off unheard: the shadow the old line was at goes free)
      const old = was && lineFish(was);
      if (old?.taken === m.who) (old.taken = undefined), c.letGo(old);
      lines = { ...lines, [m.who]: { who: m.who, slot, id: m.id, x: m.pt[0], z: m.pt[1], sx: m.from?.[0] ?? m.pt[0], sz: m.from?.[1] ?? m.pt[1], landed: false, under: false, rings: 0, n: ++seq } };
      angle('cast', { x: m.pt[0], z: m.pt[1] }, slot);
      const l = lines[m.who]!;
      c.later(() => {
        if (lines[m.who]?.n !== l.n || l.landed) return;
        l.landed = true;
        l.rings++;
        angle(l.under ? 'bite' : 'wait', undefined, slot);
      }, m.ph === 'cast' ? 300 : 0);
    } else if (m.ph === 'cast' && was.id !== m.id) {
      // the same float, another shadow at it (or none: it got away), the float back up bobbing
      const old = lineFish(was);
      if (old?.taken === m.who) (old.taken = undefined), c.letGo(old);
      was.id = m.id;
      if (was.under) (was.under = false), angle('wait', undefined, slot);
    }
    const l = lines[m.who]!;
    takeFor(l);
    if (m.ph === 'nibble') {
      if (!l.landed) (l.landed = true), angle('wait', undefined, slot);
      l.rings++;
      nibbled(slot);
    } else if (m.ph === 'bite' && !l.under) {
      l.under = true;
      l.rings++;
      angle('bite', undefined, slot);
      if (hooksOn()) bitesHeard.push(m.who);
    }
  }
  let hereWas = '';
  // (onMount's: once, untracked, its cleanup with the root)
  $effect(() => untrack(() => {
    const again = () => {
      const l = c.line();
      if (l && told && told !== 'off' && told !== 'reel') tell(l.phase === 'bite' ? 'bite' : 'cast');
    };
    const offs = [
      shared.hear((m) => m.kind === 'fish' && theirLine(m)),
      // someone came: my line's step again (they see it as it is); someone gone: their line with them
      shared.onHere((here) => {
        for (const w of Object.keys(lines) as Who[]) if (!here.includes(w)) theirLine({ kind: 'fish', ph: 'off', who: w, v: 3, t: 0 });
        const now = here.join();
        if (now !== hereWas && here.some((w) => !hereWas.split(',').includes(w))) again();
        hereWas = now;
      }),
      // someone here said hello again (a new page of theirs, nothing of mine on it): my line's step again
      shared.onRejoin(again)
    ];
    return () => offs.forEach((f) => f());
  }));
  return {
    tell,
    /** My line went out now (the relay's clock). */
    cast() {
      lineS = Math.round(shared.now());
    },
    /** The others' lines now. */
    all: () => Object.values(lines),
    bites: () => bitesHeard
  };
}
