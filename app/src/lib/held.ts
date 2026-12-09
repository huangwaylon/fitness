// An act held in memory for its undo banner's 取り消す (no queue keeps it: an offline area's 削除, 共有's, a メモ's
// pick), done when its time is up; held while the banner is touched (ui-state/toast.svelte.ts undoBanner), never done
// once undone. The page hiding (pagehide, or hidden: iOS may end a page in the background unseen) does every act still
// held at once, so a delete never comes back after a reload (the banner goes with it: toast.svelte.ts). Imports
// nothing, so any folder may use it.

/** `undo` while held (false once done); `hold`, the banner touched or let go (`null`: as long as allowed, a minute;
 *  else `ms` from now; 0: done now), the ms granted (0 once done or undone). */
export type HeldAct = { ok: true; undo: () => boolean; hold: (ms: number | null) => number };
/** A held act's longest hold (its banner touched or focused). */
const HOLD_MAX_MS = 60_000;
/** The acts still held, each its hold → done now. */
const pending = new Map<HeldAct['hold'], () => void>();
/** Every heldFor's hold (the banner's, to tell an act held here from a queued one). */
const made = new WeakSet<HeldAct['hold']>();

/** `go` held `ms`, then done (once at most). */
export function heldFor(ms: number, go: () => void): HeldAct {
  let tm = setTimeout(() => now(), ms);
  const end = () => (clearTimeout(tm), pending.delete(hold));
  const now = () => (end(), go());
  const hold = (h: number | null): number => {
    if (!pending.has(hold)) return 0;
    if (h === 0) return (now(), 0);
    clearTimeout(tm);
    const g = h === null ? HOLD_MAX_MS : Math.min(h, HOLD_MAX_MS);
    tm = setTimeout(now, g);
    return g;
  };
  pending.set(hold, now);
  made.add(hold);
  return { ok: true, undo: () => pending.has(hold) && (end(), true), hold };
}

/** Whether a banner's `hold` is an act's held here. */
export const inMemory = (hold: HeldAct['hold']): boolean => made.has(hold);

function hidden(): void {
  for (const now of [...pending.values()]) now();
}
if (typeof addEventListener === 'function') {
  addEventListener('pagehide', hidden);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && hidden());
}
