// The people: their default names and birthdays, and the guest's (config/rules.ts re-exports them: a module of their
// own so the /money app names the two without the island's rules).
import type { PersonId } from '#lib/types.ts';

/**
 * The default villager names (until changed in むらびと) and birthdays ('MM-DD', Tokyo; null turns the island's birthday off for that person: docs/design.md "Birthdays").
 */
export const PEOPLE: Record<PersonId, { villager: string; birthday: string | null }> = {
  A: { villager: 'ウェイ', birthday: '10-06' },
  B: { villager: 'うめ', birthday: '03-04' }
};

/** The guest (docs/design.md "The guest"): the name its villager has until it picks one (its look: villagers/look.ts).
 *  `was`: the old default, stored by a guest who saved it unchanged: read as the default. */
export const GUEST = { villager: 'ゲスト', was: 'おきゃくさん' } as const;
