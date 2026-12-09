// Tiny homegrown i18n: two flat catalogs, `{param}` interpolation, ベル formatting (dates and times: format.ts).
// Japanese is bundled; English is its own chunk, loaded the first time it's asked for.
import { getContext, setContext } from 'svelte';
import ja from './ja.json';
import { applyLocale, i18n, type Locale } from './state.svelte.ts';
import { swallowed } from '#lib/quiet.ts';
import { memo } from '#lib/once.ts';

export { i18n, type Locale };

type Catalog = Record<string, string>;
const catalogs: Record<Locale, Catalog> = { ja, en: {} };

type English = () => Promise<{ default: Catalog }>;
/** A lazily loaded part's English (addStrings): its strings fetched once, and whether they and the shared catalog's are
 *  in (`loaded`: read in a template or a $derived, it follows the load: i18n.rev). */
interface PartEnglish {
  /** The shared catalog's English (en.json: the ui parts' common.*) and this part's alone, no other part's. */
  load(): Promise<void>;
  readonly loaded: boolean;
}
/** The lazily loaded parts' English, each a chunk of its own. */
const parts: { one: () => Promise<void>; done: boolean }[] = [];
/** A fetch kept until it lands, let go when it fails (a later ask fetches again). */
const once = (load: () => Promise<void>): (() => Promise<void>) => {
  let p: Promise<void> | null = null;
  return () =>
    (p ??= load().catch((e: unknown) => {
      p = null;
      throw e;
    }));
};
const shared = once(() => import('./en.json').then((m) => void (catalogs.en = { ...m.default, ...catalogs.en })));

let english: Promise<void> | null = null;
/** Load the English catalog (once), and every part's loaded so far. Lazily loaded parts may have added their English
 *  strings already: they stay. */
export const loadEnglish = (): Promise<void> =>
  (english ??= Promise.all([shared(), ...parts.map((x) => x.one())]).then(
    () => {
      for (const x of parts) x.done = true;
      i18n.rev++;
    },
    (e: unknown) => {
      english = null;
      throw e;
    }
  ));

let wanted: Locale = 'ja';
/** Switch the language: Japanese at once, English once its catalog is in (until then the strings stay Japanese). */
export function setLocale(locale: Locale): void {
  wanted = locale;
  if (locale === 'ja') return applyLocale('ja');
  void loadEnglish().then(() => wanted === 'en' && applyLocale('en'), () => swallowed('i18n.en'));
}

type Params = Record<string, string | number | null | undefined>;

/** Strings merged in as they are (the bots' English-only pages; perLocaleCatalog's, one language each). */
export function addCatalog(extra: Record<Locale, Catalog>): void {
  Object.assign(catalogs.ja, extra.ja);
  Object.assign(catalogs.en, extra.en);
}

/** A catalog of its own per language (a chunk each: the tent's names, the balloon catalogue's), merged in the first
 *  time a language's is wanted (once; a failed load asked for again): its loader. `rev`: what reads a name reads it
 *  again once it's in (t's rev: the tent's; the catalogue's callers wait for the load). */
export function perLocaleCatalog(ja: () => Promise<{ default: Catalog }>, en: () => Promise<{ default: Catalog }>, o: { rev?: true } = {}): (locale: Locale) => Promise<void> {
  const loads = new Map<Locale, Promise<void>>();
  return (locale) => memo(loads, locale, () => (locale === 'ja' ? ja() : en()).then((m) => {
    addCatalog(locale === 'ja' ? { ja: m.default, en: {} } : { ja: {}, en: m.default });
    if (o.rev) i18n.rev++;
  }));
}

/** A lazily loaded part's own strings (kenkou.ts), merged in once its chunk loads: its Japanese at once, its English
 *  (`en`, a chunk of its own) fetched only once English is wanted (now, or at the switch; or the part's alone: the
 *  returned `load`, お金's own language); Japanese meanwhile. */
export function addStrings(ja: Catalog, en: English): PartEnglish {
  Object.assign(catalogs.ja, ja);
  const x = { one: once(() => en().then((m) => void Object.assign(catalogs.en, m.default))), done: false };
  parts.push(x);
  const load = (): Promise<void> => Promise.all([shared(), x.one()]).then(() => void ((x.done = true), i18n.rev++));
  if (english) void english.then(load).catch(() => swallowed('i18n.en'));
  return {
    load,
    get loaded() {
      void i18n.rev;
      return x.done;
    }
  };
}

function interpolate(msg: string, params?: Params): string {
  if (!params) return msg.replace(/\{\w+\}/g, '');
  return msg.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    return v === undefined || v === null ? '' : String(v);
  });
}

/** True when the key exists in the current (or default) catalog. */
function has(key: string, locale: Locale = i18n.locale): boolean {
  return key in catalogs[locale] || key in catalogs.ja;
}

/** The language inLocale pins while its function runs. */
let pinned: Locale | null = null;
/** `fn`'s t() calls in `locale` (null: the app's), synchronously: a page in one language whatever the app's (ボット →
 *  Jobs is English only), its helpers (when.ts's dates, the verdict's words) included. */
export function inLocale<T>(locale: Locale | null, fn: () => T): T {
  if (!locale) return fn();
  const was = pinned;
  pinned = locale;
  try {
    return fn();
  } finally {
    pinned = was;
  }
}

const PIN = Symbol('i18n.pin');
type Pin = Locale | (() => Locale);
/** In a component's script: its subtree in `locale` (the shared parts' scoped() reads it). English's catalog loads now.
 *  A getter: a language that changes (お金's, components/finance/lang.svelte.ts), read at each call; its owner loads
 *  English. */
export function pinLocale(locale: Pin): void {
  setContext(PIN, locale);
  if (locale === 'en') void loadEnglish().catch(() => swallowed('i18n.en'));
}
/** In a component's script: t() and `at` (a helper's call) in its subtree's pinned language (pinLocale), else the app's. */
export function scoped(): { t: (key: string, params?: Params) => string; at: <T>(fn: () => T) => T } {
  const pin = getContext<Pin | undefined>(PIN);
  const at = <T>(fn: () => T): T => inLocale(typeof pin === 'function' ? pin() : (pin ?? null), fn);
  return { t: (key, params) => at(() => t(key, params)), at };
}

/** Translate `key`; falls back to Japanese, then to the key itself. */
export function t(key: string, params?: Params, locale: Locale = pinned ?? i18n.locale): string {
  void i18n.rev;
  const msg = catalogs[locale][key] ?? catalogs.ja[key];
  if (msg === undefined) return key;
  return interpolate(msg, params);
}

/**
 * しずえ's (the host's) line. The model picks the key (`host.*`); bare keys work too. Unknown keys fall back to
 * `host.default`. `{bells}` amounts are formatted.
 */
export function hostLine(key: string, params?: Params): string {
  const full = `host.${key.replace(/^host\./, '')}`;
  if (!has(full)) return t('host.default');
  const p = { ...params };
  if (typeof p.bells === 'number') p.bells = formatBells(p.bells);
  return t(full, p);
}

/** One formatter for every tile and row (making one is the cost). */
const NUM = new Intl.NumberFormat('en-US');

/** `1,234 ベル` / `1,234 Bells` (play money). `signed`: `+620 ベル` (a gain; a loss is always `−`). */
export function formatBells(amount: number, opts: { signed?: boolean } = {}): string {
  const n = Math.round(amount);
  const digits = NUM.format(Math.abs(n));
  const sign = n < 0 ? '−' : opts.signed && n > 0 ? '+' : '';
  return t('bells.amount', { n: sign + digits });
}

/** Just the digits with separators: `1,234` (when the unit is drawn apart, e.g. a big total). */
export const formatNum = (n: number): string => NUM.format(Math.round(n));

