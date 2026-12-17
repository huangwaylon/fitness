// やること's store on a phone (components/todo/todo.svelte.ts, docs/todo.md): every item write carries the item's note,
// due, reminder and recipients forward (the record keeps the latest op whole), 編集 sets and clears them, a quick
// chip's date rides on an add, a date alone never sends a reminder, and the peek's tick is held for its 取り消す.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventRow } from '#lib/contract/api.ts';

const T = Date.parse('2026-11-20T03:00:00.000Z');
type Sent = { ok: boolean; undo?: () => boolean; hold?: (ms: number | null) => number };
const fake = vi.hoisted(() => ({ rows: [] as EventRow[], queued: [] as EventRow[], sent: [] as Record<string, unknown>[], holds: [] as number[], answer: null as null | ((d: Record<string, unknown>) => Sent) }));
vi.mock('#lib/store/world.svelte.ts', () => ({ world: { now: () => T + 100, serverNow: () => T + 100 }, opClock: (last: number, after = 0) => Math.max(T + 100, last + 1, after + 1) }));
vi.mock('#lib/store/week.svelte.ts', async () => {
  const { reduce: red, foldEvents: fold } = await import('#lib/model/state.ts');
  return {
    week: {
      get view() {
        return { viewer: 'A', people: {}, guest: {} };
      },
      get model() {
        const base = red({ metrics: [], events: fake.rows });
        return { state: fake.queued.length ? fold(base, fake.queued, null)! : base };
      },
      send(type: string, data: Record<string, unknown>, opts: { holdMs?: number } = {}) {
        fake.sent.push(data);
        fake.holds.push(opts.holdMs ?? 0);
        const r = fake.answer?.(data) ?? { ok: true };
        if (r.ok) fake.queued.push([new Date(T + 1e9 + fake.queued.length).toISOString(), 'A', `q${fake.queued.length}`, type as EventRow[3], JSON.stringify(data)]);
        return r;
      }
    }
  };
});
const { todo } = await import('./todo.svelte.ts');

const rec = (t: number, data: object): EventRow => [new Date(t).toISOString(), 'A', `r${t}`, 'todo', JSON.stringify(data)];
const items = () => todo.items;

beforeEach(() => {
  fake.queued = [];
  fake.sent = [];
  fake.holds = [];
  fake.answer = null;
  fake.rows = [
    rec(T + 1, { id: 'ditem01', at: T + 1, text: '牛乳', note: '低脂肪', ord: 0, done: 0, due: '2026-11-20T15:00', rem: 'b10', to: ['A', 'B'] }),
    rec(T + 2, { id: 'ditem02', at: T + 2, text: '電話', ord: 1, done: 0 })
  ];
});

describe('note, due, rem and to carried forward', () => {
  it('a tick, a move and a text edit keep them', () => {
    expect(todo.tick('ditem01', true)).toMatchObject({ ok: true });
    expect(todo.move('ditem01', 1)).toBe(true);
    expect(todo.edit('ditem01', '牛乳2本', '低脂肪')).toBe(true);
    for (const op of fake.sent) expect(op).toMatchObject({ note: '低脂肪', due: '2026-11-20T15:00', rem: 'b10', to: ['A', 'B'] });
    expect(items().find((i) => i.id === 'ditem01')).toMatchObject({ text: '牛乳2本', note: '低脂肪', done: true, due: '2026-11-20T15:00', rem: 'b10', to: ['A', 'B'] });
    expect(fake.holds).toEqual([0, 0, 0]);
  });
  it('編集 sets and clears the note (its lines kept, cleaned)', () => {
    expect(todo.edit('ditem02', '電話', ' 区役所\r\n 03-1234 ')).toBe(true);
    expect(fake.sent.at(-1)).toMatchObject({ note: '区役所\n 03-1234' });
    expect(todo.edit('ditem01', '牛乳', ' ')).toBe(true);
    expect(fake.sent.at(-1)).not.toHaveProperty('note');
  });
  it('the peek’s tick held for its 取り消す; an unchanged tick sends nothing', () => {
    expect(todo.tick('ditem02', true, 4000)).toMatchObject({ ok: true });
    expect(fake.holds).toEqual([4000]);
    expect(todo.tick('ditem02', true)).toEqual({ ok: true });
    expect(fake.sent).toHaveLength(1);
  });
  it('編集 clears the due (the reminder with it), or sets a date alone with no reminder', () => {
    expect(todo.edit('ditem01', '牛乳', '低脂肪', { due: null })).toBe(true);
    expect(fake.sent.at(-1)).not.toHaveProperty('due');
    expect(fake.sent.at(-1)).not.toHaveProperty('rem');
    expect(todo.edit('ditem02', '電話', '', { due: '2026-11-21' })).toBe(true);
    expect(fake.sent.at(-1)).toMatchObject({ due: '2026-11-21' });
    expect(fake.sent.at(-1)).not.toHaveProperty('rem');
    // a reminder with no one to get it is no reminder
    expect(todo.edit('ditem02', '電話', '', { due: '2026-11-21', rem: 'am', to: [] })).toBe(true);
    expect(items().find((i) => i.id === 'ditem02')).toEqual({ id: 'ditem02', text: '電話', ord: 1, done: false, due: '2026-11-21' });
  });
  it('an unchanged 保存 sends nothing', () => {
    expect(todo.edit('ditem01', '牛乳', '低脂肪', { due: '2026-11-20T15:00', rem: 'b10', to: ['A', 'B'] })).toBe(true);
    expect(fake.sent).toEqual([]);
  });
  it('an add takes the quick chip’s date, never a reminder', () => {
    const id = todo.add('ゴミ出し', '2026-11-20');
    expect(id).toBeTruthy();
    expect(fake.sent.at(-1)).toMatchObject({ text: 'ゴミ出し', due: '2026-11-20' });
    expect(fake.sent.at(-1)).not.toHaveProperty('rem');
    expect(todo.add('なし')).toBeTruthy();
    expect(fake.sent.at(-1)).not.toHaveProperty('due');
  });
  it('an edit kept as a new item (the partner removed the one edited): its note, due, reminder and recipients, last', () => {
    const id = todo.add(' 牛乳2本 ', { due: '2026-11-20T15:00', rem: 'b10', to: ['A', 'B'] }, ' 低脂肪 ');
    expect(id).toBeTruthy();
    expect(fake.sent.at(-1)).toMatchObject({ id, text: '牛乳2本', note: '低脂肪', done: 0, due: '2026-11-20T15:00', rem: 'b10', to: ['A', 'B'] });
    expect(items().at(-1)).toMatchObject({ id, text: '牛乳2本', note: '低脂肪' });
  });
});

describe('the order and 完了を消す', () => {
  it('a move between two items of the same place (two phones added at once): every item renumbered 0, 1, 2 …, the ones already there not sent', () => {
    fake.rows.push(rec(T + 3, { id: 'ditem03', at: T + 3, text: '洗濯', ord: 1, done: 0 }), rec(T + 4, { id: 'ditem04', at: T + 4, text: '掃除', ord: 3, done: 0 }));
    expect(todo.move('ditem04', 2)).toBe(true);
    expect(fake.sent.map((o) => [o.id, o.ord])).toEqual([['ditem04', 2], ['ditem03', 3]]);
    expect(items().map((i) => i.id)).toEqual(['ditem01', 'ditem02', 'ditem04', 'ditem03']);
    // (to where it is: nothing sent; an item gone: false)
    fake.sent = [];
    expect([todo.move('ditem01', 0), todo.move('dnope00', 0), fake.sent]).toEqual([true, false, []]);
  });

  it('every done item removed as one 取り消す; one refused, the ones held come back and nothing goes; none done, nothing', () => {
    expect(todo.clearDoneHeld(4000)).toEqual({ ok: false });
    fake.rows.push(rec(T + 3, { id: 'ditem03', at: T + 3, text: '洗濯', ord: 2, done: 1 }), rec(T + 4, { id: 'ditem04', at: T + 4, text: '掃除', ord: 3, done: 1 }));
    const undone: string[] = [];
    const held = (d: Record<string, unknown>, granted: number): Sent => ({ ok: true, undo: () => (undone.push(String(d.id)), true), hold: () => granted });
    let n = 0;
    fake.answer = (d) => held(d, ++n === 1 ? 6000 : 5000);
    const r = todo.clearDoneHeld(4000);
    expect(fake.sent.map((o) => [o.id, o.rm])).toEqual([['ditem03', true], ['ditem04', true]]);
    expect(fake.holds).toEqual([4000, 4000]);
    // (the banner's hold: the shortest any of them was granted)
    expect([r.ok, r.hold?.(null), r.undo?.(), undone]).toEqual([true, 5000, true, ['ditem03', 'ditem04']]);

    undone.length = 0;
    fake.sent = [];
    fake.queued = [];
    fake.answer = (d) => (d.id === 'ditem04' ? { ok: false } : held(d, 4000));
    expect(todo.clearDoneHeld(4000)).toEqual({ ok: false });
    expect(undone).toEqual(['ditem03']);
  });
});
