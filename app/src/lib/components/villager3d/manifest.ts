// Which villagers have a 3D model (villagers.json, scripts/villagers3d-models.ts) and where it is: under /room/ (the
// service worker caches it on first use, never at install), its content hash in the address.
import MANIFEST from './villagers.json' with { type: 'json' };

/** A villager's row as the app reads it: its height (model units) and content hash (the build drops its KB and
 *  triangles: vite.config.ts SLIM_TABLES). */
interface Entry {
  h: number;
  v: string;
}
const M = MANIFEST as { villagers: Record<string, Entry>; none: Record<string, string> };

export const has3d = (id: string): boolean => id in M.villagers;

/** The GLB's address in `dir` (the site's room/villagers3d/: $app/paths asset), or null when it has none. */
export function url3d(id: string, dir: string): string | null {
  const e = M.villagers[id];
  return e ? `${dir.replace(/\/?$/, '/')}${id}.glb?v=${e.v}` : null;
}

/** How tall its model stands (u: its height at rest by villager3d.ts VILLAGER_S, 5.4 u a model unit), or 0 when it has
 *  none: a visitor's tap area and room (island/visitor.svelte.ts). */
export const tall3d = (id: string): number => Math.round((M.villagers[id]?.h ?? 0) * 5.4);
