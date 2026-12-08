// The viewer's stand-in (vite.pub.config.ts) for components/hiking/open.svelte.ts, the app's トレイル sheet opener: no
// sheet here (a trips share's hike day shows its map link instead: travel/Itinerary.svelte TRAIL_LINKS), and none of
// the app's stores, sync or sharing the sheet's chunk would bring into the viewer's build.
export const TRAIL_LINKS = false;
export const openTrail = (_slug: string): void => {};
