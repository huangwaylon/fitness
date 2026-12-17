import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { DEFAULT_LOOKS } from '#lib/contract/look.ts';

// (node: no rAF or blob URLs; a canvas is its toBlob)
let made = 0;
const revoked: string[] = [];
vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
URL.createObjectURL = () => `blob:${++made}`;
URL.revokeObjectURL = (u: string) => void revoked.push(u);
const { Shots, pickLook, shotKey, frameOf, useShooter, want, shotOf, warmShots } = await import('./shots.svelte.ts');

const A = DEFAULT_LOOKS.A;
const canvas = () => ({ toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['x'])) }) as unknown as HTMLCanvasElement;

describe('the closet’s pictures: what each shows', () => {
  it('wears the option on the look as it is, what would cover it off', () => {
    const l = { ...A, hat: 'CapHatBeret0', glasses: 'AccessoryGlassCircle0' };
    expect(pickLook(l, 'hair', 'PlayerHair03')).toMatchObject({ hair: 'PlayerHair03', hat: null, ornament: null, glasses: 'AccessoryGlassCircle0', skin: A.skin, hairColor: A.hairColor });
    expect(pickLook(l, 'eye', 'PlayerEye05')).toMatchObject({ eye: 'PlayerEye05', glasses: null, hat: null });
    expect(pickLook(l, 'nose', 2)).toMatchObject({ nose: 2, glasses: null });
    expect(frameOf('hair')).toBe('hair');
    expect(frameOf('cheek')).toBe('face');
  });

  it('keys by what shows in the frame: a top only under the hair, a colour in both', () => {
    const top = { ...A, top: 'TopsTexTopYshirtsHPolo0' };
    expect(shotKey(top, 'face', 160)).toBe(shotKey(A, 'face', 160));
    expect(shotKey(top, 'hair', 160)).not.toBe(shotKey(A, 'hair', 160));
    expect(shotKey({ ...A, hairColor: '#9a6a43' }, 'face', 160)).not.toBe(shotKey(A, 'face', 160));
    expect(shotKey({ ...A, skin: '#9a6440' }, 'hair', 160)).not.toBe(shotKey(A, 'hair', 160));
    expect(shotKey(A, 'face', 240)).not.toBe(shotKey(A, 'face', 160));
  });
});

describe('the closet’s pictures: the queue and the keep', () => {
  it('draws the wanted highest up first, each once; a tile scrolled away is no longer wanted', () => {
    const s = new Shots<string>(10, () => {});
    const stop3 = s.want('c', 'C', 3);
    s.want('a', 'A', 1);
    s.want('b', 'B', 2);
    stop3();
    stop3(); // (twice: once)
    expect(s.next()).toEqual(['a', 'A']);
    // (being drawn, or drawn: not wanted again)
    expect(s.want('a', 'A', 0)).toBeTypeOf('function');
    expect(s.next()).toEqual(['b', 'B']);
    expect(s.next()).toBeNull();
    s.put('a', 'u:a');
    s.want('a', 'A', 0);
    expect(s.next()).toBeNull();
    expect(s.get('a')).toBe('u:a');
    expect(s.get('b')).toBeUndefined();
  });

  it('two tiles wanting one picture: wanted till both stop', () => {
    const s = new Shots<string>(10, () => {});
    const x = s.want('k', 'K', 5), y = s.want('k', 'K', 2);
    x();
    expect(s.next()).toEqual(['k', 'K']);
    y();
    const z = s.want('j', 'J', 1);
    z();
    expect(s.next()).toBeNull();
  });

  it('keeps `keep`, the least recently asked for released; a null (nothing drawn) is kept too; clear releases all', () => {
    const gone: string[] = [];
    const s = new Shots<string>(2, (u) => gone.push(u));
    s.put('a', 'u:a');
    s.put('b', 'u:b');
    s.get('a'); // (a asked again: b is the older)
    s.put('c', null);
    expect(gone).toEqual(['u:b']);
    expect(s.get('c')).toBeNull();
    expect(s.size).toBe(2);
    s.clear();
    expect(gone).toEqual(['u:b', 'u:a']);
    expect(s.get('a')).toBeUndefined();
  });
});

describe('the closet’s pictures: drawn through the stage while it’s open', () => {
  it('waits for the stage, draws what tiles want in order, lets all go when the level closes; none without 3D', async () => {
    // (the frames on a fake clock: the pump waits a frame, two timers, before it draws; a real 5 ms wait raced those on
    // a loaded machine, and its draw budget read the wall clock)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    onTestFinished(() => void vi.useRealTimers());
    const asked: string[] = [];
    const k1 = shotKey(pickLook(A, 'hair', 'PlayerHair01'), 'hair', 160), k2 = shotKey(pickLook(A, 'hair', 'PlayerHair02'), 'hair', 160);
    want(k2, pickLook(A, 'hair', 'PlayerHair02'), 'hair', 160, 2);
    want(k1, pickLook(A, 'hair', 'PlayerHair01'), 'hair', 160, 1);
    await vi.advanceTimersByTimeAsync(100);
    expect(shotOf(k1)).toBeUndefined(); // (no stage yet)
    useShooter(async (l) => (asked.push(l.hair), l.hair === 'PlayerHair02' ? null : canvas()));
    await vi.advanceTimersByTimeAsync(2);
    expect(asked).toEqual(['PlayerHair01', 'PlayerHair02']);
    expect(shotOf(k1)).toMatch(/^blob:/);
    expect(shotOf(k2)).toBeNull(); // (nothing drawn: its number)
    const url = shotOf(k1)!;
    useShooter(null);
    expect(revoked).toContain(url);
    expect(shotOf(k1)).toBeUndefined();
    useShooter(false);
    expect(shotOf(k1)).toBeNull();
    useShooter(null);
  });
});

describe('the closet’s pictures: the first draw made ahead', () => {
  it('as 髪 or 顔 is pressed: one tiny picture a level, none before the stage is up', () => {
    const asked: number[] = [];
    useShooter(null);
    warmShots(A);
    const s = async (_l: typeof A, px: number) => (asked.push(px), canvas());
    useShooter(s);
    warmShots(A);
    warmShots(A);
    expect(asked).toEqual([8]);
    // a new level (the stage again): once more
    useShooter(null);
    useShooter(s);
    warmShots(A);
    expect(asked).toEqual([8, 8]);
    useShooter(null);
  });
});
