// The desk's category picker (CatPicker.svelte, the grid's cell, gridPlan's paste and fill): a category is one of
// Settings' (the config's `cats`) or none, never a free text (docs/finance.md "The desktop"); a row's own category,
// unchanged, stays (Settings may have dropped it: the record keeps it too, contract/finCats.ts). Pure.
import { fold } from '#lib/contract/fold.ts';

/** What a refused category says (the cell, the picker, a plan's issue). */
export const notACat = (text: string): string => `Not a category in Settings: ${text}`;
/** None's words (what the cell shows for none, and the Japanese keyboard's). */
const NONE = new Set(['', fold('Uncategorized'), fold('未分類')]);

/**
 * The category a typed or pasted text names: '' none (nothing, Uncategorized, 未分類), one of Settings' as Settings
 * spells it (case, width and kana aside: contract/fold.ts), `keep` (the row's own, as it is), or null: not a category.
 */
export function catOf(text: string, cats: readonly string[], keep = ''): string | null {
  const t = text.trim(), f = fold(t);
  if (NONE.has(f)) return '';
  if (keep && (t === keep || fold(keep) === f)) return keep;
  return cats.find((c) => fold(c) === f) ?? null;
}

/**
 * The picker's list for what's typed: every choice while the text names one (or is empty), else those containing it,
 * the ones starting with it first. Choices: Settings' categories, the row's own (`keep`) when Settings lacks it, and
 * none ('') when `none`.
 */
export function catChoices(text: string, cats: readonly string[], keep = '', none = true): string[] {
  const all = [...(none ? [''] : []), ...cats, ...(keep && !cats.includes(keep) ? [keep] : [])];
  const f = fold(text.trim());
  if (!f || catOf(text, cats, keep) !== null) return all;
  const hits = all.filter((c) => fold(c || 'Uncategorized').includes(f));
  const starts = (c: string) => fold(c || 'Uncategorized').startsWith(f);
  return [...hits.filter(starts), ...hits.filter((c) => !starts(c))];
}
