// A room's pools of light on its floor (bakeFloors.ts poolsOf): the hall's own, under each of its wall lamps, round
// its benches (never in the aquarium or the garden), its exhibits'.
import { describe, expect, it } from 'vitest';
import { poolsOf } from './bakeFloors.ts';
import { BENCHES } from './seats.ts';
import type { Lamp } from './shell.ts';
import type { Exhibit } from './types.ts';

const lamp = (room: Lamp['room'], wall: boolean): Lamp => ({ code: 'x', v: '1', x: 10, y: 30, z: 0, yaw: 0, s: 1, room, wall });

describe('poolsOf', () => {
  it('the hall: its two, a wall lamp’s (a desk lamp none), a bench’s each', () => {
    const benches = BENCHES.filter((b) => b.room === 'hall').length;
    const p = poolsOf('hall', [lamp('hall', true), lamp('hall', false), lamp('F1', true)], []);
    expect(p).toHaveLength(2 + 1 + benches);
    // (the lamp's before its wall, 12 out along its facing)
    expect(p[2]).toMatchObject({ x: 10, z: 12, rx: 20, rz: 17 });
  });
  it('the aquarium: no bench pools (its tanks light it); its exhibits’ pools after the lamps’', () => {
    const pool = { x: 1, z: 2, rx: 3, color: 0xffffff };
    expect(BENCHES.some((b) => b.room === 'fish')).toBe(true);
    expect(poolsOf('fish', [], [{ pools: [pool] } as unknown as Exhibit])).toEqual([pool]);
  });
});
