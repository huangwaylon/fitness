// Text in both languages without a catalog key: the chrome's own tables (the maps', 保存した場所's: both sides always)
// and the guides' and trails' data (contract/pack.ts L: a side may be missing). Pure.
import type { Locale } from './state.svelte.ts';

/** A text in both languages, both sides always (a chrome table's). */
export type Pair = Record<Locale, string>;

const other = (locale: Locale): Locale => (locale === 'ja' ? 'en' : 'ja');

/** The reader's side of a pair, else the other ('' for none). */
export const pick = (l: Partial<Pair> | undefined | null, locale: Locale): string => (l ? (l[locale] ?? l[other(locale)] ?? '') : '');

/** Whether a pair is shown in the other language than the reader's (no side of its own: lang="…" on it). */
export const otherLang = (l: Partial<Pair> | undefined | null, locale: Locale): Locale | null => (l && !l[locale] && l[other(locale)] ? other(locale) : null);
