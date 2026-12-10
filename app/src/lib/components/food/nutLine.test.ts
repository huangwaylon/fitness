// NutLine (FoodAmount's head, FoodOpen's): P · F · C · 塩分 with 「–」 unknown, 食物繊維 a fifth only when given, and
// 「量を確認」 with the number its kind says (salt's grams, the kcal, a mix's grams shown), rendered (svelte/server).
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import '#lib/i18n/food.ts';
import NutLine from './NutLine.svelte';

const n = { kcal: 2400, p: 12.34, fa: null, c: 50, s: 9.6 };
const html = (props: Partial<{ fib: number | null; slip: 'salt' | 'kcal' | 'mix' | null; shownG: number }> & Record<string, unknown> = {}) =>
  render(NutLine, { props: { n, fib: null, slip: null, shownG: 300, ...props } }).body;
const text = (h: string) => h.replace(/<[^>]*>/g, '');
/** Each cell's label and value (the number, then its 「g」 when known). */
const cells = (h: string) => [...h.matchAll(/<div[^>]*><dt[^>]*>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd><\/div>/g)].map((m) => [m[1], text(m[2])]);

describe('NutLine', () => {
  it('the four, unknown as 「–」 with no g; fibre a fifth only when given; data-* on the dl', () => {
    const four = html({ 'data-food-open-live': true });
    expect(cells(four)).toEqual([['たんぱく質', '12.3g'], ['脂質', '–'], ['炭水化物', '50.0g'], ['塩分', '9.6g']]);
    expect(four).toMatch(/<dl[^>]*data-food-open-live/);
    expect(four).not.toContain('data-food-fib');
    expect(cells(html({ fib: 3.25 })).at(-1)).toEqual(['食物繊維', '3.3g']); // (toFixed(1))
  });
  it('量を確認 only with a slip, its number by kind', () => {
    expect(html()).not.toContain('data-food-big');
    expect(html({ slip: 'salt' })).toContain('data-food-big="salt"');
    expect(text(html({ slip: 'salt' }))).toContain('量を確認 この量だと塩分 10 g です。');
    expect(text(html({ slip: 'kcal' }))).toContain('この量だと 2,400 kcal です。');
    expect(text(html({ slip: 'mix' }))).toContain('この量だと素だけで 300 g です。');
  });
});
