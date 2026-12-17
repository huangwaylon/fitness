import { describe, expect, it, vi } from 'vitest';
import { createWarmup, GEO_BYTES, geometryBytes, nextBudget, pixels, pollReady, QUICK_MS, SLOW_MS, STEP_N, texturesOf, UPLOAD_PX, WAIT_MAX_MS } from './warmup.ts';
import { BufferAttribute, BufferGeometry, Texture, type Material, type WebGLRenderer } from 'three';

/** A renderer's properties and initTexture, faked: programs that link when told, textures uploaded by initTexture. */
function fake() {
  const props = new WeakMap<object, Record<string, unknown>>();
  const get = (o: object) => (props.has(o) ? props.get(o)! : (props.set(o, {}), props.get(o)!));
  const uploads: Texture[] = [];
  const renderer = {
    properties: { get, has: (o: object) => props.has(o) },
    initTexture(t: Texture) {
      uploads.push(t);
      get(t).__version = t.version;
    }
  } as unknown as Pick<WebGLRenderer, 'properties' | 'initTexture'>;
  const prog = () => {
    const p = { ready: false, used: 0, program: {} as unknown, isReady: () => p.ready, getUniforms: () => void p.used++ };
    return p;
  };
  const tex = (side = 512) => Object.assign(new Texture(), { version: 1, image: { width: side, height: side } });
  const mat = (p: ReturnType<typeof prog>, ...maps: Texture[]) => {
    const m = { map: maps[0] ?? null, emissiveMap: maps[1] ?? null } as unknown as Material;
    get(m).programs = new Map([['k', p]]);
    get(m).currentProgram = p;
    return m;
  };
  return { renderer, uploads, prog, tex, mat };
}

describe('the warm-up: a new material made ready over frames (A1)', () => {
  it('waits for the link, primes the new program once, uploads its textures, then lets everything go together', () => {
    const f = fake();
    let t = 0;
    const w = createWarmup(f.renderer, () => t);
    const pa = f.prog(), pb = f.prog();
    const a = f.mat(pa, f.tex(), f.tex(256)), b = f.mat(pb, f.tex(64));
    w.add([a, b], [pa, pb]);
    expect(w.size()).toBe(2);
    // linking: no prime yet, the uploads go ahead
    expect(w.step()).toBe(false);
    expect(pa.used + pb.used).toBe(0);
    expect(f.uploads.length).toBe(3);
    pa.ready = true;
    expect(w.step()).toBe(false);
    expect(pa.used).toBe(1);
    // a is ready, b still links: both held (has) till b is
    expect(w.has(a)).toBe(true);
    pb.ready = true;
    expect(w.step()).toBe(true);
    expect([pa.used, pb.used]).toEqual([1, 1]);
    expect(w.size()).toBe(0);
  });

  it('a material drawn before (no new program, its textures up) never waits', () => {
    const f = fake();
    const p = f.prog();
    p.ready = true;
    const tx = f.tex();
    f.renderer.initTexture(tx);
    const w = createWarmup(f.renderer, () => 0);
    w.add([f.mat(p, tx)], []);
    expect(w.size()).toBe(0);
  });

  it('uploads at most UPLOAD_PX a step (at least one)', () => {
    const f = fake();
    const w = createWarmup(f.renderer, () => 0);
    const p = f.prog();
    p.ready = true;
    const big = Math.ceil(Math.sqrt(UPLOAD_PX * 0.6));
    w.add([f.mat(p, f.tex(big), f.tex(big))], [p]);
    w.step();
    expect(f.uploads.length).toBe(1);
    expect(w.step()).toBe(true);
    expect(f.uploads.length).toBe(2);
  });

  it("counts a compressed texture by its levels' bytes (over RGBA's 4), an image by its pixels", () => {
    const astc = { isTexture: true, isCompressedTexture: true, version: 1, image: { width: 512, height: 512 }, mipmaps: [{ data: new Uint8Array(262_144) }, { data: new Uint8Array(65_536) }] } as unknown as Texture;
    expect(pixels(astc)).toBe((262_144 + 65_536) / 4);
    expect(pixels(fake().tex(512))).toBe(512 * 512);
    // (so a step takes ~3x the KTX2s it took by pixels: the island's ~210 in 2 steps, not 5-6)
    const f = fake(), w = createWarmup(f.renderer, () => 0), p = f.prog();
    p.ready = true;
    const ktx = () => Object.assign(new Texture(), { isCompressedTexture: true, version: 1, mipmaps: [{ data: new Uint8Array(262_144) }] });
    w.add([f.mat(p, ...Array.from({ length: 2 }, ktx))], [p]);
    const many = Array.from({ length: 30 }, ktx);
    w.add(many.map((t) => f.mat(p, t)), []);
    w.step();
    expect(f.uploads.length).toBe(Math.floor(UPLOAD_PX / 65_536));
  });

  it('keep: all of it held even when ready, till a step without', () => {
    const f = fake(), w = createWarmup(f.renderer, () => 0), p = f.prog();
    p.ready = true;
    const m = f.mat(p, f.tex(64));
    w.add([m], [p]);
    expect(w.step(true)).toBe(false);
    expect(w.step(true)).toBe(false);
    expect(w.has(m)).toBe(true);
    expect(w.step()).toBe(true);
    expect(w.size()).toBe(0);
  });

  it('never holds for good: a program that never links, or a deleted one', () => {
    const f = fake();
    let t = 0;
    const w = createWarmup(f.renderer, () => t);
    const stuck = f.prog(), gone = f.prog();
    gone.program = undefined;
    w.add([f.mat(stuck), f.mat(gone)], [stuck, gone]);
    expect(w.step()).toBe(false);
    expect(gone.used).toBe(0);
    t = WAIT_MAX_MS + 1;
    expect(w.step()).toBe(true);
  });

  it("finds a material's textures: its maps, its userData's and a shader's uniforms", () => {
    const f = fake();
    const a = f.tex(), b = f.tex();
    expect(texturesOf({ map: a, emissiveMap: a, color: 1 } as unknown as Material)).toEqual([a]);
    expect(texturesOf({ uniforms: { uTex: { value: b }, uN: { value: 2 } } } as unknown as Material)).toEqual([b]);
    expect(texturesOf({ map: a, userData: { iris: b } } as unknown as Material)).toEqual([a, b]);
  });
});

describe("the museum's compile poll", () => {
  it('lets each go once ready, then is done; a program that never links is let go of WAIT_MAX_MS on', () => {
    vi.useFakeTimers();
    let t = 0, linked = false;
    const done = vi.fn(), waiting = new Set(['a', 'never']);
    pollReady(waiting, (m) => m === 'a' && linked, done, () => t);
    linked = true;
    for (; t < WAIT_MAX_MS - 40; t += 40) vi.advanceTimersByTime(40);
    expect(waiting).toEqual(new Set(['never']));
    expect(done).not.toHaveBeenCalled();
    t = WAIT_MAX_MS;
    vi.advanceTimersByTime(40);
    expect(done).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
  it('a cancel stops it', () => {
    vi.useFakeTimers();
    const done = vi.fn();
    pollReady(new Set([1]), () => false, done)();
    vi.advanceTimersByTime(WAIT_MAX_MS * 2);
    expect(done).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("the held meshes' geometry sent ahead (P-04)", () => {
  /** A geometry of `bytes` (a position attribute of floats) and an index of 6 shorts. */
  const geo = (bytes: number) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(bytes / 4), 3));
    g.setIndex(new BufferAttribute(new Uint16Array(6), 1));
    return g;
  };
  it("counts a geometry's buffers: its attributes, morphs and index", () => {
    const g = geo(1200);
    g.morphAttributes.position = [new BufferAttribute(new Float32Array(30), 3)];
    expect(geometryBytes(g)).toBe(1200 + 12 + 120);
  });

  it('sends GEO_BYTES or the step count a step (at least one), each once, while the rest is made ready; never waited for', () => {
    const f = fake();
    const sent: BufferGeometry[][] = [];
    // (each step 45 ms after the last: the count kept at its start)
    let t = 0;
    const w = createWarmup(f.renderer, () => t, (gs) => (sent.push(gs), true));
    const step = () => ((t += 45), w.step());
    // (a program still linking: the held stay held, the geometry goes meanwhile)
    const p = f.prog();
    const m = f.mat(p);
    w.add([m], [p]);
    const big = [geo(GEO_BYTES * 0.6), geo(GEO_BYTES * 0.6), geo(GEO_BYTES * 1.5)];
    const small = Array.from({ length: STEP_N.start * 2 }, () => geo(400));
    w.addGeometry([...big, big[0], ...small]);
    expect(w.size()).toBe(1 + big.length + small.length);
    // (two big ones don't fit a step: one each; one over the budget alone still goes)
    expect([step(), step(), step(), step()]).toEqual([false, false, false, false]);
    expect(sent.map((x) => x.length)).toEqual([1, 1, 1, STEP_N.start]);
    // linked: drawn now, what's left of the geometry not waited for (it goes with the draw)
    p.ready = true;
    expect(step()).toBe(true);
    expect(w.size()).toBe(0);
    // sent: never again
    w.addGeometry(big);
    expect(w.size()).toBe(0);
  });

  it("sends nothing while the stand-ins can't draw yet (send false), and holds nothing for it; none without a sender", () => {
    const f = fake();
    let can = false;
    const sent: BufferGeometry[][] = [];
    const w = createWarmup(f.renderer, () => 0, (gs) => can && (sent.push(gs), true));
    const p = f.prog();
    const m = f.mat(p);
    w.add([m], [p]);
    w.addGeometry([geo(400)]);
    expect([w.step(), w.step()]).toEqual([false, false]);
    can = true;
    expect([w.step(), sent.length]).toEqual([false, 1]);
    p.ready = true;
    expect(w.step()).toBe(true);
    // (can't send, the rest ready: drawn at once all the same)
    can = false;
    const q = f.prog();
    q.ready = true;
    w.add([f.mat(q)], [q]);
    w.addGeometry([geo(400)]);
    expect(w.step()).toBe(true);
    const none = createWarmup(f.renderer, () => 0);
    none.addGeometry([geo(400)]);
    expect(none.size()).toBe(0);
  });

  it("uploads at most the step's count of textures, however small; while the launch keeps them, the count never grows", () => {
    const f = fake();
    let t = 0;
    const w = createWarmup(f.renderer, () => t);
    const p = f.prog();
    p.ready = true;
    w.add(Array.from({ length: 200 }, () => f.mat(p, f.tex(8))), [p]);
    w.step(true);
    expect(f.uploads).toHaveLength(STEP_N.start);
    // (quick steps under the launch's keep: the same count)
    t += 16;
    w.step(true);
    expect([f.uploads.length, w.cap()]).toEqual([STEP_N.start * 2, STEP_N.start]);
    // (past it, quick: half again as many)
    t += 16;
    w.step();
    expect(f.uploads).toHaveLength(STEP_N.start * 2 + Math.ceil(STEP_N.start * 1.5));
  });
});

describe('the step count as the device keeps up (nextBudget)', () => {
  it('halves after a slow step, grows by half after a quick one, keeps it between, within its bounds', () => {
    expect(nextBudget(24, SLOW_MS + 1)).toBe(12);
    expect(nextBudget(24, QUICK_MS - 1)).toBe(36);
    expect(nextBudget(24, (SLOW_MS + QUICK_MS) / 2)).toBe(24);
    expect(nextBudget(STEP_N.min, 500)).toBe(STEP_N.min);
    expect(nextBudget(STEP_N.max, 5)).toBe(STEP_N.max);
    // (the first step, or one after a pause: as it was)
    expect([nextBudget(24, Infinity), nextBudget(24, WAIT_MAX_MS)]).toEqual([24, 24]);
  });

  it('never swings: a steady frame moves it one way only, a step in the band holds it', () => {
    for (const ms of [16, 33, 45, 70, 120]) {
      let n: number = STEP_N.start;
      const seen = [n];
      for (let i = 0; i < 20; i++) seen.push((n = nextBudget(n, ms)));
      const d = seen.slice(1).map((x, i) => Math.sign(x - seen[i]));
      expect(d.every((x) => x >= 0) || d.every((x) => x <= 0), `${ms} ms`).toBe(true);
    }
  });
});
