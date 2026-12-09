// The board's saving (calendar/sync.svelte.ts, docs/calendar.md "Saving"), on fake timers and a relay answered by
// hand: the 1.2 s batch, chunks of 62, the overlay and the sent-value rule; the keepalive leaves the cells in flight
// out; the backoff; stale read once then bad; bad and gone drop; a read older than a write's reply dropped; idle polls
// stop; the opening mode and the name kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calDates, type CalCell, type CalData } from '#lib/contract/calendar.ts';
import { calSync, type CalIOResult, type CalSaved, type CalStore } from './sync.svelte.ts';

const A = 'aaaaaaaa', B = 'bbbbbbbb';
const cal = (marks: CalData['marks'] = {}, over: Partial<CalData> = {}): CalData => ({
  id: '0123456789abcdef', title: '新年会', months: ['2027-01', '2027-02', '2027-03'], members: [{ id: A, name: 'さくら' }, { id: B, name: 'たろう' }], marks, upd: 'u1', ...over
});
const row = (s: string) => s.padEnd(31, '-');

type Call<T> = { args: T; answer: (r: CalIOResult) => Promise<void> };
/** A relay whose every read and write waits for the test's answer. */
function relay() {
  const reads: Call<null>[] = [], writes: Call<{ m: string; cells: CalCell[]; keepalive?: boolean }>[] = [];
  const pending = <T>(list: Call<T>[], args: T) => new Promise<CalIOResult>((res) => list.push({ args, answer: async (r) => { res(r); await vi.advanceTimersByTimeAsync(0); } }));
  return {
    reads, writes,
    io: { read: () => pending(reads, null), write: (m: string, cells: CalCell[], keepalive?: boolean) => pending(writes, { m, cells, ...(keepalive ? { keepalive } : {}) }) }
  };
}
function memStore(first: CalSaved | null = null): CalStore & { kept: CalSaved | null } {
  const s = { kept: first, load: () => s.kept, save: (v: CalSaved) => void (s.kept = v) };
  return s;
}
const ok = (data: CalData): CalIOResult => ({ ok: true, data });

beforeEach(() => vi.useFakeTimers({ now: Date.parse('2027-01-05T03:00:00Z') }));
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

describe('calSync', () => {
  it('opens on the results without a name; a name with marks on the results, one without on its input; a name gone is 見るだけ', () => {
    const r = relay();
    expect(calSync(r.io, cal()).mode).toBe('results');
    expect(calSync(r.io, cal({ [A]: { '2027-01': row('o') } }), memStore({ me: A, pending: {} })).mode).toBe('results');
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    expect([s.me, s.mode]).toEqual([A, 'input']);
    const gone = memStore({ me: 'cccccccc', pending: { '2027-01-02': 'o' } });
    const g = calSync(r.io, cal(), gone);
    expect([g.me, g.mode, gone.kept]).toEqual([null, 'results', { me: null, pending: {} }]);
    s.setMe(B);
    expect(s.mode).toBe('input');
    s.setMe(null);
    expect(s.mode).toBe('results');
  });

  it('three quick taps are one write 1.2 s after the last; the reply replaces the data; saved', async () => {
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.tap('2027-01-02');
    s.tap('2027-01-02');
    await vi.advanceTimersByTimeAsync(1000);
    s.tap('2027-01-03');
    expect(s.data.marks[A]['2027-01'].slice(0, 3)).toBe('-ao');
    expect([s.status, s.unsent, store.kept?.pending]).toEqual(['saving', 2, { '2027-01-02': 'a', '2027-01-03': 'o' }]);
    await vi.advanceTimersByTimeAsync(1199);
    expect(r.writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'a'], ['2027-01-03', 'o']] }]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-ao') }, [B]: { '2027-01': row('x') } })));
    expect([s.status, s.unsent, store.kept?.pending]).toEqual(['saved', 0, {}]);
    expect(s.data.marks[B]['2027-01'][0]).toBe('x');
  });

  it('a cell changed while its write is out stays pending (shown over the reply) and goes next', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    s.set('2027-01-02', 'x');
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect([s.data.marks[A]['2027-01'][1], s.unsent, s.status]).toEqual(['x', 1, 'saving']);
    await vi.advanceTimersByTimeAsync(1200);
    expect(r.writes[1].args.cells).toEqual([['2027-01-02', 'x']]);
  });

  it('chunks of 62, one in flight at a time', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    for (const m of ['2027-01', '2027-02', '2027-03']) s.fill('empty-o', m);
    expect(s.unsent).toBe(31 + 28 + 31);
    await vi.advanceTimersByTimeAsync(1200);
    expect(r.writes.map((w) => w.args.cells.length)).toEqual([62]);
    await r.writes[0].answer(ok(cal()));
    expect(r.writes.map((w) => w.args.cells.length)).toEqual([62, 28]);
  });

  it('fills: blanks to ○, weekdays, weekends, clear; one undo', () => {
    const r = relay();
    const s = calSync(r.io, cal({ [A]: { '2027-01': row('x') } }), memStore({ me: A, pending: {} }));
    const jan = () => s.data.marks[A]?.['2027-01'] ?? '';
    s.fill('weekdays-o', '2027-01');
    // (2027-01-01 a Friday, 02-03 the weekend)
    expect(jan().slice(0, 7)).toBe('o--oooo');
    s.undo();
    expect(jan().slice(0, 7)).toBe('x------');
    s.fill('weekends-o', '2027-01');
    expect(jan().slice(0, 4)).toBe('xoo-');
    s.fill('empty-o', '2027-01');
    expect(jan()).toBe('x' + 'o'.repeat(30));
    s.fill('clear', '2027-01');
    expect(s.data.marks[A]).toBeUndefined();
    s.undo();
    expect(jan()).toBe('x' + 'o'.repeat(30));
    s.undo();
    expect(jan()).toBe('x' + 'o'.repeat(30));
  });

  it('hidden: a keepalive of the pending cells not in flight; the next send waits for it', async () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const win = new EventTarget();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
    vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    s.set('2027-01-02', 'a');
    s.set('2027-01-03', 'x');
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    // (01-02 is in flight with its older value: never overtaken)
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'o']] }, { m: A, cells: [['2027-01-03', 'x']], keepalive: true }]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect(r.writes).toHaveLength(2);
    await r.writes[1].answer(ok(cal({ [A]: { '2027-01': row('-ox') } })));
    expect(r.writes[2].args).toEqual({ m: A, cells: [['2027-01-02', 'a']] });
    s.dispose();
  });

  it('offline: retried after 5 s, 15 s, 60 s, then every 60 s; busy after 60 s', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) {
      await r.writes[i].answer({ ok: false, error: 'offline' });
      expect([s.status, s.unsent]).toEqual(['offline', 1]);
      const t = Date.now();
      while (r.writes.length === i + 1) await vi.advanceTimersByTimeAsync(1000);
      gaps.push(Date.now() - t);
    }
    expect(gaps).toEqual([5000, 15000, 60000, 60000]);
    await r.writes[4].answer({ ok: false, error: 'busy' });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(r.writes).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(1);
    await r.writes[5].answer(ok(cal({ [A]: { '2027-01': row('-o') } })));
    expect([s.status, s.unsent]).toEqual(['saved', 0]);
  });

  it('stale: read again once, the cells of a member or month gone dropped, the rest sent; stale again is bad', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    s.set('2027-03-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'stale' });
    expect(r.reads).toHaveLength(1);
    await r.reads[0].answer(ok(cal({}, { months: ['2027-01'] })));
    expect(r.writes[1].args.cells).toEqual([['2027-01-02', 'o']]);
    await r.writes[1].answer({ ok: false, error: 'stale' });
    expect([r.reads.length, s.unsent, s.status]).toEqual([1, 0, 'failed']);
    expect(s.data.marks[A]).toBeUndefined();
  });

  it('bad: those cells dropped, 送信できませんでした; retry reads again', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer({ ok: false, error: 'bad' });
    expect([s.unsent, s.status, s.data.marks[A]]).toEqual([0, 'failed', undefined]);
    s.retry();
    expect([s.status, r.reads.length]).toEqual(['idle', 1]);
  });

  it('gone: pending dropped, nothing more sent or read', async () => {
    const r = relay(), store = memStore({ me: A, pending: {} });
    const s = calSync(r.io, cal(), store);
    s.set('2027-01-02', 'o');
    await vi.advanceTimersByTimeAsync(1200);
    s.set('2027-01-03', 'o');
    await r.writes[0].answer({ ok: false, error: 'gone' });
    expect([s.unsent, store.kept?.pending]).toEqual([0, {}]);
    s.set('2027-01-04', 'o');
    await vi.advanceTimersByTimeAsync(600_000);
    expect([r.writes.length, r.reads.length]).toEqual([1, 0]);
  });

  it('a reload sends the kept cells first; a name switched from with cells unsent sends them at once', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: { '2027-01-02': 'x', '2027-09-01': 'o' } }));
    expect(r.writes.map((w) => w.args)).toEqual([{ m: A, cells: [['2027-01-02', 'x']] }]);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-x') } })));
    s.set('2027-01-05', 'o');
    s.setMe(B);
    expect(r.writes[1].args).toEqual({ m: A, cells: [['2027-01-05', 'o']] });
  });

  it('a read older than a write’s reply is dropped; none while a write is pending', async () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    void s.refresh();
    s.set('2027-01-02', 'o');
    void s.refresh();
    expect(r.reads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1200);
    await r.writes[0].answer(ok(cal({ [A]: { '2027-01': row('-o') } }, { upd: 'new' })));
    await r.reads[0].answer(ok(cal({}, { upd: 'old' })));
    expect(s.data.upd).toBe('new');
  });

  it('polls every 60 s while touched in the last 3 minutes, then stops', async () => {
    const r = relay();
    calSync(r.io, cal());
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(60_000);
      await r.reads.at(-1)?.answer(ok(cal()));
    }
    expect(r.reads).toHaveLength(3);
  });

  it('every date of the months is markable; one outside them is not', () => {
    const r = relay();
    const s = calSync(r.io, cal(), memStore({ me: A, pending: {} }));
    s.set('2027-04-01', 'o');
    expect(s.unsent).toBe(0);
    for (const d of calDates(['2027-02'])) s.set(d, 'a');
    expect(s.unsent).toBe(28);
  });
});
