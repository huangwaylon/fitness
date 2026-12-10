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
  // /gym's early one, was read again: the macOS hunt's csp.spec counted 2 of each, 12-10)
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
