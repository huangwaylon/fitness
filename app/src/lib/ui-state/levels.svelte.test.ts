import { describe, expect, it, vi } from 'vitest';
import { NavLevels, levelMotion } from './levels.svelte.ts';

type L = { k: 'trip' | 'day' | 'form'; name: string; dirty?: boolean };
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A scroller that remembers where it was sent. */
function scroller() {
  return { scrollTop: 0, scrollTo({ top }: { top: number }) { this.scrollTop = top; }, getBoundingClientRect: () => ({ top: 0 }) };
}
function levels(o: { ask?: (run: () => void) => void } = {}) {
  const sc = scroller();
  const l = new NavLevels<L>({ scroller: () => sc as unknown as Element, root: () => null, title: (x) => (x ? x.name : '旅行'), dirty: (x) => !!x.dirty, ...o });
  return { l, sc };
}

describe('NavLevels', () => {
  it('push and pop: depth for ‹, its name the level below’s, the motion’s direction', () => {
    const { l } = levels();
    expect([l.depth, l.title, l.under, l.dir]).toEqual([0, '旅行', undefined, 'none']);
    l.go({ k: 'trip', name: '沖縄' });
    expect([l.depth, l.title, l.under, l.dir]).toEqual([1, '沖縄', '旅行', 'push']);
    l.go({ k: 'day', name: '1日目' });
    expect([l.depth, l.title, l.under]).toEqual([2, '1日目', '沖縄']);
    l.back();
    expect([l.depth, l.title, l.under, l.dir]).toEqual([1, '沖縄', '旅行', 'pop']);
    l.back();
    l.back(); // (at the top level: nothing)
    expect([l.depth, l.top]).toEqual([0, null]);
  });

  it('a pop puts the level below back where it was scrolled', async () => {
    const { l, sc } = levels();
    sc.scrollTop = 420;
    l.go({ k: 'trip', name: '沖縄' });
    await settle();
    expect(sc.scrollTop).toBe(0); // (a new level from its top)
    sc.scrollTop = 90;
    l.go({ k: 'day', name: '1日目' });
    l.backTo(0);
    await settle();
    expect([l.depth, sc.scrollTop]).toEqual([0, 420]);
  });

  it('swap replaces the top in place (no motion); backOver goes back to just over a kind; reset to the top level', () => {
    const { l } = levels();
    l.go({ k: 'trip', name: '沖縄' });
    l.go({ k: 'day', name: '1日目' });
    l.swap({ k: 'form', name: '編集' });
    expect([l.depth, l.title, l.dir]).toEqual([2, '編集', 'none']);
    l.backOver((x) => x.k === 'trip');
    expect([l.depth, l.title]).toEqual([1, '沖縄']);
    expect(l.has((x) => x.k === 'trip')).toBe(true);
    l.reset();
    expect([l.depth, l.dir]).toEqual([0, 'none']);
  });

  it('‹ off a level with an unsaved draft asks first; 破棄する pops it', () => {
    let asked: (() => void) | null = null;
    const { l } = levels({ ask: (run) => (asked = run) });
    l.go({ k: 'trip', name: '沖縄' });
    l.go({ k: 'form', name: '編集', dirty: true });
    l.back();
    expect(l.depth).toBe(2);
    asked!();
    expect([l.depth, l.title]).toEqual([1, '沖縄']);
  });

  it('levelMotion: a push slides the new level in; a pop slides the top one out; else none', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const el = {} as Element;
    expect(levelMotion(el, { dir: 'push' }, { direction: 'in' }).duration).toBe(240);
    expect(levelMotion(el, { dir: 'push' }, { direction: 'out' }).duration).toBe(0);
    expect(levelMotion(el, { dir: 'pop' }, { direction: 'out' }).duration).toBe(200);
    expect(levelMotion(el, { dir: 'pop' }, { direction: 'in' }).duration).toBe(0);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(levelMotion(el, { dir: 'pop' }, { direction: 'out' }).css?.(0.5, 0.5)).toContain('translateX(0px)');
    vi.unstubAllGlobals();
  });
});
