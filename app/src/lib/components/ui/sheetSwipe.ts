// A paper sheet's swipe down to dismiss (ui/Sheet, its own chunk: loaded as such a sheet opens): a drag from its grip
// (its title bar, `data-sheet-grip`; お金's grabber too) carries the sheet down with the finger; let go past a quarter of
// its height (or flicked), it is dismissed as ✕ (`dismiss`: false when the discard question stops it), and it sinks on
// from where the finger left it (Sheet's sink, ui/sheetGhost.ts, starts there; the closed dialog's transform cleared); else it springs back. The grips are
// `touch-action: none` (Sheet's CSS), so the page never scrolls under the drag; a control in the grip (✕, the verb)
// stays a tap.

/** How far down before it's a drag, not a tap (px). */
const SLOP = 4;
/** A flick: this fast (px/ms) past FLICK_MIN dismisses, short of the quarter. */
const FLICK = 0.6, FLICK_MIN = 48;

export function sheetSwipe(dlg: HTMLElement, dismiss: () => boolean): () => void {
  let drag: { id: number; y: number; at: number; t: number; v: number; claimed: boolean } | null = null;
  /** Dismissed: the sheet sinks on from where it is (the transform left to Sheet's close). */
  let gone = false;
  /** The click a drag ends on (a mouse's) goes nowhere; a new gesture clears it. */
  let eat = false;
  const eaten = (e: Event) => void (eat && ((eat = false), e.stopPropagation(), e.preventDefault()));

  const set = (dy: number, animate: boolean) => {
    dlg.style.transition = animate ? 'transform 200ms ease-out' : 'none';
    dlg.style.transform = dy ? `translateY(${dy}px)` : '';
  };
  function down(e: PointerEvent) {
    eat = false;
    gone = false;
    if (!e.isPrimary || e.button > 0 || !(e.target instanceof Element)) return;
    const grip = e.target.closest('[data-sheet-grip], [data-sheet-grabber]');
    if (!grip || grip.closest('dialog') !== dlg || e.target.closest('button, a, input, select, textarea, label')) return;
    drag = { id: e.pointerId, y: e.clientY, at: 0, t: e.timeStamp, v: 0, claimed: false };
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = Math.max(0, e.clientY - drag.y);
    if (!drag.claimed) {
      if (dy <= SLOP) return;
      drag.claimed = true;
      try {
        dlg.setPointerCapture(e.pointerId);
      } catch {
        /* (a synthetic pointer) */
      }
    }
    e.preventDefault();
    const dt = Math.max(1, e.timeStamp - drag.t);
    drag.v = (dy - drag.at) / dt;
    drag.at = dy;
    drag.t = e.timeStamp;
    set(dy, false);
  }
  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.claimed) return;
    eat = true;
    const far = d.at > dlg.getBoundingClientRect().height / 4 || (d.at > FLICK_MIN && d.v > FLICK);
    if (e.type === 'pointerup' && far && dismiss()) gone = true;
    else set(0, true);
  }

  dlg.addEventListener('pointerdown', down);
  dlg.addEventListener('pointermove', move, { passive: false });
  dlg.addEventListener('pointerup', up);
  dlg.addEventListener('pointercancel', up);
  dlg.addEventListener('click', eaten, true);
  return () => {
    dlg.removeEventListener('click', eaten, true);
    dlg.removeEventListener('pointerdown', down);
    dlg.removeEventListener('pointermove', move);
    dlg.removeEventListener('pointerup', up);
    dlg.removeEventListener('pointercancel', up);
    if (!gone) set(0, false);
  };
}
