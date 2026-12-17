// What the rooms' screens do alike (TentRoom: the tent and the homes; ShopRoom; MuseumRoom; RoomShell.svelte their
// frame): who's who; the relay (rooms/roomRelay.ts) and my `tent` intents with the place's scope; the others drawn
// while they're in here (store/where.svelte.ts), walking where they walk: each only once their word says where they
// are (`theirAt`), or, one said to be inside with no word of where, at their side of the door UNHEARD_MS after I came
// in: never at a made-up spot meanwhile; the looks worn (a change swaps the model in place); the finger (a tap the
// room's, a drag the camera's, two fingers a pinch: rooms/gesture.ts) and ↺; the room's night and lens; its frames
// paused under a full-height sheet or the harvest overlay (rooms/frameLoop.ts).
import { untrack } from 'svelte';
import type { Intent, Relayed, Pt, TentScope } from '#lib/contract/live-protocol.ts';
import type { WeekView, Who } from '#lib/types.ts';
import { where } from '#lib/store/where.svelte.ts';
import { lookOf as wornOf } from '#lib/store/look.ts';
import { theme } from '#lib/ui-state/theme.svelte.ts';
import { villagerNameOf } from '#lib/ui-state/viewer.ts';
import { heardRoom, onPresence, roomLook, showOthers } from './roomLife.ts';
import { replayWalk, roomRelay } from './roomRelay.ts';
import { gestures, roomCamera } from './gesture.ts';
import { nightOf } from './speaker.ts';
import { lens } from './lens.svelte.ts';
import { ui } from '#lib/ui-state/ui.svelte.ts';
import type { RoomEngine, RoomLook } from './roomCore.ts';

type Tent = Extract<Relayed, { kind: 'tent' }>;
/** What the screen asks of its room's engine (tent/engine.ts Tent, museum/engine.ts Museum). */
type Engine = RoomEngine & { villager(who: Who, look: RoomLook | null): void; put(who: Who, p: Pt, face?: number): void };

/** One said to be inside with no word yet of where: drawn at their side of the door this long after I came in. */
export const UNHEARD_MS = 4000;
/** Where each of us stands, a little apart (A left, B right, the guest in the middle). */
const sideX = (w: Who, k = 8) => (w === 'A' ? -k : w === 'B' ? k : 0);

export function createRoomScreen<E extends Engine>(o: {
  view: () => WeekView;
  demo: boolean;
  eng: () => E | null;
  /** The place's scope on my `tent` intents and a home's drags (none: the tent); one heard is about this place when
   *  theirs is the same. */
  sc?: TentScope;
  /** The place's mark in where.home (showOthers). */
  place: string;
  /** Where one inside with no word of where stands once UNHEARD_MS is past (their side of the door: `side` sideX);
   *  which way they face as they're put. */
  door: (w: Who, side: (w: Who, k?: number) => number) => Pt;
  face?: (w: Who) => number;
  /** One not here any more (their seat let go of). */
  off?: (w: Who) => void;
  /** Where I am, said to the others (the room's walk or seat). */
  sayWhere: () => void;
  /** A word heard of someone in here, after it's drawn: the room's own (a seat); true: shown so (no walk replayed). */
  heard?: (w: Who, m: Tent, e: E) => boolean;
  fpv: () => boolean;
  tap: (x: number, y: number) => void;
  /** A gesture's start and end, the room's own besides (a balloon held still). */
  start?: () => void;
  end?: () => void;
}) {
  const me: Who = untrack(() => o.view().viewer);
  const partner: Who = untrack(() => (me === 'G' ? 'A' : o.view().partner));
  /** Everyone else who may be in here (the guest too, or the two members on the guest's phone: one place at a time). */
  const others: Who[] = (['A', 'B', 'G'] as const).filter((w) => w !== me);
  const nameOf = (w: Who) => villagerNameOf(o.view(), w);
  /** Whether a word heard is about this place (its scope, none the tent). */
  const here = (m: { sc?: string }) => (m.sc ?? undefined) === o.sc;

  // ---- the relay: the phone's one socket (the demo's two tabs share a channel; ?relay=&key= a test relay) ----
  const { own, relay, now: relayNow } = roomRelay(o.demo, me);
  /** My presence (and a home's drags) with this place's scope. */
  const send = (i: Intent) => relay?.send(o.sc && (i.kind === 'tent' || i.kind === 'drag') ? ({ ...i, sc: o.sc } as Intent) : i) ?? false;

  // ---- the others ----
  const lookOf = (w: Who) => roomLook(w, o.view());
  /** Where each one in here was last said to be. */
  const theirAt = new Map<Who, Pt>();
  const othersShown = () => showOthers(o.eng(), others, o.place, lookOf, theirAt, o.face, o.off);
  /** What a `tent` says of someone, shown here (or nowhere, in another place). */
  function showTent(m: Tent) {
    const e = o.eng();
    if (!e) return;
    if (!here(m)) return othersShown();
    if (m.to) theirAt.set(m.who, m.to);
    othersShown();
    if (o.heard?.(m.who, m, e) || !m.in || !m.to) return;
    replayWalk(e, m, relayNow());
  }
  function heardTent(m: Tent) {
    // someone walked in here: where I am, said to them at once
    heardRoom(m, here, o.sayWhere);
    // (heard before the engine is up: drawn from where.tentOf once it is)
    if (o.eng()) showTent(m);
  }
  // a look changed (on leaving すがた, or another's phone): the model swapped where it is
  $effect(() => {
    for (const w of [me, ...others]) void wornOf(w);
    untrack(() => {
      const e = o.eng();
      if (!e) return;
      if (e.at(me)) e.villager(me, lookOf(me));
      othersShown();
    });
  });
  $effect(() => {
    for (const w of others) void (where.inTent[w], where.home[w]);
    untrack(() => othersShown());
  });
  let unheard: ReturnType<typeof setTimeout> | undefined;

  // ---- the finger ----
  /** The camera isn't NH's view (↺ shows). */
  let turned = $state(false);
  const camera = roomCamera(o.eng, o.fpv, (off) => (turned = off));
  const fingers = gestures({
    tap: (x, y) => o.tap(x, y),
    start() {
      o.start?.();
      o.eng()?.moving(true);
    },
    ...camera.fingers,
    end() {
      o.eng()?.moving(false);
      o.end?.();
    }
  });

  $effect(() => o.eng()?.night(nightOf(theme.tod)));
  $effect(() => o.eng()?.lens(lens.fov));
  // (a full-height sheet up, すがた from a mirror, or the harvest overlay: no frames, as the island's IslandScene covered)
  $effect(() => {
    const e = o.eng(), on = ui.up.length > 0 || ui.overlay;
    if (e) untrack(() => e.pause(on));
  });

  return {
    me, partner, others, nameOf, sideX, here, own, relay, relayNow, send, lookOf, heardTent, camera, fingers,
    get turned() {
      return turned;
    },
    /** A finger down on the room: the canvas keeps it (gestures' down: the first finger forgets any whose up never came). */
    down(e: PointerEvent, canvas: HTMLCanvasElement | undefined) {
      canvas?.setPointerCapture(e.pointerId);
      fingers.down(e);
    },
    resetView() {
      o.eng()?.resetView();
      turned = false;
    },
    /** The camera turned or zoomed as a finger would (the e2e's hooks). */
    orbit(dAz: number, dPitch = 0) {
      const e = o.eng();
      e?.orbit(dAz, dPitch);
      turned = !!e && !e.isDefault();
    },
    zoom(f: number) {
      const e = o.eng();
      e?.zoom(f);
      turned = !!e && !e.isDefault();
    },
    /** The others' presence heard (`more`: the room's own besides): one who came hears where I am. */
    presence(more?: (here: readonly Who[], came: boolean) => void): () => void {
      if (!relay) return () => {};
      return onPresence(relay, others, (here, came) => {
        more?.(here, came);
        if (came) o.sayWhere();
        othersShown();
      });
    },
    /** The engine's up: the others already in here where their last word has them (heard on the island, or before
     *  the engine was up; their phones say it again as mine comes in), and mine said at once (they answer it). */
    entered() {
      for (const w of others) {
        const m = where.tentOf(w);
        if (m && here(m)) showTent(m);
      }
      othersShown();
      o.sayWhere();
      unheard = setTimeout(() => {
        for (const w of others) if (!theirAt.has(w)) theirAt.set(w, o.door(w, sideX));
        othersShown();
      }, UNHEARD_MS);
    },
    dispose() {
      clearTimeout(unheard);
    }
  };
}
