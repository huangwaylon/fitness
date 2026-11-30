// The tent's frames (engine.ts): drawn on demand, a frame only when something changed or moves (a walk, a piece
// popping in, a jiggle), at most FPS a second (world3d/pace.ts, the island's and the museum's), the moving switched
// pieces and a use's loop alone at the island's rest rate (12); nothing while still but the villagers' blinks. The
// first frame waits for the villagers' models and the programs in view (made a program a tick); once in and still,
// the rest made ready the same way (the warm-up). A resize drawn over at once (WebKit shows a cleared canvas).
import { Texture, type Mesh, type Object3D } from 'three';
import { FPS } from '#lib/store/frameRate.ts';
import { pacer } from '../world3d/pace.ts';
import { watchContext } from '../world3d/stage.ts';
import { blinkTimer, entryHold, frameLog, onShown, warmer } from '../rooms/roomCore.ts';
import { now, type Ctx } from './ctx.ts';

/** A switched piece's moving part, drawn this often a second while nothing else moves (docs/design.md "Frame rate":
 *  the island's rest, 12). */
const AMBIENT_FPS = 12;

export type Loop = ReturnType<typeof createLoop>;

/**
 * `step`: a frame's work before its draw (`t` now, `dt` ms since the last frame, 16 the first): whether it wants
 * another frame (`more`), or only the rest rate's (`ambient`); `moving`: what moves changes the shadows (the next
 * frame draws them again); `drawn`: after each frame drawn; `pending`: pieces still loading (the warm-up waits).
 */
export function createLoop(c: Ctx, d: { step: (t: number, dt: number) => { more: boolean; ambient: boolean }; moving: () => boolean; drawn: () => void; pending: () => number; ratio: () => number }) {
  const { renderer, scene, camera, noDraw } = c;
  let shadowPasses = 0, lastT3 = 0;
  /** The last frames' times (ms). */
  const drawnAt: number[] = [];
  const log = frameLog();
  // (the frames: a change's at the next display frame, at most FPS a second: world3d/pace.ts, the island's and the museum's)
  const pace = pacer((vsync) => frame(vsync));
  /** The first frame waits for the villagers' models (rooms/roomCore.ts entryHold). */
  const hold = entryHold(() => invalidate());
  function invalidate() {
    if (!c.disposed) pace.kick();
  }
  function frame(vsync = now()) {
    // (the first frame's programs made ready while it holds for the villagers too)
    if (c.disposed || (!log.frames && (!primed() || hold.holding(log.frames))) || !pace.due(vsync, FPS)) return;
    const t = now();
    const { more, ambient } = d.step(t, lastT3 ? Math.min(100, t - lastT3) : 16);
    if (c.shadowsDirty) {
      shadowPasses++;
      renderer.shadowMap.needsUpdate = true;
      c.shadowsDirty = false;
    }
    // pieces still popping change their shadows
    if (more && d.moving()) c.shadowsDirty = true;
    const ratio = d.ratio();
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    if (!noDraw) renderer.render(scene, camera);
    d.drawn();
    // the frame's own cost (the CPU side: three's work and the GL calls), for the budget checks; when it was (the
    // pace: stats().gap)
    log.drew(now() - t);
    drawnAt.push(t);
    if (drawnAt.length > 9) drawnAt.shift();
    lastT3 = t;
    if (more) invalidate();
    else {
      // the switched pieces moving, a use's loop alone: the room's ambient rate (the island's rest's), never the full one
      if (ambient && !document.hidden) pace.later(AMBIENT_FPS);
      blinkSoon();
    }
  }
  /** The scene drawn now, between frames: every resize of the canvas's buffer (setSize, setPixelRatio: a gesture's
   *  lighter pixel ratio, a turn of the phone) clears it, and WebKit shows the cleared canvas until the next draw (the
   *  museum's black flashes, 3928d20f), so a resize is drawn over in the same task. */
  function redraw() {
    if (c.disposed) return;
    if (c.shadowsDirty) (renderer.shadowMap.needsUpdate = true), (c.shadowsDirty = false), shadowPasses++;
    if (!noDraw) renderer.render(scene, camera);
  }

  // ---- the programs ahead: WebKit says a program is compiled (KHR_parallel_shader_compile) long before it is, and
  //      compiles every program made so far at the next query that waits on the GPU (a first use: 10-100 ms each). So
  //      each mesh's programs are made and first used (three's compile, getUniforms) one new program a timer tick, its
  //      textures uploaded with it. ----
  type Prog = { getUniforms(): unknown };
  const warmedTex = new WeakSet<Texture>();
  /** Up to the next new program among `meshes` (taken off its front): made, first used, the textures uploaded. */
  function primeNext(meshes: Object3D[]) {
    const n0 = renderer.info.programs?.length ?? 0;
    while (meshes.length && (renderer.info.programs?.length ?? 0) === n0) {
      const o = meshes.shift()!;
      if (!o.parent) continue;
      for (const m of renderer.compile(o, camera, scene)) {
        // (a see-through two-sided one is two programs, a side each: three's programs by key; one already in use
        // has its uniforms: at once)
        for (const p of (renderer.properties.get(m) as { programs?: Map<string, Prog> }).programs?.values() ?? []) p.getUniforms();
        for (const v of Object.values(m)) if (v instanceof Texture && !warmedTex.has(v)) (warmedTex.add(v), renderer.initTexture(v));
      }
    }
  }
  const meshesOf = (visible: boolean) => {
    const out: Object3D[] = [];
    scene[visible ? 'traverseVisible' : 'traverse']((n) => void ((n as Mesh).material && out.push(n)));
    return out;
  };
  // the first frame's: what's in view by then made ready a program a tick behind the door's black, so the frame only
  // draws (it compiled the shop's ~16 programs at once: 230-430 ms in the iOS Simulator, every entry, cold or warm;
  // now a step each, the dearest ~50 ms: a see-through one's; what arrives meanwhile is taken up too). Its shadow
  // pass's few depth programs are the frame's own (~40 ms the first time, ~12 after).
  let primeT: ReturnType<typeof setTimeout> | undefined, priming = false;
  const unprimed = (o: Object3D) => [(o as Mesh).material].flat().some((m) => m && !renderer.properties.has(m));
  function primed(): boolean {
    if (noDraw) return true;
    if (priming) return false;
    const list = meshesOf(true).filter(unprimed);
    if (!list.length) return true;
    priming = true;
    const step = () => {
      if (c.disposed) return;
      primeNext(list);
      // (the next after a frame is drawn: two back to back were one 65 ms gap)
      if (list.length) return void requestAnimationFrame(() => (primeT = setTimeout(step, 0)));
      priming = false;
      invalidate();
    };
    primeT = setTimeout(step, 0);
    return false;
  }

  // ---- the warm-up: what the room hasn't drawn yet made ready once it's in and still (the first person's ceiling
  //      and door, the edit mode's grid and footprints: in the scene, hidden), so turning them on compiles nothing:
  //      a program a tick (primeNext), only while no frame is wanted ----
  const warmUp = warmer(400, warm, () => !noDraw && !c.disposed);
  function warm() {
    if (c.disposed) return;
    if (document.hidden) return warmUp.hold();
    if (d.pending() || pace.queued() || !log.frames) return void warmUp.soon();
    const meshes = meshesOf(false);
    const step = () => {
      if (c.disposed) return;
      if (document.hidden) return warmUp.hold();
      if (pace.queued()) return warmUp.later(step, 100);
      primeNext(meshes);
      if (meshes.length) warmUp.later(step, 20);
    };
    step();
  }

  // the 3D villagers' blinks while the room is still: a timer to the next time a face changes (a blink's start or end,
  // a snore: villager3d nextBlink), a frame only when one did (a texture's offset); asked again after every frame (it
  // was a check 8 times a second)
  const blink = blinkTimer(blinks);
  function blinkSoon() {
    const t = now();
    let next = Infinity;
    if (!c.disposed) for (const w of c.villagers.values()) if (w.v3) next = Math.min(next, w.v3.nextBlink(t));
    blink.soon(next);
  }
  function blinks() {
    if (c.disposed) return;
    // (hidden: no timer till it's shown again, onVis; a frame coming: its own step shows the face, and asks again)
    if (document.hidden) return;
    if (pace.queued()) return blinkSoon();
    let changed = false;
    for (const w of c.villagers.values()) if (w.v3 && !w.path && !w.posing && w.v3.blink(now())) changed = true;
    if (changed) invalidate();
    else blinkSoon();
  }

  // (shown again: the faces' timer from now, a frame for what changed meanwhile)
  const offShown = onShown(() => {
    if (c.disposed) return;
    invalidate();
    blinkSoon();
    warmUp.resume();
  });
  // a lost context (iOS taking a backgrounded room's memory back): three restores what it can, drawn again once back
  const unwatchGL = watchContext(c.canvas, c.sh ? 'shop' : 'tent', () => {
    c.shadowsDirty = true;
    invalidate();
  });

  return {
    invalidate, redraw, hold, ready: log.ready,
    /** Frames drawn so far. */
    frames: () => log.frames,
    /** Every piece asked for is in: the warm-up soon. */
    settled: () => warmUp.soon(),
    stats: () => ({ frames: log.frames, shadows: shadowPasses, cost: log.cost.slice(), queued: pace.queued(),
      gap: drawnAt.length > 1 ? (drawnAt[drawnAt.length - 1] - drawnAt[0]) / (drawnAt.length - 1) : 0 }),
    /** The perf probe's (e2e/room-size-perf.spec.ts): ms a frame, the scene drawn `n` times back to back as it stands
     *  and the GPU drained (a 1 px read) once after; `shadows`: the shadow map drawn again each time too. */
    drawMs(n: number, shadows = false) {
      if (noDraw || c.disposed) return 0;
      const gl = renderer.getContext(), px = new Uint8Array(4), drain = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      drain();
      const t0 = now();
      for (let i = 0; i < n; i++) {
        if (shadows) renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
      }
      drain();
      return (now() - t0) / n;
    },
    dispose() {
      pace.stop();
      blink.clear();
      hold.dispose();
      clearTimeout(primeT);
      offShown();
      unwatchGL();
      warmUp.dispose();
    }
  };
}
