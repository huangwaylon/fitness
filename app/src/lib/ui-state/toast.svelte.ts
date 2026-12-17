// The one banner (an NH-style notification, or お金's plain one): its text, icon, optional undo, and its life. ToastHost
// renders `toasts.current` (in the layout, or inside the topmost open sheet).
import { untrack } from 'svelte';
import type { Who } from '#lib/types.ts';
import { localeNow, t, type Locale } from '#lib/i18n/index.ts';
import { inMemory } from '#lib/held.ts';
import { onHidden } from '#lib/onReturn.ts';

/** @internal (exported for the tests) */
export interface Toast {
  text: string;
  /** The language its text is in: its banner's `lang`, so VoiceOver reads it in it (an island banner over お金 in
   *  another language too). Its caller's (お金's: finance/source.ts finToast), else the one t() reads as it's shown. */
  lang: Locale;
  id: number;
  /** A button on the banner, e.g. 取り消す (undo). */
  action?: { label: string; run: () => void };
  /** Official reaction icon on the banner (`reactions/<id>`). */
  reaction?: string;
  /** Docked low, as an undo banner is, with no undo (a popup's confirmation: never over the level it lands on). */
  low?: boolean;
  /** A partner event: that person's villager on the left instead of しずえ. */
  person?: Who;
  /** A special character's words or gift (a visitor's line out of view): their head icon on the left (its file id: visitorRoles npcIcon). */
  npc?: string;
  /** What happened, for code that reacts to a banner (never match on the translated text). */
  code?: 'save-failed' | 'buy-refused' | 'farm-refused';
  /** The banner was paused (`null`) or resumed with `ms` left: keep the action's undo window in step (returns the ms granted). */
  hold?: (ms: number | null) => number;
  /** Sliding out; dropped right after (never left to a transition). */
  leaving?: boolean;
}

export type ToastOptions = Partial<Pick<Toast, 'lang'>> & Pick<Toast, 'action' | 'reaction' | 'person' | 'npc' | 'code' | 'hold' | 'low'>;

/** An undo's window: its banner's life, and how long the act it can take back is held before it is sent. */
export const UNDO_MS = 4000;
/** A name as the one-line banner quotes it: `n` characters at most (code points), a longer one cut with `…`. */
export const clipName = (s: string, n: number): string => ((cs) => (cs.length > n ? `${cs.slice(0, n - 1).join('')}…` : s))([...s]);
/** The banner's slide-out before it is dropped. @internal (exported for the tests) */
export const TOAST_OUT_MS = 200;
/** A notice that came while an undo showed waits for it to go; older than this by then, it is dropped. @internal (exported for the tests) */
export const WAIT_MAX_MS = 3000;
/** After hover/focus leaves, the banner stays at least this long. @internal (exported for the tests) */
export const RESUME_MIN_MS = 2000;

let seq = 0;

/** @internal (exported for the tests) */
export class Toasts {
  current = $state<Toast | null>(null);
  /** お金's screens up (`plainScope`, each its own count): every banner plain, no figure, no reaction, its type and
   *  colours お金's, at the foot (ui/Toast.svelte `plain`). */
  #plain = $state(0);
  get plain(): boolean {
    return this.#plain > 0;
  }
  /** While お金 shows (MoneyView, the /money page): call on mount, the returned function on unmount. */
  plainScope(): () => void {
    this.#plain++;
    let done = false;
    return () => void (done || ((done = true), this.#plain--));
  }
  #timer: ReturnType<typeof setTimeout> | null = null;
  #paused = false;
  /** The banner's action was taken (取り消す): what it held is back, so its `hold` is never called again (the hover or
   *  focus that held it, let go as the banner goes, a dismiss or a resume, would send or re-arm what was taken back). */
  #taken = false;
  #endsAt = 0;
  /** A notice (no button, not docked low, no code) held back while an undo shows: an incoming high-five never takes
   *  the 取り消す away. One slot, the newest. */
  #waiting: { text: string; ms: number; opts: ToastOptions; at: number } | null = null;

  show(text: string, ms = 2600, opts: ToastOptions = {}): void {
    // (untracked: a show() from an effect must not make it depend on the banner it sets, or it loops)
    const cur = untrack(() => this.current);
    const lang = opts.lang ?? localeNow();
    if (cur?.action && !cur.leaving && !opts.action && !opts.low && !opts.code) {
      this.#waiting = { text, ms, opts: { ...opts, lang }, at: Date.now() };
      return;
    }
    if (this.#paused) this.#hold(0); // its banner is gone, so its undo is too: send it
    const toast: Toast = { text, id: ++seq, ...opts, lang };
    const act = opts.action;
    if (act) {
      toast.action = {
        ...act,
        run: () => {
          if (this.current?.id === toast.id) this.#taken = true;
          act.run();
        }
      };
    }
    this.current = toast;
    this.#paused = false;
    this.#taken = false;
    this.#arm(toast, ms);
  }

  /** The banner's hold, while its action wasn't taken. */
  #hold(ms: number | null): number | undefined {
    return this.#taken ? undefined : this.current?.hold?.(ms);
  }

  #arm(toast: Toast, ms: number): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#endsAt = Date.now() + ms;
    this.#timer = setTimeout(() => this.#end(toast.id), ms);
  }

  /** Slide the banner out, then drop it (its undo window is over, so its held action goes out). */
  #end(id: number): void {
    if (this.current?.id !== id) return;
    this.current.leaving = true;
    this.#paused = false;
    this.#timer = setTimeout(() => {
      if (this.current?.id !== id) return;
      this.current = null;
      this.#next();
    }, TOAST_OUT_MS);
  }

  /** The notice that waited for the undo, if it is still fresh. */
  #next(): void {
    const w = this.#waiting;
    this.#waiting = null;
    if (w && Date.now() - w.at <= WAIT_MAX_MS) this.show(w.text, w.ms, w.opts);
  }

  /**
   * Hold the banner while it is hovered or focused (WCAG 2.2.1): its undo stays available as long
   * as the person is on it. With an undo it also holds back the send (the undo window is the banner's life).
   */
  pause(): void {
    const toast = this.current;
    if (!toast || toast.leaving || this.#paused) return;
    this.#paused = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    // With an undo the hold is capped (HOLD_MAX_MS, and before the week's lock): the banner ends when its send does.
    const granted = this.#hold(null);
    if (granted !== undefined) this.#timer = setTimeout(() => this.#end(toast.id), granted);
  }

  /** Resume after hover/focus leaves: at least 2 s more, so it never vanishes the moment you look away. */
  resume(): void {
    const toast = this.current;
    if (!toast || !this.#paused) return;
    this.#paused = false;
    const ms = Math.max(RESUME_MIN_MS, this.#endsAt - Date.now());
    const granted = this.#hold(ms);
    this.#arm(toast, granted === undefined ? ms : Math.min(ms, granted));
  }

  dismiss(): void {
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#paused) this.#hold(0); // dismissed while held: it's accepted, send it now
    this.#paused = false;
    this.current = null;
    this.#next();
  }
}

export const toasts = new Toasts();

// The page hiding: an act held in memory (held.ts heldFor) is done then, so its banner goes with its 取り消す (a queued
// act's stays: the queue keeps its window across a reload, store/live.ts).
function hidden(): void {
  const cur = untrack(() => toasts.current);
  if (cur?.hold && inMemory(cur.hold)) toasts.dismiss();
}
onHidden(hidden);

/**
 * The banner for an action held UNDO_MS: it names what was done and carries 取り消す (`world`: an act in the world, the
 * world's 「とりけす」: docs/design.md "Copy"); hovering, touching or focusing it holds both the banner and the send. A
 * refused action shows nothing here. `r` a plain function: an action done at once, its undo (nothing held).
 */
/** (a send's result as the banner reads it: store/backend.ts SendResult's) */
type Held = { ok: boolean; undo?: () => boolean; hold?: (ms: number | null) => number };
export function undoBanner(text: string, r: Held | (() => void), opts: { reaction?: string; world?: boolean } = {}): void {
  if (typeof r === 'function') {
    const f = r;
    r = { ok: true, undo: () => (f(), true) };
  }
  if (!r.ok) return;
  const undo = r.undo;
  toasts.show(text, UNDO_MS, {
    reaction: opts.reaction ?? 'pleased',
    hold: r.hold,
    ...(undo ? { action: { label: t(opts.world ? 'world.undo' : 'common.undo'), run: () => undo() } } : {})
  });
}
