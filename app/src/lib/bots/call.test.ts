// The bots' one keyed shell (call.ts): a failure as the phone's or the bot's code and status, logged once, never for
// no key or the caller's abort.
import { describe, expect, it, vi } from 'vitest';
const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock('#lib/sync/log.ts', () => ({ log: (...a: unknown[]) => void logged.push(a) }));
import { failOf, logFail } from './call.ts';
import type { Keyed } from '#lib/keyed.ts';

const res = (status: number) => new Response(null, { status });
describe('the bots\' call', () => {
  it('failOf: no answer → the phone\'s code; a refusal → the bot\'s `error` (else http) and its status; an answer ok → null', () => {
    expect(failOf({ ok: false, why: 'unpaired' } as Keyed)).toEqual({ err: 'no_key', http: null });
    expect(failOf({ ok: false, why: 'unreached' } as Keyed)).toEqual({ err: 'offline', http: null });
    expect(failOf({ ok: false, why: 'timeout' } as Keyed)).toEqual({ err: 'timeout', http: null });
    expect(failOf({ ok: false, why: 'refused', res: res(429), body: { error: 'cooldown' }, ms: 3 } as Keyed)).toEqual({ err: 'cooldown', http: 429 });
    expect(failOf({ ok: false, why: 'failed', res: res(502), body: '<html>', ms: 3 } as Keyed)).toEqual({ err: 'http', http: 502 });
    expect(failOf({ ok: true, res: res(200), body: {}, ms: 3 } as Keyed)).toBeNull();
  });
  it('logFail: one line with the op, code, request id, ms and status; none for no key or an aborted caller', () => {
    const c = { ok: false, why: 'refused', res: res(409), rid: 'ab12cd34', ms: 12 } as Keyed;
    logFail('its.fail', 'settings', { err: 'conflict', http: 409 }, c, undefined, 2);
    logFail('gym.fail', 'act', { err: 'no_key', http: null }, c, undefined, 2);
    const gone = new AbortController();
    gone.abort();
    logFail('gym.fail', 'act', { err: 'offline', http: null }, c, gone.signal, 1);
    expect(logged).toEqual([['its.fail', { op: 'settings', err: 'conflict', rid: 'ab12cd34', ms: 12, http: 409 }, 2]]);
  });
});
