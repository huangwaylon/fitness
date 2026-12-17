// The doors (docs/design.md "Buildings", "The tent"): a tap on a home, the museum or the shop walks my villager up to
// its door (over the relay like any walk), then in, its own screen (the door's iris: ui-state/doorTransition.ts).
import { onMount } from 'svelte';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { ISLAND_SLOP, TAP_MS } from '#lib/touch.ts';
import { ui } from '#lib/ui-state/ui.svelte.ts';
import { provideDoor } from '#lib/ui-state/doorTransition.ts';
import { cue } from '#lib/sound/cues.ts';
import { prefetchPlace } from '#lib/sound/sound.svelte.ts';
import { BUILDINGS, type BuildingId } from '#lib/world/world.ts';
import { doorAt } from '#lib/world/buildings.ts';
import { actors, inMotion, livePos } from '../motion/director.svelte.ts';
import { things3 } from '../world3d/things3.ts';
import { sendTo, turnTo } from './avatar.ts';
import type { World } from './camera.svelte.ts';

/** In IslandScene's init (its listeners): `building(id)` a tap on one (the scene's taps, a seat's way in). */
export function useDoorWalk(o: { covered: () => boolean; sceneEl: () => HTMLElement | undefined; world: World }) {
  const { world } = o;
  // ("walk up to it before we enter it", the user's: the one exception to a tap acting in place; another tap on
  // the way steers my villager anew and ends the going in)
  function building(id: BuildingId) {
    if (o.covered() || entering || (id !== 'campsite' && !BUILDINGS.some((b) => b.id === id))) return;
    const door = doorAt(id), at = livePos('mine');
    const goIn = () => goInto(id);
    // the room's music fetched on the way (sound/places.ts; the door's black covers what's left)
    if (id === 'museum' || id === 'shop') prefetchPlace(id === 'shop' ? 'shop' : 'museum-hall');
    clearTimeout(walkingIn);
    if (Math.hypot(at[0] - door[0], at[1] - door[1]) <= TENT_NEAR_U) return goIn();
    const p = sendTo(door[0], door[1]);
    if (!p) return goIn();
    const token = (goingIn = {});
    const check = () => {
      // another tap since (anywhere but the tent): no going in
      if (goingIn !== token) return;
      const [x, z] = livePos('mine');
      if (actors.mine.walking || inMotion('mine')) return void (walkingIn = setTimeout(check, 80));
      if (Math.hypot(x - door[0], z - door[1]) <= TENT_NEAR_U) return goIn();
      // stopped short (something on the island held my villager a moment, a reaction): on up to the door
      const again = tries++ < 3 && sendTo(door[0], door[1]);
      if (again) walkingIn = setTimeout(check, Math.min(CHECK_MS, Math.max(80, again.ms - 40)));
    };
    let tries = 0;
    // (looked at often: on the long island a walk up is seconds long, and stopped short it goes on at once)
    walkingIn = setTimeout(check, Math.min(CHECK_MS, Math.max(0, p.ms - 40)));
  }
  /** How often the walk up to a door is looked at (ms). */
  const CHECK_MS = 400;
  /** My villager this near the tent's door (u) goes straight in. */
  const TENT_NEAR_U = 36;
  let walkingIn: ReturnType<typeof setTimeout> | undefined;
  /** The walk up to the tent under way (null: none, or a tap elsewhere ended it). */
  let goingIn: object | null = null;
  $effect(() => {
    const el = o.sceneEl();
    if (!el) return;
    // (a TAP anywhere but on a building, by the 3D tap areas: the router's. A drag to watch the walk, a pinch or a
    // held press goes on in: the camera never follows, so scrolling after my villager is the natural move)
    let down: { x: number; y: number; t: number; id: number } | null = null;
    const pressed = (e: PointerEvent) => (down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId } : null);
    const lifted = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!goingIn || !d || d.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= ISLAND_SLOP || e.timeStamp - d.t >= TAP_MS) return;
      const r = things3(world).route?.(e.clientX, e.clientY);
      if ((typeof r === 'object' && r.under?.kind) !== 'building') goingIn = null;
    };
    el.addEventListener('pointerdown', pressed, true);
    el.addEventListener('pointerup', lifted, true);
    return () => (el.removeEventListener('pointerdown', pressed, true), el.removeEventListener('pointerup', lifted, true), clearTimeout(walkingIn));
  });
  /** Through a home's door: the tent (ウェイ's, the campsite) or うめ's or the guest's home on the layout (its room:
   *  `/tent?home=B|G`). */
  function goInto(id: BuildingId) {
    if (entering) return;
    turnTo(doorAt(id)[0]);
    entering = true;
    doorOn = id;
    ui.islandZ = world.view.camZ;
    cue('scene-bench');
    const q = new URLSearchParams(location.search);
    q.delete('home');
    if (id !== 'campsite' && id !== 'museum' && id !== 'shop') q.set('home', id.slice(-1));
    const qs = q.toString();
    // the museum and the shop are their own screens (routes/museum, routes/shop); a home's the room's
    void goto((id === 'museum' ? resolve('/museum') : id === 'shop' ? resolve('/shop') : resolve('/tent')) + (qs ? `?${qs}` : '')).finally(() => (entering = false));
  }
  let entering = false;
  /** The door going in through (the iris closes on it). */
  let doorOn: BuildingId = 'campsite';
  // the tent's door for the iris (its body's tap area's middle on screen: Island3D's things3 boxes)
  onMount(() =>
    provideDoor(() => {
      const r = things3(world).boxes.get('building')?.(doorOn);
      return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height * 0.7 } : null;
    })
  );
  return { building };
}
