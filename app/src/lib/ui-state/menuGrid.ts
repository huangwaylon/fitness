// The leaf menu's grid (docs/design.md "Island" Menu, the user's B1 of 2026-11-25): one fixed layout, three rows of three
// under a small label each. No per-person order or hiding (the `menuOrder` / `menuHidden` prefs retired 2026-11-25, refused since 12-10). ほか is 結婚式 · ボット ·
// お金 (the user, 2026-11-28: ボット stays a tile, not a row in 設定); 共有 and 設定 regular tiles on a row of their own
// under them, with no label (the user, 2026-11-29: 設定 not the header gear; 2026-12-08: 共有 out of 設定, beside it; 2026-12-09: カレンダー first on that row). Two slots differ by phone: ボット only with a bot (demo mode has none), お金 only a member's (docs/finance.md:
// the guest never sees the money). Pure.

export type MenuItem = 'todo' | 'english' | 'bells' | 'travel' | 'places' | 'hiking' | 'wedding' | 'bots' | 'money' | 'calendar' | 'shares' | 'settings';
export interface MenuGroup { id: 'daily' | 'out' | 'other' | 'app'; items: MenuItem[] }

/** The rows, in order: 毎日 (the day's own), お出かけ (going out), ほか, then カレンダー, 共有 and 設定. */
const GRID: readonly MenuGroup[] = [
  { id: 'daily', items: ['todo', 'english', 'bells'] },
  { id: 'out', items: ['travel', 'places', 'hiking'] },
  { id: 'other', items: ['wedding', 'bots', 'money'] },
  { id: 'app', items: ['calendar', 'shares', 'settings'] }
];

/** Each row's label (設定's row has none) and each tile's name (i18n keys; kanji, as the menu's names have been). */
export const GROUP_LABEL: Partial<Record<MenuGroup['id'], string>> = { daily: 'island.menuDaily', out: 'island.menuOut', other: 'island.menuOther' };
export const MENU_LABEL: Record<MenuItem, string> = {
  todo: 'panel.todo', english: 'panel.english', bells: 'island.bellsRow', travel: 'panel.travel', places: 'panel.places', hiking: 'panel.hiking',
  wedding: 'panel.wedding', bots: 'panel.bots', money: 'panel.money', calendar: 'panel.calendar', shares: 'panel.shares', settings: 'island.settings'
};

/** The grid this phone draws: ボット only on a phone with a bot, お金 only on a member's (`money`); everything else
 *  always, in its place. */
export const menuGrid = (bots: boolean, money = false): MenuGroup[] =>
  GRID.map((g) => ({ ...g, items: g.items.filter((id) => (id === 'bots' ? bots : id === 'money' ? money : true)) }));
