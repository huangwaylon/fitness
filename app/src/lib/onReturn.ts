// The app coming back, for a read on return (ボット's polls, お金's app and desk, the calendar's board): shown again
// (`shown`: visible again, or a page shown from the back/forward cache: pageshow persisted; the load's own isn't), back online
// while shown (`online`), and with `focus` a window focused again while shown (`focus`: a desk's browser window, whose
// tab stays visible behind another app's). Each caller keeps its own floor (a read not within N s of its last).
type Return = 'shown' | 'online' | 'focus';

/** `fn` called on each return; returns the stop. */
export function onReturn(fn: (why: Return) => void, o: { focus?: boolean } = {}): () => void {
  const shown = () => !document.hidden;
  const onVisible = () => shown() && fn('shown');
  // (a page back from the back-forward cache only: the load's own pageshow is no return, and a read that ended before it,
  // /gym's early one, was read again: csp.spec counted 2 of each)
  const onShow = (e: Event) => (e as PageTransitionEvent).persisted && onVisible();
  const onOnline = () => shown() && fn('online');
  const onFocus = () => shown() && fn('focus');
  document.addEventListener('visibilitychange', onVisible);
  globalThis.addEventListener?.('pageshow', onShow);
  globalThis.addEventListener?.('online', onOnline);
  if (o.focus) globalThis.addEventListener?.('focus', onFocus);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    globalThis.removeEventListener?.('pageshow', onShow);
    globalThis.removeEventListener?.('online', onOnline);
    globalThis.removeEventListener?.('focus', onFocus);
  };
}

/** `fn` each time the page is shown again (visible again only: not a bfcache pageshow, nor `online`, as onReturn's
 *  are); returns the stop. A room's frames run again (rooms/frameLoop.ts). */
export function onShown(fn: () => void): () => void {
  const f = () => void (!document.hidden && fn());
  document.addEventListener('visibilitychange', f);
  return () => document.removeEventListener('visibilitychange', f);
}

/** `fn` each time the page is hidden or left: hidden (an app switch, the phone locked: iOS may end a page in the
 *  background unseen) or pagehide (a navigation, the bfcache, a fast reload with no visibilitychange first). Both may
 *  come for one going: `fn` is each caller's to be safe twice. No window, nothing; no document, the pagehide only;
 *  returns the stop. */
export function onHidden(fn: () => void): () => void {
  if (typeof addEventListener !== 'function') return () => {};
  const vis = () => void (document.visibilityState === 'hidden' && fn());
  const gone = () => fn();
  const doc = typeof document !== 'undefined' ? document : null;
  addEventListener('pagehide', gone);
  doc?.addEventListener('visibilitychange', vis);
  return () => {
    removeEventListener('pagehide', gone);
    doc?.removeEventListener('visibilitychange', vis);
  };
}
