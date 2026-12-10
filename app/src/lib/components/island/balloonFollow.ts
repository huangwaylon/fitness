// A speech balloon through a camera move (docs/design.md "Dialogue"): while a scroll, a pinch or a turn moves the camera
// the balloon (Talk.svelte, Says.svelte) stays whole and by its speaker, carried with them by a transform each of the
// camera's frames, and is placed again (placement.ts placeBy) once it settles. Every speaker is a box worked out from
// the camera (a SaySpeaker: a villager's tap area, a visitor's figure, a room's head projected), asked again each frame:
// no layout read. Also the two's tail (tailOf) and their watch over a speaker that walks (watchSpeaker). Plain TS.
import { TAIL_IN, type Side } from './placement.ts';
import type { SaySpeaker } from '#lib/world/say.ts';

type Pt = [number, number];
interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The point of the speaker's box the balloon's tail aims at from `side` (Talk's and Says' at()): the head's top centre
 *  from above, the feet's from below, the facing edge's upper part from beside. */
export function aimOf(r: Rect, side: Side): Pt {
  const cx = (r.left + r.right) / 2, upper = r.top + Math.min(24, (r.bottom - r.top) * 0.3);
  if (side === 'top') return [cx, r.top];
  if (side === 'bottom') return [cx, r.bottom];
  return [side === 'left' ? r.left : r.right, upper];
}

/** Where a w × h balloon placed at `p` (its middle, its side of the speaker) points its tail (px along its edge facing
 *  the speaker, from its middle): at aimOf's point, kept TAIL_IN from its corners. */
export function tailOf(w: number, h: number, src: Rect, p: { x: number; y: number; side: Side }): number {
  const [ax, ay] = aimOf(src, p.side);
  return p.side === 'top' || p.side === 'bottom'
    ? Math.max(-w / 2 + TAIL_IN, Math.min(w / 2 - TAIL_IN, ax - p.x))
    : Math.max(-h / 2 + TAIL_IN, Math.min(h / 2 - TAIL_IN, ay - p.y));
}

/** A balloon's watch over its speaker while it shows, every 200 ms: `gone` once the speaker leaves the page; `moved`
 *  once it has moved (or changed width) 8 px or more since the balloon was placed (`seen`) for 3 looks running, 0.6 s (a
 *  hop or a bob doesn't shake it), then at each look till it stands still again; nothing while `held` (the camera
 *  moving: track carries it). It ends itself once the balloon is another (`live` false). Its interval's id. */
export function watchSpeaker(o: { live(): boolean; speaker(): SaySpeaker | undefined; seen(): (Rect & { width: number }) | undefined; held(): boolean; gone(): void; moved(): void }): ReturnType<typeof setInterval> {
  let moved = 0;
  const id = setInterval(() => {
    const speaker = o.speaker();
    if (!o.live() || !speaker) return clearInterval(id);
    if (!speaker.isConnected) return o.gone();
    if (o.held()) return void (moved = 0);
    const r = speaker.getBoundingClientRect(), was = o.seen();
    if (!was || Math.abs(r.left - was.left) + Math.abs(r.top - was.top) + Math.abs(r.width - was.width) < 8) return void (moved = 0);
    if (++moved < 3) return;
    o.moved();
  }, 200);
  return id;
}

/** How a placed balloon follows its speaker through a camera move: `aim` where its tail aimed when placed, `now()` where
 *  that point is in this frame (null: the speaker's gone). */
export function followOf(speaker: SaySpeaker, src: Rect, side: Side): { aim: Pt; now: () => Pt | null } {
  return { aim: aimOf(src, side), now: () => (speaker.isConnected ? aimOf(speaker.getBoundingClientRect(), side) : null) };
}
