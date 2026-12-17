// The museum's warm-up: what isn't on screen yet made ready once everything is in: its textures up a few at a time and
// its programs compiled, so a wing's first sight is no hitch (its hundred-odd critters' textures at once: ~100 ms).
import type { Material, Mesh, MeshLambertMaterial, Object3D, Texture } from 'three';
import { pollReady } from '../world3d/warmup.ts';
import { warmer } from '../rooms/roomCore.ts';
import type { WallMesh } from './walls.ts';
import type { Ctx, Exhibit, Screen } from './types.ts';

/** `pending` the models still loading, `retired` the exhibits taken down but not yet disposed (disposed once a compile
 *  that had their programs is done), `fadeOf` a screen's fade (cutaway.ts), `off` nothing drawn for now (hidden, or
 *  under a sheet: rooms/frameLoop.ts). */
export function museumWarmup(c: Ctx, walls: readonly WallMesh[], retired: Exhibit[], fadeOf: (sc: Screen) => number, pending: () => number, off: () => boolean) {
  const { renderer, scene, camera, exhibits, alive } = c;
  /** Textures sent to the GPU, and those waiting (in order). A scan (warm, 250 ms after the last ask: soon) only
   *  adds to the queue; the queue's own chain (stepT, never cleared by a new ask) sends 8 every 32 ms and marks each
   *  sent only once it is (one whose image isn't in yet waits for its load's ask), then compiles. An ask mid-way (a
   *  model in, a visitor, a wing rebuilt) used to kill the chain with the rest of its textures already marked, which
   *  then uploaded mid-frame at first sight. */
  const warmed = new WeakSet<Texture>(), warmQ = new Set<Texture>();
  let stepT: ReturnType<typeof setTimeout> | undefined;
  /** The compile poll's cancel (warmup.ts pollReady). */
  let stopCompile = () => {};
  /** A warm-up is due or under way (the e2e's: the programs settled once it's done). */
  let warming = false;
  // (a little after the last model: its exhibit's meshes made from it; hidden mid-way: taken up again when shown)
  const warmUp = warmer(250, warm, () => !c.noDraw && alive());
  function warm() {
    const loading = pending();
    if (!alive() || loading) return void (warming = !!loading);
    if (off()) return warmUp.hold();
    scene.traverse((n) => {
      const ms = (n as Mesh).material;
      if (!ms) return;
      for (const m of Array.isArray(ms) ? ms : [ms]) for (const t of [(m as MeshLambertMaterial).map, (m as MeshLambertMaterial).emissiveMap, (m as MeshLambertMaterial).aoMap, (m as MeshLambertMaterial).lightMap]) {
        if (t && !warmed.has(t)) warmQ.add(t);
      }
    });
    if (stepT === undefined) warmStep();
  }
  function warmStep() {
    stepT = undefined;
    if (!alive()) return;
    // (the rest when shown: the queue kept)
    if (off()) return warmUp.hold();
    let n = 0;
    for (const t of warmQ) {
      warmQ.delete(t);
      // (its image not in yet: its load asks again)
      if (t.version === 0) continue;
      renderer.initTexture(t);
      warmed.add(t);
      if (++n === 8) break;
    }
    if (warmQ.size) stepT = setTimeout(warmStep, 32);
    else warmCompile();
  }
  /** The programs compiled: every room's (each built shown for it, so walking into one compiles nothing), solid and
   *  dithered (the walls' and the fish's fades, alphaHash). The dither is set only for the compile's span, in the same
   *  task: never left on a shared material (the art packs', kept across visits) nor seen by a frame. */
  function warmCompile() {
    const hashed = (on: boolean) => {
      for (const wm of walls) if (wm.fade === 0 || wm.fade === 1) for (const m of wm.mats) (m.alphaHash = on), (m.needsUpdate = true);
      for (const e of exhibits) {
        e.dither?.(on);
        for (const sc of e.screens ?? []) if (fadeOf(sc) === 1) for (const o of sc.objs) o.traverse((n) => {
          for (const m of ([] as Material[]).concat((n as Mesh).material ?? [])) (m.alphaHash = on), (m.needsUpdate = true);
        });
      }
    };
    // (three's compileAsync, its poll ours: three's throws in a timer once a material it waits on is disposed, the
    // room left or a fish's hour over, and never settles)
    stopCompile();
    // (those taken down by now go once this compile is done: their programs were there for it)
    const going = retired.slice();
    const shown: Object3D[] = [];
    scene.traverse((n) => void (!n.visible && (shown.push(n), (n.visible = true))));
    const compiling = renderer.compile(scene, camera);
    hashed(true);
    for (const m of renderer.compile(scene, camera)) compiling.add(m);
    // (solid again: each material keeps both programs, so the next frame switches back without compiling)
    hashed(false);
    for (const n of shown) n.visible = false;
    stopCompile = pollReady(compiling, (m) => {
      const p = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
      return !p || p.isReady();
    }, () => {
      warming = false;
      for (const e of going) {
        const i = retired.indexOf(e);
        if (i >= 0) (retired.splice(i, 1), e.dispose());
      }
    });
  }
  return {
    /** A warm-up soon (a model in, an exhibit up or down). */
    soon() {
      if (warmUp.soon()) warming = true;
    },
    warming: () => warming,
    /** Shown again: the warm-up taken up. */
    resume: () => warmUp.resume(),
    dispose() {
      warmUp.dispose();
      clearTimeout(stepT);
      stopCompile();
    }
  };
}
