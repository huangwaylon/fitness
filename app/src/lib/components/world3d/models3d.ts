// Every model the 3D island can load (static/room/world3d/<name>.glb): NH's converted art (assets.json) and the POC's
// own (models.json: the tinted flowers), with their bounds (model units), triangles and content hash (the `?v=`).
import W3D from './models.json' with { type: 'json' };
import { ASSET_MODELS, assetFor, type AssetKey, type AssetModel } from './assets.ts';
import { PROC, PROC_BOUNDS } from './proc3d.ts';

export const MODELS: Record<string, AssetModel> = { ...(W3D.models as Record<string, AssetModel>), ...ASSET_MODELS, ...PROC_BOUNDS };

/** An art key's model: NH's (assets.json, its winter look in winter) or the island's own (proc3d.ts), or null. */
export const keyModel = (key: string, winter = false): AssetKey | null => assetFor(key, winter) ?? PROC[key] ?? null;

/** A model's bounds, or null when there's no such model. */
export const modelBounds = (name: string): AssetModel | null => MODELS[name] ?? null;

/** The site's folder `dir` (`room/world3d/`, `room/homes/`…) as an absolute URL. */
export const siteDir = (dir: string): string => new URL(dir, new URL(document.baseURI)).href;

/** The file a model is in (static/room/world3d/<name>.glb; a pack's member, assets.json `pack`: its pack's), `?v=` its
 *  content hash. */
export const modelUrl = (name: string): string => `${siteDir('room/world3d/')}${MODELS[name]?.pack ?? name}.glb?v=${MODELS[name]?.v ?? 0}`;

/** A family's model (a home's part, a structure) in the folder `base` (a URL), `?v=` its hash `v`. */
export const familyUrl = (base: string, family: string, v: string | number | undefined): string => `${base}${family}.glb?v=${v ?? 0}`;
