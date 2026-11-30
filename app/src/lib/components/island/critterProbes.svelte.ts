// The e2e's view of the island's critters (critters.svelte.ts; docs/ops/testing.md): their boxes and lists through the
// 3D island's probes (things3 boxes: box('critter' | 'drawn:critter' | 'bobber' | 'bubbles' | 'chase'); probes:
// critters(), dive()), and in dev builds and test mode window.__fish (what the last tap on water did and why, the
// shadows, the lines). All from the critters' state and the 3D island: a bug's box is its tap box, the first of its
// species; a shadow's (`fish`, `pond`), the float's, the dive spot's and the chased shadow's a point, where each one's
// middle is drawn now. Called in the critters' root: its effects go with it.
import { untrack } from 'svelte';
import { things3 } from '../world3d/things3.ts';
import { hooksOn } from '#lib/world/devHooks.ts';
import { drawn3 } from './hitbox.ts';
import { theirs } from './critterShare.ts';
import type { Line as MyLine } from '#lib/world/fishing.ts';
import type { Who } from '#lib/contract/live-protocol.ts';
import type { World } from './camera.svelte.ts';
import type { Bug, Fish, Line } from './critterTypes.ts';

export interface Probed {
  fish(): Fish[];
  bugs(): Bug[];
  line(): MyLine | null;
  lines(): readonly (Line | undefined)[];
  bubbles(): { item: string; x: number; z: number } | null;
  diving(): { chase: boolean } | null;
  /** The chased shadow's middle as drawn (client px), while a dive's shadow darts off. */
  chaseAt(): readonly [number, number] | null;
  fishId(f: Fish): string;
  bugId(b: Bug): string;
  /** Where a shadow is now (world), its length (u), a bug's tap box (client px). */
  fishNow(f: Fish): { x: number; z: number };
  sizeU(f: Fish): number;
  bugBox(b: Bug): DOMRect;
  /** Why the last tap on water did what it did; whose bites this phone heard. */
  why(): string;
  bites(): Who[];
}

export function critterProbes(w: World, c: Probed) {
  const at0 = (p: readonly [number, number]) => ({ left: p[0], top: p[1], width: 0, height: 0 });
  const shadowAt = (f: Fish) => ((p) => at0(w.clientAt(p.x, p.z)))(c.fishNow(f));
  const kindOf = (f: Fish) => (f.water === 'sea' ? 'fish' : 'pond');
  const critterBox = (id: string) => {
    const b = c.bugs().find((b) => b.id === id && !b.gone);
    if (b) return c.bugBox(b);
    const f = c.fish().find((f) => kindOf(f) === id);
    return f ? shadowAt(f) : null;
  };
  const critterList = () => [
    ...c.fish().map((f) => ({ id: kindOf(f), place: null, water: f.water, pool: f.pool, flight: null, stalk: null, shape: f.shape ?? null, gone: f.gone, fled: false, sat: false, box: shadowAt(f) })),
    ...c.bugs().map((b) => ({ id: b.id, place: b.place, water: null, pool: null, flight: b.flight, stalk: b.flight === 'stalk' ? (b.stalk ?? null) : null, shape: null, gone: b.gone, fled: !!b.fled, sat: b.sat, box: c.bugBox(b) }))
  ];
  $effect(() => {
    const r = things3(w), boxes = {
      critter: critterBox,
      // (what one draws: its 3D model's silhouette, the first of its species, a shadow's by its water)
      'drawn:critter': (id: string) => {
        const b = c.bugs().find((b) => b.id === id && !b.gone), f = b ? null : c.fish().find((f) => kindOf(f) === id);
        const d = b ? drawn3(w, c.bugId(b)) : f ? drawn3(w, c.fishId(f)) : null;
        return d && { left: d.left, top: d.top, width: d.width, height: d.height };
      },
      bobber: () => ((l) => (l ? at0(w.clientAt(l.x, l.z)) : null))(c.line()),
      bubbles: () => ((b) => (b ? at0(w.clientAt(b.x, b.z)) : null))(c.bubbles()),
      chase: () => ((p) => (p ? at0(p) : null))(c.chaseAt())
    }, probes = { critters: critterList, dive: () => ((d) => ({ bubbles: c.bubbles()?.item ?? null, dive: d ? (d.chase ? 'chase' : 'splash') : null }))(c.diving()) };
    for (const [k, f] of Object.entries(boxes)) r.boxes.set(k, f);
    for (const [k, f] of Object.entries(probes)) r.probes.set(k, f);
    return () => {
      for (const [k, f] of Object.entries(boxes)) if (r.boxes.get(k) === f) r.boxes.delete(k);
      for (const [k, f] of Object.entries(probes)) if (r.probes.get(k) === f) r.probes.delete(k);
    };
  });
  // (onMount's: once, untracked)
  $effect(() => untrack(() => {
    if (!hooksOn()) return;
    window.__fish = {
      why: c.why,
      fish: () => c.fish().flatMap((f) => {
        if (f.gone) return [];
        const p = c.fishNow(f);
        return [{ water: f.water, pool: f.pool, id: c.fishId(f), x: p.x, z: p.z, to: [f.x, f.z], len: c.sizeU(f), cid: f.cid ?? null, theirs: theirs(f.cid) }];
      }),
      casting: () => !!c.line(),
      /** My line now (fishing.ts: its phase, where its float is, the shadow at it) and the others' as their phones tell
       *  them. */
      line: () => ((l) => (l ? { x: l.x, z: l.z, water: l.water, phase: l.phase, landed: l.phase !== 'flying', under: l.phase === 'bite', fish: l.fish } : null))(c.line()),
      lines: () => c.lines().map((l) => l && { who: l.who, x: l.x, z: l.z, landed: l.landed, under: l.under, id: l.id ?? null }),
      /** Whose bites this phone heard (each one as it came: a tab behind another runs no frames). */
      bites: () => c.bites().slice()
    };
    return () => void delete window.__fish;
  }));
}
