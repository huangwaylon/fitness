// The record's rules (contract/record.ts): `prefTaken` agrees with what the model takes, and the slots.
import { describe, expect, it } from 'vitest';
import { eventSlot, goalDay, prefTaken, SPEND_PAST_DAYS, spendOf, TALLY_PAST_DAYS, validEventData } from './record.ts';
import { DEFAULT_LOOKS } from './look.ts';
import { PRICE_HALVED_MS } from './rules.ts';
import { stockOf, buyPrice } from './stock.ts';
import { validEvent } from './shopCheck.ts';
import { snowboyPerfect } from './snow.ts';
import { reduce } from '../model/state.ts';
import type { EventRow } from './api.ts';

describe('prefTaken', () => {
  it('is exactly what the model takes (a pref it ignores leaves the earlier one in force)', () => {
    const cases: [string, unknown][] = [
      ['locale', 'ja'], ['locale', 'fr'], ['villagerName', 'うめ'], ['villagerName', '  '], ['villagerName', 'x'.repeat(21)], ['villagerName', 7],
      ['villager', 'ankha'], ['villager', 'Ankha'], ['goalWeight', 60.5], ['goalWeight', 60.55], ['goalWeight', null], ['goalWeight', ''], ['goalWeight', 400],
      ['goalBodyFat', 22.5], ['goalBodyFat', 3], ['goalBodyFat', 60], ['goalBodyFat', 2.9], ['goalBodyFat', 60.1], ['goalBodyFat', 22.55], ['goalBodyFat', null], ['goalBodyFat', ''], ['goalBodyFat', '22'],
      ['moveGoal', 450], ['moveGoal', 450.5], ['moveGoal', 50], ['stepsGoal', 9000], ['stepsGoal', 9100], ['nope', 1],
      ['look', { kind: 'player', look: DEFAULT_LOOKS.B }], ['look', { kind: 'player', look: { hair: 'PlayerHair12' } }], ['look', { kind: 'player' }], ['look', 'goldie'], ['look', null],
      ['savedLooks', [{ id: 'abcd1234', name: 'あ', look: DEFAULT_LOOKS.A }]], ['savedLooks', 'x'],
      ['goalWeightFrom', '2026-10-02'], ['goalWeightFrom', null], ['goalWeightFrom', ''], ['goalWeightFrom', '2026-02-30'], ['goalWeightFrom', 20261002]
    ];
    const before: EventRow = ['2026-11-01T00:00:00.000Z', 'A', 'p0', 'pref', ''];
    const seed: Record<string, unknown> = { look: { kind: 'villager' }, savedLooks: [], locale: 'en', villagerName: 'ウェイ', villager: 'bob', goalWeight: 70, goalBodyFat: 25, moveGoal: 300, stepsGoal: 7000, goalWeightFrom: '2026-10-01' };
    for (const [key, value] of cases) {
      const base = reduce({ metrics: [], events: [[...before.slice(0, 4), JSON.stringify({ key, value: seed[key] ?? 1 })] as EventRow] });
      const after = reduce({ metrics: [], events: [[...before.slice(0, 4), JSON.stringify({ key, value: seed[key] ?? 1 })] as EventRow, ['2026-11-01T00:00:01.000Z', 'A', 'p1', 'pref', JSON.stringify({ key, value })]] });
      const pick = (s: ReturnType<typeof reduce>) => JSON.stringify([s.prefs.A, s.dailyGoals.A.move.map((g) => g.v), s.dailyGoals.A.steps.map((g) => g.v)]);
      const changedOrSame = pick(after) !== pick(base) || value === seed[key];
      expect(prefTaken(key, value), `${key} ${JSON.stringify(value)}`).toBe(key !== 'nope' && changedOrSame);
    }
  });
});

describe('eventSlot', () => {
  const at = Date.parse('2026-11-01T15:30:00.000Z'); // 00:30 on 11-02 in Tokyo
  it('a day row per sender and date, a cosmetic pref per subject, a goal per subject and Tokyo day, a decoration per scope and id', () => {
    expect(eventSlot('tally', 'A', 'A', { date: '2026-11-02' }, at)).toBe('tally|A|2026-11-02');
    expect(eventSlot('island', 'B', 'B', { date: '2026-11-02' }, at)).toBe('island|B|2026-11-02');
    expect(eventSlot('pref', 'A', 'A', { key: 'villager', value: 'ankha' }, at)).toBe('pref|A|villager');
    expect(eventSlot('pref', 'A', 'B', { key: 'goalWeight', value: 60, person: 'B' }, at)).toBe('pref|B|goalWeight');
    // the pace's start: its own slot per subject, the latest (written once, cleared with the goal)
    expect(eventSlot('pref', 'A', 'B', { key: 'goalWeightFrom', value: '2026-10-01', person: 'B' }, at)).toBe('pref|B|goalWeightFrom');
    expect(eventSlot('pref', 'B', 'B', { key: 'goalWeightFrom', value: null }, at)).toBe('pref|B|goalWeightFrom');
    expect(eventSlot('pref', 'B', 'B', { key: 'goalWeightFrom', value: '10/01' }, at)).toBeNull();
    // the body fat goal: latest only per person, like the weight goal (shown, never prices a day)
    expect(eventSlot('pref', 'B', 'A', { key: 'goalBodyFat', value: 18.5, person: 'A' }, at)).toBe('pref|A|goalBodyFat');
    expect(eventSlot('pref', 'A', 'A', { key: 'goalBodyFat', value: null }, at)).toBe('pref|A|goalBodyFat');
    expect(eventSlot('pref', 'A', 'A', { key: 'goalBodyFat', value: 61 }, at)).toBeNull(); // out of bounds: ignored
    expect(eventSlot('pref', 'B', 'A', { key: 'moveGoal', value: 450, person: 'A' }, at)).toBe('pref|A|moveGoal|2026-11-02');
    expect(eventSlot('pref', 'A', 'A', { key: 'moveGoal', value: 45 }, at)).toBeNull(); // the model ignores it
    expect(eventSlot('decor', 'A', 'A', { id: 'd000001' }, at)).toBe('decor||d000001');
    expect(eventSlot('decor', 'A', 'A', { id: 'd000001', sc: 't' }, at)).toBe('decor|t|d000001');
    for (const t of ['spend', 'spend_void', 'harvest', 'find']) expect(eventSlot(t, 'A', 'A', {}, at)).toBeNull();
  });

  it('the look and the コーデ: one each per person, the latest', () => {
    expect(eventSlot('pref', 'B', 'B', { key: 'look', value: { kind: 'player', look: DEFAULT_LOOKS.A } }, at)).toBe('pref|B|look');
    expect(eventSlot('pref', 'G', 'G', { key: 'look', value: null }, at)).toBe('pref|G|look');
    expect(eventSlot('pref', 'A', 'A', { key: 'savedLooks', value: [] }, at)).toBe('pref|A|savedLooks');
    expect(eventSlot('pref', 'A', 'A', { key: 'look', value: 'x' }, at)).toBeNull();
  });
});

describe('validEventData: the look', () => {
  const now = Date.parse('2026-11-05T03:00:00.000Z');
  const ok = (key: string, value: unknown) => validEventData('pref', { key, value }, now);
  it('takes a whole look, a villager, null, and at most 20 whole コーデ; refuses the rest', () => {
    expect(ok('look', { kind: 'player', look: DEFAULT_LOOKS.A })).toBe(true);
    expect(ok('look', { kind: 'villager' })).toBe(true);
    expect(ok('look', null)).toBe(true);
    expect(ok('look', { kind: 'player', look: { ...DEFAULT_LOOKS.A, hair: 'TopsTexX' } })).toBe(false);
    expect(ok('look', { kind: 'player', look: { hair: 'PlayerHair12' } })).toBe(false);
    expect(ok('look', 'goldie')).toBe(false);
    const s = (i: number) => ({ id: `abcd${String(i).padStart(4, '0')}`, name: `コーデ ${i}`, look: DEFAULT_LOOKS.B });
    expect(ok('savedLooks', [])).toBe(true);
    expect(ok('savedLooks', Array.from({ length: 20 }, (_, i) => s(i)))).toBe(true);
    expect(ok('savedLooks', Array.from({ length: 21 }, (_, i) => s(i)))).toBe(false);
    expect(ok('savedLooks', [{ ...s(1), name: 'x'.repeat(13) }])).toBe(false);
    expect(ok('savedLooks', null)).toBe(false);
  });
});

describe('validEventData: each type\'s shape', () => {
  const now = Date.parse('2026-11-05T03:00:00.000Z'); // 12:00 on 11-05 in Tokyo
  const T = now - 60_000, AHEAD = now + 2 * 86_400_000; // an op's `at`; one over a day past the record's clock
  const ok = (type: string, d: Record<string, unknown>) => validEventData(type, d, now);
  const RICE = { id: 'mext:01088', n: 'ごはん', k: 156, p: 2.5, fa: 0.3, c: 37.1, s: 0 };

  it('a spend names a reward at exactly its price; a void, a harvest and a find their ids', () => {
    expect(ok('spend', { spendId: 's1', item: 'snack', bells: 40 })).toBe(true);
    expect(ok('spend', { spendId: 's1', item: 'snack', bells: 39 })).toBe(false);
    expect(ok('spend', { spendId: 's1', item: 'caviar', bells: 40 })).toBe(false);
    expect(ok('spend', { spendId: '', item: 'snack', bells: 40 })).toBe(false);
    // at its price as of the record's clock: the halved ones only from rules.ts PRICE_HALVED_MS
    expect(ok('spend', { spendId: 's1', item: 'dinner', bells: 35 })).toBe(false);
    expect(validEventData('spend', { spendId: 's1', item: 'dinner', bells: 35 }, PRICE_HALVED_MS)).toBe(true);
    expect(validEventData('spend', { spendId: 's1', item: 'dinner', bells: 70 }, PRICE_HALVED_MS)).toBe(false);
    expect(validEventData('spend', { spendId: 's1', item: 'dinner', bells: 70 }, PRICE_HALVED_MS - 1)).toBe(true);
    expect(ok('spend_void', { spendId: 's1' })).toBe(true);
    expect(ok('spend_void', {})).toBe(false);
    expect(ok('harvest', { week: '2026-11-04' })).toBe(true);
    expect(ok('harvest', { week: 'Wednesday' })).toBe(false);
    expect(ok('find', { kind: 'fish', id: 'koi' })).toBe(true);
    expect(ok('find', { kind: 'gold', id: 'koi' })).toBe(false);
    // no other key (kept for good otherwise)
    expect(ok('spend', { spendId: 's1', item: 'snack', bells: 40, x: 1 })).toBe(false);
    expect(ok('spend_void', { spendId: 's1', x: 1 })).toBe(false);
    expect(ok('harvest', { week: '2026-11-04', x: 1 })).toBe(false);
    expect(ok('find', { kind: 'fish', id: 'koi', x: 1 })).toBe(false);
  });

  it('英語すごろく’s reward: its shape, its day not after the record’s (Tokyo) and up to 35 days before, up to 1000 a recipient', () => {
    const R = { g: 'sg-20261105-x1', v: 500, to: ['A', 'B', 'G'], d: '2026-11-05' };
    expect(ok('sg_reward', R)).toBe(true);
    expect(validEvent('sg_reward', R, now)).toBe(true);
    expect(ok('sg_reward', { ...R, d: '2026-11-04' })).toBe(true); // a game ended before midnight
    expect(ok('sg_reward', { ...R, d: '2026-11-03' })).toBe(true); // a phone offline over two midnights
    expect(ok('sg_reward', { ...R, d: '2026-10-01' })).toBe(true);
    expect(ok('sg_reward', { ...R, d: '2026-09-30' })).toBe(false);
    expect(ok('sg_reward', { ...R, d: '2026-11-06' })).toBe(false);
    // 00:30 on 11-06 in Tokyo (15:30 UTC on 11-05): the record's day is 11-06
    expect(validEventData('sg_reward', { ...R, d: '2026-11-06' }, Date.parse('2026-11-05T15:30:00.000Z'))).toBe(true);
    expect(ok('sg_reward', { ...R, v: 1000 })).toBe(true);
    expect(ok('sg_reward', { ...R, v: 1001 })).toBe(false);
    expect(ok('sg_reward', { ...R, to: [] })).toBe(false);
    expect(ok('sg_reward', { ...R, to: ['B', 'B'] })).toBe(false);
    expect(ok('sg_reward', { ...R, g: 'x' })).toBe(false);
    expect(ok('sg_reward', {})).toBe(false);
  });

  it('a spend may say the day it was for: a real date from SPEND_PAST_DAYS before the record’s Tokyo day to that day', () => {
    const T = Date.parse('2026-11-20T03:00:00.000Z'); // 12:00 on 11-20 in Tokyo
    const day = (d: unknown, at = T) => validEventData('spend', { spendId: 's1', item: 'snack', bells: 20, day: d }, at);
    expect(SPEND_PAST_DAYS).toBe(14);
    for (const d of ['2026-11-20', '2026-11-19', '2026-11-06']) expect(day(d), d).toBe(true);
    for (const d of ['2026-11-21', '2026-11-05', '2026-02-30', '2026-11-2', 20261120, null, '']) expect(day(d), String(d)).toBe(false);
    // the record's Tokyo day: at 23:59 JST the day is that one, at 00:00 the next
    expect(day('2026-11-21', Date.parse('2026-11-21T14:59:00.000Z'))).toBe(true);
    expect(day('2026-11-22', Date.parse('2026-11-21T14:59:00.000Z'))).toBe(false);
    expect(day('2026-11-08', Date.parse('2026-11-21T15:00:00.000Z'))).toBe(true);
    expect(day('2026-11-07', Date.parse('2026-11-21T15:00:00.000Z'))).toBe(false);
    // the model reads it the same way (spendOf): the day it was for, else the Tokyo day of its `at`
    expect(spendOf({ spendId: 's1', item: 'snack', bells: 20, day: '2026-11-09' }, T)).toEqual({ spendId: 's1', item: 'snack', bells: 20, day: '2026-11-09' });
    expect(spendOf({ spendId: 's1', item: 'snack', bells: 20 }, T)?.day).toBe('2026-11-20');
    expect(spendOf({ spendId: 's1', item: 'snack', bells: 20, day: '2026-11-21' }, T)).toBeNull();
  });


  it('a pref: a known key with a value, a day only on a goal a day keeps, a season look', () => {
    expect(ok('pref', { key: 'locale', value: 'ja' })).toBe(true);
    expect(ok('pref', { key: 'nope', value: 1 })).toBe(false);
    expect(ok('pref', { key: 'locale' })).toBe(false);
    expect(ok('pref', { key: 'stepsGoal', value: 9000, day: '2026-11-05' })).toBe(true);
    expect(ok('pref', { key: 'stepsGoal', value: 9000, day: 'today' })).toBe(false);
    expect(ok('pref', { key: 'goalWeight', value: 60, day: '2026-11-05' })).toBe(false); // a latest-only goal has no day
    expect(ok('pref', { key: 'locale', value: 'ja', day: '2026-11-05' })).toBe(false);
    // a value the phones wouldn't read (prefTaken) never stored: it would hold no slot
    expect(ok('pref', { key: 'locale', value: 'fr' })).toBe(false);
    expect(ok('pref', { key: 'villagerName', value: 'x'.repeat(21) })).toBe(false);
    expect(ok('pref', { key: 'villagerName', value: 'うめ' })).toBe(true);
    expect(ok('pref', { key: 'seasonLook', value: { season: 'winter', weather: null } })).toBe(true);
    expect(ok('pref', { key: 'seasonLook', value: { colour: 'red' } })).toBe(false);
  });

  it('a tally and a give-back: a tally\'s shape, dated no later than tomorrow and no earlier than TALLY_PAST_DAYS back', () => {
    const counts = { 'fish:koi': 2 };
    for (const type of ['tally', 'tally_back']) {
      expect(ok(type, { date: '2026-11-05', counts })).toBe(true);
      expect(ok(type, { date: '2026-11-06', counts })).toBe(true);
      expect(ok(type, { date: '2026-11-07', counts })).toBe(false);
      expect(ok(type, { date: '2026-10-01', counts })).toBe(true); // 35 days back
      expect(TALLY_PAST_DAYS).toBe(35);
      expect(ok(type, { date: '2026-09-30', counts })).toBe(false);
      expect(ok(type, { date: '2026-11-05', counts: {} })).toBe(false);
    }
  });

  it('an island day, by its shape, from yesterday to tomorrow; a farm_water never (the record\'s own)', () => {
    const day = { date: '2026-11-05', taken: [], puts: [], shakes: [], watered: [], wishes: {} };
    expect(ok('island', day)).toBe(true);
    expect(ok('island', { ...day, date: '2026-11-07' })).toBe(false);
    expect(ok('island', { ...day, date: '2026-11-04' })).toBe(true);
    expect(ok('island', { ...day, date: '2026-11-03' })).toBe(false);
    expect(ok('farm_water', { p: 'fd:f.0.0', date: '2026-11-05' })).toBe(false);
    expect(ok('island', { date: '2026-11-05' })).toBe(false);
  });

  it('a decor op (the island\'s, a room\'s or the layout\'s) and a board post, their `at` at most a day ahead', () => {
    const decor = { id: 'd000001', at: T, item: 'birdbath', x: 12, z: -30, f: 3, p: T };
    expect(ok('decor', decor)).toBe(true);
    expect(ok('decor', { ...decor, at: AHEAD })).toBe(false);
    expect(ok('decor', { sc: 't', id: 'dabc123', at: T, rm: true })).toBe(true);
    expect(ok('decor', { sc: 'o', id: 'fl:52:180', at: T, rm: true })).toBe(true);
    expect(ok('decor', { sc: 'o', id: 'fl:52:180', at: AHEAD, rm: true })).toBe(false);
    expect(ok('decor', { id: 'd000001' })).toBe(false);
    expect(ok('board', { id: 'babcdef1', at: T, p: T, t: 'やあ' })).toBe(true);
    expect(ok('board', { id: 'babcdef1', at: AHEAD, rm: true })).toBe(false);
    expect(ok('board', { id: 'babcdef1', at: T, p: T, t: ' やあ ' })).toBe(false);
  });

  it('a meal entry and a repeat: not after tomorrow (a removal any day), recipes and custom foods by shape and `at`', () => {
    const meal = { id: 'fabcdef1', at: T, d: '2026-11-06', m: 'b', g: 100, f: RICE };
    expect(ok('food', meal)).toBe(true);
    expect(ok('food', { ...meal, d: '2026-11-07' })).toBe(false);
    expect(ok('food', { ...meal, at: AHEAD })).toBe(false);
    expect(ok('food', { id: 'fabcdef1', at: T, rm: true })).toBe(true);
    expect(ok('food', { id: 'fabcdef1' })).toBe(false);
    const rep = { id: 'rabcdef1', at: T, m: 'b', it: [{ g: 150, f: RICE }], w: 127, from: '2026-11-06' };
    expect(ok('food_repeat', rep)).toBe(true);
    expect(ok('food_repeat', { ...rep, from: '2026-11-07' })).toBe(false);
    expect(ok('food_repeat', { ...rep, at: AHEAD })).toBe(false);
    expect(ok('food_repeat', { id: 'rabcdef1', at: T, rm: true })).toBe(true);
    expect(ok('food_repeat', {})).toBe(false);
    const recipe = { id: 'cabcdef1', at: T, n: 'おうちカレー', sv: 4, it: [{ g: 600, f: RICE }] };
    expect(ok('food_recipe', recipe)).toBe(true);
    expect(ok('food_recipe', { ...recipe, at: AHEAD })).toBe(false);
    expect(ok('food_recipe', { id: 'cabcdef1' })).toBe(false);
    const custom = { id: 'mabcdef1', at: T, n: '会社の弁当', u: '1個', k: 650 };
    expect(ok('food_custom', custom)).toBe(true);
    expect(ok('food_custom', { ...custom, at: AHEAD })).toBe(false);
    expect(ok('food_custom', { id: 'mabcdef1' })).toBe(false);
  });

  it('a sell, a buy and starts at their prices, an English Study row not after tomorrow, a pack and a wedding op by their own rules', () => {
    // (the shop's prices: contract/shopCheck.ts validEvent, the record's whole check; validEventData its shape only)
    const full = (type: string, d: Record<string, unknown>) => validEvent(type, d, now);
    expect(full('sell', { species: 'fish:koi', n: 3, v: 6000 })).toBe(true);
    expect(full('sell', { species: 'fish:koi', n: 3, v: 6001 })).toBe(false);
    expect(ok('sell', { species: 'fish:koi', n: 3, v: 6001 })).toBe(true);
    expect(ok('sell', { species: 'fish:koi', n: 3 })).toBe(false);
    const item = stockOf('2026-11-05')[0];
    expect(full('buy', { item, price: buyPrice(item)!, d: '2026-11-05' })).toBe(true);
    expect(full('buy', { item, price: buyPrice(item)! + 1, d: '2026-11-05' })).toBe(false);
    expect(ok('buy', { item, price: buyPrice(item)! + 1, d: '2026-11-05' })).toBe(true);
    expect(full('buy_starts', { crop: 'potato', n: 2, v: 28 })).toBe(true);
    expect(full('buy_starts', { crop: 'potato', n: 2, v: 27 })).toBe(false);
    expect(full('listen', { d: '2026-11-05' })).toBe(false);
    const game = { d: '2026-11-05', g: 'ab12', gm: 'tv', u: 'waitress', lv: 7, n: 2, ms: 180_000, r: [['g1', 1, 0, 0]] };
    expect(ok('listen', game)).toBe(true);
    expect(ok('listen', { ...game, d: '2026-11-07' })).toBe(false);
    expect(ok('listen', { d: '2026-11-05' })).toBe(false);
    expect(ok('pack', { trip: 'nz', id: '_abc1234', at: T, rm: true })).toBe(true);
    expect(ok('pack', { trip: 'nz' })).toBe(false);
    expect(ok('wtask', { id: 'a2', at: T, rm: true })).toBe(true);
    expect(ok('wtask', { id: 'a2' })).toBe(false);
    expect(ok('anything_else', {})).toBe(false);
  });

  it('the record\'s own rows and the admin\'s are never a phone\'s: a wet day, a かいがら correction, an InBody sheet', () => {
    // (any key, the guest's too, could mint かいがら with a shop_adjust it was let send)
    expect(ok('wet', { date: '2026-11-05' })).toBe(false);
    expect(ok('shop_adjust', { who: 'A', shells: 500, note: 'x' })).toBe(false);
    expect(ok('inbody', { date: '2026-11-05', weight: 60 })).toBe(false);
  });

  it('a farm batch by its ops (an older build\'s day refused), a snowboy from yesterday to tomorrow, a room\'s save by its `at`', () => {
    const water = { o: 'water', p: 'fd:f.0.0' };
    expect(ok('farm', { ops: [water, { o: 'plant', p: 'fd:f.1.0', c: 'tomato', src: 'start' }] })).toBe(true);
    expect(ok('farm', { d: '2026-11-05', ops: [water] })).toBe(false);
    expect(ok('farm', { ops: [] })).toBe(false);
    expect(ok('farm', { ops: [{ o: 'water', p: 'plot1' }] })).toBe(false);
    const sb = (d: string, b = 90, h = 80) => ({ id: `sb-${d}`, d, at: [0, 0], b, h, perfect: snowboyPerfect(b, h) });
    expect(ok('snowboy', sb('2026-11-05'))).toBe(true);
    expect(ok('snowboy', sb('2026-11-04'))).toBe(true);
    expect(ok('snowboy', sb('2026-11-06', 100, 90))).toBe(true);
    expect(ok('snowboy', sb('2026-11-07'))).toBe(false);
    expect(ok('snowboy', sb('2026-11-03'))).toBe(false);
    // (the verdict the phone claims must be the rule's: a perfect one gives a large snowflake)
    expect(ok('snowboy', { ...sb('2026-11-05'), perfect: !snowboyPerfect(90, 80) })).toBe(false);
    expect(ok('room_save', { sc: 't', n: 1, at: T, rm: true })).toBe(true);
    expect(ok('room_save', { sc: 't', n: 1, at: AHEAD, rm: true })).toBe(false);
    expect(ok('room_save', { sc: 't', n: 4, at: T, rm: true })).toBe(false);
  });

  it('a daily check: its day from CHECK_PAST_DAYS (35) back to tomorrow', () => {
    const check = (d: string) => ok('check', { d, k: 'face', v: true });
    expect([check('2026-11-05'), check('2026-11-06'), check('2026-10-01')]).toEqual([true, true, true]);
    expect([check('2026-11-07'), check('2026-09-30')]).toEqual([false, false]);
    expect(ok('check', { d: '2026-11-05', k: 'face', v: true, by: 'A' })).toBe(false);
    expect(ok('check', { d: '2026-11-05', k: 'yoga', v: true })).toBe(false);
  });
});

describe('goalDay', () => {
  const at = Date.parse('2026-11-01T15:30:00.000Z'); // 00:30 on 11-02 in Tokyo
  it('the phone\'s day when within a day of the record\'s Tokyo day of `at`, else that day', () => {
    expect(goalDay({}, at)).toBe('2026-11-02');
    expect(goalDay({ day: '2026-11-01' }, at)).toBe('2026-11-01'); // set at 23:59, heard after midnight
    expect(goalDay({ day: '2026-11-02' }, at)).toBe('2026-11-02');
    expect(goalDay({ day: '2026-11-03' }, at)).toBe('2026-11-03');
    expect(goalDay({ day: '2026-10-30' }, at)).toBe('2026-11-02'); // queued offline for days
    expect(goalDay({ day: 'yesterday' }, at)).toBe('2026-11-02');
    expect(goalDay({ day: 20261101 }, at)).toBe('2026-11-02');
  });
});

describe('prefTaken: the island\'s and the profile\'s prefs', () => {
  it('takes a weather mode, a season look, and a kept profile row’s value or null', () => {
    expect(prefTaken('weatherMode', 'real')).toBe(true);
    expect(prefTaken('weatherMode', 'sunny')).toBe(false);
    expect(prefTaken('seasonLook', null)).toBe(true);
    expect(prefTaken('seasonLook', 'winter')).toBe(false);
    for (const k of ['sex', 'birth']) expect(prefTaken(k, null), k).toBe(true);
    expect(prefTaken('sex', 'm')).toBe(true);
    expect(prefTaken('sex', 'x')).toBe(false);
    expect(prefTaken('birth', '1990-03-15')).toBe(true);
    expect(prefTaken('birth', '1990-13-04')).toBe(false);
  });
});

describe('eventSlot: the other slots', () => {
  const at = Date.parse('2026-11-01T15:30:00.000Z');
  it('a give-back, a light\'s switch, a board post, a meal\'s ops by id, the island\'s prefs once for the island', () => {
    expect(eventSlot('tally_back', 'B', 'B', { date: '2026-11-02' }, at)).toBe('tally_back|B|2026-11-02');
    expect(eventSlot('tally', 'A', 'A', {}, at)).toBeNull();
    expect(eventSlot('decor', 'A', 'A', { id: 'd000001', sc: 't', lt: 1 }, at)).toBe('decor|t|d000001|l');
    expect(eventSlot('decor', 'A', 'A', {}, at)).toBeNull();
    expect(eventSlot('board', 'A', 'A', { id: 'babcdef1' }, at)).toBe('board|babcdef1');
    expect(eventSlot('board', 'A', 'A', {}, at)).toBeNull();
    expect(eventSlot('farm_water', 'A', 'A', { p: 'fd:f.0.0', date: '2026-11-02' }, at)).toBe('farm_water|fd:f.0.0');
    expect(eventSlot('food', 'A', 'A', { id: 'fabcdef1' }, at)).toBe('food|fabcdef1');
    expect(eventSlot('food', 'A', 'A', {}, at)).toBeNull();
    for (const t of ['food_repeat', 'food_recipe', 'food_custom']) {
      expect(eventSlot(t, 'A', 'A', { id: 'x1' }, at)).toBe(`${t}|x1`);
      expect(eventSlot(t, 'A', 'A', {}, at)).toBeNull();
    }
    expect(eventSlot('pref', 'G', 'G', { key: 'weatherMode', value: 'game' }, at)).toBe('pref|island|weatherMode');
    expect(eventSlot('pref', 'A', 'A', { key: 'seasonLook', value: null }, at)).toBe('pref|island|seasonLook');
    expect(eventSlot('pref', 'A', 'A', { key: 'stepsGoal', value: 9000, day: '2026-11-01' }, at)).toBe('pref|A|stepsGoal|2026-11-01');
  });

  it('a wet day and a sheet per date, a snowboy per id, a room\'s save per scope and slot, a check per sender, day and check', () => {
    expect(eventSlot('wet', 'A', 'A', { date: '2026-11-02' }, at)).toBe('wet|2026-11-02');
    expect(eventSlot('wet', 'A', 'A', {}, at)).toBeNull();
    expect(eventSlot('inbody', 'A', 'B', { date: '2026-11-02' }, at)).toBe('inbody|A|2026-11-02');
    expect(eventSlot('inbody', 'A', 'B', {}, at)).toBeNull();
    expect(eventSlot('farm_water', 'A', 'A', {}, at)).toBeNull();
    expect(eventSlot('snowboy', 'A', 'A', { id: 'sb-2026-11-02' }, at)).toBe('snowboy|sb-2026-11-02');
    expect(eventSlot('snowboy', 'B', 'B', { id: 3 }, at)).toBeNull();
    expect(eventSlot('room_save', 'A', 'A', { sc: 'u', n: 2, at, rm: true }, at)).toBe('room_save|u|2');
    expect(eventSlot('room_save', 'A', 'A', { sc: 'x', n: 2 }, at)).toBeNull();
    // (each sender's own: A's tick never replaces B's on the same day)
    expect(eventSlot('check', 'A', 'A', { d: '2026-11-02', k: 'hiit', v: true }, at)).toBe('check|A|2026-11-02|hiit');
    expect(eventSlot('check', 'B', 'B', { d: '2026-11-02', k: 'hiit', v: null }, at)).toBe('check|B|2026-11-02|hiit');
    expect(eventSlot('check', 'A', 'A', { d: '2026-11-02', k: 'hiit' }, at)).toBeNull();
    expect(eventSlot('nope', 'A', 'A', { id: 'x' }, at)).toBeNull();
  });

  it('a pack op and a wedding op take their own module\'s slot', () => {
    expect(eventSlot('pack', 'A', 'A', { trip: 'nz', id: '_abc1234' }, at)).toEqual(expect.any(String));
    expect(eventSlot('wtask', 'A', 'A', { id: 'a1' }, at)).toEqual(expect.any(String));
  });
});

describe('the shared money (contract/finance.ts) in the record’s rules', () => {
  const NOW = Date.parse('2026-11-28T03:00:00.000Z');
  const e = { id: 'e1', k: 'x', d: '2026-11-28', amt: 1200, payer: 'A', ps: 5000, desc: 'lunch', cat: 'Dining' };
  it('takes a well-formed entry, template and config; never an entry marked `imp` (the import’s alone), nor junk (the record’s whole check: shopCheck.ts validEvent; record.ts leaves them to it)', () => {
    expect(validEventData('fin_e', e, NOW)).toBe(false);
    expect(validEvent('fin_e', e, NOW)).toBe(true);
    expect(validEvent('fin_e', { ...e, del: NOW }, NOW)).toBe(true);
    expect(validEvent('fin_e', { ...e, imp: 1 }, NOW)).toBe(false);
    expect(validEvent('fin_e', { ...e, amt: 1.5 }, NOW)).toBe(false);
    expect(validEvent('fin_e', { ...e, extra: 1 }, NOW)).toBe(false);
    expect(validEvent('fin_t', { id: 't1', desc: 'rent', cat: '', payer: 'B', amt: null, ps: null, months: [], day: 27, from: '2026-01', to: null }, NOW)).toBe(true);
    expect(validEvent('fin_t', { id: 't#1', desc: 'rent', cat: '', payer: 'B', amt: null, ps: null, months: [], day: 27, from: '2026-01', to: null }, NOW)).toBe(false);
    expect(validEvent('fin_c', { id: 'cfg', cats: ['Other'], split: { A: 8000, B: 5000 }, notes: [] }, NOW)).toBe(true);
    expect(validEvent('fin_c', { id: 'cfg', cats: [], split: { A: 8000, B: 5000 }, notes: [] }, NOW)).toBe(false);
  });
  it('a slot per type and id, the config’s one', () => {
    expect(eventSlot('fin_e', 'A', 'A', e, NOW)).toBe('fin_e|e1');
    expect(eventSlot('fin_e', 'B', 'B', { ...e, id: 'tpl#2026-11' }, NOW)).toBe('fin_e|tpl#2026-11');
    expect(eventSlot('fin_t', 'A', 'A', { id: 't1' }, NOW)).toBe('fin_t|t1');
    expect(eventSlot('fin_c', 'B', 'B', { id: 'cfg' }, NOW)).toBe('fin_c|cfg');
    expect(eventSlot('fin_c', 'B', 'B', { id: 'other' }, NOW)).toBeNull();
  });
});
