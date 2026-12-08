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
    const key = l.key;
    l.swap({ k: 'form', name: '編集' });
    expect([l.depth, l.title, l.dir, l.key]).toEqual([2, '編集', 'none', key]); // (the same {#key}: built in place)
    l.backOver((x) => x.k === 'trip');
    expect([l.depth, l.title]).toEqual([1, '沖縄']);
    expect(l.has((x) => x.k === 'trip')).toBe(true);
    l.reset();
    expect([l.depth, l.dir]).toEqual([0, 'none']);
  });

  it('the levels’ key: new on every push and pop, never one used before (a branch still sliding out never comes back)', () => {
    const { l } = levels();
    const seen = [l.key];
    l.go({ k: 'trip', name: '沖縄' });
    seen.push(l.key);
    l.back();
    seen.push(l.key);
    l.go({ k: 'trip', name: '沖縄' }); // (the same depth and kind again)
    seen.push(l.key);
    l.reset();
    seen.push(l.key);
    expect(new Set(seen).size).toBe(seen.length);
    l.reset(); // (already at the top level: kept)
    expect(l.key).toBe(seen.at(-1));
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
    vi.stubGlobal('getComputedStyle', (e: Fake) => ({ position: e.style.position || 'static', zIndex: 'auto' }));
    const el = fake().el as unknown as Element;
    expect(levelMotion(el, { dir: 'push' }, { direction: 'in' }).duration).toBe(240);
    expect(levelMotion(el, { dir: 'push' }, { direction: 'out' }).duration).toBe(0);
    expect(levelMotion(el, { dir: 'pop' }, { direction: 'out' }).duration).toBe(200);
    expect(levelMotion(el, { dir: 'pop' }, { direction: 'in' }).duration).toBe(0);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const reduced = levelMotion(el, { dir: 'pop' }, { direction: 'out' });
    expect([reduced.duration, reduced.css?.(0.5, 0.5)]).toEqual([120, 'transform: translateX(0px); opacity: 0.5']);
    vi.unstubAllGlobals();
  });

  it('a popped level is held from its first frame: out of the flow where it was, inert, aria-hidden, no taps', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('getComputedStyle', (e: Fake) => ({ position: e.style.position || 'static', zIndex: e.style.zIndex || 'auto' }));
    const { el, box, end } = fake();
    const m = levelMotion(el as unknown as Element, { dir: 'pop' }, { direction: 'out' });
    // (before any keyframe: Svelte starts those a frame later)
    expect([el.inert, el.attrs['aria-hidden'], el.style.pointerEvents, el.style.position, el.style.zIndex]).toEqual([true, 'true', 'none', 'absolute', '1']);
    expect([el.style.top, el.style.left, el.style.width, el.style.height]).toEqual(['40px', '0px', '300px', '500px']);
    expect(box.style.position).toBe('relative'); // (a static box made its containing block)
    expect(m.css?.(1, 0)).toBe('transform: translateX(0px); opacity: 1'); // (0 → 32px + fade, nothing else in the keyframes)
    expect(m.css?.(0, 1)).toBe('transform: translateX(32px); opacity: 0');
    end();
    expect(box.style.position).toBe(''); // (the box as it was once it's gone)
    // an outro turned round: live again
    const again = fake();
    levelMotion(again.el as unknown as Element, { dir: 'pop' }, { direction: 'out' });
    levelMotion(again.el as unknown as Element, { dir: 'none' }, { direction: 'in' });
    expect([again.el.attrs['aria-hidden'], again.el.style.position, again.el.style.pointerEvents, again.box.style.position]).toEqual([undefined, '', '', '']);
    // a push while one still slides out: that one gone at once, its box as it was
    const left = fake();
    levelMotion(left.el as unknown as Element, { dir: 'pop' }, { direction: 'out' });
    const next = fake(left.box);
    levelMotion(next.el as unknown as Element, { dir: 'push' }, { direction: 'in' });
    expect([left.box.children, left.box.style.position]).toEqual([[next.el], '']);
    vi.unstubAllGlobals();
  });
});

type Style = Record<string, string>;
type Fake = { style: Style };
/** A CSSStyleDeclaration's little: unset reads '', removeProperty by the dashed name. */
const style = (): Style => {
  const s: Style = {};
  const removeProperty = (p: string) => delete s[p.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())];
  return new Proxy(s, { get: (o, k: string) => (k === 'removeProperty' ? removeProperty : (o[k] ?? '')) });
};
/** A level 40px down its box (300 × 500), placed at the box's corner once absolute (no DOM in these tests). */
function fake(box = { style: style(), dataset: {} as Record<string, string>, children: [] as unknown[] }) {
  let onEnd = () => {};
  const el = {
    style: style(), dataset: {} as Record<string, string>, attrs: {} as Record<string, string>, inert: false, parentElement: box,
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    removeAttribute(k: string) { delete this.attrs[k]; },
    addEventListener(_: string, f: () => void) { onEnd = f; },
    remove() { box.children.splice(box.children.indexOf(this), 1); },
    getBoundingClientRect() { return this.style.position === 'absolute' && this.style.top === '0px' ? { top: 100, left: 20, width: 300, height: 500 } : { top: 140, left: 20, width: 300, height: 500 }; },
  };
  box.children.push(el);
  return { el, box, end: () => onEnd() };
}
