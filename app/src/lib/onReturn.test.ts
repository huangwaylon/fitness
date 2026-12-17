// onReturn.ts: shown again (visible, or a pageshow from the back-forward cache; the load's own isn't one), back online while shown, a window focused while shown (asked for); none while hidden;
// the stop lets them all go.
import { afterEach, expect, test, vi } from 'vitest';
import { onHidden, onReturn, onShown } from './onReturn.ts';

afterEach(() => vi.unstubAllGlobals());

test('each return said by its why, only while shown; focus only when asked; stopped, none', () => {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const win = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  const got: string[] = [];
  const stop = onReturn((why) => got.push(why));
  const focused: string[] = [];
  const stopFocus = onReturn((why) => focused.push(why), { focus: true });
  const show = (persisted: boolean) => Object.assign(new Event('pageshow'), { persisted });
  win.dispatchEvent(show(false)); // the load's own: no return
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(show(true));
  win.dispatchEvent(new Event('online'));
  win.dispatchEvent(new Event('focus'));
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(show(true));
  win.dispatchEvent(new Event('online'));
  win.dispatchEvent(new Event('focus'));
  expect([got, focused]).toEqual([['shown', 'shown', 'online'], ['shown', 'shown', 'online', 'focus']]);
  doc.hidden = false;
  stop();
  stopFocus();
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('online'));
  win.dispatchEvent(new Event('focus'));
  expect([got.length, focused.length]).toEqual([3, 4]);
});

test('onHidden: a hide and a pagehide each call it (no argument), a show none; stopped, none; no page, nothing', () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const win = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  const got: unknown[][] = [];
  const stop = onHidden((...a: unknown[]) => void got.push(a));
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pagehide'));
  expect(got).toEqual([[], []]);
  stop();
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pagehide'));
  expect(got).toHaveLength(2);
  // (no document: the pagehide still; no window, nothing)
  vi.stubGlobal('document', undefined);
  const off = onHidden(() => got.push([]));
  win.dispatchEvent(new Event('pagehide'));
  expect(got).toHaveLength(3);
  off();
  vi.stubGlobal('addEventListener', undefined);
  expect(() => onHidden(() => got.push([]))()).not.toThrow();
});

test('onShown: visible again only (no pageshow, no online); stopped, none', () => {
  const doc = Object.assign(new EventTarget(), { hidden: true });
  const win = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  let n = 0;
  const stop = onShown(() => n++);
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  win.dispatchEvent(new Event('online'));
  expect(n).toBe(1);
  stop();
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(n).toBe(1);
});
