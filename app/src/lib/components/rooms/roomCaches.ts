// The rooms' model caches (world3d/modelCache.ts: the museum's, the tent's and the shop's furniture and shells), let go
// of when the app goes to the background (hidden, pagehide): iOS ends a large backgrounded PWA first, and the next
// open is a cold launch (docs/design.md "Frame rate"). Only what no room is drawing goes; a room come back to fetches
// and decodes its models again. The island's caches stay. `window.__roomCaches` (test hooks): each one's stats.
import { testHooks } from '#lib/ui-state/testMode.ts';

interface RoomCache {
  /** Every unused one `spare` doesn't keep evicted now. */
  drop(spare: (k: string) => boolean): void;
  stats(): { loaded: number; used: number; idle: number };
}

const caches = new Map<string, RoomCache>();

/** Every unused model of every room's cache let go of. */
function dropRoomCaches(): void {
  for (const c of caches.values()) c.drop(() => false);
}

/** `c` registered as a room's cache (by `name`): dropped as the app goes to the background. */
export function roomCache<T extends RoomCache>(name: string, c: T): T {
  if (!caches.size && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && dropRoomCaches());
    addEventListener('pagehide', dropRoomCaches);
    if (testHooks()) (window as unknown as { __roomCaches: () => Record<string, ReturnType<RoomCache['stats']>> }).__roomCaches = () => Object.fromEntries([...caches].map(([k, v]) => [k, v.stats()]));
  }
  caches.set(name, c);
  return c;
}
