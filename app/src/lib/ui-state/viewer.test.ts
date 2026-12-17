import { expect, test } from 'vitest';
import { perWho, villagerNameOf, villagerOf } from './viewer.ts';

const v = {
  people: { A: { villagerName: 'まめきち', villager: 'tom-nook' }, B: { villagerName: 'ジャック', villager: null } },
  guest: { villagerName: 'ちゃちゃまる', villager: 'chai' }
} as unknown as Parameters<typeof villagerOf>[0];

test('villagerOf / villagerNameOf: a member\'s villager (its name and look), or the guest\'s', () => {
  expect((['A', 'B', 'G'] as const).map((w) => villagerNameOf(v, w))).toEqual(['まめきち', 'ジャック', 'ちゃちゃまる']);
  expect(villagerOf(v, 'G')).toMatchObject({ villagerName: 'ちゃちゃまる', villager: 'chai' });
  expect(perWho((w) => villagerOf(v, w).villager)).toEqual({ A: 'tom-nook', B: null, G: 'chai' });
});
