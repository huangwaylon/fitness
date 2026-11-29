// A tap toward a room not drawn (taps.ts through): a walk past the line of the doorway between them, into that room;
// none between rooms with no doorway (no fast travel).
import { describe, expect, it } from 'vitest';
import { through } from './taps.ts';
import { OPENINGS, roomIdAt } from './plan.ts';

describe('through', () => {
  it('every doorway, either way: a floor point in the room beyond', () => {
    for (const o of OPENINGS) {
      for (const [from, to] of [[o.room, o.next], [o.next, o.room]] as const) {
        const h = through(from, to);
        expect(h?.kind).toBe('floor');
        if (h?.kind === 'floor') expect(roomIdAt(h.x, h.z)).toBe(to);
      }
    }
  });
  it('rooms with no doorway between them: none (the gallery only off the bug garden)', () => {
    expect(through('hall', 'G1')).toBeNull();
    expect(through('fish', 'bug')).toBeNull();
    expect(through('F2', 'hall')).toBeNull();
  });
});
