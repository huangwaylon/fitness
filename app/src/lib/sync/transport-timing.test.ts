// A record request's time as the phone logs it (perf review 11-29: the phones' snapshot p95 of 6.9 s was one sampled
// call of seven, the relay's 25 ms, its phases unknown): the resource timing's phases, and a slow call always kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStorage, type KV } from './storage.ts';
import { configureTransport, post } from './transport.ts';
import { netPhases } from './apiLog.ts';
import { API_OK_SAMPLE, log } from './log.ts';

vi.mock('./log.ts', async (orig) => ({ ...(await orig<typeof import('./log.ts')>()), log: vi.fn() }));

class Mem implements KV {
  m = new Map<string, string>([['island.key', JSON.stringify('ab'.repeat(32))]]);
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const URL_ = 'https://relay.test/api';
/** A request begun at `s`: lookup 100 ms, connection 200, the first byte 50 after the request, the body 10. */
const entry = (s: number) => ({ startTime: s, domainLookupStart: s + 5, domainLookupEnd: s + 105, connectStart: s + 105, connectEnd: s + 305, requestStart: s + 305, responseStart: s + 355, responseEnd: s + 365 });

describe('netPhases (apiLog.ts)', () => {
  it('splits a request into before the network, lookup, connection, first byte and body', () => {
    expect(netPhases([entry(1000)], 1000)).toEqual({ pre: 5, dns: 100, con: 200, ttfb: 50, dl: 10 });
  });

  it('a reused connection: no lookup, no connection, `pre` up to the request', () => {
    expect(netPhases([{ ...entry(0), domainLookupStart: 0, domainLookupEnd: 0, connectStart: 0, connectEnd: 0, requestStart: 40 }], 0)).toEqual({ pre: 40, dns: 0, con: 0, ttfb: 315, dl: 10 });
  });

  it('the first begun at its start or after (an earlier request to the same URL, a later one alongside: not it)', () => {
    expect(netPhases([entry(100), { ...entry(2010), requestStart: 2400 }, entry(2000)], 2000)).toEqual({ pre: 5, dns: 100, con: 200, ttfb: 50, dl: 10 });
  });

  it('none without an entry, or one whose phases are closed to the page (no Timing-Allow-Origin: zeros)', () => {
    expect(netPhases([], 0)).toEqual({});
    expect(netPhases([{ ...entry(0), domainLookupStart: 0, domainLookupEnd: 0, connectStart: 0, connectEnd: 0, requestStart: 0, responseStart: 0 }], 0)).toEqual({});
  });
});

describe('post: the phone’s view of the time', () => {
  let clock = 0, took = 0;
  beforeEach(() => {
    vi.mocked(log).mockClear();
    clock = 0;
    configureStorage({ local: new Mem() });
    vi.stubGlobal('performance', { now: () => clock, getEntriesByName: (n: string, t: string) => (n === URL_ && t === 'resource' ? [entry(0)] : []) });
    configureTransport({ url: URL_, fetch: (async () => ((clock += took), new Response('{"ok":true}'))) as typeof fetch });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a call under a second is sampled; one of a second or more is always kept; both with their phases', async () => {
    took = 300;
    await post('snapshot');
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(vi.mocked(log).mock.calls[0]).toEqual(['api.ok', { action: 'snapshot', ms: 300, pre: 5, dns: 100, con: 200, ttfb: 50, dl: 10 }, 1, { r: expect.any(String), sample: API_OK_SAMPLE }]);
    clock = 0;
    took = 6900;
    await post('snapshot');
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(2));
    expect(vi.mocked(log).mock.calls[1]).toEqual(['api.ok', expect.objectContaining({ action: 'snapshot', ms: 6900, con: 200 }), 1, { r: expect.any(String), sample: undefined }]);
  });

  it('a failure carries the phases too', async () => {
    took = 50;
    configureTransport({ fetch: (async () => ((clock += took), new Response('', { status: 503 }))) as typeof fetch });
    await post('snapshot');
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(vi.mocked(log).mock.calls[0]).toEqual(['api.fail', { action: 'snapshot', err: 'http', http: 503, ms: 50, pre: 5, dns: 100, con: 200, ttfb: 50, dl: 10 }, 2, { r: expect.any(String) }]);
  });
});
