// The closet's pictures (docs/players.md "The closet"): each hairstyle, eye, mouth, nose and blush drawn on the user's
// own look as it is now (its face, skin and colours), so a tile shows what tapping it gives. Drawn through the すがた
// stage's renderer (look/preview3d.ts shot: never a second WebGL context) while the level is open, only for the
// tiles on screen (or about to be: one IntersectionObserver per scroller), those higher up first, one at a time with
// a frame between batches (no long task while a grid fills), and kept for the visit as PNG blob URLs (by what
// shows in the frame: a new hair colour draws the hairstyles again; KEEP at most, the least recently asked for let
// go of). The level closing (the stage gone) lets them all go. Nothing is drawn per frame at rest.
import type { PartId, PlayerLook } from '#lib/contract/look.ts';
import type { PortraitFrame } from '../player3d/portrait.ts';

/** The pickers with pictures: the hair grid, かお's め, くち, はな and ほお. */
export type PickKind = 'hair' | 'eye' | 'mouth' | 'nose' | 'cheek';
/** How a kind's pictures are framed: a hairstyle the head, the rest the face close up. */
export const frameOf = (k: PickKind): PortraitFrame => (k === 'hair' ? 'hair' : 'face');

/** The look a picture of `kind`'s option `v` shows: the look with it worn, what would cover it off (a hat or an
 *  ornament over the hair; glasses over the face). */
export function pickLook(look: PlayerLook, kind: PickKind, v: PartId | PlayerLook['nose']): PlayerLook {
  const out = { ...look, [kind]: v, hat: null, ornament: null } as PlayerLook;
  if (kind !== 'hair') out.glasses = null;
  return out;
}

/** What shows in each frame: the head's shoulders show the top; the face crop only the head. */
const IN_FRAME: Record<PortraitFrame, readonly (keyof PlayerLook)[]> = {
  head: ['hair', 'hairColor', 'eye', 'eyeColor', 'mouth', 'mouthFrame', 'skin', 'cheek', 'nose', 'glasses', 'hat', 'ornament', 'top'],
  hair: ['hair', 'hairColor', 'eye', 'eyeColor', 'mouth', 'mouthFrame', 'skin', 'cheek', 'nose', 'glasses', 'hat', 'ornament', 'top'],
  face: ['hair', 'hairColor', 'eye', 'eyeColor', 'mouth', 'mouthFrame', 'skin', 'cheek', 'nose', 'glasses', 'hat']
};
/** A picture's key: its frame, size and what shows in it (two looks that differ only out of frame share it). */
export const shotKey = (l: PlayerLook, frame: PortraitFrame, px: number): string =>
  `${frame}:${px}:${IN_FRAME[frame].map((k) => l[k] ?? '').join('|')}`;

/**
 * The pictures kept and the ones wanted (pure, for the tests): `want` a key (a tile on screen; its return un-wants
 * it), `next` the wanted one with the lowest order (the tile highest up), `put` what was drawn (a URL, or null:
 * nothing will be), `get` a kept one (undefined: none yet). At most `keep` kept, the least recently asked for released.
 */
export class Shots<T> {
  #kept = new Map<string, string | null>();
  #wanted = new Map<string, { job: T; order: number; n: number }>();
  #drawing = new Set<string>();
  constructor(private keep: number, private release: (url: string) => void) {}

  get(key: string): string | null | undefined {
    const url = this.#kept.get(key);
    if (url !== undefined) {
      this.#kept.delete(key);
      this.#kept.set(key, url);
    }
    return url;
  }
  want(key: string, job: T, order: number): () => void {
    if (this.#kept.has(key) || this.#drawing.has(key)) return () => {};
    const w = this.#wanted.get(key);
    if (w) (w.n++, (w.order = Math.min(w.order, order)));
    else this.#wanted.set(key, { job, order, n: 1 });
    let done = false;
    return () => {
      const now = this.#wanted.get(key);
      if (done || !now) return;
      done = true;
      if (--now.n <= 0) this.#wanted.delete(key);
    };
  }
  next(): [string, T] | null {
    let best: [string, { job: T; order: number }] | null = null;
    for (const e of this.#wanted) if (!best || e[1].order < best[1].order) best = e;
    if (!best) return null;
    this.#wanted.delete(best[0]);
    this.#drawing.add(best[0]);
    return [best[0], best[1].job];
  }
  put(key: string, url: string | null): void {
    this.#drawing.delete(key);
    const old = this.#kept.get(key);
    if (old) this.release(old);
    this.#kept.delete(key);
    this.#kept.set(key, url);
    while (this.#kept.size > this.keep) {
      const [k, u] = this.#kept.entries().next().value!;
      this.#kept.delete(k);
      if (u) this.release(u);
    }
  }
  get size(): number {
    return this.#kept.size;
  }
  clear(): void {
    for (const u of this.#kept.values()) if (u) this.release(u);
    this.#kept.clear();
    this.#wanted.clear();
    this.#drawing.clear();
  }
}

/** Draws a look framed by `frame` at `px` square (null: nothing drawn). */
export type Shoot = (look: PlayerLook, px: number, frame: PortraitFrame) => Promise<HTMLCanvasElement | null>;
type Job = { look: PlayerLook; frame: PortraitFrame; px: number };

/** Pictures kept for a visit (each ~10–20 KB of PNG: the hair grid in four colours). */
const KEEP = 160;
/** Pictures under way at once (the stage's queue draws them in turn). */
const AT_ONCE = 3;
/** Main-thread ms of shots a frame before the next waits for a frame. */
const BUDGET = 8;
const shots = new Shots<Job>(KEEP, (u) => URL.revokeObjectURL(u));
let shoot: Shoot | null = null;
/** wait: no stage yet; on: drawing; off: no 3D (the tiles show their number or name). */
let mode = $state<'wait' | 'on' | 'off'>('wait');
/** A picture landed: the tiles' $derived read again (the kept map is no state: a read reorders it). */
let landed = $state(0);
let pumping = false;

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const encode = (c: HTMLCanvasElement) =>
  new Promise<string | null>((r) => c.toBlob((b) => r(b ? URL.createObjectURL(b) : null), 'image/png'));

/** One picture drawn, encoded and kept (unless the level closed meanwhile: its pictures are gone). */
async function draw(s: Shoot, key: string, { look, frame, px }: Job) {
  const c = await s(look, px, frame).catch(() => null);
  const url = c ? await encode(c) : null;
  if (s !== shoot) {
    if (url) URL.revokeObjectURL(url);
    return;
  }
  shots.put(key, url);
  landed++;
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    // (the tiles' wants come as they're laid out: their frame is the grid's own build, the shots start on the next)
    await nextFrame();
    let since = performance.now();
    const going = new Set<Promise<void>>();
    for (;;) {
      // (a few at once: the stage draws one at a time, the next dressed while the last is read back and encoded)
      for (let n = shoot && going.size < AT_ONCE && shots.next(); n; n = shoot && going.size < AT_ONCE && shots.next()) {
        const p = draw(shoot!, n[0], n[1]).finally(() => going.delete(p));
        going.add(p);
      }
      if (!going.size) break;
      await Promise.race(going);
      if (performance.now() - since > BUDGET) {
        await nextFrame();
        since = performance.now();
      }
    }
  } finally {
    pumping = false;
  }
}

/** The pictures' first draw made already (warmShots). */
let warmed = false;
/** The pictures' first draw made ahead, once a level: its player built and its programs compiled (~40 ms on the
 *  iOS Simulator), as a finger comes down on 髪 or 顔, so it falls in the press, not in the frame the grid opens in nor
 *  in a frame of every opening of すがた. */
export function warmShots(look: PlayerLook): void {
  if (warmed || !shoot) return;
  warmed = true;
  void shoot(look, 8, 'face').catch(() => null);
}

/** Set who draws (the すがた stage once it's up), false: no 3D here, null: the level closed (every picture let go of). */
export function useShooter(s: Shoot | null | false): void {
  shoot = s || null;
  warmed = false;
  mode = s ? 'on' : s === false ? 'off' : 'wait';
  if (s) void pump();
  else shots.clear();
}

/** A tile on screen wants its picture (the return: it doesn't any more). */
export function want(key: string, look: PlayerLook, frame: PortraitFrame, px: number, order: number): () => void {
  const stop = shots.want(key, { look, frame, px }, order);
  if (shoot) queueMicrotask(pump);
  return stop;
}

/** A picture: its URL, null if none will be drawn (no 3D, the logic mode), undefined while it's on its way. Reactive. */
export function shotOf(key: string): string | null | undefined {
  void landed;
  if (mode === 'off') return null;
  return shots.get(key);
}

/** One IntersectionObserver per scroller, half a view ahead: `cb` says when `el` comes near view and leaves it. */
const watchers = new Map<Element | null, { io: IntersectionObserver; cbs: Map<Element, (near: boolean) => void> }>();
export function nearView(el: Element, cb: (near: boolean) => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    cb(true);
    return () => {};
  }
  const root = el.closest('.sheet-scroll');
  let w = watchers.get(root);
  if (!w) {
    const cbs = new Map<Element, (near: boolean) => void>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) cbs.get(e.target)?.(e.isIntersecting);
    }, { root, rootMargin: '50% 0px' });
    watchers.set(root, (w = { io, cbs }));
  }
  const ws = w;
  ws.cbs.set(el, cb);
  ws.io.observe(el);
  return () => {
    ws.io.unobserve(el);
    ws.cbs.delete(el);
    if (!ws.cbs.size) {
      ws.io.disconnect();
      watchers.delete(root);
    }
  };
}
