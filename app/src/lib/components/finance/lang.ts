// お金's shared words in the app's language (docs/finance.md "Words"): the phone in Japanese, the desk in English (/money/'s
// route sets English while the window is wide). For words both views show (labels.ts, history.ts, entryDraft.ts, pair.ts);
// a desk-only part writes its English directly, with no jaEn.
import { i18n } from '#lib/i18n/state.svelte.ts';

/** `ja` or `en`, as the app's language is now (read inside a $derived or a template: follows a switch). */
export const jaEn = <T>(ja: T, en: T): T => (i18n.locale === 'en' ? en : ja);
