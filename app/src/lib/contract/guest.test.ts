// The guest's rules (contract/guest.ts, docs/backend.md#the-guest, 2026-11-24): everything a member writes but a からだ
// goal and the shared money; every row but the body data (the からだ rows, the InBody sheets, the からだ goals) and the
// money's.
import { describe, expect, it } from 'vitest';
import { EVENT_TYPES, type EventRow, type MetricRow, type SnapshotRows } from './api.ts';
import { audienceSees, guestMayWrite, guestSees, membersOnly, rowsFor } from './guest.ts';
import { FIN_TYPES, isOwnerType } from './finSlot.ts';
import { isShareKind, SHARE_KINDS } from './share.ts';

/** Every finance type the record accepts, read off EVENT_TYPES itself (not FIN_TYPES): a type added later is checked
 *  here the day it's added. */
const FIN_IN_EVENT_TYPES = EVENT_TYPES.filter((t) => t.startsWith('fin_'));

describe('guestMayWrite', () => {
  it('takes every event type a member writes (the ベル’s too: its wallet earns none, model/bells.ts) but the shared money’s', () => {
    for (const t of EVENT_TYPES) expect(guestMayWrite(t, {}), t).toBe(!t.startsWith('fin_'));
  });

  it('every pref but a からだ goal (body data): its own or a member’s activity and meal goals, cosmetic, the island’s', () => {
    for (const key of ['locale', 'villagerName', 'look', 'menuOrder', 'weatherMode', 'kcalGoal', 'proteinGoal', 'stepsGoal', 'moveGoal', 'exerciseGoal', 'standGoal'])
      for (const person of [undefined, 'A']) expect(guestMayWrite('pref', { key, person }), `${key} ${person}`).toBe(true);
    for (const key of ['goalWeight', 'goalBodyFat', 'goalBmi', 'goalLean', 'goalMuscle', 'goalSmm', 'goalWeightFrom'])
      for (const person of [undefined, 'A', 'B']) expect(guestMayWrite('pref', { key, person }), `${key} ${person}`).toBe(false);
  });
});

describe('rowsFor the guest', () => {
  const at = '2026-11-06T03:00:00.000Z';
  const m = (person: 'A' | 'B', metric: string, value: number): MetricRow => [at, person, '2026-11-06', metric as MetricRow[3], value];
  const e = (who: 'A' | 'B' | 'G', id: string, type: string, data: object): EventRow => [at, who, id, type as EventRow[3], JSON.stringify(data)];
  const rows: SnapshotRows = {
    metrics: [m('A', 'steps', 8000), m('A', 'weight', 68.4), m('B', 'body_fat_pct', 24.1), m('B', 'bmi', 21.2), m('A', 'lean_kg', 53.8), m('B', 'exercise_min', 31), m('A', 'move_kcal', 600), m('B', 'stand_min', 540)],
    events: [
      e('A', 'e1', 'decor', { sc: 'o', id: 'oak', at: 1, k: 'oak', x: 1, z: 1, f: 0 }),
      e('B', 'e2', 'island', { date: '2026-11-06', taken: [], puts: [], shakes: [], watered: ['fl:1:2'], wishes: {} }),
      e('A', 'e3', 'board', { id: 'b1234567', at: 1, p: 1, t: 'やあ' }),
      e('B', 'e4', 'spend', { spendId: 's1', item: 'snack' }),
      e('A', 'e5', 'pref', { key: 'goalWeight', value: 65 }),
      e('B', 'e6', 'pref', { key: 'goalBodyFat', value: 23, person: 'B' }),
      e('A', 'e7', 'pref', { key: 'goalBmi', value: 22 }),
      e('A', 'e8', 'pref', { key: 'goalLean', value: 50 }),
      e('A', 'e9', 'pref', { key: 'stepsGoal', value: 9000 }),
      e('A', 'e10', 'pref', { key: 'birth', value: '1990-01-01' }),
      e('G', 'e11', 'pref', { key: 'birth', value: '1995-01-01' }),
      e('A', 'e12', 'pref', { key: 'weatherMode', value: 'game' }),
      e('B', 'e13', 'listen', { d: '2026-11-06', g: 'ab12', gm: 'tv', u: 'waitress', lv: 7, n: 1, ms: 60_000, r: [['w1', 1, 0, 0]] }),
      e('G', 'e14', 'food', { id: 'f123456', at: 1 }),
      e('B', 'e15', 'inbody', { date: '2026-11-06', muscle_kg: 35.1, smm_kg: 20.4 }),
      e('B', 'e16', 'pref', { key: 'goalSmm', value: 21 }),
      e('A', 'e17', 'pref', { key: 'goalWeightFrom', value: '2026-10-01' })
    ]
  };

  it('every row but the からだ ones: no weight, body fat, BMI or lean mass, no InBody sheet, no からだ goal; everyone’s profile', () => {
    const g = rowsFor('G', rows);
    expect(g.metrics.map((r) => r[3])).toEqual(['steps', 'exercise_min', 'move_kcal', 'stand_min']);
    expect(g.events.map((r) => r[2])).toEqual(['e1', 'e2', 'e3', 'e4', 'e9', 'e10', 'e11', 'e12', 'e13', 'e14']);
    // a member's English Study row as its summary, as the other member gets it
    expect(JSON.parse(g.events.find((r) => r[2] === 'e13')![4])).toEqual({ d: '2026-11-06', g: 'ab12', ms: 60_000, gm: 'tv' });
    const text = JSON.stringify(g);
    for (const k of ['weight', 'body_fat_pct', 'bmi', 'lean_kg', 'goalWeight', 'goalBodyFat', 'goalBmi', 'goalLean', 'inbody', 'muscle_kg', 'smm_kg', 'goalSmm']) expect(text, k).not.toContain(k);
  });

  it('a member gets everything (the guest’s profile too)', () => {
    const a = rowsFor('A', rows);
    expect(a.metrics).toEqual(rows.metrics);
    expect(a.events.map((r) => r[2])).toEqual(rows.events.map((r) => r[2]));
  });

  it('a profile row naming no one it may (the guest’s sent by a member, an unknown person): no one gets it', () => {
    const odd = { metrics: [], events: [e('A', 'x1', 'pref', { key: 'sex', value: 'm', person: 'G' }), e('G', 'x2', 'pref', { key: 'birth', value: '2000-01-01', person: 'Z' })] };
    for (const who of ['A', 'B', 'G'] as const) expect(rowsFor(who, odd).events).toEqual([]);
  });
});

describe('the shared money: members only (2026-11-28)', () => {
  const at = '2026-11-28T03:00:00.000Z';
  const sample: Record<string, object> = {
    fin_e: { id: 'e1', k: 'x', d: '2026-11-28', amt: 1200, payer: 'A', ps: 5000, desc: 'x', cat: 'y' },
    fin_t: { id: 't1', desc: 'rent', cat: '', payer: 'B', amt: null, ps: null, months: [], day: 27, from: '2026-01', to: null },
    fin_c: { id: 'cfg', cats: ['Other'], split: { A: 5000, B: 5000 }, notes: [] }
  };

  it('EVENT_TYPES’s every fin_* type is the contract’s (FIN_TYPES), and there is at least one', () => {
    expect(FIN_IN_EVENT_TYPES.length).toBeGreaterThan(0);
    expect([...FIN_IN_EVENT_TYPES].sort()).toEqual([...FIN_TYPES].sort());
    for (const t of FIN_TYPES) expect(t.startsWith('fin_'), t).toBe(true);
  });

  it('the guest can write none of them, whatever the data; a member’s every one (enumerated from EVENT_TYPES)', () => {
    for (const t of FIN_IN_EVENT_TYPES) {
      expect(membersOnly(t), t).toBe(true);
      for (const d of [{}, sample[t] ?? {}, { key: 'locale' }]) expect(guestMayWrite(t, d as Record<string, unknown>), t).toBe(false);
    }
    expect(EVENT_TYPES.filter((t) => membersOnly(t))).toEqual(FIN_IN_EVENT_TYPES);
    // (a type named later is the members' by its prefix, before anyone lists it)
    expect(membersOnly('fin_later')).toBe(true);
    expect(membersOnly('food')).toBe(false);
    expect(membersOnly(undefined)).toBe(false);
  });

  it('guestSees (the room’s notice): exactly the rows rowsFor hands the guest, by type and data', () => {
    const row = (type: string, d: Record<string, unknown>): EventRow => ['2026-11-29T00:00:00.000Z', 'A', 'x1', type as EventRow[3], JSON.stringify(d)];
    for (const [type, d] of [['fin_e', {}], ['inbody', { date: '2026-11-01' }], ['pref', { key: 'goalWeight', value: 60 }], ['pref', { key: 'goalWeightFrom', value: '2026-11-01' }], ['pref', { key: 'moveGoal', value: 600 }], ['find', { kind: 'fish', id: 'carp' }]] as const) {
      expect(guestSees(type, d), `${type} ${JSON.stringify(d)}`).toBe(rowsFor('G', { metrics: [], events: [row(type, d)] }).events.length === 1);
    }
    expect(guestSees('find', {})).toBe(true);
    expect(guestSees('inbody', {})).toBe(false);
  });

  it('the guest gets none of their rows, a member every one, in a snapshot and in a delta alike', () => {
    const events: EventRow[] = [
      [at, 'A', 'p1', 'pref', JSON.stringify({ key: 'locale', value: 'ja' })],
      ...FIN_IN_EVENT_TYPES.map((t, i): EventRow => [at, i % 2 ? 'B' : 'A', `f${i}`, t, JSON.stringify(sample[t] ?? {})]),
      // (an unreadable one too: dropped by its type, never parsed)
      [at, 'A', 'fx', FIN_IN_EVENT_TYPES[0], '{not json']
    ];
    const rows: SnapshotRows = { metrics: [], events };
    const g = rowsFor('G', rows);
    expect(g.events.map((r) => r[3])).toEqual(['pref']);
    expect(g.events.some((r) => membersOnly(r[3]))).toBe(false);
    // (a member every row but another member's owner rows, bank lines and import rules: contract/finSlot.ts FIN_AUDIENCE)
    for (const me of ['A', 'B'] as const) expect(rowsFor(me, rows).events).toEqual(events.filter((r) => !isOwnerType(r[3]) || r[1] === me));
  });

  it('a bank line (fin_b, owner only) reaches its owner alone: never the other member, never the guest', () => {
    const line: EventRow = [at, 'A', 'b1', 'fin_b', JSON.stringify({ id: 'A:k1', acct: 'sony', d: '2026-11-03', yen: -700, bal: 1000, memo: 'shop' })];
    const rows: SnapshotRows = { metrics: [], events: [line] };
    expect([rowsFor('A', rows).events, rowsFor('B', rows).events, rowsFor('G', rows).events]).toEqual([[line], [], []]);
    expect([audienceSees('A', 'fin_b', 'A'), audienceSees('B', 'fin_b', 'A'), audienceSees('G', 'fin_b', 'G'), audienceSees('B', 'fin_e', 'A'), audienceSees('G', 'fin_e', 'A'), audienceSees('G', 'find', 'A')])
      .toEqual([true, false, false, true, false, true]);
  });

  it('no share link carries them: no share kind is the money’s, none reads a fin_* table', () => {
    for (const t of [...FIN_IN_EVENT_TYPES, 'fin', 'money']) expect(isShareKind(t), t).toBe(false);
    expect(JSON.stringify(SHARE_KINDS)).not.toMatch(/fin_/);
  });
});
