// The online game's sync on this phone (online.svelte.ts) against a fake relay: what each hello says of the game, a
// move the outbox gave up on, the turn's live view (sgv) sent only on change, and the content asked for once.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Intent, Relayed, SgAt } from '#lib/contract/live-protocol.ts';
import type { LiveStatus } from '#lib/sync/live.ts';

const h = vi.hoisted(() => ({
  sent: [] as object[],
  on: null as ((m: Relayed) => void) | null,
  drop: null as ((i: Intent) => void) | null,
  ack: null as ((a: [Intent, boolean, number, boolean?]) => void) | null,
  sgAt: null as (() => SgAt | null) | null,
  status: null as ((s: LiveStatus) => void) | null,
  logs: [] as unknown[][],
  load: null as unknown as Mock<() => Promise<unknown>>,
  reload: null as unknown as Mock<(tries: number, o?: { module?: boolean }) => Promise<boolean>>,
  webkit: false
}));
vi.mock('#lib/components/rooms/roomRelay.ts', () => ({
  roomRelay: () => ({
    own: null,
    now: () => Date.now(),
    relay: {
      send: (i: object) => (h.sent.push(i), true),
      on: (f: (m: Relayed) => void) => ((h.on = f), () => {}),
      onAck: (f: (a: [Intent, boolean, number, boolean?]) => void) => ((h.ack = f), () => {}),
      onDrop: (f: (i: Intent) => void) => ((h.drop = f), () => {}),
      sgAt: (f: () => SgAt | null) => void (h.sgAt = f),
      onStatus: (f: (s: LiveStatus) => void) => ((h.status = f), () => {}),
      serverNow: () => Date.now()
    }
  })
}));
vi.mock('#lib/store/week.svelte.ts', () => ({ week: { model: { me: 'A' }, view: null, demo: false } }));
vi.mock('#lib/world/devHooks.ts', () => ({ hook: () => undefined, hookOneOf: () => null }));
vi.mock('./invite.svelte.ts', () => ({ invite: { cur: null, answered: [] }, readAnswered: () => [], inviteWords: () => ({}) }));
vi.mock('./content.ts', () => ({ loadContent: () => h.load() }));
vi.mock('#lib/sync/log.ts', () => ({ log: (...a: unknown[]) => void h.logs.push(a) }));
vi.mock('#lib/ui-state/reload.ts', () => ({ reloadOnRepeat: (n: number, o?: { module?: boolean }) => h.reload(n, o), keepsFailedImports: () => h.webkit }));

type Mod = typeof import('./online.svelte.ts');
let o: Mod;
const status = (here: ('A' | 'B' | 'G')[], connected = true) => h.status!({ connected, me: 'A', peer: here.includes('B'), here });
const frames = () => h.sent.filter((m) => (m as { kind: string }).kind === 'sgv');

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  Object.assign(h, { sent: [], logs: [], on: null, drop: null, ack: null, sgAt: null, status: null, load: vi.fn(() => Promise.reject(new Error('offline'))), reload: vi.fn(async () => false), webkit: false });
  // (listen() runs in a browser only)
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', { onLine: true });
  vi.resetModules();
  o = await import('./online.svelte.ts');
  o.listen();
  status(['B']);
  o.startOnline('A2B1', 's');
  o.sendMove({ a: 'roll' });
});
afterEach(() => {
  o.sendView(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('online: this phone and the room', () => {
  it('each hello says the game held and how many of its moves (the room replays it from there, across midnight)', () => {
    expect(h.sgAt!()).toEqual({ g: o.online.cur.g, n: 2 });
  });

  it('a move the outbox gave up on leaves my log (those after it too), logged once', () => {
    o.sendMove({ a: 'fork', b: 1 });
    expect(o.online.cur.log).toHaveLength(3);
    const [, roll, fork] = h.sent as Intent[];
    h.drop!(fork);
    expect(o.online.cur.log.map((m) => m.a)).toEqual(['start', 'roll']);
    h.drop!(roll);
    expect(o.online.cur.log.map((m) => m.a)).toEqual(['start']);
    expect(h.logs.filter((l) => l[0] === 'sg.sync')).toEqual([['sg.sync', { why: 'drop', i: 2, held: 0 }, 2]]);
    // another game's, or not a move: nothing
    h.drop!({ kind: 'world', op: 'watered', id: 'fl:1:2' } as Intent);
    expect(o.online.cur.log).toHaveLength(1);
  });

  it('my turn’s view goes on change only, again after 30 s unchanged and when someone arrives; never every 2 s', () => {
    const v = { p: 'fork', v: null } as const;
    o.sendView(v);
    vi.advanceTimersByTime(300);
    o.sendView(v);
    vi.advanceTimersByTime(25_000);
    expect(frames()).toHaveLength(1);
    vi.advanceTimersByTime(6000);
    expect(frames()).toHaveLength(2);
    // the guest arrives: whole again at once; B still here: nothing more
    status(['B', 'G']);
    expect(frames()).toHaveLength(3);
    status(['B', 'G']);
    // me back after a drop: again
    status([], false);
    status(['B']);
    expect(frames()).toHaveLength(4);
    o.sendView({ p: 'home', v: null });
    vi.advanceTimersByTime(300);
    expect(frames()).toHaveLength(5);
  });

  it('a watcher sets a view heard again unchanged no more (no re-render)', () => {
    const g = o.online.cur.g;
    h.on!({ kind: 'sgv', g, i: 2, p: 'fork', s: '', v: 3, who: 'B', t: 1 } as Relayed);
    const first = o.online.view;
    h.on!({ kind: 'sgv', g, i: 2, p: 'fork', s: '', v: 3, who: 'B', t: 2 } as Relayed);
    expect(o.online.view).toBe(first);
    h.on!({ kind: 'sgv', g, i: 2, p: 'home', s: '', v: 3, who: 'B', t: 3 } as Relayed);
    expect(o.online.view).toMatchObject({ p: 'home' });
  });

  it('a mini-game’s moves one in flight: the next once it’s taken; a race lost (heard or refused) sent again at the new end', () => {
    const g = o.online.cur.g, moves = () => h.sent.filter((m) => (m as { kind: string }).kind === 'sg') as (Intent & { i: number; a: string; n?: number })[];
    o.sendMove({ a: 'mp', n: 1 });
    o.sendMove({ a: 'mp', n: 2 });
    expect(moves().map((m) => [m.i, m.a, m.n])).toEqual([[0, 'start', undefined], [1, 'roll', undefined], [2, 'mp', 1]]);
    expect(o.online.cur.log).toHaveLength(3);
    h.ack!([moves()[2], true, 5]);
    expect(moves().map((m) => [m.i, m.n]).slice(3)).toEqual([[3, 2]]);
    // B's play took 3 first: heard, mine goes again at 4 (the old refusal after it: nothing more)
    const lost = moves()[3];
    h.on!({ kind: 'sg', g, i: 3, a: 'mp', n: 9, v: 3, who: 'B', t: 6 } as Relayed);
    expect(moves().map((m) => [m.i, m.n]).slice(4)).toEqual([[4, 2]]);
    h.ack!([lost, false, 7]);
    expect(moves()).toHaveLength(5);
    expect(o.online.cur.log.map((m) => [m.i, m.who, m.n])).toEqual([[0, 'A', undefined], [1, 'A', undefined], [2, 'A', 1], [3, 'B', 9], [4, 'A', 2]]);
    // the room's stamp kept on what's heard (the mini-game's clock), not on the wire
    expect(o.online.cur.log[3].t).toBe(6);
    expect(moves().every((m) => !('t' in m))).toBe(true);
    // refused before the winner is heard: it waits for it, then goes
    h.ack!([moves()[4], false, 8]);
    expect(o.online.cur.log).toHaveLength(4);
    expect(moves()).toHaveLength(5);
    h.on!({ kind: 'sg', g, i: 4, a: 'mc', v: 3, who: 'B', t: 9 } as Relayed);
    expect(moves().map((m) => [m.i, m.n]).slice(5)).toEqual([[5, 2]]);
    // a turn's move goes at once, as before
    o.sendMove({ a: 'roll' });
    expect(moves().at(-1)).toMatchObject({ i: 6, a: 'roll' });
  });
});

describe('online: the content, asked for once', () => {
  // (vitest compiles .svelte.ts for the server, where no effect runs: the invitation's effect calls needContent() on
  // every model change, so these call it as it does)
  const settle = async () => {
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  };
  const CONTENT = { words: { has: () => false, ja: () => '', from: () => [] }, lines: [], mini: { shop: { items: [], lists: [] }, replies: [] } };

  it('a failure: not asked again on each model change; again with a もう一度 (tries) or the relay back, which asks itself', async () => {
    o.needContent();
    o.needContent();
    await settle();
    expect(o.online.contentFailed).toBe(true);
    for (let i = 0; i < 4; i++) o.needContent();
    await settle();
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(o.onlineGame()).toBeNull();
    o.needContent(1);
    await settle();
    expect(h.load).toHaveBeenCalledTimes(2);
    // a status while connected (someone arriving or leaving, a page's ver) asks nothing
    status(['B', 'G']);
    status(['B']);
    await settle();
    expect(h.load).toHaveBeenCalledTimes(2);
    // the relay back (dropped, then connected again) asks again by itself, once, and it's in: the play screen calls
    // nothing more, its もう一度 went with the failure
    h.load.mockImplementation(async () => CONTENT);
    status([], false);
    status(['B']);
    status(['B', 'G']);
    await settle();
    expect(h.load).toHaveBeenCalledTimes(3);
    expect(o.online.content).toBe(CONTENT);
    expect(o.online.contentFailed).toBe(false);
    o.needContent(2);
    status(['B', 'G']);
    await settle();
    expect(h.load).toHaveBeenCalledTimes(3);
  });

  it('a もう一度 that fails again reloads (reloadOnRepeat, a module: WebKit keeps a failed import); the first ask and the relay back never; each failure logged', async () => {
    o.needContent(0);
    await settle();
    expect(h.reload).not.toHaveBeenCalled();
    status([], false);
    status(['B']);
    await settle();
    expect(h.load).toHaveBeenCalledTimes(2);
    expect(h.reload).not.toHaveBeenCalled();
    o.needContent(1);
    await settle();
    expect(h.reload).toHaveBeenCalledExactlyOnceWith(1, { module: true });
    expect(h.logs.filter((l) => l[0] === 'sg.fail')).toEqual([
      ['sg.fail', { what: 'content', on: true, retry: 0 }, 2],
      ['sg.fail', { what: 'content', on: true, retry: 0 }, 2],
      ['sg.fail', { what: 'content', on: true, retry: 1 }, 2]
    ]);
  });

  it('in WebKit (keeps a failed import for the page’s life): the relay back asks nothing (it would fail the same, a warn each time), the もう一度 reloads', async () => {
    h.webkit = true;
    o.needContent(0);
    await settle();
    expect(o.online.contentFailed).toBe(true);
    for (let i = 0; i < 3; i++) (status([], false), status(['B']));
    await settle();
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(h.logs.filter((l) => l[0] === 'sg.fail')).toHaveLength(1);
    o.needContent(1);
    await settle();
    expect(h.reload).toHaveBeenCalledExactlyOnceWith(1, { module: true });
  });

  it('offline with no service worker to serve the chunks (lazySheet chunkUnreachable): not asked, so nothing kept failed; the relay back asks, in WebKit too', async () => {
    h.webkit = true;
    vi.stubGlobal('navigator', { onLine: false });
    o.needContent(0);
    await settle();
    expect([o.online.contentFailed, h.load.mock.calls.length]).toEqual([true, 0]);
    vi.stubGlobal('navigator', { onLine: true });
    h.load.mockImplementation(async () => CONTENT);
    status([], false);
    status(['B']);
    await settle();
    expect([o.online.content, h.load.mock.calls.length]).toEqual([CONTENT, 1]);
  });

  it('in: the online game folded once for every reader (the invitation, the menu’s card, the play screen)', async () => {
    h.load.mockImplementation(async () => CONTENT);
    o.needContent();
    await settle();
    const game = o.onlineGame();
    expect(game?.players.map((p) => p.who).sort()).toEqual(['A', 'B']);
    expect(o.onlineGame()).toBe(game);
    // (a move kept: folded on)
    o.sendMove({ a: 'end' });
    expect(o.onlineGame()?.phase.k).toBe('end');
  });
});

describe('online: a game the room has let go', () => {
  const settle = async () => {
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  };
  const CONTENT = { words: { has: () => false, ja: () => '', from: () => [] }, lines: [], mini: { shop: { items: [], lists: [] }, replies: [] } };
  beforeEach(async () => {
    h.load.mockImplementation(async () => CONTENT);
    o.needContent();
    await settle();
  });

  it('its last move two days ago (the room’s keep, contract sgLetGo): over here too, no game to join; a new one plays', () => {
    expect(o.onlineGame()).not.toBeNull();
    vi.setSystemTime(Date.now() + 2 * 86_400_000);
    expect(o.gameGone()).toBe(false);
    expect(o.onlineGame()).not.toBeNull();
    vi.setSystemTime(Date.now() + 1);
    expect(o.gameGone()).toBe(true);
    expect(o.onlineGame()).toBeNull();
    o.startOnline('A2B1', 's');
    expect(o.gameGone()).toBe(false);
    expect(o.onlineGame()?.players).toHaveLength(2);
  });

  it('a move the room refuses as a game it no longer has (`gone`: past its count of games): let go, kept so; a race lost isn’t', () => {
    const [, roll] = h.sent as Intent[];
    h.ack!([roll, false, 5]);
    expect(o.gameGone()).toBe(false);
    o.sendMove({ a: 'roll' });
    h.ack!([h.sent.at(-1) as Intent, false, 6, true]);
    expect(o.gameGone()).toBe(true);
    expect(o.onlineGame()).toBeNull();
    // (another game's: nothing)
    o.startOnline('A2B1', 's');
    h.ack!([{ ...roll, g: 'zzzzzzzzzz' } as Intent, false, 7, true]);
    expect(o.gameGone()).toBe(false);
  });
});
