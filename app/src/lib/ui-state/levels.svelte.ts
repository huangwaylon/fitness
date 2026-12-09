// A presentation's levels (docs/design.md "Navigation"; generalised from ごはん's food/levels.svelte.ts): the stack of
// what was pushed over the top level, and the push / pop that keeps where the one under it was scrolled and what
// opened it. NavBar reads it: ‹ shows only with a level below (`depth`), named after that one (`under`: 「〇〇に戻る」).
// A push focuses the new level's heading (NavBar's h2, tabindex -1) unless a field is being typed in; a pop scrolls the
// level below back to where it was and focuses what opened the one left (named by a selector: Safari never focuses a
// tapped button), else its heading. `dir` is the last move (push · pop · none) for its motion: `levelMotion`, a
// Svelte transition (push: in from 32 px, tokens.css --nav-shift, + fade 240 ms; pop: the top level leaves the same
// way in 200 ms over the one below, held where it was from its first frame: absolute, inert, aria-hidden; reduced
// motion a 120 ms crossfade).
// A level whose draft is unsaved (`dirty`) asks before ‹ throws it away (`ask`: the sheet's, ui/discard.svelte.ts
// askDiscard).
//   const levels = new NavLevels<Level>({ scroller: () => body, root: () => el, title: (l) => (l ? l.name : '旅行') });
//   <NavBar title={levels.title} depth={levels.depth} backTo={levels.under} onback={() => levels.back()} onclose={…} />
//   {#key levels.key}<div class="lvl" in:levelMotion={levels} out:levelMotion={levels}>…</div>{/key}
import { tick, untrack } from 'svelte';
import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

export type Motion = 'push' | 'pop' | 'none';

interface Options<L> {
  /** The scroller the levels share (each level's scroll kept for the way back). */
  scroller: () => Element | null | undefined;
  /** What the opener selectors and the headings are looked for in. */
  root: () => HTMLElement | null | undefined;
  /** A level's title (null: the top level's): the bar's title and ‹'s name for the one below. */
  title?: (l: L | null) => string;
  /** Any level left by hand (its banner goes with it). */
  leave?: () => void;
  /** The top level's draft unsaved: ‹ asks first (`ask`). */
  dirty?: (l: L) => boolean;
  /** Ask before `run` (the sheet's discard question). */
  ask?: (run: () => void) => void;
}

/** Under each level: where the one below was scrolled, what opened it and how far down the scroller's view that was. */
type Under = { top: number; focus: string | null; y: number | null };

/** Shown: neither display: none nor visibility: hidden (a KeptPane kept under another page holds its bar's heading). */
const visible = (el: Element) => (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) ?? (el as HTMLElement).offsetParent !== null;
const typing = () => typeof document === 'undefined' || (document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select, [contenteditable]'));

/** @public (the area packages' level machines) */
export class NavLevels<L> {
  stack = $state<L[]>([]);
  /** The last move, for its motion. */
  dir = $state<Motion>('none');
  readonly top = $derived(this.stack.at(-1) ?? null);
  /** How many levels are over the top level (NavBar `depth`). */
  readonly depth = $derived(this.stack.length);
  /** A key for the shown level's `{#key}`: new on every push and pop (not a swap), never one used before. Svelte brings
   *  back a branch still sliding out when its key comes back (a pop then a push inside 200 ms), with its old state: a
   *  key by depth or kind did that. */
  key = $state(0);
  /** (the keys given: written, never read reactively, so an effect that pushes or resets doesn't come to depend on the
   *  key it changes: that looped, effect_update_depth_exceeded) */
  #n = 0;
  #under: Under[] = [];
  readonly #o: Options<L>;

  constructor(o: Options<L>) {
    this.#o = o;
  }

  /** The shown level's title. */
  get title(): string {
    return this.#o.title?.(this.top) ?? '';
  }
  /** The title of the level ‹ goes back to (undefined at the top level). */
  get under(): string | undefined {
    if (!this.stack.length) return undefined;
    return this.#o.title?.(this.stack.at(-2) ?? null);
  }

  /** Push a level; `focus`: what opened it (a selector, found again once the level below is back). */
  go(l: L, focus: string | null = null): void {
    this.#o.leave?.();
    const sc = this.#o.scroller(), el = focus ? this.#o.root()?.querySelector(focus) : null;
    const y = sc && el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top : null;
    this.#under = [...this.#under.slice(0, this.stack.length), { top: sc?.scrollTop ?? 0, focus, y }];
    this.dir = 'push';
    this.key = ++this.#n;
    this.stack = [...this.stack, l];
    void tick().then(() => {
      this.#o.scroller()?.scrollTo({ top: 0 });
      if (!typing()) this.#heading()?.focus({ preventScroll: true });
    });
  }
  /** ‹: one level back (its unsaved draft asked about first). */
  back(): void {
    const top = this.top;
    if (top === null) return;
    const pop = () => (this.#o.leave?.(), this.backTo(this.stack.length - 1));
    if (this.#o.dirty?.(top) && this.#o.ask) this.#o.ask(pop);
    else pop();
  }
  /** Back to the level `n` deep (0: the top level), the focus on what opened the one left and that where it was on the
   *  screen though what's over it changed meanwhile; else where it was scrolled (`refocus` false: the caller's own
   *  focus, e.g. a search's field for the next food). */
  backTo(n: number, refocus = true): void {
    if (n >= this.stack.length) return;
    const was = this.#under[n];
    this.dir = 'pop';
    this.key = ++this.#n;
    this.stack = this.stack.slice(0, n);
    this.#under = this.#under.slice(0, n);
    if (!was) return;
    void tick().then(() => {
      const sc = this.#o.scroller(), el = refocus && was.focus ? this.#o.root()?.querySelector<HTMLElement>(was.focus) : null;
      const at = sc && el && was.y !== null ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - was.y : null;
      sc?.scrollTo({ top: at ?? was.top });
      if (!refocus) return;
      (el ?? this.#heading())?.focus({ preventScroll: true });
    });
  }
  /** Swap the level on top for another (an editor for the amount it goes on to). */
  swap(l: L): void {
    this.dir = 'none';
    this.stack = [...this.stack.slice(0, -1), l];
    void tick().then(() => this.#o.scroller()?.scrollTo({ top: 0 }));
  }
  /** Back to just over the first level `is` matches (none: the top level). */
  backOver(is: (l: L) => boolean): void {
    this.backTo(this.stack.findIndex(is) + 1);
  }
  find(is: (l: L) => boolean): L | undefined {
    return this.stack.find(is);
  }
  has(is: (l: L) => boolean): boolean {
    return this.stack.some(is);
  }
  /** To the top level at once (a new opening). */
  reset(): void {
    this.dir = 'none';
    if (untrack(() => this.stack.length)) this.key = ++this.#n;
    this.stack = [];
    this.#under = [];
  }

  /** The shown level's heading (its NavBar's h2). */
  #heading(): HTMLElement | undefined {
    const root = this.#o.root();
    return root ? [...root.querySelectorAll<HTMLElement>('h2[tabindex="-1"]')].find(visible) : undefined;
  }
}

/** The shown level's scroller in `root` (its levels `.lvl` boxes, direct children, each its `.sheet-scroll` inside): never
 *  a leaving one's, inert from its outro's start and first in the document, before the level that takes its place.
 *  (`:scope >`: a `.lvl` round `root`, すごろく's menu inside 英語's own level, matches any `.lvl` otherwise.) */
export const liveScroller = (root: Element | null | undefined): HTMLElement | null =>
  root?.querySelector<HTMLElement>(':scope > .lvl:not([inert]) .sheet-scroll') ?? null;

/** What a leaving level's hold sets inline (taken off again if its outro turns round). */
const HELD = ['position', 'top', 'left', 'width', 'height', 'margin', 'box-sizing', 'z-index', 'pointer-events'] as const;

/** A popped level from its outro's first frame, not only inside the keyframes (Svelte starts those a frame or more
 *  later, and the level sat in the flow beside the one below until then): out of the flow just where it was, over the
 *  one below (it pushes nothing down, nothing is measured under it), inert, hidden from VoiceOver and role locators,
 *  no taps. The level below is the only live one at once. */
function hold(el: HTMLElement): void {
  el.dataset.lvlOut = '';
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  el.style.pointerEvents = 'none';
  const cs = getComputedStyle(el);
  if (cs.zIndex === 'auto') el.style.zIndex = '1';
  if (cs.position === 'absolute' || cs.position === 'fixed') return; // (already over its box: 英語's levels, 旅行's trail)
  // (its box the one it's placed in, so it scrolls and clips with the levels; a static box made relative till it's gone)
  const box = el.parentElement;
  if (box && getComputedStyle(box).position === 'static') {
    box.style.position = 'relative';
    box.dataset.lvlBox = '';
  }
  el.addEventListener('outroend', () => unbox(box, el), { once: true });
  const was = el.getBoundingClientRect();
  Object.assign(el.style, { position: 'absolute', top: '0px', left: '0px', margin: '0px', boxSizing: 'border-box', width: `${was.width}px`, height: `${was.height}px` });
  const at = el.getBoundingClientRect();
  Object.assign(el.style, { top: `${was.top - at.top}px`, left: `${was.left - at.left}px` });
}
/** A box made relative for its leaving levels back as it was once none is left. */
function unbox(box: HTMLElement | null, el: HTMLElement): void {
  if (box?.dataset.lvlBox === undefined || [...box.children].some((c) => c !== el && (c as HTMLElement).dataset.lvlOut !== undefined)) return;
  delete box.dataset.lvlBox;
  box.style.removeProperty('position');
}
function release(el: HTMLElement): void {
  if (el.dataset.lvlOut === undefined) return;
  delete el.dataset.lvlOut;
  el.removeAttribute('aria-hidden');
  for (const p of HELD) el.style.removeProperty(p);
  unbox(el.parentElement, el);
}
/** A push while a popped level still slides out: that one gone at once (else two levels in the box, the one coming in
 *  under the one fading). Taken out of the document only: its outro plays on, unseen, and Svelte ends it as ever. */
function cut(el: HTMLElement): void {
  const box = el.parentElement;
  if (!box) return;
  for (const c of [...box.children]) if (c !== el && (c as HTMLElement).dataset.lvlOut !== undefined) c.remove();
  unbox(box, el);
}

/** A level's motion (a Svelte transition: `in:levelMotion={levels} out:levelMotion={levels}`): pushed, in from the right
 *  with a fade (a level popped just before gone at once); popped, the top one leaves to the right over the one below
 *  (held where it was from the first frame: out of the flow, inert, aria-hidden); else at once. */
export function levelMotion(node: Element, l: { dir: Motion }, { direction }: { direction: 'in' | 'out' | 'both' }): TransitionConfig {
  const el = node as HTMLElement;
  // (a level on its way out takes no tap, no Esc: its ‹ ✕ never the ones found while it fades)
  if (direction === 'out') el.inert = true;
  else release(el); // (an outro turned round: live again)
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shift = reduce ? 0 : 32;
  if (direction !== 'out' && l.dir === 'push') {
    cut(el);
    return { duration: reduce ? 120 : 240, easing: cubicOut, css: (t) => `transform: translateX(${(1 - t) * shift}px); opacity: ${t}` };
  }
  if (direction === 'out' && l.dir === 'pop') {
    hold(el);
    return { duration: reduce ? 120 : 200, css: (t) => `transform: translateX(${(1 - t) * shift}px); opacity: ${t}` };
  }
  return { duration: 0 };
}
