// The on-screen keyboard (design.md "Small screens"), from `visualViewport`: what's left of the screen above it.
//
// iOS Safari never resizes the layout viewport for the keyboard (`100vh`, `dvh` and `position: fixed; bottom: 0` stay
// behind it; `interactive-widget` isn't supported), and what it does change misleads: measured in the iOS 26 simulator
// (WebKit, a 402 × 714 viewport, a textarea at the bottom of a fixed overlay focused):
//   innerHeight 714 → 377 (it follows the visual viewport), documentElement.clientHeight 714 (the layout viewport),
//   visualViewport.height 377, offsetTop 337 and scrollY 337 (iOS scrolls the page up to the field even under
//   `overflow: hidden`), the fixed overlay's rect top −337 (scrolled up out of sight with the page).
// So `innerHeight − vv.height − vv.offsetTop` (what this used to read) is −337 → 0 on iOS: "no keyboard". Instead:
//   - `top`, `height`: where a `position: fixed` box goes to fill exactly the visible part (style top / height).
//   - `bottom`: the layout viewport below it (a fixed box's `bottom`; 0 when iOS scrolled the page instead).
//   - `clientTop`: the visible part's top in getBoundingClientRect's px (pageTop − scrollY: 0 on iOS above, offsetTop
//     where the browser leaves the page alone), its foot `clientTop + height`.
//   - `keyboard`: the keyboard's height, its suggestions bar included (0 when none; a pinch zoom is not a keyboard).
// `keyboardInset.current` is reactive (one listener for everyone); `readKeyboardInset()` reads it once,
// `onKeyboardInset(fn)` calls back on each change (the keyboard coming and going, iOS's scroll, a rotation).
// `{@attach withKeyboardInset}` sets `--kb` (= bottom), `--kb-top` / `--kb-h` (top, height) and `[data-kb-open]` on a node and keeps a focused field above the keyboard (Sheet,
// the pair page, すごろく's screen): fields get `scroll-margin-bottom: --kb` (styles/theme.css); a `[data-kb-scroll]`
// ancestor (field + its button: the pair form, a dictation, すごろく's 聞こえた文) is kept in view as a whole; what
// scrolling can't bring up, lifting the node does (iOS doesn't move a fixed sheet's field above the keyboard itself).
import { createSubscriber } from 'svelte/reactivity';
import type { Attachment } from 'svelte/attachments';

interface KeyboardInset {
  top: number;
  height: number;
  bottom: number;
  clientTop: number;
  keyboard: number;
  /** A keyboard is up (taller than an accessory bar alone). */
  open: boolean;
}

/** Below this, a shrunk visual viewport is Safari's toolbars or a hardware keyboard's bar, not a keyboard. */
const OPEN_PX = 120;

export function readKeyboardInset(): KeyboardInset {
  if (typeof window === 'undefined') return { top: 0, height: 0, bottom: 0, clientTop: 0, keyboard: 0, open: false };
  const vv = window.visualViewport, layout = document.documentElement.clientHeight || innerHeight;
  if (!vv) return { top: 0, height: layout, bottom: 0, clientTop: 0, keyboard: 0, open: false };
  const top = Math.max(0, vv.offsetTop), height = vv.height;
  const keyboard = Math.max(0, Math.round(layout - height * (vv.scale || 1)));
  return {
    top, height, bottom: Math.max(0, Math.round(layout - top - height)), clientTop: (vv.pageTop ?? top) - (window.scrollY || 0),
    keyboard, open: keyboard >= OPEN_PX
  };
}

const fns = new Set<() => void>();
let bound = false;
function changed() {
  for (const fn of [...fns]) fn();
}
/** Calls `fn` on each change of the visible part; returns the unsubscribe. */
export function onKeyboardInset(fn: () => void): () => void {
  fns.add(fn);
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!bound && typeof window !== 'undefined') {
    bound = true;
    vv?.addEventListener('resize', changed);
    vv?.addEventListener('scroll', changed);
    window.addEventListener('resize', changed);
    window.addEventListener('scroll', changed, { passive: true });
  }
  return () => {
    fns.delete(fn);
    if (fns.size || !bound) return;
    bound = false;
    vv?.removeEventListener('resize', changed);
    vv?.removeEventListener('scroll', changed);
    window.removeEventListener('resize', changed);
    window.removeEventListener('scroll', changed);
  };
}

const subscribe = createSubscriber((update) => onKeyboardInset(update));
/** The visible part of the screen above the keyboard, reactive (in an effect, a $derived or the markup). */
export const keyboardInset = {
  get current(): KeyboardInset {
    subscribe();
    return readKeyboardInset();
  }
};

/** The lift a keyboard root needs (px, ≥ 0) so `box` (a client rect, measured with the root lifted by `lift`) sits
 *  `margin` above the keyboard, its top kept `margin` inside the visible part; 0 with no keyboard. Pure (the unit tests). @internal (exported for the tests) */
export function liftFor(box: { top: number; bottom: number }, lift: number, kb: Pick<KeyboardInset, 'clientTop' | 'height' | 'open'>, margin = 12): number {
  if (!kb.open) return 0;
  const want = lift + box.bottom + margin - (kb.clientTop + kb.height);
  const most = lift + box.top - (kb.clientTop + margin);
  return Math.max(0, Math.round(Math.min(want, most)));
}

/** The keyboard roots on the page (a field belongs to the innermost: a paper sheet opened inside English Study's). */
const roots = new WeakSet<Element>();
const rootOf = (el: Element) => {
  for (let n: Element | null = el; n; n = n.parentElement) if (roots.has(n)) return n;
  return null;
};

/** `--kb` on the node (the keyboard's cover of the layout viewport), and a focused field in it kept above the keyboard,
 *  on its focus and on each change of the keyboard: scrolled into view (its `[data-kb-scroll]` box, field + button, as
 *  a whole), and when its scrollers can't bring it up far enough (a lesson's title bar, video and controls fill most of
 *  what's left above the keyboard), the node itself lifted (`translate`) by the rest, until the keyboard goes down. */
export const withKeyboardInset: Attachment<HTMLElement> = (node) => {
  let lift = 0;
  const setLift = (px: number) => {
    if (px === lift) return;
    lift = px;
    node.style.translate = px ? `0 ${-px}px` : '';
  };
  /** The focused field when it's this root's, else null. */
  const field = () => {
    const el = document.activeElement as HTMLElement | null;
    return el?.matches('input, textarea, select') && rootOf(el) === node ? el : null;
  };
  const keep = (el: HTMLElement) => {
    const kb = readKeyboardInset();
    if (!kb.open) return setLift(0);
    const box = el.closest<HTMLElement>('[data-kb-scroll]') ?? el;
    if (liftFor(box.getBoundingClientRect(), 0, kb) > 0) box.scrollIntoView({ block: box === el ? 'nearest' : 'end', behavior: 'instant' });
    setLift(liftFor(box.getBoundingClientRect(), lift, kb));
  };
  const update = () => {
    const kb = readKeyboardInset();
    node.style.setProperty('--kb', `${kb.bottom}px`);
    // the visible part, and whether a keyboard is up (a whole-screen sheet fits itself to it: ui/Sheet)
    node.style.setProperty('--kb-top', `${kb.top}px`);
    node.style.setProperty('--kb-h', `${kb.height}px`);
    node.toggleAttribute('data-kb-open', kb.open);
    const el = field();
    if (el) keep(el);
    else if (!kb.open) setLift(0);
  };
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const focusin = (e: FocusEvent) => {
    const el = e.target as HTMLElement;
    if (!el.matches('input, textarea, select') || rootOf(el) !== node) return;
    // (once the keyboard is up; only while it's still the one focused: a row tapped meanwhile keeps its own scroll)
    const t = setTimeout(() => (timers.delete(t), field() === el && keep(el)), 300);
    timers.add(t);
  };
  roots.add(node);
  update();
  const off = onKeyboardInset(update);
  node.addEventListener('focusin', focusin);
  return () => {
    off();
    roots.delete(node);
    node.removeEventListener('focusin', focusin);
    for (const t of timers) clearTimeout(t);
    for (const v of ['--kb', '--kb-top', '--kb-h']) node.style.removeProperty(v);
    node.removeAttribute('data-kb-open');
    node.style.translate = '';
  };
};
