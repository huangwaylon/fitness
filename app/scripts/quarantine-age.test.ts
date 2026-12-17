// The @quarantine tags' ages (scripts/quarantine-age.ts).
import { describe, expect, it } from 'vitest';
import { overdue, tagsIn } from './quarantine-age.ts';

describe('the quarantine ages', () => {
  it('finds a tag option or a title tag with its owner, never a comment', () => {
    const src = [
      "// a note on @quarantine in general",
      "test('a', { tag: '@quarantine', annotation: { type: 'quarantine', description: 'owner: fitness-2e, since 12-10, the shop' } }, async () => {});",
      "test('b @quarantine', async () => {",
      "  // annotation below",
      "});",
      " * @quarantine in a doc comment",
    ].join('\n');
    expect(tagsIn(src)).toEqual([{ line: 2, owner: 'fitness-2e' }, { line: 3, owner: '' }]);
  });
  it('over the days, oldest first', () => {
    const day = 86_400_000, now = 100 * day;
    const t = (where: string, d: number) => ({ where, owner: 'x', at: now - d * day });
    expect(overdue([t('a', 3), t('b', 9), t('c', 7), t('d', 30)], now).map((x) => x.where)).toEqual(['d', 'b', 'c']);
  });
});
