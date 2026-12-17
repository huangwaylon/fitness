// What a new material needs before its first draw, done ahead over frames: its programs
// linked (KHR_parallel_shader_compile: off the main thread), each new program's first use primed (three's
// getUniforms: a sync ACTIVE_UNIFORMS read that waits for the GPU process to drain everything queued before it), and
// its textures uploaded (renderer.initTexture: the image's upload and its mipmaps), a budget a frame. Drawn at once,
// the island's ~50 models did all of it in one frame: 255-533 ms in the iOS Simulator, the island frozen as it
// appeared (~180 uploads, ~36 MB with mips, queued ahead of each program's sync read). Here each step primes first,
// with the GPU's queue near empty (the last frame's work done), then uploads up to its budget; the engine holds back
// what uses a material still waiting (hold.ts) and draws it all in one frame once none is.
//   And the held meshes' geometry (its vertex and index buffers), a budget a step too (`send`: hold.ts draws it under a
// 0-px scissor): sent at the reveal, ~150 geometries made that frame the launch's longest (iOS Simulator 12-16: 14-38 ms of
// its script, then the main thread blocked till the GPU process had them, free 64-93 ms after the frame began).
import { Texture, type BufferGeometry, type Material, type WebGLRenderer } from 'three';
import { mapsOf } from './release.ts';

/** A step's uploads at most: this many pixels (the textures' own; 512² is 0.26 MPx) and this long (ms) on the main
 *  thread, and at least one. */
export const UPLOAD_PX = 1_500_000;
const UPLOAD_MS = 10;
/** A step's geometry at most: this many bytes of buffers (at least one). */
export const GEO_BYTES = 6_000_000;
/** And at most this many textures and geometries a step, as the device keeps up: its count halved after a step whose
 *  frame ran past SLOW_MS (the main thread blocked till the GPU process had the last step's uploads: compressed
 *  textures, counted by their bytes, fit 60-80 in UPLOAD_PX, a 70-100 ms frame in the iOS Simulator, 12-16), grown by
 *  half after a quick one (nextBudget); a desktop's GPU never slows, its steps as many as before. */
export const STEP_N = { start: 24, min: 8, max: 512 } as const;
/** A step's frame past SLOW_MS: its count halved; under QUICK_MS: half again as many; between, kept (no swing step to step). */
export const SLOW_MS = 50, QUICK_MS = 40;

/** The next step's count after one that began `sinceMs` after the last (Infinity: the first, or after a pause). */
export function nextBudget(n: number, sinceMs: number): number {
  if (!(sinceMs < WAIT_MAX_MS)) return n;
  if (sinceMs > SLOW_MS) return Math.max(STEP_N.min, Math.floor(n / 2));
  if (sinceMs < QUICK_MS) return Math.min(STEP_N.max, Math.ceil(n * 1.5));
  return n;
}
/** A step's program primes at most this long (ms; at least one). */
const PRIME_MS = 10;
/** A material waiting longer than this (ms: a program that never reports linked) is let go of: drawn, three's own
 *  first use then, never held back for good. */
export const WAIT_MAX_MS = 3000;

type Prog = { isReady(): boolean; getUniforms(): unknown; program?: unknown };
type Props = WebGLRenderer['properties'];

/** A step of the museum's compile poll (ms). */
const POLL_MS = 40;
/** Poll `waiting` (the materials a compile started) every POLL_MS, each let go of once `ready`, then `done()`: when
 *  none waits, or WAIT_MAX_MS on (a program that never reports linked: no timer for good, and the e2e's "programs
 *  settled" ends). The cancel. */
export function pollReady<T>(waiting: Set<T>, ready: (m: T) => boolean, done: () => void, now = () => performance.now()): () => void {
  const t0 = now();
  let t: ReturnType<typeof setTimeout> | undefined;
  const poll = () => {
    for (const m of waiting) if (ready(m)) waiting.delete(m);
    if (waiting.size && now() - t0 < WAIT_MAX_MS) t = setTimeout(poll, POLL_MS);
    else done();
  };
  poll();
  return () => clearTimeout(t);
}

/** The textures a material draws (release.ts mapsOf: its maps and its userData's), and a shader material's uniforms'. */
export function texturesOf(m: Material): Texture[] {
  const out = new Set<Texture>();
  mapsOf(m, out);
  const u = (m as { uniforms?: Record<string, { value: unknown }> }).uniforms;
  if (u) for (const x of Object.values(u)) if (x?.value instanceof Texture) out.add(x.value);
  return [...out];
}

/** A texture three would upload on its next use: its image is in (a version) and not yet on this renderer's GPU. */
function unsent(props: Props, t: Texture): boolean {
  return t.version > 0 && !(t as { isRenderTargetTexture?: boolean }).isRenderTargetTexture && (props.get(t) as { __version?: number }).__version !== t.version;
}

/** A texture's upload in pixels' worth: an image's own (decoded, sent as RGBA, its mipmaps made on the GPU), a
 *  compressed one's mip levels' bytes over RGBA's 4 (sent as they are: no decode, no mipmap pass; ASTC 4x4 is a byte
 *  a pixel). Counted by pixels alone, the island's ~210 KTX2s (~8 MPx) took 5-6 steps, one a 30 fps frame: the
 *  launch's `msLink` (desktop WebKit: 160 ms from the models in to the island whole, 4 ms of uploads a step). */
export function pixels(t: Texture): number {
  const mips = (t as { isCompressedTexture?: boolean; mipmaps?: { data?: ArrayBufferView }[] }).isCompressedTexture ? (t as { mipmaps?: { data?: ArrayBufferView }[] }).mipmaps : null;
  if (mips?.length) return Math.max(1, mips.reduce((n, m) => n + (m.data?.byteLength ?? 0), 0) / 4);
  const i = t.image as { width?: number; height?: number } | null;
  return Math.max(1, (i?.width ?? 1) * (i?.height ?? 1));
}

/** A geometry's buffers in bytes: its attributes' (morphs' too) and its index. */
export function geometryBytes(g: BufferGeometry): number {
  let n = g.index?.array.byteLength ?? 0;
  for (const a of Object.values(g.attributes)) n += (a as { array?: ArrayBufferView }).array?.byteLength ?? 0;
  for (const l of Object.values(g.morphAttributes)) for (const a of l) n += (a as { array?: ArrayBufferView }).array?.byteLength ?? 0;
  return n;
}

/** The materials waiting, and a step for them; `send` uploads geometries' buffers, false when it can't yet (none: they
 *  go at their first draw). */
export function createWarmup(renderer: Pick<WebGLRenderer, 'properties' | 'initTexture'>, now = () => performance.now(), send?: (gs: BufferGeometry[]) => boolean) {
  const props = renderer.properties;
  /** Waiting, since when (ms), its textures (read once, as it's added) and whether it's ready now (held back still
   *  till all are). */
  const waiting = new Map<Material, { at: number; texs: Texture[]; ok: boolean }>();
  /** Programs compiled ahead (what's waited for to link: a material's others, an old light setup's, aren't drawn),
   *  those not used yet (their first use to prime: every other program has had it, in a frame), and textures tried
   *  (one that won't upload is never waited for again). */
  const ahead = new WeakSet<object>(), unused = new WeakSet<object>(), tried = new WeakSet<Texture>();
  /** Held meshes' geometries to send (since when), and those sent (a geometry shared by many, sent once). */
  const geos = new Map<BufferGeometry, number>(), sent = new WeakSet<BufferGeometry>();
  /** This device's count a step now, and when the last step began. */
  let cap: number = STEP_N.start, lastAt = -Infinity;
  /** The programs a material's draw waits on: its current one, and those compiled ahead for it (a two-sided one's both). */
  const programs = (m: Material): Prog[] => {
    const p = props.get(m) as { programs?: Map<string, Prog>; currentProgram?: Prog };
    return [...(p.programs?.values() ?? [])].filter((x) => x === p.currentProgram || ahead.has(x));
  };
  // (none: the material was let go of meanwhile; a program deleted, likewise: nothing to wait for)
  const linked = (ps: Prog[]) => ps.every((p) => p.program === undefined || p.isReady());
  const ready = (m: Material, texs: Texture[]) => {
    const ps = programs(m);
    return linked(ps) && !ps.some((p) => unused.has(p) && p.program !== undefined) && texs.every((t) => tried.has(t) || !unsent(props, t));
  };
  return {
    /** Materials just compiled (renderer.compile's) and the programs that compile made: those not ready wait. */
    add(ms: Iterable<Material>, made: Iterable<object>) {
      for (const p of made) ahead.add(p), unused.add(p);
      const t = now();
      for (const m of ms) {
        if (waiting.has(m)) continue;
        const texs = texturesOf(m);
        if (!ready(m, texs)) waiting.set(m, { at: t, texs, ok: false });
      }
    },
    /** Geometries of meshes held back: sent a budget a step while the rest is made ready, never waited for (what's left
     *  goes at the reveal, as before: held for it, a desktop's reveal came a 30 fps frame later). */
    addGeometry(gs: Iterable<BufferGeometry>) {
      if (!send) return;
      const t = now();
      for (const g of gs) if (!sent.has(g) && !geos.has(g)) geos.set(g, t);
    },
    has: (m: Material) => waiting.has(m),
    /** `m` ready to draw: not waiting, or its programs linked and primed and its textures up. */
    ready: (m: Material) => {
      const w = waiting.get(m);
      return !w || w.ok || ready(m, w.texs);
    },
    size: () => waiting.size + geos.size,
    /** The count a step now (STEP_N). */
    cap: () => cap,
    clear: () => (waiting.clear(), geos.clear()),
    /** A step: the linked programs' first use, then uploads up to the budget. True: none waits now (what was held
     *  back is drawn together). `keep`: all of it stays held even when ready (more is still to join it: the launch's
     *  first placing, engine.ts). */
    step(keep = false): boolean {
      let t0 = now(), any = false;
      // (while the launch's models come in, never more than it had: bigger steps then put `loaded` ~40 ms later)
      const next = nextBudget(cap, t0 - lastAt);
      cap = keep ? Math.min(cap, next) : next;
      lastAt = t0;
      prime: for (const m of waiting.keys()) {
        const ps = programs(m);
        if (!linked(ps)) continue;
        for (const p of ps) {
          if (!unused.has(p) || p.program === undefined) continue;
          if (any && now() - t0 > PRIME_MS) break prime;
          p.getUniforms();
          unused.delete(p);
          any = true;
        }
      }
      t0 = now();
      let px = 0, n = 0;
      any = false;
      upload: for (const { texs } of waiting.values())
        for (const t of texs) {
          if (tried.has(t) || !unsent(props, t)) continue;
          if (any && (px + pixels(t) > UPLOAD_PX || n >= cap || now() - t0 > UPLOAD_MS)) break upload;
          renderer.initTexture(t);
          tried.add(t);
          px += pixels(t);
          n++;
          any = true;
        }
      if (geos.size && send) {
        const out: BufferGeometry[] = [];
        let bytes = 0;
        for (const g of geos.keys()) {
          const b = geometryBytes(g);
          if (out.length && (bytes + b > GEO_BYTES || out.length >= cap)) break;
          out.push(g);
          bytes += b;
        }
        if (send(out)) for (const g of out) geos.delete(g), sent.add(g);
      }
      const t = now();
      let all = true;
      for (const [m, w] of waiting) all &&= (w.ok ||= ready(m, w.texs) || t - w.at > WAIT_MAX_MS);
      if (all && keep) return false;
      if (all) waiting.clear(), geos.clear();
      return all;
    }
  };
}
