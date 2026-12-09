import { describe, expect, it } from 'vitest';
import { clearRetired, configureStorage, DEVICE, keptMoneyLocale, moneyLocale, type KV } from './storage.ts';

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('clearRetired', () => {
  it("removes ききみみ's and its mic's old keys, and nothing else", () => {
    const kv = new Mem();
    for (const k of ['island.kikimimiGames', 'island.kikiWeekGoal', 'island.kikiOnboarded', 'island.kikiLandmarks', 'island.kikiSame', 'island.mic'])
      kv.setItem(k, '1');
    kv.setItem(DEVICE.englishLesson, '{}');
    kv.setItem(DEVICE.sound, '{}');
    clearRetired(kv);
    expect([...kv.m.keys()].sort()).toEqual([DEVICE.englishLesson, DEVICE.sound].sort());
    clearRetired(kv);
    expect(kv.m.size).toBe(2);
  });
  it('a phone without storage: nothing happens', () => {
    expect(() => clearRetired(null)).not.toThrow();
  });
});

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
