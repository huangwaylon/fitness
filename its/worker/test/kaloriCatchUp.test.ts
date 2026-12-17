// Kalori's daily catch-up (src/dispatch.ts catchUpKalori): a week whose refresh isn't accepted on main is redone from
// the next day at the weekly hour, one default run a day, with no person; nothing once accepted, while a run is
// unfinished or one was created in the last 20 h; an unknown answer sends nothing. A stubbed fetch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KALORI_BIG_DIFF_MS, KALORI_DISPATCH_URL, KALORI_STATUS_URL, UNFINISHED, catchUpKalori, dispatchDue, kaloriCatchUpSlot, kaloriTodayUrl, kaloriUnfinishedUrl, tickDue } from '../src/dispatch.ts';

// Tuesday 2026-12-08's slot; Wednesday 12-09 19:00 UTC a catch-up tick
const SLOT = Date.parse('2026-12-08T17:41:00Z');
const at = (iso: string) => Date.parse(`${iso}:00Z`);
const status = (date: string | null, more: object = {}) => Response.json({ content: btoa(JSON.stringify(date === null ? { v: 1, ...more } : { v: 1, dataset: { date }, ...more })) });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stub(o: { date?: string | null | Response; today?: number; open?: string; dispatch?: number } = {}) {
  const f = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === KALORI_DISPATCH_URL) return new Response(null, { status: o.dispatch ?? 204 });
    if (url === KALORI_STATUS_URL) return o.date instanceof Response ? o.date : status(o.date === undefined ? '2026-12-03' : o.date);
    if (url.includes('created=')) return Response.json({ total_count: o.today ?? 0, workflow_runs: [] });
    return Response.json({ total_count: url === kaloriUnfinishedUrl(o.open ?? '') ? 1 : 0, workflow_runs: [] });
  });
  vi.stubGlobal('fetch', f);
  return f;
}

describe('the catch-up ticks', () => {
  it('every day but Tuesday, from an hour past 17:41 UTC for half an hour: this week’s slot (the last Tuesday)', () => {
    expect(kaloriCatchUpSlot(at('2026-12-09T18:45'))).toBe(SLOT);
    expect(kaloriCatchUpSlot(at('2026-12-14T19:10'))).toBe(SLOT); // Monday
    expect([at('2026-12-08T19:00'), at('2026-12-09T18:40'), at('2026-12-09T19:15'), at('2026-12-15T19:00')].map(kaloriCatchUpSlot)).toEqual([null, null, null, null]);
    expect(tickDue(at('2026-12-10T18:50'), false)).toBe(true);
  });
});

describe('catchUpKalori', () => {
  it('this week’s refresh not accepted, no run today, none unfinished: one default run on main (no weekly input)', async () => {
    const line = vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = stub();
    expect(await catchUpKalori('tok', at('2026-12-09T18:50'))).toBe('sent status=204');
    expect(f.mock.calls.map((c) => c[0])).toEqual([KALORI_STATUS_URL, kaloriTodayUrl(at('2026-12-09T18:50')), ...UNFINISHED.map(kaloriUnfinishedUrl), KALORI_DISPATCH_URL]);
    const init = f.mock.calls.at(-1)![1]!;
    expect([init.method, JSON.parse(String(init.body))]).toEqual(['POST', { ref: 'main' }]);
    expect(line.mock.calls).toEqual([['its kalori-catchup sent status=204']]);
    expect(kaloriTodayUrl(at('2026-12-09T18:50'))).toContain(encodeURIComponent('>=2026-12-08T22:50:00Z'));
  });

  it('accepted this week (dated the slot’s day or later), a run in the last 20 h, or one unfinished: nothing sent', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const [o, why] of [[{ date: '2026-12-08' }, 'accepted'], [{ date: '2026-12-10' }, 'accepted'], [{ today: 1 }, 'today'], [{ open: 'queued' }, 'queued']] as const) {
      const f = stub(o);
      expect(await catchUpKalori('tok', at('2026-12-10T18:50'))).toBe(`skip why=${why}`);
      expect(f.mock.calls.map((c) => c[0])).not.toContain(KALORI_DISPATCH_URL);
    }
  });

  it('no dataset named: a run goes; an unknown answer: nothing, a warn line; no token or not a tick: nothing asked', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stub({ date: null });
    expect(await catchUpKalori('tok', at('2026-12-10T18:50'))).toBe('sent status=204');
    let f = stub({ date: new Response('', { status: 404 }) });
    expect(await catchUpKalori('tok', at('2026-12-10T18:50'))).toBe('unknown asked=status');
    expect(f.mock.calls.map((c) => c[0])).not.toContain(KALORI_DISPATCH_URL);
    stub({ date: Response.json({ content: '!!' }) });
    expect(await catchUpKalori('tok', at('2026-12-10T18:50'))).toBe('unknown asked=status');
    stub({ dispatch: 403 });
    expect(await catchUpKalori('tok', at('2026-12-10T18:50'))).toBe('refused status=403');
    f = stub();
    expect(await catchUpKalori(undefined, at('2026-12-10T18:50'))).toBe('no_token');
    expect(await catchUpKalori('tok', at('2026-12-08T18:50'))).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((c) => c[0])).toEqual(['its kalori-catchup unknown asked=status', 'its kalori-catchup unknown asked=status', 'its kalori-catchup refused status=403', 'its kalori-catchup no_token']);
  });

  it('held by the diff gate 48 h: published past it (allow_big_diff); held less, or another reason: a default run', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const now = at('2026-12-11T18:50');
    for (const [since, reasons, big] of [[now - KALORI_BIG_DIFF_MS, ['diff_gate'], true], [now - KALORI_BIG_DIFF_MS + 3_600_000, ['diff_gate'], false], [now - 72 * 3_600_000, ['incomplete'], false], [0, ['diff_gate'], false]] as const) {
      const f = stub({ date: status('2026-12-03', { reasons, alert: since ? { since } : null }) });
      expect(await catchUpKalori('tok', now)).toBe(big ? 'sent status=204 big=1' : 'sent status=204');
      expect(JSON.parse(String(f.mock.calls.at(-1)![1]!.body))).toEqual(big ? { ref: 'main', inputs: { allow_big_diff: 'true' } } : { ref: 'main' });
    }
    stub({ date: status('2026-12-03', { reasons: ['diff_gate'], alert: { since: now - 50 * 3_600_000 } }) });
    expect((await dispatchDue('tok', now, { active: false, flakeDone: true, webkitDone: true })).filter((p) => p.wf === 'kalori-scrape')).toEqual([{ wf: 'kalori-scrape', st: 204 }]);
  });

  it('the tick reports the catch-up’s dispatch as kalori-scrape’s', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    stub();
    expect((await dispatchDue('tok', at('2026-12-09T18:50'), { active: false, flakeDone: true, webkitDone: true })).filter((p) => p.wf === 'kalori-scrape')).toEqual([{ wf: 'kalori-scrape', st: 204 }]);
  });
});
