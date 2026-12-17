// The tent's room in 3D (docs/design.md "The tent"): three.js, loaded only when the tent opens (its own chunk). NH's
// main room (8 × 8 tiles, grid.ts) or another size (grid.ts Bounds: 4 × 4 to the long 8 × 16, the walls rebuilt round it) under NH's fixed, slightly top-down room camera and a warm interior light: the
// floor and three walls in NH's wallpaper and flooring, the furniture as the glTFs scripts/room-models.ts made, the
// villagers NH's own 3D models where they have one (villager3d/: the island's; walking, sitting, lying, a hop, their
// blinks), else billboards of their official renders, each with a soft round shadow. Drawn on demand: a frame only when something changed or moves (a walk, a
// piece popping in, a jiggle), nothing while still. Plain TS; the screen (TentRoom.svelte) drives it.
//
// Here the modules are wired round one shared state (ctx.ts), in the order their scene objects were always made:
// lighting.ts (the light, the lamps), roomShell.ts (floor, walls, a building's inside), pieces.ts (what stands in it),
// editing.ts (the edit mode's ghost, held pieces, warnings), effects.ts (plays, flourishes, uses), walkers.ts (the
// villagers), camera.ts (the view, the first person), picking.ts (taps), loop.ts (the frames); models.ts and
// textures.ts what they load.
import { Box3, Color, PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, type Mesh } from 'three';
import { FULL, rectOf, TILE, type Bounds } from './grid.ts';
import { lidK } from './lid.ts';
import { createUses } from './uses.ts';
import { releaseShared } from './pieceFx.ts';
import { releaseStandShared } from './standFx.ts';
import { endRenderer, makeRenderer } from '../world3d/stage.ts';
import { freeModel } from '../world3d/modelCache.ts';
import { roomScreen } from '../rooms/view.ts';
import { gazeOf } from '../rooms/lookAt.ts';
import { fpvOf, gpuMem } from '../rooms/roomCore.ts';
import { firstPerson as createFirstPerson } from '../rooms/firstPerson.ts';
import { furniture } from './models.ts';
import { WALL_H, midX, midZ, now, type Ctx } from './ctx.ts';
import { createLighting } from './lighting.ts';
import { createRoom } from './roomShell.ts';
import { createPieces } from './pieces.ts';
import { createEditing } from './editing.ts';
import { createEffects } from './effects.ts';
import { createWalkers } from './walkers.ts';
import { FOV, createCamera } from './camera.ts';
import { createPicking } from './picking.ts';
import { createLoop } from './loop.ts';
import type { Shell, Tent } from './types.ts';

export type { Pose, Shell, Tent, Who } from './types.ts';

export function createTent(canvas: HTMLCanvasElement, o: { shell?: Shell } = {}): Tent {
  const sh = o.shell ?? null;
  // (noDraw: the e2e's logic mode, testMode.ts: every frame runs, nothing is drawn)
  const { renderer, noDraw, dpr } = makeRenderer(canvas);
  renderer.shadowMap.enabled = !noDraw;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.background = new Color(0x2a1f17);
  const camera = new PerspectiveCamera(FOV, 1, 10, 2000);
  const screen = roomScreen(camera, canvas), { client, inView } = screen;
  /** The items this room has asked for, handed back on dispose. */
  const models = furniture.user();
  const c: Ctx = {
    canvas, renderer, noDraw, scene, camera, sh, model: models.load, invalidate: () => loop.invalidate(),
    disposed: false, shadowsDirty: true,
    bounds: FULL, floorRect: sh ? sh.rect : rectOf(FULL), Lx: 8 * TILE, Lz: 8 * TILE, wallH: sh?.h ?? WALL_H,
    walls: [], live: new Map(), villagers: new Map(), target: new Vector3(0, 0, 0), az: 0, lean: 0,
    nightN: 0, roomOn: true, fp: createFirstPerson(), fpWho: null, insets: { top: 0, bottom: 0 },
    cameraMoving: false, lookCam: false, stalled: new Set()
  };
  let drawn: (() => void) | null = null;
  const loop = createLoop(c, {
    step, moving: () => pieces.moving(), pending: () => pieces.loading(), ratio: () => cam.ratio(dpr),
    drawn: () => {
      drawn?.();
      lighting.seen();
    }
  });
  const lighting = createLighting(c, { dim: () => room.dim() });
  const room = createRoom(c, { keyOver: lighting.keyOver, ghostParts: () => edit.parts });
  /** What a piece used moves of itself (tent/uses.ts): a held piece, the bench's barbell, the stall's door, a canopy. */
  const uses = createUses(scene, camera, c.model, () => (c.shadowsDirty = true));
  const pieces = createPieces(c, { lights: lighting.lights, settled: loop.settled });
  const edit = createEditing(c, { placeRoot: pieces.placeRoot, unload: models.unload });
  const fx = createEffects(c, { uses, pieces, headPoint: (who) => walkers.headPoint(who) });
  const walkers = createWalkers(c, { hold: loop.hold, v3Lift: lighting.v3Lift, night: () => lighting.night(c.nightN), eyes: () => cam.eyes() });
  const cam = createCamera(c, { room, walkers, loop, tall: pieces.tall });
  const pick = createPicking(c, { screen, room, ghostRoot: edit.ghostRoot, eyes: cam.eyes });

  /** A frame's work, in its order (each module's step), before its draw (loop.ts). */
  function step(t: number, dt: number): { more: boolean; ambient: boolean } {
    let more = false;
    cam.noteMoved();
    if (pieces.step(t)) more = true;
    if (fx.stepSparks(t)) more = true;
    if (pieces.stepLids(t)) more = true;
    if (edit.step(t)) more = true;
    if (cam.step(t, dt)) more = true;
    if (lighting.fadeLights(dt)) more = true;
    const v = walkers.step(t, dt);
    if (v.more) more = true;
    if (fx.stepUses(t)) more = true;
    return { more, ambient: v.ambient || pieces.animated().size > 0 };
  }

  /** The room's size: its shell rebuilt, the camera's target its floor's middle, the framing fitted again. */
  function size(b: Bounds) {
    if (b.n === c.bounds.n) return;
    room.shell(b);
    c.target.set(midX(c), 0, midZ(c));
    pieces.tallOnes();
    cam.fit();
  }

  room.shell(FULL);
  cam.fit();
  lighting.night(0);
  loop.settled();

  const { villagers, live } = c;
  return {
    resize: cam.resize, still: cam.still, surfaces: room.surfaces, size, warn: edit.warn, pieces: pieces.pieces, hide: pieces.hide, held: edit.held,
    pick: pick.pick, wallAt: pick.wallAt, ghost: edit.ghost, onHeld: pick.onHeld, nudge: edit.nudge, flash: edit.flash, surfacePoint: pick.surfacePoint,
    grid: room.grid, bump: pieces.bump, room: lighting.room, pose: walkers.pose, night: lighting.night, villager: walkers.villager,
    firstPerson: cam.firstPerson, inView, onDrawn: (fn: (() => void) | null) => void (drawn = fn),
    look(dx, dy) {
      c.fp.look(dx, dy, canvas.clientWidth);
      c.invalidate();
    },
    lens(deg, snap) {
      c.fp.lens(deg, snap);
      c.invalidate();
    },
    faceCam(on) {
      c.lookCam = on;
      c.invalidate();
    },
    fpv: () => fpvOf(c.fp, camera),
    at: (who) => (villagers.get(who)?.pos.slice() as [number, number] | undefined) ?? null,
    npc: walkers.npc, follow: cam.follow,
    pieceTop: pieces.pieceTop, react: pieces.react, play: fx.play, spark: fx.spark, act: fx.act,
    playing: (who) => villagers.get(who)?.play?.fam ?? null,
    played: (who) => villagers.get(who)?.played ?? null,
    reaction: (id) => live.get(id)?.re?.move ?? null,
    sparking: fx.sparking,
    acting: (who) => villagers.get(who)?.act?.a ?? null,
    stand: fx.stand,
    fx(id) {
      const l = live.get(id);
      return l?.fx ? { on: l.fx.on, moving: pieces.animated().has(id), glow: l.fx.glow.length } : null;
    },
    put: walkers.put,
    model: (who) => (villagers.get(who)?.v3 ? villagers.get(who)!.look.person.key : null),
    v3(who) {
      const w = villagers.get(who), v = w?.v3;
      if (!v) return null;
      const b = new Box3(), m = new Box3(), at = v.group.position;
      v.group.updateMatrixWorld(true);
      v.group.traverse((n) => {
        const sm = n as Mesh & { isSkinnedMesh?: boolean; computeBoundingBox(): void; boundingBox: Box3 | null };
        if (!sm.isSkinnedMesh || !sm.visible) return;
        sm.computeBoundingBox();
        b.union(m.copy(sm.boundingBox!).applyMatrix4(sm.matrixWorld));
      });
      const hb = v.head()?.getWorldPosition(new Vector3());
      return { gaze: gazeOf(v, camera.position), state: v.state(), box: [[b.min.x - at.x, b.min.y - at.y, b.min.z - at.z], [b.max.x - at.x, b.max.y - at.y, b.max.z - at.z]], at: [at.x, at.y, at.z], head: hb ? [hb.x, hb.y, hb.z] : null, yaw: w!.yaw };
    },
    walk: walkers.walk, walking: (who) => !!villagers.get(who)?.path, face: walkers.face,
    upIn: (who) => Math.max(0, (villagers.get(who)?.upAt ?? 0) - now()),
    use: (id) => uses.state(id), hidden: (who) => c.stalled.has(who),
    lid: (id) => ((l) => (l ? lidK(l.run, now()) : null))(live.get(id)?.lid), hop: walkers.hop, headPoint: walkers.headPoint, hit: pick.hit, floorAt: pick.floorAt, client,
    orbit: cam.orbit, zoom: cam.zoom, pinch: cam.pinch, fling: cam.fling, resetView: cam.resetView, isDefault: cam.isDefault, moving: cam.moving, centre: () => cam.centre(client),
    loading: pieces.loading,
    stats: () => {
      const s = loop.stats();
      return { frames: s.frames, shadows: s.shadows, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr: renderer.getPixelRatio(), cost: s.cost, queued: s.queued,
        mem: gpuMem(renderer), models: furniture.stats(), lamps: lighting.lamps(), lampsWanted: lighting.lampsWanted(), moving: pieces.animated().size,
        settling: pieces.moving(), gap: s.gap };
    },
    drawMs: loop.drawMs,
    ready: loop.ready,
    pause: loop.pause,
    dispose() {
      // (once: a second call ended an ended renderer, and the room's failure path may follow its own)
      if (c.disposed) return;
      c.disposed = true;
      loop.dispose();
      screen.dispose();
      cam.dispose();
      edit.dispose();
      fx.dispose();
      for (const w of villagers.values()) w.v3?.dispose();
      for (const l of live.values()) l.fx?.dispose();
      const seen = new Set<object>();
      freeModel(scene, false, seen);
      // the models it asked for, at once, and handed back
      models.release(seen);
      room.release(seen);
      walkers.dispose();
      releaseShared();
      releaseStandShared();
      endRenderer(renderer);
      live.clear();
      villagers.clear();
    }
  };
}
