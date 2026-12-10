// Who holds this phone (docs/design.md "The guest"): a member, or the guest. The guest's phone is a member's (the user,
// 2026-11-25) but its own villager and name, and no からだ figure; its wallet is empty (no Health data to earn with).
import type { WeekView, Who } from '#lib/types.ts';

/** The guest's phone. */
export const isGuest = (v: Pick<WeekView, 'viewer'> | null | undefined): boolean => v?.viewer === 'G';

/** This phone's own villager: whose it is, its name and its look (the guest's from `guest`). */
export function mine(v: WeekView): { who: Who; villagerName: string; villager: string | null } {
  const who: Who = v.viewer === 'G' ? 'G' : v.me, p = villagerOf(v, who);
  return { who, villagerName: p.villagerName, villager: p.villager };
}

/** A person's villager: its name and its look (a member's, or the guest's). */
export const villagerOf = (v: Pick<WeekView, 'people' | 'guest'>, w: Who): { villagerName: string; villager: string | null } => (w === 'G' ? v.guest : v.people[w]);
/** A person's villager's name (a member's, or the guest's). */
export const villagerNameOf = (v: Pick<WeekView, 'people' | 'guest'>, w: Who): string => villagerOf(v, w).villagerName;
/** Something of each person's (A, B, the guest), by who. */
export const perWho = <T>(f: (w: Who) => T): Record<Who, T> => ({ A: f('A'), B: f('B'), G: f('G') });

/** A person's chip colour (yuzu A, mint B, lilac the guest). */
export const tagOf = (w: Who): string => (w === 'A' ? 'var(--c-yuzu)' : w === 'B' ? 'var(--c-mint)' : 'var(--c-lilac)');
