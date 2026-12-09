// The leaf menu's fixed grid (ui-state/menuGrid.ts): the rows and their order, every tile named, ボット only with a bot,
// お金 only a member's, カレンダー, 共有 and 設定 tiles on a row of their own (no label).
import { describe, expect, it } from 'vitest';
import { GROUP_LABEL, MENU_LABEL, menuGrid } from './menuGrid.ts';
import jaCore from '#lib/i18n/ja.json';
import jaIsland from '#lib/i18n/island.ja.json';
const ja = { ...jaCore, ...jaIsland };
import enCore from '#lib/i18n/en.json';
import enIsland from '#lib/i18n/island.en.json';
const en = { ...enCore, ...enIsland };

describe('menuGrid', () => {
  it("three rows of three on a member's phone with a bot, then カレンダー, 共有 and 設定 on a row with no label (the guest's too)", () => {
    expect(menuGrid(true, true).map((g) => [g.id, g.items])).toEqual([
      ['daily', ['todo', 'english', 'bells']],
      ['out', ['travel', 'places', 'hiking']],
      ['other', ['wedding', 'bots', 'money']],
      ['app', ['calendar', 'shares', 'settings']]
    ]);
    expect(GROUP_LABEL.app).toBeUndefined();
    for (const bots of [true, false]) for (const money of [true, false]) expect(menuGrid(bots, money).at(-1)).toEqual({ id: 'app', items: ['calendar', 'shares', 'settings'] });
  });

  it('a phone with no bot (demo mode) has no ボット; the rest stays where it is', () => {
    const g = menuGrid(false, true);
    expect(g.flatMap((x) => x.items)).not.toContain('bots');
    expect(g[2].items).toEqual(['wedding', 'money']);
    expect(g.slice(0, 2)).toEqual(menuGrid(true, true).slice(0, 2));
  });

  it("the guest's keeps ボット and never has お金", () => {
    expect(menuGrid(true)[2].items).toEqual(['wedding', 'bots']);
    expect(menuGrid(false)[2].items).toEqual(['wedding']);
    for (const bots of [true, false]) expect(menuGrid(bots, false).flatMap((x) => x.items)).not.toContain('money');
    expect(menuGrid(true).slice(0, 2)).toEqual(menuGrid(true, true).slice(0, 2));
  });

  it('every row and tile has its name in both languages, each tile once', () => {
    const ids = menuGrid(true, true).flatMap((g) => g.items);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(MENU_LABEL).sort()).toEqual([...ids].sort());
    for (const key of [...Object.values(MENU_LABEL), ...Object.values(GROUP_LABEL), 'island.settings']) {
      expect((ja as Record<string, string>)[key], key).toBeTruthy();
      expect((en as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
