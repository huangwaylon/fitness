// A queue that storage can't give back (a corrupt text, a refused read) is read as empty, as before, but counted
// (quiet.ts `swallow:queue.*`): the only trace in IslandLog of unsent events lost at the next write.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStorage, LIVE, type KV } from './storage.ts';
import { queued } from './queue.ts';

const tags = vi.hoisted(() => [] as string[]);
vi.mock('#lib/quiet.ts', async (orig) => ({ ...(await orig<typeof import('#lib/quiet.ts')>()), swallowed: (t: string) => void tags.push(t) }));

class Mem implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('the queue read back', () => {
  let kv: Mem;
  beforeEach(() => {
    tags.length = 0;
    kv = new Mem();
    configureStorage({ local: kv });
  });

  it('a corrupt text: empty, counted once for that text (the read cached), again for another', () => {
    kv.setItem(LIVE.queue, '[{"id":"e1","type":"meal"');
    expect(queued()).toEqual([]);
    expect(queued()).toEqual([]);
    expect(tags).toEqual(['queue.corrupt']);
    kv.setItem(LIVE.queue, '{"id":"e1"}');
    expect(queued()).toEqual([]);
    expect(tags).toEqual(['queue.corrupt', 'queue.corrupt']);
  });

  it('none stored, or a list: nothing counted', () => {
    expect(queued()).toEqual([]);
    kv.setItem(LIVE.queue, JSON.stringify([{ id: 'e1', type: 'meal', data: {}, tries: 0 }]));
    expect(queued().map((e) => e.id)).toEqual(['e1']);
    expect(tags).toEqual([]);
  });

  it('a list with entries that aren\'t events (no id or type): those left out, counted once for that text', () => {
    kv.setItem(LIVE.queue, JSON.stringify([{ id: 'e1', type: 'meal', data: {}, tries: 0 }, { type: 'meal' }, null, 7]));
    expect(queued().map((e) => e.id)).toEqual(['e1']);
    expect(queued().map((e) => e.id)).toEqual(['e1']);
    expect(tags).toEqual(['queue.bad']);
  });

  it('storage refusing the read: empty, counted', () => {
    configureStorage({ local: { getItem: () => { throw new Error('SecurityError'); }, setItem() {}, removeItem() {} } });
    expect(queued()).toEqual([]);
    expect(tags).toEqual(['queue.unreadable']);
  });
});
