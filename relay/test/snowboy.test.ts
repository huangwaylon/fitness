// A winter day's snowboy on the record (docs/backend.md "Events" `snowboy`, contract/snow.ts): one a day (its id the
// day's, the latest kept), anyone's (the guest's too), its day yesterday to tomorrow, the perfect verdict checked;
// a large snowflake sells at NH's ÷ 20. Made-up data only.
import { beforeEach, describe, expect, it } from 'vitest';
import { StoreCore } from '../src/store.ts';
import { memSql } from './sqlite.ts';
import { KEY_A, KEY_B, KEY_C, storeOf } from './fixtures.ts';
import { SELL } from '../../app/src/lib/contract/shopPrices.ts';

const T0 = Date.parse('2027-01-10T03:00:00.000Z'); // 12:00 Tokyo, 2027-01-10

describe('the record: snowboys', () => {
  let now: number;
  let store: StoreCore;
  beforeEach(() => {
    now = T0;
    store = storeOf(memSql(), () => now);
  });
  const call = (key: string, action: string, extra: object = {}) => store.handle({ key, action, ...extra }, 100) as Record<string, any>;
  let n = 0;
  const send = (key: string, data: object) => {
    now += 1000;
    return call(key, 'event', { id: `s${++n}`, type: 'snowboy', data });
  };
  const rows = (key: string) => (call(key, 'snapshot').rows.events as string[][]).filter((r) => r[3] === 'snowboy').map((r) => [r[1], JSON.parse(r[4])]);
  const sb = (d: string, b: number, h: number, perfect: boolean, at = [300, 400]) => ({ id: `sb-${d}`, d, at, b, h, perfect });

  it('keeps one a day (the latest), anyone’s, the guest’s too', () => {
    expect(send(KEY_A, sb('2027-01-10', 60, 40, false)).ok).toBe(true);
    expect(send(KEY_B, sb('2027-01-10', 95, 86, true)).ok).toBe(true);
    expect(send(KEY_C, sb('2027-01-09', 50, 50, false)).ok).toBe(true);
    expect(rows(KEY_A)).toEqual([['B', sb('2027-01-10', 95, 86, true)], ['G', sb('2027-01-09', 50, 50, false)]]);
  });

  it('refuses a wrong verdict, a larger head, another day’s id, a far day or a bad shape', () => {
    const bad = [
      sb('2027-01-10', 95, 86, false), sb('2027-01-10', 60, 40, true), sb('2027-01-10', 40, 60, false),
      { ...sb('2027-01-10', 60, 40, false), id: 'sb-2027-01-09' }, sb('2027-01-12', 60, 40, false), sb('2027-01-08', 60, 40, false),
      sb('2027-01-10', 60, 40, false, [300]), { ...sb('2027-01-10', 60, 40, false), who: 'A' }, sb('2027-01-10', 101, 40, false)
    ];
    expect(bad.map((d) => send(KEY_A, d).ok)).toEqual(bad.map(() => false));
    expect(rows(KEY_A)).toEqual([]);
  });

  it('a large snowflake sells for NH’s 2,500 Bells ÷ 20', () => {
    expect(SELL['goods:large-snowflake']).toBe(125);
  });
});
