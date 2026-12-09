import { expect, test } from 'vitest';
import { distM, flatM, M_LAT, mLon } from './geo.ts';

test('mLon: a degree of longitude M_LAT at the equator, half at 60°; flatM within ~0.1 % of distM over a trail\'s spans', () => {
  expect(mLon(0)).toBe(M_LAT);
  expect(mLon(60)).toBeCloseTo(M_LAT / 2, 6);
  expect(flatM([139.7, 35.6], [139.7, 35.6])).toBe(0);
  const a = [138.7274, 35.3606], b = [138.7562, 35.3812]; // ~3.5 km on Fuji
  expect(Math.abs(flatM(a, b) / distM(a, b) - 1)).toBeLessThan(0.002);
  expect(distM([0, 0], [0, 1])).toBeCloseTo(111_195, -1);
});
