// The tent's models as loaded (engine.ts): the furniture by item (its own file, or cut from its pack) as the rooms'
// Lambert, a lid or a moving part split out once; the buildings' insides (Shell). Both kept page-wide
// (world3d/modelCache.ts), so a room come back to builds at once; let go of in the background (rooms/roomCaches.ts).
import { DoubleSide, MeshLambertMaterial, type Mesh, type MeshLambertMaterialParameters, type MeshStandardMaterial } from 'three';
import { ITEMS, modelBytes, modelUrl } from './items.ts';
import { LIDS, PARTS, splitLid, splitPart } from './lid.ts';
import { modelCache } from '../world3d/modelCache.ts';
import { roomCache } from '../rooms/roomCaches.ts';
import { glbLoader } from '../world3d/gltf.ts';

/** The furniture as loaded, by item, kept across the rooms' visits (world3d/modelCache.ts: where every one of the 440
 *  ever shown stayed for the page's life), the MODEL_KEEP last used of those no room uses. */
const MODEL_KEEP = 48;
/** A piece's model: its own file, or cut from its pack (items.ts modelBytes: the packed rest of NH's catalogue). */
const loadPiece = async (code: string) => {
  if (!ITEMS[code]?.pk) return glbLoader({ plain: true }).loadAsync(modelUrl(code));
  const b = await modelBytes(code);
  if (!b) throw new Error(`tent: no pack for ${code}`);
  return glbLoader({ plain: true }).parseAsync(b, '');
};
/** A model's standard material as a room's Lambert: its map, colour, cut-out, side, see-through and depth write, as the
 *  model has them, `more` on top. (Not blank.ts nhLambert: the island's forces opaque and makes its own glow; a room
 *  keeps a model's own see-through, depth write and lamp.) */
const roomLambert = (x: MeshStandardMaterial, more: MeshLambertMaterialParameters = {}): MeshLambertMaterial =>
  new MeshLambertMaterial({ name: x.name, map: x.map, color: x.color, alphaTest: x.alphaTest, side: x.side, transparent: x.transparent, opacity: x.opacity, depthWrite: x.depthWrite, ...more });
export const furniture = roomCache('furniture', modelCache(MODEL_KEEP, (code) => loadPiece(code).then((g) => {
  g.scene.traverse((n) => {
    const m = n as Mesh;
    if (!m.isMesh) return;
    m.castShadow = !ITEMS[code]?.rug;
    m.receiveShadow = true;
    // Lambert, as the museum's and the island's are (the models' own are standard, rough 1, metal 0: the same light
    // but a faint sheen; their programs ~3× the size, the room's first entry a long compile): a lamp's glow off
    // till it's switched on (lights)
    const lam = (x: MeshStandardMaterial) => {
      const l = roomLambert(x, {
        emissive: x.emissive, emissiveMap: x.emissiveMap, emissiveIntensity: x.emissiveMap ? 0 : x.emissiveIntensity,
        // a rug lies on the floor: drawn over it, never fighting it
        ...(ITEMS[code]?.rug ? { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } : {})
      });
      x.dispose();
      return l;
    };
    m.material = Array.isArray(m.material) ? (m.material as MeshStandardMaterial[]).map(lam) : lam(m.material as MeshStandardMaterial);
  });
  // a lid of its own (lid.ts): cut out once, under its hinge, the clones sharing it
  if (LIDS[code]) splitLid(g.scene, LIDS[code]);
  // (a part a use moves: the bench's bar, the stall's door, a canopy: lid.ts PARTS, tent/uses.ts)
  if (PARTS[code]) splitPart(g.scene, PARTS[code]);
  return g;
}), 'tent: model'));

/** NH's standard material as the rooms' Lambert (as the furniture's: `furniture`). A see-through two-sided one (the
 *  shop's window panes: flat, nothing of their own behind them) drawn in one pass: one program and one draw, not
 *  three's two (back, then front). */
export const toLambert = (x: MeshStandardMaterial): MeshLambertMaterial => roomLambert(x, { forceSinglePass: x.transparent && x.side === DoubleSide });
/** The buildings' insides (Shell) as loaded, kept page-wide: the shop comes back with no fetch or decode. */
export const shells = roomCache('shells', modelCache(1, (url) => glbLoader({ plain: true }).loadAsync(url), 'tent: shell'));
