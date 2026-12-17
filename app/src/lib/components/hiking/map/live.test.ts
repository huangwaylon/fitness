// The trail view's live state (live.svelte.ts) on a fake phone: the location (a hand-fed watch), the compass, the wake
// lock and the kept place (an in-memory store). The clock is vitest's.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toTrack } from '#lib/contract/hikeTrack.ts';
import { prepare, type Prepared } from '#lib/hiking/track.ts';
import { trackHash, type NetFile } from '#lib/hiking/net.ts';
import { DEVICE, type KV } from '#lib/sync/storage.ts';
import { Live } from './live.svelte.ts';
import { resetSession, type CompassSource, type Permission } from './compass.ts';
import type { WakeNav } from './wake.ts';

const M = 111_320;
const north = (m: number, east = 0) => ({ lat: 35 + m / M, lon: 139 + east / (M * Math.cos((35 * Math.PI) / 180)) });
function outAndBack(): Prepared {
  const up = Array.from({ length: 11 }, (_, i) => [139, 35 + (i * 100) / M, 100 + i * 20] as [number, number, number]);
  return prepare({ v: 1, len: 0, pts: [...up, ...up.slice(0, -1).reverse()], wpts: [] });
}
/** A route through these [east, north] corners (m), a point every 10 m. */
function path(corners: [number, number][]): Prepared {
  const pts: [number, number, number][] = [];
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1], [bx, by] = corners[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 10));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const q = north(ay + ((by - ay) * k) / n, ax + ((bx - ax) * k) / n);
      pts.push([q.lon, q.lat, 100]);
    }
  }
  return prepare({ v: 1, len: 0, pts, wpts: [] });
}
const mem = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

function phone(o: { prep?: Prepared; kv?: KV; answer?: Permission; wake?: WakeNav; start?: () => number | null; perm?: PermissionState; note?: ConstructorParameters<typeof Live>[0]['note'] } = {}) {
  const w = { ok: null as PositionCallback | null, err: null as PositionErrorCallback | null, n: 0 };
  const geo = { watchPosition: (ok: PositionCallback, err?: PositionErrorCallback | null) => ((w.ok = ok), (w.err = err ?? null), ++w.n, 1), clearWatch: () => void w.n-- };
  let listening = false;
  let answer!: (p: Permission) => void;
  const compass: CompassSource = { request: () => new Promise<Permission>((r) => (answer = r)), listen: () => ((listening = true), () => (listening = false)) };
  const prep = o.prep ?? outAndBack();
  const kv = o.kv ?? mem();
  const perms = { query: async () => ({ state: o.perm ?? 'granted' }) as PermissionStatus };
  const live = new Live({ prep: () => prep, std: () => 120, ...(o.start ? { start: o.start } : {}), slug: () => 'oab', name: () => 'オーアンドビー', geo, ask: { kv, perms }, compass, wake: o.wake ?? {}, kv, ...(o.note && { note: o.note }) });
  return {
    live, kv, prep,
    /** A fix `dt` ms after the last (the page's clock moved on). */
    at: (p: { lat: number; lon: number }, acc = 8, dt = 10_000) => (vi.advanceTimersByTime(dt), w.ok?.({ coords: { latitude: p.lat, longitude: p.lon, accuracy: acc } } as GeolocationPosition)),
    /** The location refused (the prompt, or Settings). */
    refuse: () => w.err?.({ code: 1 } as GeolocationPositionError),
    listening: () => listening,
    /** Location watches open. */
    watching: () => w.n,
    answer: async (p: Permission = o.answer ?? 'granted') => (answer(p), await Promise.resolve(), await Promise.resolve())
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 10, 22, 0, 0));
  resetSession();
});
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

describe('the live map', () => {
  it('the location refused: the camera off, so the next tap asks again (not 現在地オフ); in hike mode it stays following', () => {
    const p = phone();
    p.live.tap();
    expect(p.live.cam).toBe('follow');
    p.refuse();
    expect([p.live.locDenied, p.live.cam]).toEqual([true, 'off']);
    p.live.tap();
    expect([p.live.cam, p.watching()]).toEqual(['follow', 1]);
    p.live.startHike();
    p.refuse();
    expect([p.live.locDenied, p.live.cam]).toEqual([true, 'follow']);
  });

  it('iOS asking again (map/askAgain.ts): after the fix, the top slot says where to make it stick, a while, once', async () => {
    const kv = mem();
    kv.setItem(DEVICE.geoAsked, '1');
    const p = phone({ kv, perm: 'prompt' });
    p.live.tap();
    await Promise.resolve();
    await Promise.resolve();
    expect(p.live.slot).toBe(null); // (the prompt up)
    p.at(north(0));
    expect([p.live.slot, kv.getItem(DEVICE.geoAsked)]).toEqual(['again', '2']);
    vi.advanceTimersByTime(8000);
    expect(p.live.slot).toBe(null);
  });

  it('a screen lock: the dot stale (grey) till a fresh fix, and a stale fix moves nothing', () => {
    const p = phone();
    p.live.tap();
    p.at(north(100));
    expect(p.live.fix?.stale).toBeUndefined();
    p.live.visible(false);
    expect(p.live.fix).toMatchObject({ stale: true });
    p.live.visible(true);
    expect(p.live.fix?.stale).toBe(true);
    p.at(north(110));
    expect(p.live.fix?.stale).toBeUndefined();
  });

  it('hike mode, no fix for a minute (R9c M17): the dot stale, the slot says so with the minutes, the ETA counts on; a fix clears it; hidden, never; back on screen, a minute\'s grace', () => {
    const p = phone();
    p.live.startHike();
    p.at(north(0));
    p.at(north(50));
    expect([p.live.lost, p.live.fix?.stale, p.live.slot]).toEqual([null, undefined, null]);
    const eta = p.live.strip?.eta;
    vi.advanceTimersByTime(60_000); // (the ticks at 15, 30, 45, 60 s: not past the minute yet)
    expect(p.live.lost).toBeNull();
    vi.advanceTimersByTime(15_000);
    expect([p.live.lost, p.live.fix?.stale, p.live.slot]).toEqual([1, true, 'lost']);
    expect(p.live.strip?.eta).not.toBe(eta);
    vi.advanceTimersByTime(120_000);
    expect(p.live.lost).toBe(3);
    p.at(north(60), 8, 0);
    expect([p.live.lost, p.live.fix?.stale, p.live.slot]).toEqual([null, undefined, null]);
    // hidden: the check stops (the dot is stale from the hide anyway)
    p.live.visible(false);
    vi.advanceTimersByTime(300_000);
    expect(p.live.lost).toBeNull();
    // back on screen: the watch gets its minute before it is said
    p.live.visible(true);
    vi.advanceTimersByTime(45_000);
    expect(p.live.lost).toBeNull();
    vi.advanceTimersByTime(30_000);
    expect(p.live.lost).toBe(6);
    // 終了: none
    p.live.endHike();
    expect([p.live.lost, p.live.slot]).toEqual([null, null]);
  });

  it('the compass is asked on the tap into 追従 and runs while the location does: off with it, never turning the camera', async () => {
    const p = phone();
    p.live.tap(); // off → follow: asked in the tap
    await p.answer();
    expect([p.live.cam, p.listening()]).toEqual(['follow', true]);
    p.live.pan();
    expect([p.live.cam, p.listening()]).toEqual(['free', true]);
    p.live.tap(); // free → follow
    expect([p.live.cam, p.listening()]).toEqual(['follow', true]);
    p.live.tap(); // follow → off: the location and the compass stop together
    expect([p.live.cam, p.listening(), p.live.heading, p.live.fix]).toEqual(['off', false, null, null]);
    p.live.tap(); // on again without asking (the session's answer)
    expect([p.live.cam, p.listening()]).toEqual(['follow', true]);
    p.live.visible(false);
    expect(p.listening()).toBe(false);
    p.live.visible(true);
    expect(p.listening()).toBe(true);
  });

  it('hike mode: 歩きはじめる asks the compass first; a tap while following stays 追従 (re-centres), never off', async () => {
    const p = phone();
    p.live.startHike();
    await p.answer();
    expect([p.live.cam, p.listening()]).toEqual(['follow', true]);
    p.live.tap();
    expect([p.live.cam, p.live.toast, p.listening()]).toEqual(['follow', 'camFollow', true]);
    p.live.pan();
    p.live.tap();
    expect(p.live.cam).toBe('follow');
  });

  it('the arrival counted from the start (hike_start) while it is still ahead, from now once it is past', async () => {
    let start: number | null = Date.now() + 60 * 60_000;
    const p = phone({ start: () => start });
    p.live.startHike();
    await p.answer();
    p.at(north(0));
    const s0 = p.live.strip!;
    // the same way to go as from now, an hour later
    start = null;
    const free = p.live.strip!.eta!;
    expect(s0.eta! - free).toBe(60 * 60_000 - 10_000);
    start = Date.now() - 60_000;
    expect(p.live.strip!.eta).toBe(free);
  });

  it('the calibration hint shows while the cone does and the reading is poor', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 16));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    const p = phone();
    p.live.tap();
    await p.answer();
    p.at(north(0));
    const c = (p.live as unknown as { compass: { read(r: { heading: number; acc: number | null }): void } }).compass;
    c.read({ heading: 90, acc: -1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(p.live.heading).not.toBeNull();
    expect(p.live.slot).toBe('calib');
    c.read({ heading: 90, acc: 10 });
    await vi.advanceTimersByTimeAsync(100);
    expect(p.live.slot).toBeNull();
  });

  it('the compass refused: following goes on with no cone, the copy shown once, never asked again', async () => {
    const p = phone({ answer: 'denied' });
    p.live.tap();
    await p.answer();
    expect([p.live.cam, p.live.toast, p.live.compassDenied, p.live.slot]).toEqual(['follow', 'camFollow', true, 'compass']);
    vi.advanceTimersByTime(6000);
    expect(p.live.slot).toBeNull();
    p.live.tap();
    p.live.tap();
    expect([p.live.cam, p.live.slot, p.live.heading]).toEqual(['follow', null, null]);
  });

  it("終了's undo: hike mode back, from the place it was matched", () => {
    const kv = mem();
    const p = phone({ kv });
    p.live.startHike();
    for (let y = 0; y <= 500; y += 50) p.at(north(y));
    const d = p.live.at!.d;
    const undo = p.live.endHike();
    expect([p.live.hiking, p.live.at, kv.m.has(DEVICE.hikeNow)]).toEqual([false, null, false]);
    undo();
    expect([p.live.hiking, p.live.cam, p.live.at?.d]).toEqual([true, 'follow', d]);
    expect(JSON.parse(kv.m.get(DEVICE.hikeNow)!)).toMatchObject({ slug: 'oab', d: Math.round(d) });
    p.at(north(550));
    expect(p.live.at!.d).toBeCloseTo(550, -1);
  });

  it("終了's undo puts the wake switch back as it was; after the view has left (stop), the undo does nothing (no watch leaks)", async () => {
    const held: { released: boolean }[] = [];
    const wake: WakeNav = { wakeLock: { request: async () => { const l = { released: false, release: async () => void (l.released = true), addEventListener: () => {} }; held.push(l); return l; } } };
    const p = phone({ wake });
    p.live.startHike();
    p.live.setWake(true);
    await Promise.resolve();
    p.at(north(100));
    expect([p.live.wake, p.watching()]).toEqual([true, 1]);
    let undo = p.live.endHike();
    expect(p.live.wake).toBe(false);
    undo();
    await Promise.resolve();
    expect([p.live.hiking, p.live.wake]).toEqual([true, true]);
    // ended, the view left, then 取り消す
    undo = p.live.endHike();
    p.live.stop();
    expect(p.watching()).toBe(0);
    undo();
    expect([p.live.hiking, p.live.wake, p.watching()]).toEqual([false, false, 0]);
    // (a late 歩きはじめる or resume after the view left: no watch armed with no one to stop it)
    p.live.startHike();
    expect([p.live.hiking, p.watching()]).toEqual([false, 0]);
    expect(held.filter((l) => !l.released).length).toBe(0);
  });

  it('killed mid-descent and opened again: hike mode back on, the way-down pass (the place kept, no position); 終了 forgets it', () => {
    const kv = mem();
    const p = phone({ kv });
    p.live.startHike();
    for (let y = 0; y <= 1000; y += 50) p.at(north(y, 3));
    for (let y = 950; y >= 600; y -= 50) p.at(north(y, -3));
    expect(p.live.at!.d).toBeCloseTo(1400, -1);
    p.live.visible(false);
    const kept = JSON.parse(kv.m.get(DEVICE.hikeNow)!);
    expect(Object.keys(kept).sort()).toEqual(['d', 'dir', 'r', 's', 'slug', 't']);
    expect(kept).toMatchObject({ slug: 'oab', dir: 1, s: Date.UTC(2026, 10, 22, 0, 0) });
    // a new page (the app relaunched two minutes on), the same trail
    vi.advanceTimersByTime(120_000);
    const q = phone({ kv });
    q.live.resumeHike();
    expect(q.live.hiking).toBe(true);
    q.at(north(500, -3));
    expect(q.live.at!.d).toBeCloseTo(1500, -1);
    q.live.endHike();
    expect(kv.m.has(DEVICE.hikeNow)).toBe(false);
    const r = phone({ kv });
    r.live.resumeHike();
    expect(r.live.hiking).toBe(false);
  });

  it('the notification: 歩きはじめる asks (the tap), a relaunch resumes it with its start, 終了 closes it, 取り消す shows it again; the Home Screen line', () => {
    const kv = mem();
    const calls: string[] = [];
    let hint = false;
    const note = { start: vi.fn((h: { slug: string; name: string; at?: number }, how: string) => (calls.push(`${how}:${h.slug}:${h.name}:${h.at}`), hint)), end: vi.fn(() => void calls.push('end')) };
    const t0 = Date.now();
    const p = phone({ kv, note });
    p.live.startHike();
    p.live.startHike();   // (already on: nothing)
    vi.advanceTimersByTime(60_000);
    const q = phone({ kv, note });
    q.live.resumeHike();
    const undo = q.live.endHike();
    undo();
    expect(calls).toEqual([`tap:oab:オーアンドビー:${t0}`, `resume:oab:オーアンドビー:${t0}`, 'end', `undo:oab:オーアンドビー:${t0}`]);
    // an iPhone's Safari tab: the line in the top slot, a while
    hint = true;
    const r = phone({ note });
    r.live.startHike();
    expect(r.live.slot).toBe('notify');
    vi.advanceTimersByTime(10_000);
    expect(r.live.slot).toBeNull();
  });

  it('a start far off (5 km): a neutral approach, never the alert, till the route is reached; off it after that, the alert', () => {
    const p = phone();
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(0, 5000 - i * 10));
    expect(p.live.off).toMatchObject({ approach: true });
    expect(p.live.off!.n).toBeGreaterThan(4900);
    expect(p.live.at).toBeNull();
    p.at(north(0, 20));
    expect(p.live.off).toBeNull();
    expect(p.live.at!.d).toBeCloseTo(0, -1);
    for (let i = 0; i < 4; i++) p.at(north(100, 1500));
    expect(p.live.off).toMatchObject({ approach: false, n: 1500 });
  });

  it('a start 300 m off (a bus stop short of the trailhead, H-05): the neutral approach, never the alert, till the route is reached; reached 40 m from it, nothing; off it after that, the alert', () => {
    const p = phone();
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(0, 300 - i * 10));
    expect(p.live.off).toMatchObject({ approach: true, n: 260 });
    expect(p.live.slot).toBe('toRoute');
    p.at(north(0, 40));
    expect([p.live.off, p.live.slot]).toEqual([null, null]);
    for (let i = 0; i < 4; i++) p.at(north(100 + i * 10, 300));
    expect(p.live.off).toMatchObject({ approach: false, n: 300 });
    expect(p.live.slot).toBe('off');
  });

  it('back from a 30 min lock (H-03): the fork card, the off banner and the arrival from before it are not shown till a fresh fix', () => {
    const track = toTrack(readFileSync(join(import.meta.dirname, '../../../../../e2e/fixtures/hiking/tiny.gpx'), 'utf8'));
    const net = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../../e2e/fixtures/hiking/tiny-net.json'), 'utf8')) as NetFile;
    const p = phone({ prep: prepare(track) });
    p.live.setNet(net);
    p.live.startHike();
    p.at({ lat: 35.0045, lon: 139.0001 });
    expect(p.live.slot).toBe('fork');
    expect(p.live.strip!.eta).not.toBeNull();
    p.live.visible(false);
    vi.advanceTimersByTime(30 * 60_000);
    p.live.visible(true);
    expect([p.live.slot, p.live.junction, p.live.hl, p.live.strip!.eta]).toEqual([null, null, null, null]);
    // the minute's grace for the watch, then the minutes since the fix
    vi.advanceTimersByTime(75_000);
    expect(p.live.slot).toBe('lost');
    // a fresh fix (30 min on, the whole route searched: the way down): worked out again from it
    p.at({ lat: 35.0046, lon: 139.0001 }, 8, 0);
    expect([p.live.held, p.live.lost]).toEqual([false, null]);
    expect(p.live.strip!.eta).not.toBeNull();
    // off the route, a lock of 2 min: the banner gone till a fresh fix, which is still off: the alert at once
    const q = phone();
    q.live.startHike();
    q.at(north(100));
    for (let i = 0; i < 4; i++) q.at(north(200, 200));
    expect(q.live.slot).toBe('off');
    q.live.visible(false);
    vi.advanceTimersByTime(120_000);
    q.live.visible(true);
    expect([q.live.slot, q.live.off]).toEqual([null, null]);
    q.at(north(200, 200), 8, 0);
    expect(q.live.slot).toBe('off');
    // a glance away shorter than the minute: all as it was
    q.live.visible(false);
    vi.advanceTimersByTime(20_000);
    q.live.visible(true);
    expect(q.live.slot).toBe('off');
  });

  it('back from a lock, a fix the matcher refuses (150 m accurate, or good but off the route) keeps the pre-lock card and arrival hidden (H2-02); a placed one shows them', () => {
    const track = toTrack(readFileSync(join(import.meta.dirname, '../../../../../e2e/fixtures/hiking/tiny.gpx'), 'utf8'));
    const net = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../../e2e/fixtures/hiking/tiny-net.json'), 'utf8')) as NetFile;
    const p = phone({ prep: prepare(track) });
    p.live.setNet(net);
    p.live.startHike();
    p.at({ lat: 35.0045, lon: 139.0001 });
    expect(p.live.slot).toBe('fork');
    p.live.visible(false);
    vi.advanceTimersByTime(30 * 60_000);
    p.live.visible(true);
    p.at({ lat: 35.001, lon: 139.0001 }, 150, 2_000);
    expect([p.live.held, p.live.slot, p.live.junction, p.live.strip!.eta]).toEqual([true, null, null, null]);
    p.at({ lat: 35.0045, lon: 139.003 }, 20, 2_000);
    expect([p.live.held, p.live.slot, p.live.strip!.eta]).toEqual([true, null, null]);
    p.at({ lat: 35.0046, lon: 139.0001 }, 8, 2_000);
    expect(p.live.held).toBe(false);
    expect(p.live.strip!.eta).not.toBeNull();
  });

  it('resumed after the kept place expired, the route reached earlier in the hike (H2-03): off it, the alert, not the walk-to-the-route note', () => {
    const kv = mem();
    kv.setItem(DEVICE.hikeNow, JSON.stringify({ slug: 'oab', d: 1400, dir: 1, t: Date.now() - 11 * 3_600_000, r: true }));
    const p = phone({ kv });
    p.live.resumeHike();
    for (let i = 0; i < 5; i++) p.at(north(500, 200 + i * 5));
    expect(p.live.off).toMatchObject({ approach: false });
    expect(p.live.slot).toBe('off');
  });

  it('walking 250 m to the trailhead (H2-05): one coarse fix (95 m accurate, 180 m off) is no arrival on the route: still the note, never the alert', () => {
    const p = phone();
    p.live.startHike();
    for (let i = 0; i < 4; i++) p.at(north(0, 260 - i * 5));
    expect(p.live.slot).toBe('toRoute');
    p.at(north(0, 180), 95);
    for (let i = 0; i < 4; i++) p.at(north(0, 235 - i * 5));
    expect(p.live.slot).toBe('toRoute');
  });

  it('a gorge where no fix is better than 55 m (H3-03): on the route 10 min, then 320 m down a wrong path: the alert, not the walk-to-the-route note', () => {
    const p = phone({ prep: path([[0, 0], [0, 5000]]) });
    p.live.startHike();
    for (let i = 0; i < 60; i++) p.at(north(i * 10, 10), 55 + (i % 4) * 10);
    for (let i = 0; i < 12; i++) p.at(north(600, 100 + i * 20), 55 + (i % 4) * 10);
    expect(p.live.off).toMatchObject({ approach: false });
    expect(p.live.slot).toBe('off');
  });

  it('off 150 m, then into the forest (100 m accuracy) still 150 m off (H3-01): the alert stays', () => {
    const p = phone({ prep: path([[0, 0], [0, 5000]]) });
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(i * 10), 8);
    for (let i = 0; i < 4; i++) p.at(north(100, 150), 10);
    expect(p.live.slot).toBe('off');
    const seen = new Set<string | null>();
    for (let i = 0; i < 30; i++) (p.at(north(100 + i * 3, 150), 100, 5_000), seen.add(p.live.slot));
    expect([...seen]).toEqual(['off']);
  });

  it('back from a lock, only fixes worse than 100 m (H3-04): after the minute the slot says the place is old; no banner from such a fix', () => {
    const p = phone({ prep: path([[0, 0], [0, 5000]]) });
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(i * 10), 8);
    for (let i = 0; i < 4; i++) p.at(north(100, 150), 10);
    expect(p.live.slot).toBe('off');
    p.live.visible(false);
    vi.advanceTimersByTime(30 * 60_000);
    p.live.visible(true);
    // a 1 km cell fix: no banner worked out from it, the place still held
    p.at(north(2000, 900), 1000, 2_000);
    expect([p.live.held, p.live.off, p.live.slot]).toEqual([true, null, null]);
    // (300 m-accurate fixes 300 m off: the route within their circle, so they tell nothing)
    for (let i = 0; i < 6; i++) p.at(north(2000, 300), 300, 15_000);
    expect(p.live.slot).toBe('lost');
    expect(p.live.lost).toBeGreaterThanOrEqual(31);
    // a good fix, still off: the alert again, worked out from it
    p.at(north(300, 200), 10, 2_000);
    expect([p.live.held, p.live.lost, p.live.slot]).toEqual([false, null, 'off']);
    expect(p.live.off!.n).toBe(200);
  });

  it('back from a lock, 150 m-accurate fixes 600 m off (H4-02: the whole circle over 50 m off): the alert, its distance the circle\'s near edge', () => {
    const p = phone({ prep: path([[0, 0], [0, 5000]]) });
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(i * 10), 8);
    p.live.visible(false);
    vi.advanceTimersByTime(20 * 60_000);
    p.live.visible(true);
    const seen = new Set<string | null>();
    for (let s = 0; s < 40; s++) (p.at(north(1500, 600), 150, 1000), seen.add(p.live.slot));
    expect([p.live.held, p.live.slot, p.live.off!.n]).toEqual([false, 'off', 450]);
    expect(seen.has('lost')).toBe(false);
    // not held: the same fixes, the same distance (never a coarse fix's own 600 m)
    const q = phone({ prep: path([[0, 0], [0, 5000]]) });
    q.live.startHike();
    for (let i = 0; i < 5; i++) q.at(north(i * 10), 8);
    for (let s = 0; s < 40; s++) q.at(north(1500, 600), 150, 1000);
    expect([q.live.slot, q.live.off!.n]).toEqual(['off', 450]);
  });

  it('a second hike in the same view, locked before a fix told where the hiker is: the minutes since its own last fix, not the first hike\'s', () => {
    const p = phone({ prep: path([[0, 0], [0, 5000]]) });
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(i * 10), 8);
    p.live.endHike();
    // (half an hour on, a 150 m fix on the route: neither placed nor plainly off, so it tells nothing)
    p.at(north(50), 150, 30 * 60_000);
    p.live.startHike();
    p.live.visible(false);
    vi.advanceTimersByTime(2 * 60_000);
    p.live.visible(true);
    expect(p.live.held).toBe(true);
    vi.advanceTimersByTime(75_000);
    expect([p.live.slot, p.live.lost]).toEqual(['lost', 3]);
  });

  it('hidden after 40 min with no fix: the kept place stamped with the fix that placed it, not the clock moved on since', () => {
    const kv = mem();
    const p = phone({ kv, prep: path([[0, 0], [0, 5000]]) });
    p.live.startHike();
    for (let i = 0; i < 5; i++) p.at(north(i * 10), 8);
    const placedAt = Date.now();
    vi.advanceTimersByTime(40 * 60_000);
    expect(p.live.lost).toBeGreaterThanOrEqual(39);
    p.live.visible(false);
    expect(JSON.parse(kv.m.get(DEVICE.hikeNow)!).t).toBe(placedAt);
  });

  it("a poor fix after the summit moves nothing: a cell fix there, then on the way up again", () => {
    const p = phone();
    p.live.startHike();
    for (let y = 0; y <= 200; y += 50) p.at(north(y));
    p.at(north(1000), 400);
    expect(p.live.at!.d).toBeCloseTo(200, -1);
    p.at(north(230));
    expect(p.live.at!.d).toBeCloseTo(230, -1);
  });

  it("the fork card follows the way walked, its drawing made once a fork (not per fix); turned back, the fork behind with the route's way back", () => {
    const track = toTrack(readFileSync(join(import.meta.dirname, '../../../../../e2e/fixtures/hiking/tiny.gpx'), 'utf8'));
    const net = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../../e2e/fixtures/hiking/tiny-net.json'), 'utf8')) as NetFile;
    const p = phone({ prep: prepare(track) });
    p.live.setNet(net);
    expect(p.live.forksOk).toBe(true);
    p.live.startHike();
    p.at({ lat: 35.0045, lon: 139.0001 });
    const j = p.live.junction!, hl = p.live.hl;
    expect([j.fork, j.rev]).toEqual([0, false]);
    p.at({ lat: 35.0046, lon: 139.0001 });
    expect(p.live.junction!.to).toBeLessThan(j.to);
    expect(p.live.hl).toBe(hl);
    // past fork 1 toward fork 2, then back down toward fork 1: the card for fork 1 again, walked backward (once the
    // turn is 20 s old: TURN_MS)
    for (let lat = 35.0047; lat <= 35.0065; lat += 0.0001) p.at({ lat, lon: 139.0001 }, 8, 5_000);
    for (let lat = 35.0064; lat >= 35.0053; lat -= 0.0001) p.at({ lat, lon: 139.0001 }, 8, 5_000);
    const back = p.live.junction!;
    expect([back.fork, back.rev]).toEqual([0, true]);
    expect(back.br[0]).toMatchObject({ take: true, line: -1 });
    expect(p.live.hl).not.toBe(hl);
    // the reference layer hidden: no card, no drawing
    p.live.toggleNet();
    expect([p.live.junction, p.live.hl]).toEqual([null, null]);
  });

  it('a figure 8 after a gap: the match unsure at the crossing, so the card gives no way (ルートは地図の太線, no names) and draws no branch', () => {
    const prep = path([[0, 0], [0, 1000], [-1500, 1000], [-1500, 500], [1000, 500]]);
    const c = north(500);
    const net: NetFile = {
      v: 1, src: 'osm', at: '2026-11-22', trk: trackHash(prep.pts), north: 'true',
      lines: [{ c: [[c.lon, c.lat], [c.lon + 0.001, c.lat + 0.001]], h: 'path', n: '沢' }],
      forks: [{ p: [c.lon, c.lat], pass: [{ at: 500, inDeg: 0, take: 1 }, { at: 4500, inDeg: 90, take: 3 }], br: [{ deg: 180, line: -1 }, { deg: 0, line: -1 }, { deg: 270, line: -1 }, { deg: 90, line: -1 }, { deg: 40, line: 0 }] }]
    };
    const p = phone({ prep });
    p.live.setNet(net);
    p.live.startHike();
    for (let y = 0; y <= 440; y += 20) p.at(north(y), 8, 5_000);
    expect(p.live.junction!.br.length).toBeGreaterThan(0);
    expect(p.live.hl).not.toBeNull();
    p.at(north(500), 8, 900_000);
    expect(p.live.junction).toMatchObject({ dir: null, br: [] });
    expect(p.live.hl).toBeNull();
  });

  it('a hairpin whose legs are 15 m apart, a 12 m bias toward the first held while the second is walked (TRV-02): never the card for the fork behind', () => {
    // north 300 m (a fork at 200 m, a path west), a 15 m bend, back south: the match slides back along the first leg
    // and the direction turns, but the fixes go the second leg's way
    const prep = path([[0, 0], [0, 300], [15, 300], [15, 0]]);
    const c = north(200);
    const net: NetFile = {
      v: 1, src: 'osm', at: '2026-11-22', trk: trackHash(prep.pts), north: 'true',
      lines: [{ c: [[c.lon, c.lat], [c.lon - 0.001, c.lat]], h: 'path', n: '西の道' }],
      forks: [{ p: [c.lon, c.lat], pass: [{ at: 200, inDeg: 0, take: 1 }], br: [{ deg: 180, line: -1 }, { deg: 0, line: -1 }, { deg: 270, n: '西の道', line: 0 }] }]
    };
    const p = phone({ prep });
    p.live.setNet(net);
    p.live.startHike();
    for (let y = 0; y <= 300; y++) p.at(north(y), 8, 1_000);
    for (let x = 1; x <= 15; x++) p.at(north(300, x), 8, 1_000);
    const dirs = new Set<number>(), rev: number[] = [];
    for (let y = 299; y >= 100; y--) {
      p.at(north(y, y >= 200 ? 3 : 15), 8, 1_000);
      dirs.add(p.live.at!.d < 300 ? -1 : 1);
      if (p.live.junction?.rev) rev.push(y);
    }
    expect(dirs.has(-1)).toBe(true); // (the slide: matched on the first leg)
    expect(rev).toEqual([]);
  });

  it("resumed 11 h on at a lollipop's trailhead (the last hike never ended, kept 50 m from the end): placed at the start, not the end", () => {
    // up a 500 m stick, round a 500 m square, down the stick: the trailhead is d 0 and d 3000
    const prep = path([[0, 0], [0, 500], [500, 500], [500, 1000], [0, 1000], [0, 500], [0, 0]]);
    const kv = mem();
    kv.setItem(DEVICE.hikeNow, JSON.stringify({ slug: 'oab', d: Math.round(prep.total - 50), dir: 1, t: Date.now() - 11 * 3_600_000 }));
    const p = phone({ prep, kv });
    p.live.resumeHike();
    expect(p.live.hiking).toBe(true);
    for (let y = 0; y <= 100; y += 20) p.at(north(y), 8, 10_000);
    expect(p.live.at!.d).toBeLessThan(150);
    // kept a minute ago: the end of the route, as kept
    const q = phone({ prep, kv: (kv.setItem(DEVICE.hikeNow, JSON.stringify({ slug: 'oab', d: Math.round(prep.total - 50), dir: 1, t: Date.now() - 60_000 })), kv) });
    q.live.resumeHike();
    q.at(north(20), 8, 10_000);
    expect(q.live.at!.d).toBeGreaterThan(prep.total - 100);
  });

  it('resumed 11 h on from a car park 1.5 km off (the kept place too old to search from): the neutral approach, never the alert', () => {
    const kv = mem();
    kv.setItem(DEVICE.hikeNow, JSON.stringify({ slug: 'oab', d: 1400, dir: 1, t: Date.now() - 11 * 3_600_000 }));
    const p = phone({ kv });
    p.live.resumeHike();
    expect(p.live.hiking).toBe(true);
    for (let i = 0; i < 5; i++) p.at(north(0, 1500 - i * 10));
    expect(p.live.off).toMatchObject({ approach: true });
    expect(p.live.slot).toBe('toRoute');
    // kept a minute ago: the route was reached, so the same place is off it (the alert)
    const q = phone({ kv: (kv.setItem(DEVICE.hikeNow, JSON.stringify({ slug: 'oab', d: 400, dir: 1, t: Date.now() - 60_000 })), kv) });
    q.live.resumeHike();
    for (let i = 0; i < 5; i++) q.at(north(400, 1500 - i * 10));
    expect(q.live.off).toMatchObject({ approach: false });
  });
});
