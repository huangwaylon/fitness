// A director's motion as the 3D villager's moment (villagers.ts momentOf): busy for its own action's length, not a flat
// 1.8 s (that held a hop's island at the full rate a second past its pose).
import { describe, expect, test } from 'vitest';
import { momentOf } from './villagers.ts';
import { ACTION_MS } from '../villager3d/poses.ts';

describe('momentOf', () => {
  test('busy for the action it plays', () => {
    expect(momentOf('hop', false)).toEqual({ a: 'hop', ms: ACTION_MS.hop });
    expect(momentOf('twirl', false)?.ms).toBe(ACTION_MS.twirl);
    expect(momentOf('surprise', false)?.ms).toBe(ACTION_MS.surprise);
  });
  test('a stung surprise is the sting', () => {
    expect(momentOf('surprise', true)).toEqual({ a: 'sting', ms: ACTION_MS.sting });
  });
  test('each reaction its own moment, not a hop or a wave (review 2026-11-22)', () => {
    const plays = { nod: 'nod', bow: 'bow', proud: 'proud', laugh: 'laugh', twirl: 'twirl', dance: 'dance', samba: 'dance', wiggle: 'wiggle', point: 'point' } as const;
    for (const [m, a] of Object.entries(plays)) expect(momentOf(m as keyof typeof plays, false)?.a, m).toBe(a);
  });
  test('no motion, no moment', () => {
    expect(momentOf(null, false)).toBeNull();
  });
});
