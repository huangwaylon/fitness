import { describe, expect, it } from 'vitest';
import { configureStorage, devicePref, DEVICE, keptMoneyLocale, moneyLocale, type KV } from './storage.ts';

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('moneyLocale (お金’s own language on this device)', () => {
  it('never set: the device’s language now, kept at once, so a later island switch never moves it', () => {
    const kv = new Mem();
    configureStorage({ local: kv });
    kv.setItem(DEVICE.locale, '"en"');
    expect(keptMoneyLocale()).toBeNull();
    expect(moneyLocale()).toBe('en');
    expect(kv.getItem(DEVICE.moneyLocale)).toBe('"en"');
    kv.setItem(DEVICE.locale, '"ja"');
    expect([moneyLocale(), keptMoneyLocale()]).toEqual(['en', 'en']);
    expect(kv.getItem(DEVICE.locale)).toBe('"ja"');
  });
  it('set: kept whatever the device’s; anything else read as never set', () => {
    const kv = new Mem();
    configureStorage({ local: kv });
    kv.setItem(DEVICE.locale, '"en"');
    kv.setItem(DEVICE.moneyLocale, '"ja"');
    expect(moneyLocale()).toBe('ja');
    kv.setItem(DEVICE.moneyLocale, '"fr"');
    expect(keptMoneyLocale()).toBeNull();
    expect(moneyLocale()).toBe('en');
    expect(kv.getItem(DEVICE.moneyLocale)).toBe('"en"');
  });
  it('no storage: Japanese, this visit', () => {
    configureStorage({ local: null });
    expect(moneyLocale()).toBe('ja');
  });
});

describe("a phone's choice (devicePref)", () => {
  const units = () => devicePref<'km' | 'mi'>('u', (v) => (v === 'km' || v === 'mi' ? v : null), 'km');
  it('read through parse, the fallback for none, an empty one or not one; written as format says', () => {
    const kv = new Mem();
    configureStorage({ local: kv });
    expect(units().read()).toBe('km');
    for (const bad of ['', 'feet']) {
      kv.setItem('u', bad);
      expect(units().read()).toBe('km');
    }
    expect(units().write('mi')).toBe(true);
    expect([kv.getItem('u'), units().read()]).toEqual(['mi', 'mi']);
    const on = devicePref('b', (v) => (v === '1' ? true : v === '0' ? false : null), false, (b) => (b ? '1' : '0'));
    on.write(true);
    expect([kv.getItem('b'), on.read()]).toEqual(['1', true]);
    // (String by default: a number kept as its text)
    devicePref('n', (v) => (v ? Number(v) : null), 1).write(71.5);
    expect(kv.getItem('n')).toBe('71.5');
  });
  it('a store that throws, or none: the fallback, and a write false', () => {
    const bad: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
    configureStorage({ local: bad });
    expect([units().read(), units().write('mi')]).toEqual(['km', false]);
    configureStorage({ local: null });
    expect([units().read(), units().write('mi')]).toEqual(['km', false]);
  });
});
