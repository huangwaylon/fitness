// The leaf menu's grid (docs/design.md "Island" Menu, the user's B1 of 2026-11-25): one fixed layout, three rows of three
// under a small label each. No per-person order or hiding (the retired prefs: contract/menu.ts). One slot differs by
// phone: ほか's middle is a member's お金 (docs/finance.md; their ボット moved into 設定, as ずかん did), the guest's
// ボット (it never sees the money). Pure.

export type MenuItem = 'todo' | 'english' | 'bells' | 'travel' | 'places' | 'hiking' | 'wedding' | 'bots' | 'money' | 'settings';
export interface MenuGroup { id: 'daily' | 'out' | 'other'; items: MenuItem[] }

/** The rows, in order: 毎日 (the day's own), お出かけ (going out), ほか. */
const GRID: readonly MenuGroup[] = [
  { id: 'daily', items: ['todo', 'english', 'bells'] },
  { id: 'out', items: ['travel', 'places', 'hiking'] },
  { id: 'other', items: ['wedding', 'bots', 'settings'] }
];

/** Each row's label and each tile's name (i18n keys; kanji, as the menu's names have been). */
export const GROUP_LABEL: Record<MenuGroup['id'], string> = { daily: 'island.menuDaily', out: 'island.menuOut', other: 'island.menuOther' };
export const MENU_LABEL: Record<MenuItem, string> = {
  todo: 'panel.todo', english: 'panel.english', bells: 'island.bellsRow', travel: 'panel.travel', places: 'panel.places', hiking: 'panel.hiking',
  wedding: 'panel.wedding', bots: 'panel.bots', money: 'panel.money', settings: 'island.settings'
};

/** The grid this phone draws: a member's (`money`) お金 in ボット's slot; else ボット only on a phone with a bot (demo mode
 *  has none); everything else always. */
export const menuGrid = (bots: boolean, money = false): MenuGroup[] =>
  GRID.map((g) => ({ ...g, items: g.items.flatMap((id): MenuItem[] => (id !== 'bots' ? [id] : money ? ['money'] : bots ? ['bots'] : [])) }));

/** ボット's row in 設定: a member's phone with a bot (its tile is お金's there). */
export const botsInSettings = (bots: boolean, money: boolean): boolean => bots && money;
