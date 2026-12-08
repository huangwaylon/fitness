import { afterEach, describe, expect, it, vi } from 'vitest';
import { liftFor, withKeyboardInset } from './keyboardInset.svelte.ts';

// a 659 px screen, a 336 px keyboard: 323 px left above it
const kb = { clientTop: 0, height: 323, open: true };

describe('liftFor', () => {
  it('no lift with no keyboard, nor when the box is already above it', () => {
    expect(liftFor({ top: 500, bottom: 600 }, 0, { ...kb, open: false })).toBe(0);
    expect(liftFor({ top: 500, bottom: 600 }, 120, { ...kb, open: false })).toBe(0);
    expect(liftFor({ top: 100, bottom: 200 }, 0, kb)).toBe(0);
  });
  it('lifts the box to 12 px above the keyboard', () => {
    expect(liftFor({ top: 400, bottom: 500 }, 0, kb)).toBe(189);
    // measured lifted already: the same lift
    expect(liftFor({ top: 211, bottom: 311 }, 189, kb)).toBe(189);
  });
  it('lowers it when the box moved up (scrolled, the keyboard shorter), never below 0', () => {
    expect(liftFor({ top: 111, bottom: 211 }, 189, kb)).toBe(89);
    expect(liftFor({ top: 11, bottom: 111 }, 50, kb)).toBe(0);
  });
  it('a box taller than what is left keeps its top in sight', () => {
    expect(liftFor({ top: 400, bottom: 800 }, 0, kb)).toBe(388);
  });
  it('the visible part where the browser scrolled the page (clientTop)', () => {
    expect(liftFor({ top: 400, bottom: 500 }, 0, { clientTop: 100, height: 323, open: true })).toBe(89);
  });
});

describe('withKeyboardInset', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** An iPhone 15's 852 px layout viewport, the visual one `vv` (the keyboard's events through `fire`), a bare node. */
  function phone(vv: { offsetTop: number; height: number }) {
    const on = new Map<string, () => void>();
    const visualViewport = { ...vv, scale: 1, pageTop: vv.offsetTop, addEventListener: (k: string, f: () => void) => on.set(`vv.${k}`, f), removeEventListener: () => {} };
    vi.stubGlobal('window', { visualViewport, scrollY: vv.offsetTop, addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal('innerHeight', 852);
    vi.stubGlobal('document', { documentElement: { clientHeight: 852 }, activeElement: null });
    const props = new Map<string, string>(), attrs = new Set<string>();
    const node = {
      style: { setProperty: (k: string, v: string) => props.set(k, v), removeProperty: (k: string) => props.delete(k), translate: '' },
      toggleAttribute: (a: string, on: boolean) => (on ? attrs.add(a) : attrs.delete(a)),
      removeAttribute: (a: string) => attrs.delete(a),
      addEventListener: () => {}, removeEventListener: () => {}
    };
    return { node, props, attrs, visualViewport, fire: () => on.get('vv.resize')?.() };
  }
  it('the visible part on the node (--kb-top, --kb-h) and [data-kb-open] while a keyboard is up; all gone at the end', () => {
    const p = phone({ offsetTop: 0, height: 852 });
    const off = withKeyboardInset(p.node as unknown as HTMLElement) as () => void;
    expect([p.props.get('--kb'), p.props.get('--kb-top'), p.props.get('--kb-h'), p.attrs.has('data-kb-open')]).toEqual(['0px', '0px', '852px', false]);
    // the keyboard up (336 px), iOS scrolling the page 120 px under the sheet: the box to fill is 120 → 636
    Object.assign(p.visualViewport, { offsetTop: 120, pageTop: 120, height: 516 });
    p.fire();
    expect([p.props.get('--kb'), p.props.get('--kb-top'), p.props.get('--kb-h'), p.attrs.has('data-kb-open')]).toEqual(['216px', '120px', '516px', true]);
    off();
    expect([p.props.size, p.attrs.size]).toEqual([0, 0]);
  });
});
