// What the rooms' shells (TentRoom, MuseumRoom) share of their scene on the page: a villager as a balloon's speaker
// (island/Says), and how dark the room is at the hour.
import type { SaySpeaker } from '#lib/world/say.ts';
import type { RoomEngine } from './roomCore.ts';

/** What a room's engine says of a villager's place. */
type Room<W extends string> = Pick<RoomEngine<W>, 'at' | 'headPoint' | 'inView' | 'client'>;
type Pt3 = readonly [number, number, number];

/** A speaker's box on screen: from its head (`head`, model units) down to `foot`, `aspect` as wide as it's tall. */
function boxOf(eng: Pick<RoomEngine<string>, 'client'>, head: Pt3, foot: Pt3, aspect: number): DOMRect {
  const [hx, hy] = eng.client(head[0], head[1], head[2]), [, fy] = eng.client(foot[0], foot[1], foot[2]);
  const tall = Math.max(12, fy - hy), wide = tall * aspect;
  return new DOMRect(hx - wide / 2, hy, wide, tall);
}

/** A speaker whose head is where `where` says now (null: gone; the museum's curator, its visitors): its box from
 *  there down to just under half its height. */
export function speakerAt(eng: () => Pick<RoomEngine<string>, 'client'> | null, where: () => Pt3 | null | undefined, aspect = 0.9): SaySpeaker {
  return {
    get isConnected() {
      return !!eng() && !!where();
    },
    getBoundingClientRect() {
      const e = eng(), p = where();
      return e && p ? boxOf(e, p, [p[0], p[1] * 0.45, p[2]], aspect) : new DOMRect();
    }
  };
}

/** `w`'s box on screen as the room's camera has it now (Says asks it again as it follows): from the top of its head
 *  down to its feet; gone with the villager. At my villager's eyes (`fpv`) mine stands by the middle of the view's
 *  foot (`bottom`: the inset under it), as one's own voice, and another's goes once it's out of view. */
export function roomSpeaker<W extends string>(w: W, me: W, now: () => { eng: Room<W> | null; fpv: boolean; canvas: HTMLCanvasElement | undefined; bottom: number }): SaySpeaker {
  return {
    get isConnected() {
      const { eng, fpv } = now();
      const h = eng?.at(w) && eng.headPoint(w);
      return !!h && (w === me || !fpv || eng!.inView(h[0], h[1], h[2]));
    },
    getBoundingClientRect() {
      const { eng, fpv, canvas, bottom } = now();
      const h = eng?.headPoint(w), at = eng?.at(w);
      if (!eng || !h || !at) return new DOMRect();
      if (w === me && fpv && canvas) {
        const r = canvas.getBoundingClientRect();
        return new DOMRect(r.left + r.width / 2 - 20, r.bottom - bottom - 70, 40, 40);
      }
      return boxOf(eng, h, [at[0], 0, at[1]], 0.55);
    }
  };
}

/** The room's night (0 day … 1 night) at the island's time of day. */
export const nightOf = (tod: string) => (tod === 'night' ? 1 : tod === 'dusk' ? 0.55 : tod === 'dawn' ? 0.3 : 0);
