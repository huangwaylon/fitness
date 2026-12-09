// お金's language (docs/finance.md "Words"): its own on each device (設定 → 言語; sync/storage.ts moneyLocale), never
// the island's, which it never changes either; the desk's English while it shows (routes/money: `desk`). お金's
// strings (`t`), its shared words (`jaEn`: labels.ts, history.ts), its months and days (their helpers' `locale`) read
// it; the ui parts in it (Sheet, NavButton, Toast, Lazy) through MoneySheet's pinLocale. The /money phone app's whole
// page follows it (MoneyApp). A desk-only part writes its English directly.
import '#lib/i18n/money.ts';
import { loadEnglish, t as appT, type Locale } from '#lib/i18n/index.ts';
import { swallowed } from '#lib/quiet.ts';
import { DEVICE, localKV, moneyLocale, writeJson } from '#lib/sync/storage.ts';

const s = $state<{ chosen: Locale | null; desk: boolean }>({ chosen: null, desk: false });
/** The kept one, read once (the first read keeps the device's language: moneyLocale). */
let kept: Locale | undefined;
/** The last one picked (English shows once its strings are in: a pick of 日本語 meanwhile wins). */
let wanted: Locale | null = null;

export const finLang = {
  /** お金's language now (read inside a $derived or a template: follows a switch). */
  get locale(): Locale {
    return s.desk ? 'en' : (s.chosen ?? (kept ??= moneyLocale()));
  },
  /** The desk shows (English, whatever the phone's 言語). */
  set desk(on: boolean) {
    s.desk = on;
  }
};

/** 設定 → 言語: kept on this device at once, shown at once in Japanese, in English once its strings are in. */
export function setFinLang(locale: Locale): void {
  writeJson(localKV(), DEVICE.moneyLocale, (wanted = locale));
  if (locale === 'ja') return void (s.chosen = 'ja');
  void loadEnglish().then(() => void (wanted === 'en' && (s.chosen = 'en')), () => swallowed('i18n.en'));
}

/** English's strings, when お金 is in English (the island's sheet's chunk waits for them: no Japanese first frame). */
export const finStrings = (): Promise<void> => (finLang.locale === 'en' ? loadEnglish().catch(() => swallowed('i18n.en')) : Promise.resolve());

/** An お金 string in お金's language (i18n t). */
export const t = (key: string, params?: Parameters<typeof appT>[1]): string => appT(key, params, finLang.locale);

/** `ja` or `en`, as お金's language is now. */
export const jaEn = <T>(ja: T, en: T): T => (finLang.locale === 'en' ? en : ja);
