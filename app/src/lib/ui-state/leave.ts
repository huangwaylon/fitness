// The way out of a room or a route back to the island (docs/design.md "Navigation": no per-level history in the app,
// only no stray entries). Entered from the island in this document (a door, a tile), leaving is `history.back()`: the
// island's own entry again, so island → tent → out leaves history [/] and the system's back never re-enters the room.
// Else (opened by URL, a reload, a notification) it replaces the room's entry with the island's. `restore` runs once
// the island is back (the sheet it left from, reopened: 英語 on its remembered tab; module state, lazySheets kept).
// The app's one use of Kit's shallow history (`replaceUrl`: a one-time param stripped) lives here too (nav.test).
//   trackLeaves()  in AppShell's setup;   leave({ query, restore: () => english.show() })
import { afterNavigate, goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import { routeOf } from './paths.ts';

/** The entry under this one is the island's (entered from it, in this document). */
let islandBehind = false;
/** What to reopen once back on the island. */
let restore: (() => void) | null = null;

/** In AppShell's setup: which entry is under the one shown (a same-URL or shallow navigation never counts). */
export function trackLeaves(): void {
  afterNavigate((n) => {
    const from = n.from ? routeOf(n.from.url.pathname) : null, to = n.to ? routeOf(n.to.url.pathname) : null;
    if (from === to) return;
    islandBehind = from === '/' && to !== '/' && (n.type === 'link' || n.type === 'goto' || (n.type === 'popstate' && n.delta === 1));
    if (to === '/' && restore) {
      const r = restore;
      restore = null;
      r();
    }
  });
}

/** Back to the island: `history.back()` when it's the entry under this one, else the island in this one's place.
 *  `query`: the island's URL query when replacing (a room keeps the e2e's and the demo's params); `replace`: always in
 *  this one's place (/pair: reached by a replace, so the entry under it is whatever was before the island). @public (the
 *  rooms', the routes') */
export function leave({ query = '', restore: then, replace = false }: { query?: string; restore?: () => void; replace?: boolean } = {}): void {
  restore = then ?? null;
  if (islandBehind && !replace) history.back();
  else void goto(resolve('/') + (query ? `?${query.replace(/^\?/, '')}` : ''), { replace: true });
}

/** This entry's URL replaced, nothing navigated (a one-time param stripped: `?shell=cache`, a deep link's `?open=`). */
export function replaceUrl(url: string): Promise<void> {
  return goto(url, { replace: true, shallow: true, state: page.state });
}
