import { expect, test } from 'vitest';
import { villagerNameOf } from './viewer.ts';

test('villagerNameOf: a member\'s villager\'s name, or the guest\'s', () => {
  const v = { people: { A: { villagerName: 'まめきち' }, B: { villagerName: 'ジャック' } }, guest: { villagerName: 'ちゃちゃまる' } } as unknown as Parameters<typeof villagerNameOf>[0];
  expect((['A', 'B', 'G'] as const).map((w) => villagerNameOf(v, w))).toEqual(['まめきち', 'ジャック', 'ちゃちゃまる']);
});
