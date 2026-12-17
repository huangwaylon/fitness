// お金's own language (lang.svelte.ts): its first read keeps the device's language, then it's its own both ways: the
// island's switch never moves it, its 設定 → 言語 never moves the island's (no pref, no island.locale); its strings, its
// shared words and the desk's English.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KV } from '#lib/sync/storage.ts';

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let kv: Mem;
async function load() {
  const storage = await import('#lib/sync/storage.ts');
  storage.configureStorage({ local: kv });
  const i18n = await import('#lib/i18n/index.ts');
  return { ...i18n, appT: i18n.t, ...(await import('#lib/i18n/state.svelte.ts')), ...(await import('./lang.svelte.ts')), DEVICE: storage.DEVICE, LIVE: storage.LIVE };
}

beforeEach(() => {
  vi.resetModules();
  kv = new Mem();
});

describe('finLang', () => {
  it('first read: the device’s language then (the island’s, as last shown), kept at once; the island’s switch after never moves it', async () => {
    const m = await load();
    m.applyLocale('en');
    kv.setItem(m.DEVICE.locale, '"en"');
    void m.finLang.locale;
    expect(kv.getItem(m.DEVICE.moneyLocale)).toBe('"en"');
    await m.finStrings();
    expect(m.finLang.locale).toBe('en');
    m.applyLocale('ja');
    kv.setItem(m.DEVICE.locale, '"ja"');
    expect(m.finLang.locale).toBe('en');
  });

  it('a kept English shows only once its strings are in: Japanese throughout till then (strings, words, the locale dates and `lang` read)', async () => {
    kv.setItem('island.money.locale', '"en"');
    const m = await load();
    expect(m.finLang.locale).toBe('ja');
    expect(m.t('fin.set.lang')).toBe('言語');
    expect(m.jaEn('設定', 'Settings')).toBe('設定');
    await m.finStrings();
    expect(m.finLang.locale).toBe('en');
    expect(m.t('fin.set.lang')).toBe('Language');
    expect(m.i18n.locale).toBe('ja');
  });

  it('a kept English whose strings can’t load (offline, none cached): Japanese, and kept for the next try', async () => {
    kv.setItem('island.money.locale', '"en"');
    vi.doMock('#lib/i18n/money.en.json', () => {
      throw new Error('offline');
    });
    const m = await load();
    await m.finStrings();
    expect(m.finLang.locale).toBe('ja');
    expect(m.t('fin.set.lang')).toBe('言語');
    expect(kv.getItem(m.DEVICE.moneyLocale)).toBe('"en"');
    vi.doUnmock('#lib/i18n/money.en.json');
  });

  it('お金’s English fetches its own strings and the shared ones alone, never another part’s', async () => {
    kv.setItem('island.money.locale', '"en"');
    const m = await load();
    const other = vi.fn(async () => ({ default: { 'x.word': 'word' } }));
    m.addStrings({ 'x.word': 'ことば' }, other);
    await m.finStrings();
    expect(m.finLang.locale).toBe('en');
    expect(m.t('common.cancel')).toBe('Cancel');
    expect(other).not.toHaveBeenCalled();
    expect(m.appT('x.word', undefined, 'en')).toBe('ことば');
    await m.loadEnglish();
    expect(other).toHaveBeenCalledOnce();
    expect(m.appT('x.word', undefined, 'en')).toBe('word');
  });

  it('設定 → 言語 日本語: at once and kept; the island’s language, its kept one and the queue untouched', async () => {
    const m = await load();
    m.applyLocale('en');
    kv.setItem(m.DEVICE.locale, '"en"');
    void m.finLang.locale;
    m.setFinLang('ja');
    expect(m.finLang.locale).toBe('ja');
    expect(kv.getItem(m.DEVICE.moneyLocale)).toBe('"ja"');
    expect(m.i18n.locale).toBe('en');
    expect(kv.getItem(m.DEVICE.locale)).toBe('"en"');
    expect(kv.getItem(m.LIVE.queue)).toBeNull();
  });

  it('English once its strings are in: お金’s strings and words in English, the app’s still Japanese', async () => {
    const m = await load();
    expect(m.finLang.locale).toBe('ja');
    m.setFinLang('en');
    expect(kv.getItem(m.DEVICE.moneyLocale)).toBe('"en"');
    await m.finStrings(); // (its load awaited, not polled: waitUntil's 1 s deadline races a loaded machine)
    expect(m.t('fin.set.lang')).toBe('Language');
    expect(m.jaEn('設定', 'Settings')).toBe('Settings');
    expect(m.i18n.locale).toBe('ja');
    expect(m.appT('fin.set.lang')).toBe('言語');
  });

  it('a 日本語 picked while English loads wins', async () => {
    const m = await load();
    m.setFinLang('en');
    m.setFinLang('ja');
    await m.loadEnglish();
    expect(m.finLang.locale).toBe('ja');
    expect(kv.getItem(m.DEVICE.moneyLocale)).toBe('"ja"');
  });

  it('the desk: English while it shows, お金’s own back after, nothing stored', async () => {
    kv.setItem('island.money.locale', '"ja"');
    const m = await load();
    m.finLang.desk = true;
    expect(m.finLang.locale).toBe('en');
    expect(m.jaEn('設定', 'Settings')).toBe('Settings');
    m.finLang.desk = false;
    expect(m.finLang.locale).toBe('ja');
    expect(kv.getItem(m.DEVICE.moneyLocale)).toBe('"ja"');
  });

  it('finStrings: English’s catalog in before the island’s sheet shows, only when お金 is in English', async () => {
    kv.setItem('island.money.locale', '"en"');
    const m = await load();
    await m.finStrings();
    expect(m.t('fin.set.lang')).toBe('Language');
    expect(m.i18n.locale).toBe('ja');
  });
});
