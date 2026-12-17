// ごはん's levels (Food.svelte): what each level is. The stack, its push / pop with the scroll and focus kept, and its
// motion are ui-state/levels.svelte.ts NavLevels' (`FoodLevels`).
import type { NavLevels } from '#lib/ui-state/levels.svelte.ts';
import type { FoodEntry, FoodSnap, Meal } from '#lib/contract/food.ts';
import type { Who } from '#lib/types.ts';
import type { Item } from '#lib/food/index.ts';
import type { Recipe } from '#lib/model/food.ts';

/** A food picked: a custom food still there logs afresh (`cid`); a serving with no weight (`sv`) by the serving; an
 *  `sv` snapshot whose food is gone (or a recipe's) logs from that snapshot (`snap`). */
export type Picked = { item: Item; cid?: string; sv?: boolean; snap?: FoodSnap };
/** Where the custom food editor goes on to once saved: a meal's amount, a recipe's ingredient, or back (to the search). */
export type Then = { meal: Meal } | { ingredient: true } | null;
/** A search's own state, kept on its level (the search unmounts under a level over it; ‹ brings it back as left): the
 *  query, the row open in place (its key; once くわしく was tapped, the food and amount it had), the rows as listed (`ids`:
 *  a dataset come in meanwhile never moves them) and every row drawn. A
 *  food logged from it starts it afresh (newKept). */
export type Kept = { q: string; open: { key: string; id?: string; g?: number; u?: string | null } | null; all: boolean; ids?: string[] };
export const newKept = (): Kept => ({ q: '', open: null, all: false });
/** The recipe and custom food levels: whose, from what opened them (deleted meanwhile, it stays theirs: read-only). */
export type Level =
  | { k: 'search'; meal: Meal; added: string[]; s: Kept }
  | ({ k: 'amount'; meal: Meal; g0?: number; u0?: string; entry?: FoodEntry } & Picked)
  | { k: 'custom'; id: string | null; then: Then; who?: Who }
  | { k: 'quick'; meal: Meal }
  | { k: 'scan'; meal: Meal }
  | { k: 'repeat'; meal: Meal }
  | { k: 'recipe'; id: string | null; who?: Who }
  | { k: 'rsearch'; from: number; s: Kept }
  | ({ k: 'ritem'; g0?: number; u0?: string; i?: number } & Picked)
  | { k: 'rlog'; r: Recipe; meal: Meal };
export type LevelOf<K extends Level['k']> = Extract<Level, { k: K }>;
/** ごはん's level stack. */
export type FoodLevels = NavLevels<Level>;
/** A level of kind `k` (NavLevels' find / has / backOver take a predicate). */
export const isK = <K extends Level['k']>(k: K) => (l: Level): l is LevelOf<K> => l.k === k;
/** Back to the day: no level open. */
export const home = (levels: FoodLevels): void => levels.backTo(0);
