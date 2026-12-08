// The wallet actions: buy one of the two rewards (only what the wallet covers), undo; the goals; the meal log, its
// repeats, recipes and custom foods.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStorage, type KV } from '#lib/sync/storage.ts';
import { configureTransport } from '#lib/sync/transport.ts';
import { queued } from '#lib/sync/queue.ts';
import { setKey } from '#lib/sync/pairing.ts';
import type { WeekView } from '#lib/types.ts';
import { week } from './week.svelte.ts';
import { buy, setGoal, undoSpend } from './actions.ts';
import type { ShopItemId } from '#lib/types.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

/** A's phone (or the guest's) with A's wallet at `balance` (B's could pay for anything). */
const view = (balance: number, viewer = 'A') =>
  ({ viewer, me: 'A', wallet: { balance, today: 0, people: { A: { balance, today: 0 }, B: { balance: 999, today: 0 } } } }) as unknown as WeekView;


/** This phone as `me` (its model empty): setGoal sets only my own goals (the user, 2026-11-24). */
async function as(me: 'A' | 'B' | 'G') {
  const { reduce } = await import('#lib/model/state.ts');
  week.model = { state: reduce({ metrics: [], events: [] }), me, now: Date.parse('2026-11-18T12:00:00.000Z') } as unknown as typeof week.model;
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-11-18T12:00:00.000Z') });
  configureStorage({ local: new Mem() });
  configureTransport({ fetch: (() => new Promise<Response>(() => {})) as typeof fetch, url: 'https://script.example/exec' });
  setKey('ab'.repeat(32), 'A');
});

describe('wallet actions', () => {
  it('buy sends {spendId, item, bells} at the reward’s price now, only when my own wallet covers it (the guest’s: 0, it earns none)', () => {
    week.view = view(19);
    expect(buy('snack')).toEqual({ ok: false });
    expect(buy('nope' as ShopItemId)).toEqual({ ok: false });
    week.view = view(999, 'G');
    expect(buy('snack')).toEqual({ ok: false });
    expect(queued()).toEqual([]);
    week.view = view(34);
    expect(buy('snack')).toMatchObject({ ok: true, bells: 20 });
    expect(buy('dinner')).toEqual({ ok: false });
    week.view = view(35);
    expect(buy('dinner')).toMatchObject({ ok: true, bells: 35 });
    expect(queued().map((e) => [e.type, e.data])).toEqual([
      ['spend', { spendId: expect.any(String), item: 'snack', bells: 20 }],
      ['spend', { spendId: expect.any(String), item: 'dinner', bells: 35 }]
    ]);
  });

  it('undoSpend sends spend_void', () => {
    expect(undoSpend('s1').ok).toBe(true);
    expect(queued().map((e) => [e.type, e.data])).toEqual([['spend_void', { spendId: 's1' }]]);
  });

  it('setGoal move sends pref moveGoal as a rounded integer within 100–2,000 kcal, refuses the rest', async () => {
    await as('B');
    for (const bad of [99, 2001, NaN, Infinity]) expect(setGoal('move', 'B', bad)).toEqual({ ok: false });
    expect(queued()).toEqual([]);
    expect(setGoal('move', 'B', 549.6).ok).toBe(true);
    // with the phone's Tokyo day it was set on (21:00 Tokyo): a goal set before midnight is that day's
    expect(queued().map((e) => [e.type, e.data])).toEqual([['pref', { person: 'B', key: 'moveGoal', value: 550, day: '2026-11-18' }]]);
  });

  it('setGoal steps sends pref stepsGoal, my own only: a whole 500 in 1,000–30,000, refuses the rest', async () => {
    await as('B');
    for (const bad of [500, 30500, 8250, 8000.5, NaN, Infinity]) expect(setGoal('steps', 'B', bad)).toEqual({ ok: false });
    expect(setGoal('steps', 'A', 10000)).toEqual({ ok: false }); // the partner's: never
    expect(queued()).toEqual([]);
    expect(setGoal('steps', 'B', 10000).ok).toBe(true);
    expect(queued().map((e) => [e.type, e.data])).toEqual([['pref', { person: 'B', key: 'stepsGoal', value: 10000, day: '2026-11-18' }]]);
  });
});

describe('the settings’ and the island’s small sends', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const model = async (me: 'A' | 'G' = 'A', events: [string, 'A' | 'B', string, string, string][] = []) => {
    const { reduce } = await import('#lib/model/state.ts');
    week.model = { state: reduce({ metrics: [], events: events as never }), me, now: NOW } as unknown as typeof week.model;
  };
  const sent = () => queued().map((e) => [e.type, e.data]);

  it('the prefs: a language, a villager and its name (trimmed, 12 at most), the weather and the season’s look', async () => {
    const a = await import('./actions.ts');
    expect([a.setVillagerName('   ').ok, a.setWeatherMode('fog' as never).ok]).toEqual([false, false]);
    a.setLanguage('en');
    a.setVillagerName('  とても長い村人の名前です、はい  ');
    a.setVillager('goldie');
    a.setWeatherMode('game');
    a.setSeasonLook(null);
    expect(sent()).toEqual([
      ['pref', { key: 'locale', value: 'en' }], ['pref', { key: 'villagerName', value: 'とても長い村人の名前です' }],
      ['pref', { key: 'villager', value: 'goldie' }], ['pref', { key: 'weatherMode', value: 'game' }], ['pref', { key: 'seasonLook', value: null }]
    ]);
    a.setLanguage('ja');
  });

  it('the harvest of the week open, the decorations once the model is there, the banner of an undoable send', async () => {
    const { confirmHarvest, sendDecor, sendDecors, undoBanner } = await import('./actions.ts');
    const { toasts } = await import('#lib/ui-state/toast.svelte.ts');
    week.view = null;
    week.model = null;
    expect(confirmHarvest().ok).toBe(false);
    sendDecor({ id: 'x' });
    expect(queued()).toEqual([]);
    week.view = { harvest: { weekKey: '2026-11-09' } } as unknown as WeekView;
    await model();
    confirmHarvest();
    sendDecor({ id: 'a' });
    sendDecors([]);
    sendDecors([{ id: 'b' }, { id: 'c' }]);
    expect(sent()).toEqual([['harvest', { week: '2026-11-09' }], ['decor', { id: 'a' }], ['decor', { id: 'b' }], ['decor', { id: 'c' }]]);
    toasts.dismiss();
    undoBanner('x', { ok: false });
    expect(toasts.current).toBeNull();
    let undone = 0;
    undoBanner('買った', { ok: true, undo: () => ++undone > 0 });
    expect(toasts.current?.text).toBe('買った');
    toasts.current?.action?.run();
    expect(undone).toBe(1);
    toasts.dismiss();
  });

  it('sell: one sell a species at its price, only what the pocket holds; together undone together, none when one is refused', async () => {
    const { sell, together } = await import('./actions.ts');
    const { sellPrice } = await import('#lib/contract/shop.ts');
    await model('A', [['2026-11-18T01:00:00.000Z', 'A', 't1', 'tally', JSON.stringify({ date: '2026-11-18', counts: { 'fish:koi': 2, 'bug:moth': 1 } })]]);
    expect(sell(new Map([['fish:koi', 3]])).ok).toBe(false);
    expect(sell(new Map()).ok).toBe(false);
    const r = sell(new Map([['fish:koi', 2], ['bug:moth', 1]]));
    expect(r).toMatchObject({ ok: true, shells: 2 * sellPrice('fish:koi')! + sellPrice('bug:moth')! });
    expect(queued().filter((e) => e.type === 'sell').map((e) => e.data.species)).toEqual(['fish:koi', 'bug:moth']);
    expect(r.hold!(1000)).toBe(1000);
    expect(r.undo!()).toBe(true);
    expect(queued().filter((e) => e.type === 'sell')).toEqual([]);
    let undone = 0;
    expect(together([{ ok: true, undo: () => ++undone > 0 }, { ok: false }])).toEqual({ ok: false });
    expect([undone, together([]).ok]).toEqual([1, false]);
  });
});

describe('英語すごろく’s reward (rewardGame)', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z'); // 21:00 in Tokyo
  const model = async (me: 'A' | 'G', events: [string, 'A' | 'B' | 'G', string, string, string][] = []) => {
    const { reduce } = await import('#lib/model/state.ts');
    week.model = { state: reduce({ metrics: [], events: events as never }), me, now: NOW } as unknown as typeof week.model;
  };
  const rewards = () => queued().filter((e) => e.type === 'sg_reward').map((e) => e.data);

  it('queues one sg_reward dated today for the game’s players, the guest’s phone too; false for a bad one or no model', async () => {
    const { rewardGame } = await import('./actions.ts');
    week.model = null;
    expect(rewardGame('sg-game-0001', 500, ['A'])).toBe(false);
    await model('G');
    expect(rewardGame('sg-game-0001', 500, ['A', 'B', 'G'])).toBe(true);
    expect(rewards()).toEqual([{ g: 'sg-game-0001', v: 500, to: ['A', 'B', 'G'], d: '2026-11-18' }]);
    for (const [g, v, to] of [['short', 500, ['A']], ['sg-game-0002', 0, ['A']], ['sg-game-0002', 2.5, ['A']], ['sg-game-0002', 5, []], ['sg-game-0002', 5, ['A', 'A']], ['sg-game-0002', 5, ['X']]] as const)
      expect(rewardGame(g, v, to as never), `${g} ${v} ${to.join()}`).toBe(false);
    expect(rewards()).toHaveLength(1);
    // more than the record takes pays its most (never a row it would refuse, never nothing)
    expect(rewardGame('sg-game-0002', 1001, ['A'])).toBe(true);
    expect(rewards()[1]).toEqual({ g: 'sg-game-0002', v: 1000, to: ['A'], d: '2026-11-18' });
  });

  it('a game already paid every player (another phone’s reward kept) isn’t sent again; one that pays someone new is', async () => {
    const { rewardGame } = await import('./actions.ts');
    await model('A', [['2026-11-18T11:00:00.000Z', 'B', 'r1', 'sg_reward', JSON.stringify({ g: 'sg-game-0003', v: 500, to: ['A', 'B'], d: '2026-11-18' })]]);
    expect(rewardGame('sg-game-0003', 500, ['A', 'B'])).toBe(false);
    expect(rewardGame('sg-game-0003', 500, ['B', 'A'])).toBe(false);
    expect(rewards()).toEqual([]);
    expect(rewardGame('sg-game-0003', 500, ['A', 'G'])).toBe(true); // the guest wasn't paid for it
  });
});

describe('the goals name whose goal', () => {
  it('setGoal weight carries my own person, never the partner’s, rounded to one decimal; null clears it', async () => {
    await as('B');
    expect(setGoal('weight', 'B', 58.04).ok).toBe(true);
    expect(setGoal('weight', 'A', null).ok).toBe(false);
    expect(setGoal('weight', 'B', 19).ok).toBe(false);
    expect(setGoal('weight', 'B', 57).ok).toBe(true); // an edit: the start stays
    // the pace's start: with B's first goal weight (today), not on the edit
    const today = queued().find((e) => e.data.key === 'goalWeightFrom')?.data.value;
    expect(queued().map((e) => [e.type, e.data])).toEqual([
      ['pref', { person: 'B', key: 'goalWeight', value: 58 }],
      ['pref', { person: 'B', key: 'goalWeightFrom', value: today }],
      ['pref', { person: 'B', key: 'goalWeight', value: 57 }]
    ]);
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // cleared: the start with it, so a new goal starts afresh
    expect(setGoal('weight', 'B', null).ok).toBe(true);
    expect(queued().at(-1)!.data).toEqual({ person: 'B', key: 'goalWeightFrom', value: null });
    // a goal is sent at once (no undo window)
    expect(queued().every((e) => e.nextAt === e.queuedAt)).toBe(true);
  });
  it('an edit of a goal weight from before goalWeightFrom (not backfilled yet) starts at that goal’s row’s day, not today', async () => {
    const { reduce } = await import('#lib/model/state.ts');
    const events = [['2026-10-01T03:00:00.000Z', 'B', 'g1', 'pref', JSON.stringify({ key: 'goalWeight', value: 60 })]];
    week.model = { state: reduce({ metrics: [], events: events as never }), me: 'B', now: Date.parse('2026-11-18T12:00:00.000Z') } as unknown as typeof week.model;
    expect(setGoal('weight', 'B', 58).ok).toBe(true);
    expect(queued().map((e) => e.data)).toEqual([{ person: 'B', key: 'goalWeight', value: 58 }, { person: 'B', key: 'goalWeightFrom', value: '2026-10-01' }]);
    week.model = null;
  });
  it('setGoal body_fat_pct: the same, in % within 3–60', async () => {
    await as('B');
    expect(setGoal('body_fat_pct', 'B', 18.04).ok).toBe(true);
    expect(setGoal('body_fat_pct', 'B', null).ok).toBe(true);
    for (const bad of [2.9, 60.1, NaN]) expect(setGoal('body_fat_pct', 'B', bad).ok).toBe(false);
    expect(queued().map((e) => [e.type, e.data])).toEqual([
      ['pref', { person: 'B', key: 'goalBodyFat', value: 18 }],
      ['pref', { person: 'B', key: 'goalBodyFat', value: null }]
    ]);
  });
  it('the new goals: Exercise / Stand per day (never cleared), BMI / lean mass the latest; never another’s', async () => {
    await as('A');
    expect([setGoal('exercise', 'A', 45).ok, setGoal('exercise', 'A', null).ok, setGoal('stand', 'A', 125).ok, setGoal('bmi', 'A', 22.04).ok, setGoal('lean_kg', 'A', null).ok, setGoal('bmi', 'B', 22).ok])
      .toEqual([true, false, false, true, true, false]);
    expect(queued().map((e) => e.data)).toEqual([
      { person: 'A', key: 'exerciseGoal', value: 45, day: '2026-11-18' }, { person: 'A', key: 'goalBmi', value: 22 }, { person: 'A', key: 'goalLean', value: null }
    ]);
  });
});

describe('the island’s finds (the ずかん)', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const model = async (events: [string, 'A' | 'B', string, string, string][] = []) => {
    const { reduce } = await import('#lib/model/state.ts');
    week.model = { state: reduce({ metrics: [], events: events as never }), me: 'A', now: NOW } as unknown as typeof week.model;
  };

  it('recordFind sends {kind, id} the first time either of us finds it, and nothing once the model has it', async () => {
    const { recordFind } = await import('./actions.ts');
    await model();
    expect(recordFind('fish', 'tuna')).toBe(true);
    expect(queued().filter((e) => e.type === 'find').map((e) => e.data)).toEqual([{ kind: 'fish', id: 'tuna' }]);
    await model([['2026-11-18T01:00:00.000Z', 'B', 'x', 'find', '{"kind":"bug","id":"snail"}']]);
    expect(recordFind('bug', 'snail')).toBe(false); // うめ found it already
    expect(queued().filter((e) => e.type === 'find')).toHaveLength(1);
  });

  it('every catch counts in today’s tally: one held tally a minute, the newest replacing the one still held', async () => {
    const { recordFind } = await import('./actions.ts');
    // my tally of today already on the sheet (another phone, or before a reload): it carries on from there
    await model([['2026-11-18T01:00:00.000Z', 'A', 't0', 'tally', '{"date":"2026-11-18","counts":{"fish:dab":2}}']]);
    recordFind('fish', 'dab');
    vi.advanceTimersByTime(20_000);
    // the model (live: the queue on top of the rows) shows the held tally as today's latest
    const tallyOf = () => queued().filter((e) => e.type === 'tally');
    await model([
      ['2026-11-18T01:00:00.000Z', 'A', 't0', 'tally', '{"date":"2026-11-18","counts":{"fish:dab":2}}'],
      ['2026-11-18T12:00:00.000Z', 'A', tallyOf()[0].id, 'tally', JSON.stringify(tallyOf()[0].data)]
    ]);
    const first = tallyOf()[0].id, changes = vi.spyOn(week, 'changed');
    recordFind('bug', 'moth');
    expect(tallyOf().map((e) => e.data)).toEqual([{ date: '2026-11-18', counts: { 'fish:dab': 3, 'bug:moth': 1 } }]);
    // the held one's data replaced (its id kept): the moth's find and its tally a recompute each (a take-back and a
    // send of the tally were two)
    expect([tallyOf()[0].id, changes.mock.calls.length]).toEqual([first, 2]);
    changes.mockRestore();
    // held until the first catch's minute is up, not a new minute from the second
    expect(tallyOf()[0].nextAt).toBe(NOW + 60_000);
  });

  it('a race lost on a claim (the partner’s reached the relay first): its catch comes out of my tally again, with a line', async () => {
    const { recordFind, recordGoods } = await import('./actions.ts');
    const { world } = await import('./world.svelte.ts');
    const { toasts } = await import('#lib/ui-state/toast.svelte.ts');
    const { t } = await import('#lib/i18n/index.ts');
    vi.advanceTimersByTime(120_000); // (the last test's held tally sent)
    await model();
    week.view = { people: { A: { villagerName: 'ウェイ' }, B: { villagerName: 'うめ' } }, guest: { villagerName: 'ゲスト' } } as unknown as WeekView;
    let hear: ((m: object) => void) | null = null;
    const st = { connected: true, me: 'A' as const, peer: true, here: ['B' as const] };
    world.reset();
    world.attach({ start() {}, stop() {}, send: () => true, on: (fn) => ((hear = fn as never), () => {}), onChange: () => () => {}, onStatus: (fn) => (fn(st), () => {}), status: () => st, serverNow: () => Date.now() }, 'A');
    const tallies = () => queued().filter((e) => e.type === 'tally').map((e) => e.data);
    const before = tallies().length;
    // I net a koi and pick up a branch; both counted, in one held tally
    expect(world.share({ kind: 'catch', what: 'koi', id: 'fresh:5', how: 'net' }).fresh).toBe(true);
    recordFind('fish', 'koi', 'catch:fresh:5');
    // (the model, as live: the queue on top of the rows)
    const held = queued().filter((e) => e.type === 'tally').at(-1)!;
    await model([['2026-11-18T12:00:00.000Z', 'A', held.id, 'tally', JSON.stringify(held.data)]]);
    expect(world.share({ kind: 'pick', id: 'br1', what: 'tree-branch' }).fresh).toBe(true);
    recordGoods('tree-branch', 'pick:br1');
    expect(tallies().slice(before)).toEqual([{ date: '2026-11-18', counts: { 'fish:koi': 1, 'goods:tree-branch': 1 } }]);
    // the relay heard うめ's catch of the koi first: mine is out of the tally (the live catch's news is the island's)
    hear!({ v: 3, kind: 'catch', what: 'koi', id: 'fresh:5', how: 'rod', who: 'B', t: Date.now() - 50 });
    expect(tallies().slice(before)).toEqual([{ date: '2026-11-18', counts: { 'goods:tree-branch': 1 } }]);
    // and the branch: nothing left to send, and a line says who has it
    toasts.dismiss();
    hear!({ v: 3, kind: 'pick', id: 'br1', what: 'tree-branch', who: 'B', t: Date.now() - 40 });
    expect(tallies().slice(before)).toEqual([]);
    expect(toasts.current?.text).toBe(t('world.partner.first', { who: 'うめ' }));
    world.reset();
  });

  it('a race lost after its tally went (its minute up): the catch is given back by a `tally_back` of its day, never more than the day’s tally', async () => {
    const { recordFind } = await import('./actions.ts');
    const { world } = await import('./world.svelte.ts');
    vi.advanceTimersByTime(120_000); // (the last test's held tally sent)
    const day = '2026-11-18';
    const rec = (counts: object) => ['2026-11-18T01:00:00.000Z', 'A', 'r0', 'tally', JSON.stringify({ date: day, counts })] as [string, 'A', string, string, string];
    await model([rec({ 'fish:koi': 2 })]);
    week.view = { people: { A: { villagerName: 'ウェイ' }, B: { villagerName: 'うめ' } }, guest: { villagerName: 'ゲスト' } } as unknown as WeekView;
    let hear: ((m: object) => void) | null = null;
    const st = { connected: true, me: 'A' as const, peer: true, here: ['B' as const] };
    world.reset();
    world.attach({ start() {}, stop() {}, send: () => true, on: (fn) => ((hear = fn as never), () => {}), onChange: () => () => {}, onStatus: (fn) => (fn(st), () => {}), status: () => st, serverNow: () => Date.now() }, 'A');
    const backs = () => queued().filter((e) => e.type === 'tally_back').map((e) => e.data);
    expect(world.share({ kind: 'catch', what: 'koi', id: 'fresh:7', how: 'net' }).fresh).toBe(true);
    recordFind('fish', 'koi', 'catch:fresh:7');
    // its minute is up: the tally goes (in flight), and comes back as the record's
    vi.advanceTimersByTime(61_000);
    await model([rec({ 'fish:koi': 3 })]);
    // a second koi in a new minute, still held
    expect(world.share({ kind: 'catch', what: 'koi', id: 'fresh:8', how: 'net' }).fresh).toBe(true);
    recordFind('fish', 'koi', 'catch:fresh:8');
    // the relay heard うめ's catch of the first koi first: its tally went, so it's given back
    hear!({ v: 3, kind: 'catch', what: 'koi', id: 'fresh:7', how: 'rod', who: 'B', t: Date.now() - 50 });
    expect(backs()).toEqual([{ date: day, counts: { 'fish:koi': 1 } }]);
    // the second, still held: out of the held tally, no give-back
    hear!({ v: 3, kind: 'catch', what: 'koi', id: 'fresh:8', how: 'rod', who: 'B', t: Date.now() - 40 });
    expect(backs()).toHaveLength(1);
    expect(queued().filter((e) => e.type === 'tally').at(-1)?.data).toEqual({ date: day, counts: { 'fish:koi': 3 } });
    world.reset();
  });

  it('my island day: held two minutes, a change meanwhile replacing its data in one recompute; the next window its own', async () => {
    const { sendIslandDay } = await import('./actions.ts');
    vi.advanceTimersByTime(130_000); // (the last tests' held rows sent)
    await model();
    const days = () => queued().filter((e) => e.type === 'island');
    const row = (watered: string[]) => ({ taken: [], puts: [], shakes: [], watered, wishes: {} });
    const before = days().length;
    sendIslandDay('2026-11-18', row(['fd:f.0.0']));
    const first = days().at(-1)!, changes = vi.spyOn(week, 'changed');
    vi.advanceTimersByTime(30_000);
    sendIslandDay('2026-11-18', row(['fd:f.0.0', 'fd:f.1.0']));
    expect(changes.mock.calls.length).toBe(1);
    changes.mockRestore();
    expect(days().slice(before).map((e) => [e.id, e.data.watered, e.nextAt])).toEqual([[first.id, ['fd:f.0.0', 'fd:f.1.0'], first.nextAt]]);
    vi.advanceTimersByTime(90_000);
    sendIslandDay('2026-11-18', row(['fd:f.2.0']));
    expect(days().at(-1)!.id).not.toBe(first.id);
  });

  it('a race lost on a claim this phone never counted: nothing taken, no line', async () => {
    const { lostRace } = await import('./actions.ts');
    const { toasts } = await import('#lib/ui-state/toast.svelte.ts');
    toasts.dismiss();
    expect(lostRace('catch:nothing', 'B')).toBe(false);
    expect(toasts.current).toBeNull();
  });
});

describe('the meal log', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const RICE = { id: 'mext:01088', n: 'ごはん', k: 156, p: 2.5, fa: 0.3, c: 37.1, s: 0, u: '1杯' };
  /** The model as the store composes it: the rows, with this phone's queued events on top. */
  const model = async (me: 'A' | 'G' = 'A') => {
    const { reduce } = await import('#lib/model/state.ts');
    const events = queued().map((e, i) => [new Date(NOW + i).toISOString(), me, e.id, e.type, JSON.stringify(e.data)]);
    week.model = { state: reduce({ metrics: [], events: events as never }), me, now: NOW } as unknown as typeof week.model;
  };
  const food = () => queued().filter((e) => e.type === 'food').map((e) => e.data as Record<string, unknown>);

  it('logFood sends a new entry’s whole state, its id `f` + [0-9a-z], the grams to one decimal', async () => {
    const { logFood } = await import('./meals.ts');
    await model();
    expect(logFood({ d: '2026-11-18', m: 'l', g: 150.04, f: RICE }).ok).toBe(true);
    expect(food()).toEqual([{ id: expect.stringMatching(/^f[0-9a-z]{6,24}$/), at: expect.any(Number), d: '2026-11-18', m: 'l', g: 150, f: RICE }]);
    // not a meal: nothing sent
    expect(logFood({ d: '2026-11-18', m: 'l', g: 0, f: RICE }).ok).toBe(false);
    expect(logFood({ d: '2026-11-18', m: 'l', g: 100, f: { ...RICE, n: ' ' } }).ok).toBe(false);
    expect(food()).toHaveLength(1);
  });

  it('editFood sends the entry’s whole state with the change (u: null drops the label), after the one it follows', async () => {
    const { editFood, logFood } = await import('./meals.ts');
    await model();
    logFood({ d: '2026-11-18', m: 'l', g: 150, f: RICE });
    const [{ id, at }] = food();
    await model();
    expect(editFood(id as string, { g: 200, m: 'd' }).ok).toBe(true);
    await model();
    expect(editFood(id as string, { u: null }).ok).toBe(true);
    const { u: _u, ...noLabel } = RICE;
    expect(food().slice(1)).toEqual([
      { id, at: expect.any(Number), d: '2026-11-18', m: 'd', g: 200, f: RICE },
      { id, at: expect.any(Number), d: '2026-11-18', m: 'd', g: 200, f: noLabel }
    ]);
    expect(food()[1].at as number).toBeGreaterThan(at as number);
    expect(food()[2].at as number).toBeGreaterThan(food()[1].at as number);
    expect(editFood('fnope0000', { g: 1 }).ok).toBe(false);
  });

  it('editFood takes another state of the food (f: じょうたい), its label as given', async () => {
    const { editFood, logFood } = await import('./meals.ts');
    await model();
    logFood({ d: '2026-11-18', m: 'l', g: 125, f: { ...RICE, id: 'mext:11221', n: '鶏もも肉 皮つき 生', u: '1/2枚' } });
    const [{ id }] = food();
    await model();
    const grilled = { ...RICE, id: 'mext:11222', n: '鶏もも肉 皮つき 焼き', k: 220 };
    expect(editFood(id as string, { g: 90, u: '1/2枚', f: grilled }).ok).toBe(true);
    expect(food().at(-1)).toMatchObject({ id, g: 90, f: { ...grilled, u: '1/2枚' } });
  });

  it('removeFood removes one of mine; someone else’s isn’t mine to change', async () => {
    const { editFood, logFood, removeFood } = await import('./meals.ts');
    await model();
    logFood({ d: '2026-11-18', m: 'b', g: 80, f: RICE });
    const [{ id }] = food();
    // the same rows on the guest's phone: not its entry
    const { reduce } = await import('#lib/model/state.ts');
    const rows = queued().map((e, i) => [new Date(NOW + i).toISOString(), 'A', e.id, e.type, JSON.stringify(e.data)]);
    week.model = { state: reduce({ metrics: [], events: rows as never }), me: 'G', now: NOW } as unknown as typeof week.model;
    expect(removeFood(id as string).ok).toBe(false);
    expect(editFood(id as string, { g: 1 }).ok).toBe(false);
    await model();
    expect(removeFood(id as string).ok).toBe(true);
    expect(food()[1]).toEqual({ id, at: expect.any(Number), rm: true });
  });

  it('copyMeal: each item of anyone’s meal a new entry of mine (new ids, the same snapshots), the source untouched', async () => {
    const { copyMeal } = await import('./meals.ts');
    const { foodDay } = await import('#lib/model/food.ts');
    const { reduce } = await import('#lib/model/state.ts');
    const NATTO = { id: 'mext:04046', n: '納豆', k: 190, p: 16.5, fa: 10, c: 12.1, s: null, u: '1パック' };
    // B's breakfast yesterday, in the rows
    const rows = [
      ['2026-11-17T22:00:00.000Z', 'B', 'e1', 'food', JSON.stringify({ id: 'fcopyb01', at: NOW - 5e6, d: '2026-11-18', m: 'b', g: 150, f: RICE })],
      ['2026-11-17T22:00:01.000Z', 'B', 'e2', 'food', JSON.stringify({ id: 'fcopyb02', at: NOW - 5e6 + 1, d: '2026-11-18', m: 'b', g: 45, f: NATTO })]
    ];
    const as = (me: 'A' | 'G') => {
      const mine = queued().map((e, i) => [new Date(NOW + i).toISOString(), me, e.id, e.type, JSON.stringify(e.data)]);
      week.model = { state: reduce({ metrics: [], events: [...rows, ...mine] as never }), me, now: NOW } as unknown as typeof week.model;
    };
    as('A');
    expect(copyMeal({ who: 'A', d: '2026-11-17', m: 'b' }, { d: '2026-11-18', m: 'b' })).toEqual({ ok: false, ids: [] }); // nothing there
    const r = copyMeal({ who: 'B', d: '2026-11-18', m: 'b' }, { d: '2026-11-18', m: 'd' });
    expect(r.ok).toBe(true);
    expect(food()).toEqual([
      { id: r.ids[0], at: expect.any(Number), d: '2026-11-18', m: 'd', g: 150, f: RICE },
      { id: r.ids[1], at: expect.any(Number), d: '2026-11-18', m: 'd', g: 45, f: NATTO }
    ]);
    as('A');
    const s = week.model!.state;
    expect(foodDay(s, 'A', '2026-11-18').entries.map((e) => [e.id, e.who, e.m, e.f.n])).toEqual([[r.ids[0], 'A', 'd', 'ごはん'], [r.ids[1], 'A', 'd', '納豆']]);
    expect(foodDay(s, 'B', '2026-11-18').entries.map((e) => e.id)).toEqual(['fcopyb01', 'fcopyb02']);
    // the guest copies a member's meal into its own day
    as('G');
    const g = copyMeal({ who: 'B', d: '2026-11-18', m: 'b' }, { d: '2026-11-18', m: 'b' });
    expect(g.ids).toHaveLength(2);
    as('G');
    expect(foodDay(week.model!.state, 'G', '2026-11-18').entries.filter((e) => e.m === 'b').map((e) => e.id)).toEqual(g.ids);
  });

  it('setGoal (food): each in its range and step or null; each person their own only, the guest too', async () => {
    await model();
    for (const bad of [950, 1825, 5050, NaN]) expect(setGoal('k', 'A', bad).ok).toBe(false);
    expect([setGoal('p', 'A', 122).ok, setGoal('s', 'A', 7.3).ok, setGoal('c', 'A', 900).ok]).toEqual([false, false, false]);
    expect(setGoal('k', 'G', 2000).ok).toBe(false);
    expect(setGoal('k', 'B', 1800).ok).toBe(false);
    expect(setGoal('k', 'A', null).ok).toBe(true);
    expect(setGoal('s', 'A', 7.5).ok).toBe(true);
    week.model = { ...week.model!, me: 'G' };
    expect(setGoal('k', 'A', 2000).ok).toBe(false);
    expect(setGoal('k', 'G', 2200).ok).toBe(true);
    expect(setGoal('p', 'G', 90).ok).toBe(true);
    expect(queued().filter((e) => e.type === 'pref').map((e) => e.data)).toEqual([
      { person: 'A', key: 'kcalGoal', value: null },
      { person: 'A', key: 'saltGoal', value: 7.5 },
      { key: 'kcalGoal', value: 2200 },
      { key: 'proteinGoal', value: 90 }
    ]);
  });
});

describe('recurring meals (いつもの)', () => {
  // 2026-11-18 21:00 in Tokyo, a Wednesday
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const RICE = { id: 'mext:01088', n: 'ごはん', k: 156, p: 2.5, fa: 0.3, c: 37.1, s: 0 };
  const NATTO = { id: 'mext:04046', n: '納豆', k: 190, p: 16.5, fa: 10, c: 12.1, s: null };
  const model = async () => {
    const { reduce } = await import('#lib/model/state.ts');
    const events = queued().map((e, i) => [new Date(NOW + i).toISOString(), 'A', e.id, e.type, JSON.stringify(e.data)]);
    week.model = { state: reduce({ metrics: [], events: events as never }), me: 'A', now: NOW } as unknown as typeof week.model;
  };
  const day = async (d: string) => {
    const { foodDay } = await import('#lib/model/food.ts');
    return foodDay(week.model!.state, 'A', d).entries.map((e) => [e.m, e.f.n, e.g, e.rep ?? null]);
  };
  const reps = () => queued().filter((e) => e.type === 'food_repeat').map((e) => e.data as Record<string, unknown>);
  /** A breakfast of rice and natto logged on `d`, and the model with it. */
  const breakfast = async (d: string) => {
    const { logFood } = await import('./meals.ts');
    logFood({ d, m: 'b', g: 150, f: RICE });
    logFood({ d, m: 'b', g: 45, f: NATTO });
    logFood({ d, m: 'l', g: 200, f: RICE });
    await model();
  };

  it('startRepeat: the meal’s entries become the repeat from that day, the day unchanged, the next days filled', async () => {
    const { startRepeat } = await import('./meals.ts');
    await breakfast('2026-11-18');
    const before = await day('2026-11-18');
    const r = startRepeat({ meal: 'b', date: '2026-11-18', w: 127 });
    expect(r).toMatchObject({ ok: true, id: expect.stringMatching(/^r[0-9a-z]{6,24}$/) });
    expect(reps()).toEqual([{ id: r.id, at: expect.any(Number), m: 'b', it: [{ g: 150, f: RICE }, { g: 45, f: NATTO }], w: 127, from: '2026-11-18' }]);
    await model();
    expect((await day('2026-11-18')).map((e) => e.slice(0, 3))).toEqual(before.map((e) => e.slice(0, 3)));
    expect(await day('2026-11-18')).toEqual([['b', 'ごはん', 150, r.id], ['b', '納豆', 45, r.id], ['l', 'ごはん', 200, null]]);
    expect(await day('2026-11-25')).toEqual([['b', 'ごはん', 150, r.id], ['b', '納豆', 45, r.id]]);
    expect(await day('2026-11-17')).toEqual([]);
    // one per meal; an empty meal is no repeat
    expect(startRepeat({ meal: 'b', date: '2026-11-19', w: 127 }).ok).toBe(false);
    expect(startRepeat({ meal: 'd', date: '2026-11-18', w: 127 }).ok).toBe(false);
  });

  it('startRepeat on weekdays the day isn’t one of keeps that day’s entries as they are', async () => {
    const { startRepeat } = await import('./meals.ts');
    await breakfast('2026-11-18');
    expect(startRepeat({ meal: 'b', date: '2026-11-18', w: 96 }).ok).toBe(true); // 週末: not a Wednesday
    await model();
    expect((await day('2026-11-18')).map((e) => e[3])).toEqual([null, null, null]);
    expect((await day('2026-11-21')).map((e) => e[1])).toEqual(['ごはん', '納豆']);
  });

  it('detachDay: that day skipped, its items real entries (virtual id → real id), the other days unchanged', async () => {
    const { detachDay, editFood, startRepeat } = await import('./meals.ts');
    await breakfast('2026-11-18');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-18', w: 127 });
    await model();
    const map = detachDay(id!, '2026-11-19')!;
    expect(Object.keys(map)).toEqual([`${id}:0`, `${id}:1`]);
    expect(reps().at(-1)).toMatchObject({ id, sk: ['2026-11-19'] });
    await model();
    expect(await day('2026-11-19')).toEqual([['b', 'ごはん', 150, null], ['b', '納豆', 45, null]]);
    expect(editFood(map[`${id}:1`], { g: 90 }).ok).toBe(true);
    await model();
    expect(await day('2026-11-19')).toEqual([['b', 'ごはん', 150, null], ['b', '納豆', 90, null]]);
    expect((await day('2026-11-20')).map((e) => e[3])).toEqual([id, id]);
    // a day it doesn't fill (skipped now, before it), a day after tomorrow, not mine
    for (const d of ['2026-11-19', '2026-11-17', '2026-11-21']) expect(detachDay(id!, d)).toBeNull();
    expect(detachDay('rnope0000', '2026-11-18')).toBeNull();
  });

  it('updateRepeat: ends today, a new one from tomorrow with the shown meal’s items or new weekdays, the skips carried', async () => {
    const { detachDay, logFood, startRepeat, updateRepeat } = await import('./meals.ts');
    await breakfast('2026-11-17');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-17', w: 127 });
    await model();
    detachDay(id!, '2026-11-19');
    logFood({ d: '2026-11-18', m: 'b', g: 200, f: { ...RICE, id: 'x', n: 'トースト' } }); // today's breakfast had more
    await model();
    const r = updateRepeat(id!, { itemsFromDate: '2026-11-18', w: 31 });
    expect(r).toMatchObject({ ok: true });
    const [next, old] = reps().slice(-2);
    expect(old).toMatchObject({ id, to: '2026-11-18', nx: r.id }); // sent after the new one, naming it
    expect(old.sk).toBeUndefined(); // the 19th is the new one's to skip
    expect(next).toMatchObject({ id: r.id, from: '2026-11-19', w: 31, sk: ['2026-11-19'] });
    await model();
    expect((await day('2026-11-17')).map((e) => e[1])).toEqual(['ごはん', '納豆', 'ごはん']); // history as it was
    expect((await day('2026-11-18')).map((e) => [e[1], e[3]])).toEqual([['ごはん', id], ['納豆', id], ['トースト', null]]);
    expect((await day('2026-11-19')).map((e) => [e[1], e[3]])).toEqual([['ごはん', null], ['納豆', null]]); // detached, not doubled
    expect((await day('2026-11-20')).map((e) => [e[1], e[3]])).toEqual([['ごはん', r.id], ['納豆', r.id], ['トースト', r.id]]);
    expect(await day('2026-11-21')).toEqual([]); // a Saturday, now 平日 only
    expect(updateRepeat(id!, { w: 127 }).ok).toBe(false); // ended
  });

  it('updateRepeat is both or neither: the new one refused by the record, the old one’s end is too and it goes on', async () => {
    const { startRepeat, updateRepeat } = await import('./meals.ts');
    const { validEventData } = await import('#lib/contract/record.ts');
    const { repeatNext } = await import('#lib/contract/food.ts');
    const { reduce } = await import('#lib/model/state.ts');
    const { repeats } = await import('#lib/model/food.ts');
    await breakfast('2026-11-17');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-17', w: 127 });
    await model();
    // the phone's clock past Tokyo midnight (the 19th), the record's still on the 18th: the new one's first day (the
    // 20th) is after the record's tomorrow
    vi.setSystemTime(Date.parse('2026-11-18T15:30:00.000Z'));
    expect(updateRepeat(id!, { w: 31 }).ok).toBe(true);
    // the queue sends in order, a refused event dropped and the rest going on (sync/queue.ts flush); the record by its
    // rules (contract/record.ts), an end naming a repeat it doesn't hold refused (relay/src/store.ts)
    const kept: string[][] = [], held = new Set<string>(), refused: Record<string, unknown>[] = [];
    for (const e of queued()) {
      const d = e.data, nx = repeatNext(d);
      if (!validEventData(e.type, d, NOW) || (nx !== undefined && !held.has(nx))) refused.push(d);
      else {
        if (e.type === 'food_repeat') held.add(String(d.id));
        kept.push([new Date(NOW + kept.length).toISOString(), 'A', e.id, e.type, JSON.stringify(d)]);
      }
    }
    expect(refused).toMatchObject([{ from: '2026-11-20', w: 31 }, { id, to: '2026-11-19', nx: expect.any(String) }]);
    expect(repeats(reduce({ metrics: [], events: kept as never }), 'A').map((x) => [x.id, x.to, x.w])).toEqual([[id, undefined, 127]]);
  });

  it('refreshRepeat (いつものを更新): ends yesterday, the same days from today with the foods now; past days as they were', async () => {
    const { detachDay, refreshRepeat, startRepeat } = await import('./meals.ts');
    await breakfast('2026-11-16');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-16', w: 127 });
    await model();
    detachDay(id!, '2026-11-19');
    await model();
    const NATTO2 = { ...NATTO, k: 184, fi: 6.7 };
    const r = refreshRepeat(id!, [{ g: 150, f: RICE }, { g: 40, f: NATTO2 }]);
    expect(r).toMatchObject({ ok: true });
    const [next, old] = reps().slice(-2);
    expect(old).toMatchObject({ id, to: '2026-11-17', nx: r.id });
    expect(next).toMatchObject({ id: r.id, from: '2026-11-18', w: 127, sk: ['2026-11-19'], it: [{ g: 150, f: RICE }, { g: 40, f: NATTO2 }] });
    await model();
    expect(await day('2026-11-17')).toEqual([['b', 'ごはん', 150, id], ['b', '納豆', 45, id]]); // history as it was
    expect(await day('2026-11-18')).toEqual([['b', 'ごはん', 150, r.id], ['b', '納豆', 40, r.id]]);
    expect((await day('2026-11-19')).map((e) => e[3])).toEqual([null, null]); // detached, not doubled
    expect(await day('2026-11-20')).toEqual([['b', 'ごはん', 150, r.id], ['b', '納豆', 40, r.id]]);
    // one that starts today is replaced (removed, naming the new one)
    const again = refreshRepeat(r.id!, [{ g: 150, f: RICE }]);
    expect(reps().at(-1)).toMatchObject({ id: r.id, rm: true, nx: again.id });
    expect(refreshRepeat('rnope0000', [{ g: 1, f: RICE }]).ok).toBe(false);
  });

  it('refreshRepeat under a given id (its own update: the same on each phone), its first day said; never onto itself', async () => {
    const { refreshRepeat, startRepeat } = await import('./meals.ts');
    await breakfast('2026-11-16');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-16', w: 127 });
    await model();
    expect(refreshRepeat(id!, [{ g: 150, f: RICE }], id).ok).toBe(false);
    const r = refreshRepeat(id!, [{ g: 150, f: RICE }, { g: 45, f: { ...NATTO, k: 200 } }], 'rmbxyz0001abcd');
    expect(r).toEqual({ ok: true, id: 'rmbxyz0001abcd', from: '2026-11-18' });
    expect(reps().slice(-2)).toMatchObject([{ id: 'rmbxyz0001abcd', from: '2026-11-18' }, { id, to: '2026-11-17', nx: 'rmbxyz0001abcd' }]);
  });

  it('refreshFood (a day’s 最新の値にする, 以前の記録にも反映する) and its 取り消す: the entry’s snapshot and grams, then back', async () => {
    const { logFood, refreshFood } = await import('./meals.ts');
    logFood({ d: '2026-11-16', m: 'b', g: 45, f: NATTO });
    await model();
    const [e] = queued().filter((x) => x.type === 'food').map((x) => x.data as { id: string; at: number });
    expect(refreshFood(e.id, { ...NATTO, k: 200 }, 40).ok).toBe(true);
    await model();
    expect(await day('2026-11-16')).toEqual([['b', '納豆', 40, null]]);
    expect(refreshFood(e.id, NATTO, 45).ok).toBe(true);
    await model();
    const { foodDay } = await import('#lib/model/food.ts');
    expect(foodDay(week.model!.state, 'A', '2026-11-16').entries.map((x) => [x.g, x.f])).toEqual([[45, NATTO]]);
    expect(refreshFood('fnope0000', NATTO, 1).ok).toBe(false);
  });

  it('stopRepeat: ends today (past days kept, tomorrow on nothing); one that starts tomorrow is removed', async () => {
    const { startRepeat, stopRepeat, updateRepeat } = await import('./meals.ts');
    await breakfast('2026-11-16');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-16', w: 127 });
    await model();
    expect(stopRepeat(id!).ok).toBe(true);
    expect(reps().at(-1)).toMatchObject({ id, to: '2026-11-18' });
    await model();
    expect((await day('2026-11-18')).map((e) => e[3])).toEqual([id, id]);
    expect(await day('2026-11-19')).toEqual([]);
    expect(stopRepeat(id!).ok).toBe(false);
    // a repeat from tomorrow (the lunch's, changed today) stopped is gone
    const { id: lunch } = startRepeat({ meal: 'l', date: '2026-11-16', w: 127 });
    await model();
    const { id: next } = updateRepeat(lunch!, { w: 1 });
    await model();
    expect(stopRepeat(next!).ok).toBe(true);
    expect(reps().at(-1)).toEqual({ id: next, at: expect.any(Number), rm: true });
    await model();
    const { repeats } = await import('#lib/model/food.ts');
    expect(repeats(week.model!.state, 'A').map((r) => [r.id, r.to])).toEqual([[id, '2026-11-18'], [lunch, '2026-11-18']]);
  });

  it('resumeRepeat: a stop taken back starts it again tomorrow, as it was; refused while another fills the meal', async () => {
    const { resumeRepeat, startRepeat, stopRepeat } = await import('./meals.ts');
    const { repeats } = await import('#lib/model/food.ts');
    await breakfast('2026-11-16');
    const { id } = startRepeat({ meal: 'b', date: '2026-11-16', w: 31 });
    await model();
    const was = repeats(week.model!.state, 'A').find((r) => r.id === id)!;
    expect(stopRepeat(id!).ok).toBe(true);
    await model();
    const back = resumeRepeat(was);
    expect(back.ok).toBe(true);
    expect(reps().at(-1)).toMatchObject({ id: back.id, from: '2026-11-19', w: 31, it: was.it });
    await model();
    expect(resumeRepeat(was).ok).toBe(false);
  });
});

describe('my recipes (マイレシピ)', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const RICE = { id: 'mext:01088', n: 'ごはん', k: 156, p: 2.5, fa: 0.3, c: 37.1, s: 0 };
  const CURRY = { id: 'mext:17051', n: 'カレールウ', k: 474, p: 6.5, fa: 34.1, c: 44.7, s: 10.6 };
  const IT = [{ g: 600, f: RICE }, { g: 100.04, f: CURRY }];
  /** The queued events as `who` sent them, on `me`'s phone. */
  const model = async (me: 'A' | 'B' | 'G' = 'A', who: 'A' | 'B' | 'G' = me) => {
    const { reduce } = await import('#lib/model/state.ts');
    const events = queued().map((e, i) => [new Date(NOW + i).toISOString(), who, e.id, e.type, JSON.stringify(e.data)]);
    week.model = { state: reduce({ metrics: [], events: events as never }), me, now: NOW } as unknown as typeof week.model;
  };
  const sent = (type: string) => queued().filter((e) => e.type === type).map((e) => e.data as Record<string, unknown>);

  it('saveRecipe sends a new recipe’s whole state (id `c` + [0-9a-z], grams to one decimal); refuses a malformed one', async () => {
    const { saveRecipe } = await import('./meals.ts');
    await model();
    const r = saveRecipe({ n: 'おうちカレー', sv: 4, it: IT });
    expect(r).toMatchObject({ ok: true, id: expect.stringMatching(/^c[0-9a-z]{6,24}$/) });
    expect(sent('food_recipe')).toEqual([{ id: r.id, at: expect.any(Number), n: 'おうちカレー', sv: 4, it: [{ g: 600, f: RICE }, { g: 100, f: CURRY }] }]);
    for (const bad of [{ n: ' ', sv: 4, it: IT }, { n: 'x', sv: 0, it: IT }, { n: 'x', sv: 21, it: IT }, { n: 'x', sv: 1, it: [] }]) expect(saveRecipe(bad).ok).toBe(false);
    expect(sent('food_recipe')).toHaveLength(1);
  });

  it('edits anyone’s (still its creator’s), removes my own only; another’s is copied to mine as a new recipe', async () => {
    const { removeRecipe, saveRecipe } = await import('./meals.ts');
    await model();
    const { id } = saveRecipe({ n: 'おうちカレー', sv: 4, it: IT });
    await model();
    expect(saveRecipe({ id, n: 'おうちカレー', sv: 2, it: IT }).ok).toBe(true);
    expect(sent('food_recipe')[1]).toMatchObject({ id, sv: 2 });
    expect(sent('food_recipe')[1].at as number).toBeGreaterThan(sent('food_recipe')[0].at as number);
    // on B's phone (and the guest's), A's recipe: theirs to change (still A's), not to remove; theirs to copy
    for (const who of ['B', 'G'] as const) {
      await model(who, 'A');
      expect(saveRecipe({ id, n: 'x', sv: 1, it: IT }).ok).toBe(true);
      expect(sent('food_recipe').at(-1)).toMatchObject({ id, n: 'x', sv: 1 });
      expect(removeRecipe(id!).ok).toBe(false);
    }
    expect(saveRecipe({ id: 'cnope0000', n: 'x', sv: 1, it: IT }).ok).toBe(false);
    const copy = saveRecipe({ n: 'おうちカレー', sv: 4, it: IT });
    expect(copy.ok && copy.id !== id).toBe(true);
    await model();
    expect(removeRecipe(id!).ok).toBe(true);
    expect(sent('food_recipe').at(-1)).toEqual({ id, at: expect.any(Number), rm: true });
  });

  it('logRecipe logs anyone’s recipe as an entry of mine: the recipe per 100 g, the grams eaten; an edit later changes no meal', async () => {
    const { logRecipe, saveRecipe } = await import('./meals.ts');
    const { recipePortion } = await import('#lib/contract/food.ts');
    const { foodDay, recipes } = await import('#lib/model/food.ts');
    await model();
    const { id } = saveRecipe({ n: 'おうちカレー', sv: 4, it: IT });
    await model('G', 'A'); // the guest's phone
    const r = recipes(week.model!.state)[0];
    const { label, g } = recipePortion(r);
    expect(logRecipe({ recipeId: id!, d: '2026-11-18', m: 'd', g, u: label }).ok).toBe(true);
    expect(logRecipe({ recipeId: 'cnope0000', d: '2026-11-18', m: 'd', g }).ok).toBe(false);
    expect(sent('food').at(-1)).toEqual({
      id: expect.stringMatching(/^f/), at: expect.any(Number), d: '2026-11-18', m: 'd', g: 175,
      f: { id: `recipe:${id}`, n: 'おうちカレー', k: 201.4, p: 3.07, fa: 5.13, c: 38.19, s: 1.51, u: '1人前' }
    });
    // スープ半分 (a 豚汁's): kept on the entry
    expect(logRecipe({ recipeId: id!, d: '2026-11-19', m: 'd', g, u: label, half: true }).ok).toBe(true);
    expect((sent('food').at(-1) as { f: { hs?: number } }).f.hs).toBe(0.5);
    // A then halves the pot: the meal logged stays as it was (every queued op read as A's from here)
    await model();
    expect(saveRecipe({ id, n: 'おうちカレー', sv: 4, it: [{ g: 300, f: RICE }] }).ok).toBe(true);
    await model();
    expect(foodDay(week.model!.state, 'A', '2026-11-18')).toMatchObject({ kcal: 352 }); // 201.4 × 1.75
  });
});

describe('my foods (マイ食品)', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const model = async (me: 'A' | 'B' | 'G' = 'A', who: 'A' | 'B' | 'G' = me) => {
    const { reduce } = await import('#lib/model/state.ts');
    const events = queued().map((e, i) => [new Date(NOW + i).toISOString(), who, e.id, e.type, JSON.stringify(e.data)]);
    week.model = { state: reduce({ metrics: [], events: events as never }), me, now: NOW } as unknown as typeof week.model;
  };
  const sent = (type: string) => queued().filter((e) => e.type === type).map((e) => e.data as Record<string, unknown>);
  const BENTO = { n: '会社の弁当', u: '1個', k: 650 };

  it('saveCustom sends a new one’s whole state (id `m` + [0-9a-z], grams to one decimal, unknowns null); refuses a malformed one', async () => {
    const { saveCustom } = await import('./meals.ts');
    await model();
    const r = saveCustom({ ...BENTO, g: null, p: 20 });
    expect(r).toMatchObject({ ok: true, id: expect.stringMatching(/^m[0-9a-z]{6,24}$/) });
    expect(sent('food_custom')).toEqual([{ id: r.id, at: expect.any(Number), n: '会社の弁当', u: '1個', k: 650, p: 20, fa: null, c: null, s: null }]);
    expect(saveCustom({ n: 'おにぎり', u: '1個', g: 110.04, k: 180 }).ok).toBe(true);
    expect(sent('food_custom')[1]).toMatchObject({ g: 110 });
    for (const bad of [{ ...BENTO, n: ' ' }, { ...BENTO, u: '' }, { ...BENTO, k: 5001 }, { ...BENTO, g: 50, k: 500 }, { ...BENTO, p: -1 }]) expect(saveCustom(bad).ok).toBe(false);
    expect(sent('food_custom')).toHaveLength(2);
  });

  it('edits anyone’s (still its creator’s), removes my own only; another’s is copied to mine as a new one', async () => {
    const { removeCustom, saveCustom } = await import('./meals.ts');
    await model();
    const { id } = saveCustom(BENTO);
    await model();
    expect(saveCustom({ id, ...BENTO, k: 700 }).ok).toBe(true);
    expect(sent('food_custom')[1]).toMatchObject({ id, k: 700 });
    expect(sent('food_custom')[1].at as number).toBeGreaterThan(sent('food_custom')[0].at as number);
    for (const who of ['B', 'G'] as const) {
      await model(who, 'A');
      expect(saveCustom({ id, ...BENTO, k: 1 }).ok).toBe(true);
      expect(sent('food_custom').at(-1)).toMatchObject({ id, k: 1 });
      expect(removeCustom(id!).ok).toBe(false);
    }
    expect(saveCustom({ id: 'mnope0000', ...BENTO }).ok).toBe(false);
    const copy = saveCustom(BENTO);
    expect(copy.ok && copy.id !== id).toBe(true);
    await model();
    expect(removeCustom(id!).ok).toBe(true);
    expect(sent('food_custom').at(-1)).toEqual({ id, at: expect.any(Number), rm: true });
  });

  it('logCustom logs anyone’s as an entry of mine (a serving with no weight a nominal 100 g); an edit later changes no meal', async () => {
    const { logCustom, saveCustom } = await import('./meals.ts');
    const { foodDay } = await import('#lib/model/food.ts');
    await model();
    const { id } = saveCustom({ ...BENTO, k: 1200 });
    await model('G', 'A'); // the guest's phone
    expect(logCustom({ customId: id!, d: '2026-11-18', m: 'l', g: 150 }).ok).toBe(true);
    expect(logCustom({ customId: 'mnope0000', d: '2026-11-18', m: 'l', g: 100 }).ok).toBe(false);
    expect(sent('food').at(-1)).toEqual({
      id: expect.stringMatching(/^f/), at: expect.any(Number), d: '2026-11-18', m: 'l', g: 150,
      f: { id: `custom:${id}`, n: '会社の弁当', k: 1200, p: null, fa: null, c: null, s: null, u: '1個', sv: true }
    });
    await model();
    expect(saveCustom({ id, ...BENTO, k: 100 }).ok).toBe(true);
    await model();
    expect(foodDay(week.model!.state, 'A', '2026-11-18')).toMatchObject({ kcal: 1800 });
  });
});


describe('a room’s whole change and its saved arrangements', () => {
  const NOW = Date.parse('2026-11-18T12:00:00.000Z');
  const model = async () => {
    const { reduce } = await import('#lib/model/state.ts');
    const events = queued().map((e, i) => [new Date(NOW + i).toISOString(), 'A', e.id, e.type, JSON.stringify(e.data)]);
    week.model = { state: reduce({ metrics: [], events: events as never }), me: 'A', now: NOW } as unknown as typeof week.model;
  };

  it('sendDecorGroup queues the ops as one group (kept all or none); nothing without a model', async () => {
    const { sendDecorGroup } = await import('./actions.ts');
    week.model = null;
    sendDecorGroup([{ sc: 'u', id: 'dpiece01', at: NOW, rm: true }]);
    expect(queued()).toEqual([]);
    await model();
    sendDecorGroup([{ sc: 'u', id: 'dpiece01', at: NOW, rm: true }, { sc: 'u', id: 'dpiece02', at: NOW, rm: true }]);
    const q = queued();
    expect(q.map((e) => e.type)).toEqual(['decor', 'decor']);
    expect(q[0].group).toMatch(/^g/);
    expect(q[1].group).toBe(q[0].group);
  });

  it('sendRoomSave queues a slot’s save or its emptying, which the model then holds', async () => {
    const { sendRoomSave } = await import('./actions.ts');
    week.model = null;
    expect(sendRoomSave({ sc: 't', n: 1, at: NOW, rm: true })).toBe(false);
    await model();
    expect(sendRoomSave({ sc: 't', n: 2, at: NOW, name: 'いつもの', pieces: [{ i: 'f4081', x: 1, z: 2, f: 0 }], wall: null, floor: null, size: 8 })).toBe(true);
    await model();
    expect(week.model!.state.roomSaves.map((s) => [s.sc, s.n, 'name' in s ? s.name : null])).toEqual([['t', 2, 'いつもの']]);
  });
});
