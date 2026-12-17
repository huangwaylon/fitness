// A room's screen (roomScreen.svelte.ts): one said to be inside with no word of where is drawn at their side of the door
// only once UNHEARD_MS is past, my intents carry the place's scope (presence and drags only), and someone arriving hears
// where I am. The relay a fake; the engine a record of who's drawn where.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Intent, Pt, Relayed } from '#lib/contract/live-protocol.ts';
import type { LiveStatus } from '#lib/sync/live.ts';
import type { WeekView, Who } from '#lib/types.ts';

const relay = vi.hoisted(() => ({ sent: [] as unknown[], status: new Set<(s: unknown) => void>() }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('./roomRelay.ts', async (orig) => {
  const live = {
    send: (i: unknown) => (relay.sent.push(i), true),
    onStatus: (fn: (s: unknown) => void) => (relay.status.add(fn), () => void relay.status.delete(fn)),
    serverNow: () => Date.now()
  };
  return { ...(await orig<typeof import('./roomRelay.ts')>()), roomRelay: () => ({ own: live, relay: live, now: () => Date.now() }) };
});
vi.mock('./roomLife.ts', async (orig) => ({ ...(await orig<typeof import('./roomLife.ts')>()), roomLook: (w: Who) => ({ w }) }));
const { createRoomScreen, UNHEARD_MS } = await import('./roomScreen.svelte.ts');
const { where } = await import('#lib/store/where.svelte.ts');

const view = { viewer: 'A', partner: 'B', people: {}, guest: {} } as unknown as WeekView;
/** An engine that keeps who's drawn where. */
function engine() {
  const at = new Map<Who, Pt>();
  return { at: (w: Who) => at.get(w) ?? null, villager: vi.fn(), put: vi.fn((w: Who, p: Pt) => void at.set(w, p)), walk: vi.fn(() => 0) };
}
function screen(sc?: 'u' | 's') {
  const e = engine(), sayWhere = vi.fn();
  const rs = createRoomScreen({
    view: () => view, demo: true, eng: () => e as never, sc, place: sc === 's' ? 'S' : sc === 'u' ? 'B' : 'A', sayWhere, fpv: () => false, tap: () => {},
    door: (w, side) => [side(w, 9), 16]
  });
  return { rs, e, sayWhere };
}
const tent = (who: Who, sc?: string): Relayed => ({ v: 3, t: 0, kind: 'tent', who, in: true, ...(sc ? { sc } : {}) }) as Relayed;

beforeEach(() => {
  vi.useFakeTimers();
  relay.sent.length = 0;
  relay.status.clear();
  where.reset();
});
afterEach(() => vi.useRealTimers());

describe("a room's screen", () => {
  it('draws one said to be inside with no word of where at their side of the door only after UNHEARD_MS', () => {
    const { rs, e } = screen();
    where.heard(tent('B'));
    rs.entered();
    vi.advanceTimersByTime(UNHEARD_MS - 1);
    expect(e.put).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(e.put).toHaveBeenCalledWith('B', [9, 16], undefined);
    // (the guest, on the island: not drawn)
    expect(e.at('G')).toBeNull();
    rs.dispose();
  });
  it('a word of where before then puts them there, and the door rule leaves them be', () => {
    const { rs, e } = screen();
    where.heard(tent('B'));
    rs.entered();
    rs.heardTent({ ...tent('B'), to: [3, 4] } as Extract<Relayed, { kind: 'tent' }>);
    vi.advanceTimersByTime(UNHEARD_MS);
    // (drawn there, its walk replayed there: never at the door)
    expect(new Set(e.put.mock.calls.filter(([w]) => w === 'B').map(([, p]) => String(p)))).toEqual(new Set(['3,4']));
    rs.dispose();
  });
  it("adds the place's scope only to my presence and drags; the tent's none", () => {
    const home = screen('u').rs;
    home.send({ kind: 'tent', in: true });
    home.send({ kind: 'drag', id: 'p1', x: 1, z: 2, f: 0 });
    home.send({ kind: 'say', text: 'hi' } as Intent);
    screen().rs.send({ kind: 'tent', in: false });
    expect(relay.sent).toEqual([
      { kind: 'tent', in: true, sc: 'u' },
      { kind: 'drag', id: 'p1', x: 1, z: 2, f: 0, sc: 'u' },
      { kind: 'say', text: 'hi' },
      { kind: 'tent', in: false }
    ]);
  });
  it('is about this place when a word has its scope (none: the tent)', () => {
    expect([screen().rs.here({}), screen().rs.here({ sc: 'u' }), screen('s').rs.here({ sc: 's' }), screen('s').rs.here({})]).toEqual([true, false, true, false]);
  });
  it('tells someone arriving where I am (nobody new: not)', () => {
    const { rs, sayWhere } = screen();
    const off = rs.presence();
    const st = (here: Who[]) => relay.status.forEach((f) => f({ connected: true, me: 'A', peer: false, here } satisfies LiveStatus));
    st([]);
    st(['B']);
    st(['B']);
    expect(sayWhere).toHaveBeenCalledTimes(1);
    off();
    expect(relay.status.size).toBe(0);
  });
});
