// The leaf menu's fixed grid (ui-state/menuGrid.ts): the rows and their order, every tile named, ボット only with a bot.
import { describe, expect, it } from 'vitest';
import { GROUP_LABEL, MENU_LABEL, botsInSettings, menuGrid } from './menuGrid.ts';
import ja from '#lib/i18n/ja.json';
import en from '#lib/i18n/en.json';

describe('menuGrid', () => {
  it('three rows of three, the same order for everyone', () => {
    expect(menuGrid(true).map((g) => [g.id, g.items])).toEqual([
      ['daily', ['todo', 'english', 'bells']],
      ['out', ['travel', 'places', 'hiking']],
      ['other', ['wedding', 'bots', 'settings']]
    ]);
  });

  it('a phone with no bot (demo mode) has no ボット; the rest stays where it is', () => {
    const g = menuGrid(false);
    expect(g.flatMap((x) => x.items)).not.toContain('bots');
    expect(g[2].items).toEqual(['wedding', 'settings']);
    expect(g.slice(0, 2)).toEqual(menuGrid(true).slice(0, 2));
  });

  it("a member's phone: お金 in ボット's slot, ボット in 設定 (with a bot); the guest's keeps ボット and never has お金", () => {
    const member = menuGrid(true, true);
    expect(member[2].items).toEqual(['wedding', 'money', 'settings']);
    expect(member.flatMap((x) => x.items)).not.toContain('bots');
    expect(member.slice(0, 2)).toEqual(menuGrid(true).slice(0, 2));
    // the demo's member (no bot): お金 all the same
    expect(menuGrid(false, true)[2].items).toEqual(['wedding', 'money', 'settings']);
    for (const bots of [true, false]) expect(menuGrid(bots, false).flatMap((x) => x.items)).not.toContain('money');
    expect([botsInSettings(true, true), botsInSettings(false, true), botsInSettings(true, false)]).toEqual([true, false, false]);
  });

  it('every row and tile has its name in both languages, each tile once', () => {
    const ids = [...menuGrid(true).flatMap((g) => g.items), 'money'];
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(MENU_LABEL).sort()).toEqual([...ids].sort());
    for (const key of [...Object.values(MENU_LABEL), ...Object.values(GROUP_LABEL)]) {
      expect((ja as Record<string, string>)[key], key).toBeTruthy();
      expect((en as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
