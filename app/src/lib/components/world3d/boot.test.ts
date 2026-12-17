import { describe, expect, it, vi } from 'vitest';
import { cleanData } from '#lib/contract/log.ts';
import { aliveWatch, bootReport, createBootClock, lateCards, lateModels, modelFetches, resumeOf, shellFrom, swFetches, swState, watchBoot } from './boot.ts';

describe('the launch clock (perf.boot)', () => {
  it('times the first frame, the models in, the island whole and the frames meanwhile', () => {
    const c = createBootClock(1000);
    c.mount(200);
    c.tick(250);
    c.frame(290, 300, 'link');
    c.tick(301);
    c.loaded(500);
    // (a frame begun before the models were in isn't theirs)
    c.frame(490, 520, 'link');
    c.tick(521);
    c.frame(530, 570, 'models');
    c.tick(571);
    c.frame(580, 610, null);
    c.tick(611);
    expect(c.marks()).toMatchObject({ mount: 200, first: 300, loaded: 500, shown: 610, appear: 40, steps: 2, draw: 40, long: 220 });
    // (the steps by what held them: models loading 530 → 580, then whole)
    expect(c.marks()).toMatchObject({ sLink: 0, msLink: 0, sModels: 1, msModels: 50, sCards: 0, stepMs: 70 });
    expect(c.done()).toBe(false);
    // the follow-up frames count toward the longest, not the appearing
    c.frame(700, 790, null);
    c.tick(800);
    c.tick(1611);
    expect(c.done()).toBe(true);
    expect(c.marks()).toMatchObject({ draw: 90, appear: 40, long: 811 });
    // done: nothing more counts
    c.frame(2000, 2500, null);
    expect(c.marks().draw).toBe(90);
  });

  it('a page hidden meanwhile spoils the launch (never done)', () => {
    const c = createBootClock(100);
    c.frame(0, 10, null);
    c.loaded(20);
    c.frame(30, 40, null);
    c.tick(50, true);
    c.tick(500);
    expect(c.spoiled()).toBe(true);
    expect(c.done()).toBe(false);
  });

  it('the watch asks for no more frames once the island is paused before it stood whole (a sheet over it)', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
    try {
      let paused = false;
      const w = watchBoot(() => ({ progs: 1, fieldsMs: 0, fields: 'cache' }), () => paused);
      w!.clock.frame(0, 10, 'link');
      w!.clock.loaded(20);
      frames.shift()!(16);
      frames.shift()!(33);
      expect(frames).toHaveLength(1);
      paused = true;
      frames.shift()!(50);
      expect(frames).toHaveLength(0);
      expect(w!.clock.spoiled()).toBe(true);
      expect(bootReport()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('after the launch, the first return is watched (perf.back), none after it', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
    try {
      const x = () => ({ progs: 1, fieldsMs: 0, fields: 'cache' as const });
      // (the launch this one's, or the test above's)
      const got = [0, 1, 2].map(() => watchBoot(x, () => false)).map((w) => (w ? (w.back ? 'back' : 'launch') : null));
      expect([['launch', 'back', null], ['back', null, null]]).toContainEqual(got);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a return more than 30 s into the page is watched to its end and logged (perf.back): the watch’s age, not the page’s', async () => {
    vi.resetModules();
    const logged: string[] = [];
    vi.doMock('#lib/sync/log.ts', async (real) => ({ ...(await real<typeof import('#lib/sync/log.ts')>()), log: (k: string) => void logged.push(k), pageHid: () => false }));
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
    try {
      const { watchBoot: watch } = await import('./boot.ts');
      const x = () => ({ progs: 1, fieldsMs: 0, fields: 'cache' as const });
      watch(x, () => false)!.stop(); // the launch
      frames.length = 0;
      vi.spyOn(performance, 'now').mockReturnValue(40_000); // back from a room 40 s into the page
      const w = watch(x, () => false)!;
      expect(w.back).toBe(true);
      w.clock.mount(40_000);
      w.clock.frame(40_010, 40_020, 'link');
      w.clock.loaded(40_030);
      for (const t of [40_033, 40_050]) frames.shift()?.(t);
      w.clock.frame(40_060, 40_070, null);
      for (const t of [40_083, 40_600, 41_100]) frames.shift()?.(t);
      expect(logged).toEqual(['perf.back']);
      expect(frames).toHaveLength(0);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.doUnmock('#lib/sync/log.ts');
    }
  });

  it('counts the models from the network, and reads the service worker', () => {
    expect(modelFetches([
      { name: 'https://x/room/world3d/tree.glb?v=3', transferSize: 0 },
      { name: 'https://x/room/world3d/deco/lamp.glb?v=1', transferSize: 812 },
      { name: 'https://x/_app/immutable/chunk.js', transferSize: 900 }
    ])).toEqual({ n: 2, net: 1 });
    expect(swState(undefined)).toBe('no');
    expect(swState({ serviceWorker: { controller: null } } as unknown as Navigator)).toBe('none');
    expect(swState({ serviceWorker: { controller: {} } } as unknown as Navigator)).toBe('ctl');
  });

  it('the models in after loaded up to shown, the last by name, its arrival and its file\'s fetch end', () => {
    const ins = [['oak-fall', 300, 'u/oak'], ['finds/clam', 520.4, 'u/clam'], ['room:outdoor-a-very-long-catalogue-piece-name-x', 610.6, 'room:x'], ['critters/bugs/ant', 900, 'u/ant']] as const;
    const end = (u: string) => ({ 'u/clam': 480.2, 'u/ant': 610 })[u];
    expect(lateModels(ins, 500, 700, end), 'a room piece: no file timing').toEqual({ late: 2, lastM: 'room:outdoor-a-very-long-catalogue-piece', lateA: 611 });
    expect(lateModels(ins, 500, 600, end)).toEqual({ late: 1, lastM: 'finds/clam', lateA: 520, lateF: 480 });
    expect(lateModels(ins, 950, 1000)).toEqual({ late: 0 });
    // (an effect's model, the stream's maple leaf: `shown` never waits for it, so it's never the one waited for)
    expect(lateModels([...ins, ['fx/maple-leaf', 650, 'u/leaf']], 500, 700, end).lastM).toBe('room:outdoor-a-very-long-catalogue-piece');
  });

  it('the last card\'s art in after loaded up to shown: its key, arrival and fetch end (perf.boot lastC)', () => {
    const ins = [['https://x/art/villagers/goldie.webp', 300], ['https://x/art/decor/illumi-tree-0.v3.webp?x=1', 640.4], ['/art/villagers/judy.webp', 900]] as const;
    const end = (u: string) => ({ 'https://x/art/decor/illumi-tree-0.v3.webp?x=1': 590.6 })[u];
    expect(lateCards(ins, 500, 700, end)).toEqual({ lastC: 'decor/illumi-tree-0.v3', cardA: 640, cardF: 591 });
    expect(lateCards(ins, 800, 1000, end).lastC).toBe('villagers/judy');
    expect(lateCards(ins, 200, 250)).toEqual({});
    expect(cleanData('perf.boot', lateCards(ins, 500, 700, end))).toEqual({ lastC: 'decor/illumi-tree-0.v3', cardA: 640, cardF: 591 });
  });

  it('the log keeps every field of the report, numbers and closed sets only', () => {
    const r = { mount: 210, first: 300, loaded: 560, shown: 1100, long: 340, draw: 330, appear: 330, steps: 3, progs: 49, fieldsMs: 80, fields: 'worker', sw: 'ctl', warm: true, net: 0, sLink: 1, msLink: 40, sModels: 1, msModels: 300, sCards: 0, msCards: 0, stepMs: 25, late: 3, lastM: 'finds/message-bottle' };
    expect(cleanData('perf.boot', r)).toEqual(r);
    expect(cleanData('perf.boot', { fields: 'somewhere', sw: 'yes', shown: '1100' })).toEqual({});
  });
});

describe('a page loaded out of sight, once in front (perf.resume)', () => {
  it('ms from its front to the island whole; 0 when it stood whole first; the page\'s age then', () => {
    expect(resumeOf(40_000, 40_850)).toEqual({ ms: 850, shown: false, ageS: 40 });
    expect(resumeOf(40_000, 3_000)).toEqual({ ms: 0, shown: true, ageS: 40 });
    expect(cleanData('perf.resume', { ms: 850, shown: false, ageS: 40 })).toEqual({ ms: 850, shown: false, ageS: 40 });
  });
});

describe('where the launch\'s page came from (perf.boot shell)', () => {
  const nav = (st: { name: string; description: string; duration?: number }[]) => [{ serverTiming: st.map((t) => ({ duration: 0, ...t })) } as unknown as PerformanceEntry];
  it('the worker\'s Server-Timing `shell` and its race\'s ms; none without it (a first visit)', () => {
    expect(shellFrom(nav([{ name: 'shell', description: 'new', duration: 183.4 }]))).toEqual({ shell: 'new', raceMs: 183 });
    expect(shellFrom(nav([{ name: 'cdn', description: 'x' }, { name: 'shell', description: 'same', duration: 90 }]))).toEqual({ shell: 'same', raceMs: 90 });
    expect(shellFrom(nav([{ name: 'shell', description: 'skip' }]))).toEqual({ shell: 'skip', raceMs: 0 });
    expect(shellFrom(nav([]))).toEqual({});
    expect(shellFrom([])).toEqual({});
    expect(shellFrom(nav([{ name: 'shell', description: 'other' }]))).toEqual({});
    expect(cleanData('perf.boot', { shell: 'same', raceMs: 12 })).toEqual({ shell: 'same', raceMs: 12 });
    expect(cleanData('perf.boot', { shell: 'new', raceMs: 150 }), 'another build named: the cached shell').toEqual({ shell: 'new', raceMs: 150 });
    expect(shellFrom(nav([{ name: 'shell', description: 'new', duration: 150 }]))).toEqual({ shell: 'new', raceMs: 150 });
  });
  it('the worker\'s fetch event\'s clock (`t0`): the page\'s clock start less it (`pre`), and whether the worker had just started', () => {
    expect(shellFrom(nav([{ name: 'shell', description: 'same', duration: 40 }, { name: 't0', description: '1', duration: 1_000_000 }]), 1_000_212.6)).toEqual({ shell: 'same', raceMs: 40, pre: 213, swCold: true });
    expect(shellFrom(nav([{ name: 'shell', description: 'skip' }, { name: 't0', description: '0', duration: 1_000_000 }]), 999_990)).toEqual({ shell: 'skip', raceMs: 0, pre: -10, swCold: false });
    expect(shellFrom(nav([{ name: 'shell', description: 'skip' }]), 5), 'an older worker: no t0').toEqual({ shell: 'skip', raceMs: 0 });
    const steps = [{ name: 'sw', description: 'up', duration: 41 }, { name: 'sw', description: 'own', duration: 212.4 }, { name: 'sw', description: 'fresh', duration: 230 }, { name: 'sw', description: 'ans', duration: 231 }, { name: 'sw', description: 'toString', duration: 1 }];
    expect(shellFrom(nav([{ name: 'shell', description: 'skip' }, { name: 't0', description: '1', duration: 1_000_000 }, ...steps]), 1_000_556), 'the worker\'s steps').toEqual({ shell: 'skip', raceMs: 0, pre: 556, swCold: true, swUp: 41, swOwn: 212, swFresh: 230, swAns: 231 });
    const r = { pre: 213, swCold: true, swNet: 2, swRoom: 1, swKB: 40, tx: 3, txFail: 2, txWebp: 5, txOff: true, lateF: 480, lateA: 520 };
    expect(cleanData('perf.boot', r)).toEqual(r);
  });
  it('the worker\'s own network fetches, asked of it; {} with none, or none answering within a second', async () => {
    vi.useFakeTimers();
    try {
      const sw = (answer: boolean) => ({ postMessage: vi.fn((d: unknown, [port]: MessagePort[]) => answer && port.postMessage({ swNet: 3, swRoom: 2, swKB: 90, d })) }) as unknown as ServiceWorker;
      expect(await swFetches(5, null)).toEqual({});
      const said = swFetches(5, sw(true));
      await vi.advanceTimersByTimeAsync(10);
      expect(await said).toEqual({ swNet: 3, swRoom: 2, swKB: 90, d: { k: 'net', since: 5, t0: undefined } });
      const mute = swFetches(5, sw(false));
      await vi.advanceTimersByTimeAsync(1000);
      expect(await mute).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the alive stamp (perf.boot crashed)', () => {
  const env = () => {
    const m = new Map<string, string>(), on: Record<string, () => void> = {};
    const kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const doc = { hidden: false, addEventListener: (t: string, f: () => void) => void (on[t] = f) };
    return { m, on, kv, doc, win: { addEventListener: (t: string, f: () => void) => void (on[t] = f) } };
  };
  it('a stamp left by a page that died showing the island is a crash; a hide or pagehide clears it, a return sets it again', () => {
    const e = env();
    const a = aliveWatch(e.kv, e.doc as never, e.win as never);
    expect(a.crashed).toBe(false);
    expect(e.m.size).toBe(0);
    a.shown();
    expect(e.m.get('island.alive')).toBe('1');
    // the page dies here: the next launch reads it
    expect(aliveWatch(e.kv, env().doc as never, env().win as never).crashed).toBe(true);
    const b = env(), w = aliveWatch(b.kv, b.doc as never, b.win as never);
    w.shown();
    b.doc.hidden = true;
    b.on.visibilitychange();
    expect(b.m.size).toBe(0);
    b.doc.hidden = false;
    b.on.visibilitychange();
    expect(b.m.get('island.alive')).toBe('1');
    b.on.pagehide();
    expect(aliveWatch(b.kv, b.doc as never, b.win as never).crashed).toBe(false);
  });
  it('before the island is shown a return sets nothing (a launch that never showed it is no crash)', () => {
    const e = env();
    aliveWatch(e.kv, e.doc as never, e.win as never);
    e.on.visibilitychange();
    expect(e.m.size).toBe(0);
  });
});
