// お金's shared words in the app's language (docs/finance.md "Words"): the phone's in Japanese, the desk's in English
// (/money/'s route sets English while the window is wide). For the parts both use (labels.ts, history.ts, entryDraft.ts,
// pair.ts); a desk-only part says its English as it is.
import { i18n } from '#lib/i18n/state.svelte.ts';

/** `ja` or `en`, as the app's language is now (read inside a $derived or a template: follows a switch). */
export const jaEn = <T>(ja: T, en: T): T => (i18n.locale === 'en' ? en : ja);
