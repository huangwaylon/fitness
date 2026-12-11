// The sheet's banners (Food.svelte's levels, every flow's): a meal's name, a confirmation docked low, and a removal's
// with its 取り消す.
import { t } from '#lib/i18n/index.ts';
import { cue } from '#lib/sound/cues.ts';
import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';

export const mealName = (k: string): string => t(`food.meal.${k}`);
/** The banner's words for an entry added to a meal: `said(...addedTo(meal))`. */
export const addedTo = (meal: string): [string, Record<string, string>] => ['food.added', { meal: mealName(meal) }];
/** A confirmation inside the sheet: short, docked low (never over the level it lands on); `sad`: no pleased reaction. */
export const said = (key: string, vars: Record<string, string> = {}, sad = false): void =>
  toasts.show(t(key, vars), 2200, { low: true, ...(sad ? {} : { reaction: 'pleased' }) });
/** An act's banner with its 取り消す running `run` (low, as the sheet's others): a removal's with the undo cue, an
 *  addition's or a change's (`done`) with the pleased reaction. */
export function undoable(key: string, vars: Record<string, string>, run: () => void, done = false): void {
  if (!done) cue('undo');
  toasts.show(t(key, vars), UNDO_MS, { low: true, ...(done ? { reaction: 'pleased' } : {}), action: { label: t('common.undo'), run } });
}
