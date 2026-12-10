// featureUse.ts: this phone's openings by Tokyo day, the last USE_DAYS counted, the most opened first.
import { beforeEach, describe, expect, it } from 'vitest';
import { configureStorage, DEVICE, type KV } from '#lib/sync/storage.ts';
import { noteUse, topUses, usedLately, USE_DAYS } from './featureUse.ts';

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 10, 3); // 12:00 Tokyo
let m: Map<string, string>;
beforeEach(() => {
  m = new Map();
  const local: KV = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  configureStorage({ local, session: null });
});

describe('featureUse', () => {
  it('the most opened first, a tie to the most recent; only the ids asked; at most n', () => {
    for (let i = 0; i < 3; i++) noteUse('food', T0 - 2 * DAY);
    noteUse('shop', T0 - 3 * DAY);
    noteUse('shop', T0);
    noteUse('bots', T0 - DAY);
    noteUse('bots', T0 - 5 * DAY);
    noteUse('todo.form', T0);
    expect(topUses(['bots', 'shop', 'food', 'english'], 3, T0)).toEqual(['food', 'shop', 'bots']);
    expect(topUses(['bots', 'shop', 'food'], 2, T0)).toEqual(['food', 'shop']);
    expect([usedLately('english', T0), usedLately('shop', T0)]).toEqual([false, true]);
  });
  it('only the last USE_DAYS count, and the older ones are dropped as it writes', () => {
    noteUse('english', T0 - USE_DAYS * DAY);
    noteUse('hiking', T0 - (USE_DAYS - 1) * DAY);
    expect(topUses(['english', 'hiking'], 3, T0)).toEqual(['hiking']);
    noteUse('shop', T0);
    expect(Object.keys(JSON.parse(m.get(DEVICE.featureUse)!) as object).sort()).toEqual(['hiking', 'shop']);
  });
  it('none counted (a new phone): nothing made ready; a broken value read as none', () => {
    expect(topUses(['food', 'shop'], 3, T0)).toEqual([]);
    m.set(DEVICE.featureUse, '"x"');
    expect(topUses(['food'], 3, T0)).toEqual([]);
    noteUse('food', T0);
    expect(topUses(['food'], 3, T0)).toEqual(['food']);
  });
});
