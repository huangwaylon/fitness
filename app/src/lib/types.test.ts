import { expect, test } from 'vitest';
import { partnerOf } from './types.ts';

test('partnerOf: the other member; for the guest (or nobody) A', () => {
  expect([partnerOf('A'), partnerOf('B'), partnerOf('G'), partnerOf(null)]).toEqual(['B', 'A', 'A', 'A']);
});
