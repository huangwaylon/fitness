// A mini-game's stage timer (R9b S-L5: written in four screens): once a stage has run its time, its `next` sent;
// online each seat a moment after the one before (SEAT_GAP_MS: the first phone's ends it, the rest find it taken),
// passed round this phone's at once. Called in a component's script; `get` read in an effect (what it reads restarts
// the clock), null: no timer.
import type { Who } from '#lib/types.ts';
import { stagePlay } from '../../mini/hands.ts';
import type { Play } from '../../mini/types.ts';

const SEAT_GAP_MS = 1500;

export function stageTimer(get: () => { stage: number; ms: number; online: boolean; seatIdx: number; who?: Who } | null, play: (p: Play, who?: Who) => void): void {
  $effect(() => {
    const t = get();
    if (!t) return;
    const id = setTimeout(() => play(stagePlay(t.stage), t.who), t.ms + (t.online ? t.seatIdx * SEAT_GAP_MS : 0));
    return () => clearTimeout(id);
  });
}
