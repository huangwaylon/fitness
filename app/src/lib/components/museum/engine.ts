// The museum in 3D (docs/design.md "The museum"): three.js, loaded only when the museum opens (its own chunk). NH's
// museum on one floor (plan.ts): the entrance hall (its stone floor, NH's lobby brick, its red runner, the
// owl's medallion, Blathers at his desk), the bug garden to the left (garden.ts), the aquarium to the right (its tanks:
// aquarium.ts, the sea creatures' tanks in it: seaLife.ts), the fossils' three rooms and the gallery's two behind the hall
// (fossilWing.ts, gallery.ts), a plaque over each doorway. NH's floors and walls (scripts/world3d-models.ts
// --museum: static/room/museum/tex/), lit warm. The camera is the rooms' (tent/engine.ts): NH's steep view, a drag turns
// it, a pinch zooms; here each room framed for the phone (camera.ts), following my villager, and a wall between it and
// my villager is cut away.
// The villagers are NH's own 3D models (villager3d/), walking as in the rooms. Drawn on demand: the full rate while
// something moves (a walk, the camera), the exhibits' ambient rate (30 a second) while only they do, and nothing while
// nothing on screen does. Plain TS; the screen (MuseumRoom.svelte) drives it.
// Here: the wiring, the camera, the room drawn (one at a time, changed inside a dip), night, the frame loop and the
// engine's face. Its parts: kit.ts (textures, models), lighting.ts, shell.ts and walls.ts (what the rooms are made of),
// bakeFloors.ts (the floors' light, what stands on them), walkers.ts (the villagers, the eye), cutaway.ts, taps.ts,
// warm.ts (the warm-up); types.ts the shapes.
import { Color, Frustum, Matrix4, PerspectiveCamera, Scene, Vector3, type Mesh, type Sphere } from 'three';
import { cubicOut, wrapAngle } from '#lib/math.ts';
import { DPR_MOVING, endRenderer, makeRenderer, watchContext } from '../world3d/stage.ts';
import { FPS } from '#lib/store/frameRate.ts';
import { pacer } from '../world3d/pace.ts';
import { HOME_MS, PITCH_MAX, PITCH_MIN, along, atAim, orbitAt, roomScreen, roomView, type Insets } from '../rooms/view.ts';
import { blinkTimer, entryHold, fpvOf, frameLog, onShown } from '../rooms/roomCore.ts';
import { firstPerson as createFirstPerson } from '../rooms/firstPerson.ts';
import { ENTRANCE, HALL_H, ROOMS, WING_H, boundsOf, roomHeld, roomIdAt, roomOf, wingOfRoom, type Pt, type RoomId } from './plan.ts';
import { LOOK, PORTAL } from './look.ts';
import { FOV, PITCH, enter, follow, framingOf, type Framing } from './camera.ts';
import { DIP_MS } from './hud.ts';
import { museumKit } from './kit.ts';
import { museumLights } from './lighting.ts';
import { buildShell } from './shell.ts';
import { floorBake } from './bakeFloors.ts';
import { museumWalkers, spotOf } from './walkers.ts';
import { museumCutaway } from './cutaway.ts';
import { museumTaps } from './taps.ts';
import { museumWarmup } from './warm.ts';
import type { Ctx, Exhibit, Museum, Who } from './types.ts';
import '#lib/i18n/sheets.ts';
/** The exhibits' rate (a second) while only they move; no finger on the room for REST_MS (the island's rest:
 *  world3d/engine.ts), REST_FPS: the battery and the phone's heat at rest. */
const AMBIENT = 30, REST_MS = 2500, REST_FPS = 15;

const now = () => performance.now();
/** The top of the tallest thing in the museum (the hall's cornice): the near plane comes down to just over it. */
const TOP = 70;

export function createMuseum(canvas: HTMLCanvasElement, o: { base: string; world: string }): Museum {
  const { renderer, noDraw, dpr: dprFull } = makeRenderer(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 4, 3000);
  const screen = roomScreen(camera, canvas), { client, inView } = screen;
  let insets: Insets = { top: 0, bottom: 0 };
  let disposed = false;
  /** The first-person view (rooms/firstPerson.ts), at the followed villager's eyes. */
  const fp = createFirstPerson();
  /** The room drawn (only it: its shell, its exhibits, who's in it), whose villager the camera follows (mine). */
  let cur: RoomId = 'hall', followed: Who = 'A';
  const disposables: { dispose(): void }[] = [];
  /** The exhibits (each drawn only in its room). */
  const exhibits: Exhibit[] = [];
  const c: Ctx = {
    scene, camera, renderer, fp, noDraw, disposables, exhibits, invalidate: () => invalidate(), warmSoon: () => warmSoon(), alive: () => !disposed, room: () => cur, followed: () => followed
  };
  const lights = museumLights(c);
  const { relight, lookNow } = lights;

  // ---- what the rooms are made of ----
  const kit = museumKit(c, o.base, o.world);
  const sh = buildShell(c, kit, lights);
  const { walls } = sh;
  showRoom();

  // ---- the exhibits ----
  const bake = floorBake(c, sh, lights.baked, () => log.frames > 0);
  const { standing, rebake } = bake;
  function exhibit(e: Exhibit) {
    // (one built after the room was left: the exhibits' chunk landing late)
    if (disposed) return e.dispose();
    // (one that reads the others' places framed after them all: the NEW tags over a fish as it is this frame)
    const k = e.late ? -1 : exhibits.findIndex((x) => x.late);
    if (k < 0) exhibits.push(e);
    else exhibits.splice(k, 0, e);
    // (its screens looked at afresh)
    cutaway.changed(true);
    scene.add(e.group);
    rebake(e.room);
    e.night(lights.night);
    invalidate();
    // (a rebuilt wing's models are cached: no load to wait for, so its materials are warmed from here)
    warmSoon();
  }
  /** Exhibits taken down but not yet disposed: their materials hold their programs (three frees a program with its last
   *  material) until the warm-up has compiled their successor's, which then finds them made: a wing rebuilt with a new
   *  find while one is inside compiled every program afresh in a frame. */
  const retired: Exhibit[] = [];
  function drop(e: Exhibit) {
    const i = exhibits.indexOf(e);
    if (i < 0) return;
    exhibits.splice(i, 1);
    cutaway.changed();
    e.group.removeFromParent();
    if (noDraw) e.dispose();
    else retired.push(e);
    rebake(e.room);
    invalidate();
    warmSoon();
  }
  relight();

  // ---- the villagers (walkers.ts) ----
  const log = frameLog();
  /** The first frame waits for the villagers' models (rooms/roomCore.ts entryHold). */
  const hold = entryHold(() => invalidate());
  /** The villagers' heads turned to the camera (rooms/lookAt.ts; never at the eyes). */
  let lookCam = false;
  const walkers = museumWalkers(c, hold, () => lookCam, () => standing);
  const { villagers, place } = walkers;
  const mine = () => villagers.get(followed);

  // ---- the camera: NH's room view, each room framed for the phone (camera.ts: its view's width, the target's range in
  //      it, a dead zone either side), following my villager ----
  const DEF = { az: 0, pitch: (PITCH * Math.PI) / 180, k: 1 };
  const K_MIN = 0.45, K_MAX = 1.8;
  const view = { ...DEF };
  const target = new Vector3(ENTRANCE[0], 8, ENTRANCE[1]);
  /** Where the camera means to look (camera.ts follow: still while my villager is within the dead zone), the target
   *  eased toward it. */
  let goal: Pt = [...ENTRANCE];
  let baseD = 400, shiftY = 0;
  let easing: { from: typeof DEF; t0: number } | null = null;
  let gesturing = false;
  /** A finger's last on the room (a drag, a pinch, a tap, the first person's look): the exhibits' rest after REST_MS. */
  let lastInput = now();
  const touched = () => void (lastInput = now());
  /** The camera's tuning (the dev hook's): a view width a room, a pitch for all. */
  const camTune: { viewW: Partial<Record<RoomId, number>>; pitch?: number } = { viewW: {} };
  /** The room drawn's framing on this screen. */
  let framed: Framing = framingOf('hall');
  function frameRoom() {
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
    framed = framingOf(cur, { W, H, top: insets.top, bottom: insets.bottom }, { viewW: camTune.viewW[cur], pitch: camTune.pitch });
    baseD = Math.min(900, Math.max(180, framed.d));
  }
  function fit() {
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
    // (only a new size: setting the canvas's width clears it even to the same value, and the ResizeObserver's first
    // look, the same size, came before the first frame drew: museum.spec's "never blank", 2 in 10)
    const pr = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(W * pr) || canvas.height !== Math.floor(H * pr)) renderer.setSize(W, H, false);
    camera.aspect = W / H;
    const bandH = Math.max(0.3 * H, H - insets.top - insets.bottom);
    frameRoom();
    shiftY = H / 2 - (insets.top + bandH / 2);
    offset();
    aim();
    // (setSize cleared the canvas: drawn again now, not at the next due frame; see draw)
    if (log.frames) draw();
    invalidate();
  }
  /** The two-finger pan (rooms/view.ts roomView), its range the room drawn: its floor and its walls' tops. */
  const rview = roomView(camera, canvas, {
    mix: () => fp.mix, shiftY: () => shiftY, insets: () => insets, dprMoving: DPR_MOVING, wake: () => invalidate(),
    corners: () => {
      const b = boundsOf(cur), h = cur === 'hall' ? HALL_H : WING_H;
      return [[b.x0, 0, b.z0], [b.x1, 0, b.z0], [b.x0, 0, b.z1], [b.x1, 0, b.z1], [b.x0, h, b.z0], [b.x1, h, b.z0], [b.x0, h, b.z1], [b.x1, h, b.z1]];
    }
  });
  const { pan, offset } = rview;
  /** Where the room's camera is (before the first person's glide moves it): the cutaway's, so the walls it cut stay
   *  cut all the way down to the eyes. */
  const orbitPos = new Vector3();
  const cutaway = museumCutaway(c, sh, orbitPos, target, () => view.az, () => {
    const me = mine();
    return me && spotOf(me);
  });
  function aim() {
    const d = baseD * view.k;
    orbitAt(camera, target, view.az, view.pitch, d);
    // the depth range only as deep as the museum: the near plane just over its tallest top (everything lies below the
    // camera, at least ~its drop away in depth), the far one past its farthest corner; at the default view ~40× the
    // depth buffer's precision of a fixed near of 4, so floors and what lies on them never fight. At the eyes (the
    // first person's glide toward them) the near plane comes in to a unit, the far one still past every corner
    camera.far = d + 700;
    orbitPos.copy(camera.position);
    fp.apply(camera, FOV, Math.max(4, 0.8 * (camera.position.y - TOP)), target);
    cutaway.cut();
  }
  /** The camera on my villager at (x, z) at once (a room entered, a put): as near as the room's framing lets. */
  function snapCamera(x: number, z: number) {
    frameRoom();
    goal = enter(framed, [x, z]);
    target.set(goal[0], 8, goal[1]);
    aim();
  }

  // ---- the room drawn: the one my villager is in (held a band past a doorway, a while between changes), changed
  //      inside a dip of the screen to its colour (the screen's: onDip), never on a put (at once: the e2e's) ----
  const SWAP_BAND = 10, SWAP_GAP = 400;
  let held: RoomId = 'hall', swapAt = -Infinity, dipT: ReturnType<typeof setTimeout> | undefined, dipping = false;
  let onDip: ((color: string | null) => void) | null = null;
  /** Only the room one is in shown: its shell, its walls, its exhibits (frame), its look. */
  function showRoom() {
    sh.show(cur, fp.mix > 0, lookNow().bg);
  }
  /** Into room `w` now: its look, its shell, the camera on my villager there at once (`gap`: the next change only a
   *  while after). */
  function toRoom(w: RoomId, gap = true) {
    clearTimeout(dipT);
    if (dipping) onDip?.(null);
    dipping = false;
    if (w === cur) return;
    cur = w;
    cutaway.changed();
    // (the pan with the old room's framing: the new one's from NH's, as its camera is)
    pan.clear();
    offset();
    if (gap) swapAt = now();
    relight();
    showRoom();
    const me = mine();
    if (me) snapCamera(...spotOf(me));
    else frameRoom();
    snapWalls = true;
    invalidate();
  }
  /** Through a doorway: the screen dips to the room's colour, the room changes inside the dip, then it lifts. */
  function dip() {
    dipping = true;
    onDip?.(`#${new Color(LOOK[wingOfRoom(held)].bg).lerp(new Color(PORTAL[wingOfRoom(held)]), 0.45).getHexString()}`);
    dipT = setTimeout(() => {
      if (disposed) return;
      dipping = false;
      // (turned back inside the dip: no change, and no other dip straight after this one)
      if (held !== cur) toRoom(held);
      else swapAt = now();
      onDip?.(null);
    }, DIP_MS);
  }

  // ---- night (the garden's glass goes dark, the lamps warmer) ----
  function night(n: number) {
    lights.night = Math.max(0, Math.min(1, n));
    // (the lamps take over: look.ts lookAt)
    relight();
    sh.nightGlass(lights.night);
    for (const e of exhibits) e.night(lights.night);
    invalidate();
  }

  // ---- taps (taps.ts) ----
  const taps = museumTaps(c, screen, villagers, sh, () => standing);

  // ---- the first person's eye: my villager's (walkers.ts eyeOf) ----
  function firstPerson(on: boolean, snap = false) {
    if (on === fp.on) return;
    const w = mine();
    // (back out of its eyes, it faces where it looked)
    if (!on && w) (w.yaw = fp.yaw), (w.posing = true);
    fp.set(on, now(), w?.yaw ?? Math.PI, snap);
    invalidate();
  }

  // ---- the warm-up (warm.ts) ----
  const warmup = museumWarmup(c, walls, retired, (sc) => cutaway.stateOf(sc).fade, kit.pending);
  function warmSoon() {
    warmup.soon();
  }

  // (shown again: a frame for what changed meanwhile, the warm-up taken up)
  const offShown = onShown(() => {
    if (disposed) return;
    invalidate();
    warmup.resume();
  });
  // a lost context (iOS taking a backgrounded room's memory back): three restores what it can, drawn again once back
  const unwatchGL = watchContext(canvas, 'museum', () => {
    invalidate();
  });

  // ---- the frame loop ----
  const frustum = new Frustum(), projScreen = new Matrix4();
  let lastT = 0, ambientOn = 0;
  /** The last frame's view, rounded (frame: whether the camera moved): its angles and zoom to 4 places, its target 2. */
  const camRev = new Float64Array(5).fill(NaN);
  let snapWalls = true;
  // (the frames: a change's at the next display frame, the exhibits' alone at the ambient rate: world3d/pace.ts)
  const pace = pacer(frame);
  function invalidate() {
    if (!disposed) pace.kick();
  }
  const seen = (sp: Sphere) => frustum.intersectsSphere(sp);
  /** The scene drawn (`draws`: each time, the e2e's). Every resize of the canvas's buffer (setSize, setPixelRatio)
   *  clears it, and WebKit shows the cleared canvas (the museum's dark) until the next draw: so the buffer is resized
   *  only just before a draw, in the same task (a gesture's lighter pixel ratio, a resize). Resized after a frame's
   *  draw, the screen flashed black at each drag's start and end, and stayed so till something next drew. */
  let draws = 0;
  function draw() {
    draws++;
    if (!noDraw) renderer.render(scene, camera);
  }
  let drawn: (() => void) | null = null;
  // the still faces' blinks while nothing else moves (my villager's, the curator's, the visitors'): a timer to the next
  // (villager3d nextBlink) and one frame then, as the tent does; not the ambient rate's for as long as they stand
  const blink = blinkTimer(() => invalidate());
  function blinkSoon(t: number) {
    let next = Infinity;
    for (const w of villagers.values()) if (w.v3 && !w.path && !w.posing) next = Math.min(next, w.v3.nextBlink(t));
    for (const e of exhibits) if (e.group.visible && e.nextBlink) next = Math.min(next, e.nextBlink(t));
    blink.soon(next);
  }
  function frame(vsync = now()) {
    // (the frame rate's pacing, せってい's, a gesture's too; the ambience's own time)
    if (disposed || hold.holding(log.frames) || !pace.due(vsync, FPS)) return;
    blink.clear();
    const t = now(), dt = lastT ? Math.min(100, t - lastT) : 16;
    let full = false;
    // the camera: eased back to NH's view, following my villager
    if (easing) {
      const k = Math.min(1, (t - easing.t0) / 400), e = cubicOut(k);
      view.az = easing.from.az + wrapAngle(DEF.az - easing.from.az) * e;
      view.pitch = easing.from.pitch + (DEF.pitch - easing.from.pitch) * e;
      view.k = easing.from.k + (DEF.k - easing.from.k) * e;
      if (k >= 1) easing = null;
      full = true;
    }
    const me = mine();
    // the first person: the glide, the head, the eye following my villager's (its body hidden once the camera's near)
    let fpMoved = false;
    if (me && (fp.on || fp.mix > 0)) {
      fpMoved = fp.step(t, dt, walkers.eyeOf(me, t));
      me.v3?.show(!(fp.mix > 0.5));
      if (me.card) me.card.visible = !(fp.mix > 0.5);
      if (fpMoved) full = true;
    }
    if (me) {
      // the room drawn: mine, once a band through a doorway (and a while after the last change); where my villager
      // will be at the dip's darkest, so the change lands as it gets there (at the eyes, as they cross the doorway's
      // line: its card never fills the view)
      const [hx, hz] = me.path && !me.seat ? along(me.path, t + DIP_MS).p : spotOf(me);
      held = fp.on ? (roomIdAt(hx, hz) ?? held) : roomHeld(held, hx, hz, SWAP_BAND);
      if (held !== cur && !dipping && t - swapAt >= SWAP_GAP) dip();
    }
    if (me) {
      // (the room's framing: kept still within the dead zone, never past the room's range)
      goal = follow(framed, goal, spotOf(me));
      const f = Math.min(1, (6 * dt) / 1000);
      const dx = goal[0] - target.x, dz = goal[1] - target.z;
      if (Math.hypot(dx, dz) > 0.05) {
        target.x += dx * f;
        target.z += dz * f;
        full = true;
      }
    }
    aim();
    // the two-finger pan: its fling, its ease back inside, its way home (and its range again, the view having moved)
    if (rview.step(t)) full = true;
    const r = camRev, a4 = Math.round(view.az * 1e4), p4 = Math.round(view.pitch * 1e4), k4 = Math.round(view.k * 1e4);
    const x2 = Math.round(target.x * 100), z2 = Math.round(target.z * 100);
    const camMoved = r[0] !== a4 || r[1] !== p4 || r[2] !== k4 || r[3] !== x2 || r[4] !== z2 || fpMoved;
    r[0] = a4, r[1] = p4, r[2] = k4, r[3] = x2, r[4] = z2;
    // (at once on the way in and after a jump: only a wall going as one moves fades)
    if (cutaway.fade(dt, log.frames === 0 || snapWalls)) full = true;
    snapWalls = false;
    for (const [who, w] of villagers) {
      if (walkers.step(w, t, camMoved)) full = true;
      // (the others only while in the room I'm in)
      if (who !== followed) walkers.shownIn(w, (roomOf(...spotOf(w)) ?? 'hall') === cur);
    }
    walkers.stepped(t);
    // the exhibits on screen move (at the ambient rate when nothing else does); off screen they rest (a tank, a bug:
    // the hall's view of the wings' far ends is still)
    projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreen);
    let ambient = false;
    ambientOn = 0;
    // (only the room one is in: the others' exhibits hidden and resting)
    for (const e of exhibits) {
      e.group.visible = e.room === cur;
      if (!e.group.visible || !e.frame(t, dt, seen)) continue;
      ambient = true;
      ambientOn++;
    }
    // (only when it changes: three's setPixelRatio sets the canvas's size, which reallocates its buffers, every frame;
    // and before the draw, never after it: see draw)
    const dpr = rview.ratio(dprFull);
    if (dpr !== renderer.getPixelRatio()) renderer.setPixelRatio(dpr);
    // (the floors' first bakes: rebake)
    if (!log.frames) bake.bakesDue();
    const c0 = now();
    draw();
    const c = now() - c0;
    drawn?.();
    log.drew(c);
    lastT = t;
    if (full) invalidate();
    // (one ambient timer at a time, and a frame for anything else in between — a tap, a load — brings it forward: two
    // chains side by side ran on together at 60 a second)
    else if (ambient) pace.later(Math.min(t - lastInput > REST_MS ? REST_FPS : AMBIENT, FPS));
    else blinkSoon(t);
  }

  fit();
  // (the next display frame: the room's caller asks for its villagers first, which the first frame waits for)
  invalidate();
  // (the first frame as soon as the floor's textures land too)
  setTimeout(() => invalidate(), 300);

  return {
    resize(i?: Insets) {
      if (i) insets = i;
      fit();
    },
    still: () => !easing && !gesturing && !pace.asked() && !fp.busy() && !pan.busy(),
    villager: walkers.villager,
    model: (who) => (villagers.get(who)?.v3 ? villagers.get(who)!.look.key : null),
    card: (who) => !!villagers.get(who)?.card?.material.map,
    at: (who) => (villagers.get(who) ? [villagers.get(who)!.pos[0], villagers.get(who)!.pos[1]] : null),
    put(who, p, yaw) {
      const w = villagers.get(who);
      if (!w) return;
      // (put mid-walk: its way gone with it)
      w.path = null;
      w.seat = null;
      w.pos = [p[0], p[1]];
      w.was = [p[0], p[1]];
      if (yaw !== undefined) w.yaw = yaw;
      if (who === followed) {
        // (in that room at once, no dip)
        toRoom((held = roomOf(p[0], p[1]) ?? 'hall'), false);
        snapCamera(p[0], p[1]);
        snapWalls = true;
      }
      place(w);
      invalidate();
    },
    walk: walkers.walk,
    walking: (who) => !!villagers.get(who)?.path,
    hop(who) {
      const w = villagers.get(who);
      if (!w) return;
      w.hop = now();
      w.v3?.act('hop');
      invalidate();
    },
    face(who, toward) {
      const w = villagers.get(who);
      if (!w || w.path || w.seat) return;
      w.yaw = Math.atan2(toward[0] - w.pos[0], toward[1] - w.pos[1]);
      w.posing = true;
      invalidate();
    },
    sit(who, a) {
      const w = villagers.get(who);
      if (!w || w.seat === a) return;
      w.seat = a;
      if (a) {
        w.path = null;
        w.pos = [a.from[0], a.from[1]];
        w.was = [a.from[0], a.from[1]];
        w.yaw = a.yaw;
      }
      w.posing = true;
      place(w);
      invalidate();
    },
    seated: (who) => villagers.get(who)?.seat ?? null,
    headPoint: walkers.headPoint,
    follow(who) {
      followed = who;
      invalidate();
    },
    firstPerson(on, snap) {
      touched();
      firstPerson(on, snap);
    },
    look(dx, dy) {
      touched();
      fp.look(dx, dy, canvas.clientWidth);
      invalidate();
    },
    lens(deg, snap) {
      fp.lens(deg, snap);
      invalidate();
    },
    faceCam(on) {
      lookCam = on;
      invalidate();
    },
    fpv: () => fpvOf(fp, camera),
    inView,
    orbit(dAz, dPitch) {
      touched();
      easing = null;
      view.az = wrapAngle(view.az + dAz);
      view.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, view.pitch + dPitch));
      invalidate();
    },
    zoom(f) {
      touched();
      easing = null;
      view.k = Math.max(K_MIN, Math.min(K_MAX, view.k / f));
      invalidate();
    },
    pinch(scale, dx, dy, mx, my) {
      touched();
      easing = null;
      const k0 = view.k;
      view.k = Math.max(K_MIN, Math.min(K_MAX, view.k / scale));
      aim();
      rview.pinch(dx, dy, k0 / view.k, mx, my);
      invalidate();
    },
    fling(vx, vy) {
      pan.fling(vx, vy);
      invalidate();
    },
    resetView() {
      touched();
      easing = { from: { ...view }, t0: now() };
      pan.home(now(), HOME_MS);
      invalidate();
    },
    isDefault: () => atAim(view, DEF) && pan.isHome(),
    onDrawn(fn) {
      drawn = fn;
    },
    moving(on) {
      touched();
      gesturing = on;
      rview.hold(on);
      invalidate();
    },
    night,
    exhibit,
    drop,
    exhibits: () => exhibits,
    hit: (cx, cy) => (touched(), taps.hit(cx, cy)),
    client,
    nav: () => standing.nav,
    walls: () => walls.map((w) => (w.cut ? 1 : 0)).join(''),
    room: () => cur,
    onDip(fn) {
      onDip = fn;
    },
    newWings(ws) {
      for (const [w, d] of sh.dots) d.visible = ws.has(w);
      invalidate();
    },
    dotted: () => [...sh.dots].filter(([, d]) => d.visible).map(([w]) => w),
    doorways: () => taps.doorwaysOnScreen().map(({ to, line, plaques, at, inward }) => ({ to, line, plaques, at, inward })),
    tune({ viewW, pitch, ...over }) {
      const w = wingOfRoom(cur);
      lights.tuned[w] = { ...lights.tuned[w], ...over };
      // (the wings share a width: one tuned, all)
      if (viewW) for (const r of cur === 'hall' ? ['hall' as const] : ROOMS.map((q) => q.id).filter((q) => q !== 'hall')) camTune.viewW[r] = viewW;
      if (pitch) {
        camTune.pitch = pitch;
        DEF.pitch = view.pitch = (pitch * Math.PI) / 180;
      }
      relight();
      showRoom();
      const me = mine();
      if (me) snapCamera(...spotOf(me));
      invalidate();
    },
    kit: kit.kit,
    screensCut: () => cutaway.screens().map((sc) => (cutaway.stateOf(sc).fade < 0.5 ? '1' : '0')).join(''),
    stats: () => ({ frames: log.frames, draws, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr: renderer.getPixelRatio(), cost: [...log.cost], queued: pace.asked(), ambient: ambientOn, loading: kit.pending(), warming: warmup.warming(),
      mem: [renderer.info.memory.geometries, renderer.info.memory.textures, renderer.info.programs?.length ?? 0] }),
    ready: log.ready,
    dispose() {
      blink.clear();
      // (once: a second call ended an ended renderer, and the room's failure path may follow its own)
      if (disposed) return;
      disposed = true;
      pace.stop();
      offShown();
      unwatchGL();
      warmup.dispose();
      bake.dispose();
      rview.dispose();
      hold.dispose();
      clearTimeout(dipT);
      for (const e of [...exhibits, ...retired]) e.dispose();
      walkers.dispose();
      for (const d of disposables) d.dispose();
      scene.traverse((n) => {
        const m = n as Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      kit.release();
      endRenderer(renderer);
    }
  };
}
