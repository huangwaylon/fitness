// トレイル's own photos (contract/hikePic.ts): the shapes, the slots, the book's rules (never edited, removed by its
// sender alone, final, a person's cap), the card's photo (chosen, else the shipped one, else the oldest), the model's.
import { describe, expect, it } from 'vitest';
import { coverPic, HPIC_MAX, hikeCoverOf, hikeCoversOf, hikeCoverSlot, hikePicBookOf, hikePicImgs, hikePicOf, hikePicsBySlug, hikePicSlot, HikePicBook, newPicId, type HikePicRow } from './hikePic.ts';
import { eventSlot, validEventData } from './record.ts';
import { guestMayWrite } from './guest.ts';
import { lateOp, expiresKind } from './tomb.ts';
import { reduce } from '../model/state.ts';
import type { EventRow } from './api.ts';
import type { Who } from '../types.ts';

const NOW = Date.parse('2026-12-08T03:00:00Z');
const IMG = 'a'.repeat(32), TH = 'b'.repeat(32);
const pic = (o: Record<string, unknown> = {}) => ({ id: 'pmiqx0001ab', at: NOW, slug: 'ono-yama', img: IMG, th: TH, w: 1600, h: 1200, ...o });
const row = (who: Who, op: Record<string, unknown>): HikePicRow => ({ type: 'hike_pic', who, op: hikePicOf(op)! });

describe('hike_pic', () => {
  it('a photo: its id, time, trail, two pictures and size; a removal its id and time; nothing else', () => {
    for (const d of [pic(), pic({ slug: 'u-hmhz3k2a1b2c', w: 1, h: 1600 }), { id: 'pmiqx0001ab', at: NOW, rm: true }]) expect([hikePicOf(d), validEventData('hike_pic', d, NOW)], JSON.stringify(d)).toEqual([d, true]);
    for (const d of [pic({ id: 'x1234567' }), pic({ img: 'A'.repeat(32) }), pic({ th: IMG }), pic({ w: 1601 }), pic({ h: 0 }), pic({ slug: 'Ono' }), pic({ gps: [1, 2] }),
      pic({ at: NOW + 2 * 86_400_000 }), { id: 'pmiqx0001ab', at: NOW, rm: true, slug: 'x' }, { id: 'pmiqx0001ab', at: NOW, rm: false }])
      expect(validEventData('hike_pic', d, NOW), JSON.stringify(d)).toBe(false);
    expect(newPicId(NOW)).toMatch(/^p[0-9a-z]{12}$/);
  });

  it('one slot a photo (the guest’s too); its removal expires as a hike’s', () => {
    expect(hikePicSlot(pic())).toBe('hike_pic|pmiqx0001ab');
    expect(eventSlot('hike_pic', 'G', 'G', pic(), NOW)).toBe('hike_pic|pmiqx0001ab');
    expect(guestMayWrite('hike_pic', pic())).toBe(true);
    expect(expiresKind('hike_pic', { rm: true })).toBe(true);
    expect(lateOp('hike_pic', pic({ id: newPicId(NOW - 70 * 86_400_000), at: NOW }), NOW)).toBe(true);
  });

  it('the book: never edited, removed by its sender alone, final; HPIC_MAX standing a person', () => {
    const b = new HikePicBook();
    expect(b.apply(row('A', pic())).v).toBe('append');
    expect(b.apply(row('A', pic({ at: NOW + 1, slug: 'other' }))).v).toBe('stale');
    expect(b.apply(row('B', { id: 'pmiqx0001ab', at: NOW + 2, rm: true })).v).toBe('forbidden');
    expect(b.apply(row('A', { id: 'pmiqx0002ab', at: NOW + 2, rm: true })).v).toBe('stale');
    expect(b.apply(row('A', { id: 'pmiqx0001ab', at: NOW + 2, rm: true })).v).toBe('append');
    expect(b.apply(row('A', pic({ at: NOW + 3 }))).v).toBe('stale');
    const c = new HikePicBook();
    for (let i = 0; i < HPIC_MAX; i++) expect(c.apply(row('A', pic({ id: `p${String(i).padStart(8, '0')}` }))).v).toBe('append');
    expect(c.apply(row('A', pic({ id: 'pzzzzzzzz' }))).v).toBe('full');
    expect(c.apply(row('B', pic({ id: 'pzzzzzzzz' }))).v).toBe('append');
  });

  it('the photos by trail, oldest first; the pictures they name', () => {
    const b = hikePicBookOf([row('A', pic({ id: 'p00000002', at: NOW + 5 })), row('B', pic({ id: 'p00000001', img: 'c'.repeat(32), th: 'd'.repeat(32) })), { ...row('G', pic({ id: 'p00000003', slug: 'x' })), queued: true },
      row('A', { id: 'p00000002', at: NOW + 6, rm: true })]);
    const m = hikePicsBySlug(b);
    expect(m.get('ono-yama')!.map((p) => [p.id, p.who])).toEqual([['p00000001', 'B']]);
    expect(m.get('x')![0]).toMatchObject({ who: 'G', queued: true });
    expect([...hikePicImgs(b)].sort()).toEqual([IMG, TH, 'c'.repeat(32), 'd'.repeat(32)].sort());
  });
});

describe('hike_cover', () => {
  it('a slug and a photo id, or null; one slot a slug', () => {
    for (const d of [{ slug: 'ono-yama', pic: 'pmiqx0001ab' }, { slug: 'u-hmhz3k2a1b2c', pic: null }]) expect([hikeCoverOf(d), validEventData('hike_cover', d, NOW)]).toEqual([d, true]);
    for (const d of [{ slug: 'ono-yama' }, { slug: 'ono-yama', pic: IMG }, { slug: 'ono-yama', pic: null, at: 1 }, { pic: null }]) expect(validEventData('hike_cover', d, NOW), JSON.stringify(d)).toBe(false);
    expect(hikeCoverSlot({ slug: 'ono-yama', pic: null })).toBe('hike_cover|ono-yama');
    expect(eventSlot('hike_cover', 'B', 'B', { slug: 'ono-yama', pic: null }, NOW)).toBe('hike_cover|ono-yama');
  });

  it('the card’s photo: the chosen while it stands, else the shipped one, else the oldest', () => {
    const covers = hikeCoversOf([{ slug: 'a', pic: 'p00000002' }, { slug: 'b', pic: 'p00000009' }, { slug: 'b', pic: null }]);
    expect([...covers]).toEqual([['a', 'p00000002']]);
    const pics = hikePicsBySlug(hikePicBookOf([row('A', pic({ id: 'p00000001', slug: 'a' })), row('A', pic({ id: 'p00000002', slug: 'a', at: NOW + 1 }))])).get('a');
    expect(coverPic(pics, covers.get('a'), true)?.id).toBe('p00000002');
    expect(coverPic(pics, 'p00000007', true)).toBeNull();
    expect(coverPic(pics, undefined, false)?.id).toBe('p00000001');
    expect(coverPic(undefined, undefined, false)).toBeNull();
  });

  it('the model keeps photos and covers, anyone’s, in server order', () => {
    let n = 0;
    const ev = (iso: string, who: Who, type: 'hike_pic' | 'hike_cover', data: object): EventRow => [iso, who, `e${++n}`, type, JSON.stringify(data)];
    const s = reduce({ metrics: [], events: [
      ev('2026-12-08T01:00:00.000Z', 'G', 'hike_pic', pic()),
      ev('2026-12-08T01:00:01.000Z', 'B', 'hike_cover', { slug: 'ono-yama', pic: 'pmiqx0001ab' }),
      ev('2026-12-08T01:00:02.000Z', 'B', 'hike_cover', { slug: 'ono-yama', pic: 7 })
    ] });
    expect(s.hikePic).toEqual([{ type: 'hike_pic', who: 'G', op: pic() }]);
    expect(s.hikeCovers).toEqual([{ slug: 'ono-yama', pic: 'pmiqx0001ab' }]);
  });
});
