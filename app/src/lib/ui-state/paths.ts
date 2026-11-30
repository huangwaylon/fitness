// App routes vs. URL paths: the app may live under a base path (BASE_PATH; at the root today).
import { resolve } from '$app/paths';

const BASE = resolve('/').replace(/\/$/, '');

/** URL pathname → app route ('/base/jar' → '/jar'). */
export function routeOf(pathname: string): string {
  return (pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname) || '/';
}

/** お金's own app (/money/, its own manifest and service worker: docs/finance.md), served bare like ジム. */
export const isMoney = (route: string): boolean => route === '/money' || route === '/money/';
/** A page served bare, for a phone without the app's key (共有リンク /s, the LINE menu's ジム /gym), or お金's own app. */
export const isBare = (route: string): boolean => route === '/s' || route === '/gym' || isMoney(route);
