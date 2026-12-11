// @ts-nocheck -- a plain browser module (three.js from the page's import map), not part of the app's build.
// The browser half of scripts/room-models.ts (docs/design.md "The tent"): loaded in the installed Chrome by Playwright,
// it turns one NH furniture model (Collada with PNG textures, the same files scripts/models.ts renders) into a plain
// glTF the tent loads at runtime. NH's materials are baked into one texture each, the way scripts/models-page.js
// shades them: _Alb (sRGB albedo), or _AlbGry (gray) × the material's _Grd gradient (its row the time of year: a
// furniture's summer row), times a little of the _Mix map's ambient occlusion (B), with the _OP opacity as the
// texture's alpha (cut out, or blended for glass); _Emi stays an emissive map (a lamp lit at night). No normal maps (a
// phone's room view doesn't need them and they'd double the bytes). The meshes are baked to the model's rest pose,
// merged per material, and written by three's GLTFExporter (its images as PNG: the Node half re-encodes them to WebP
// and gltfpack quantises and compresses the geometry).
import * as THREE from 'three';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bitmap, canvasOf, grdFor, linToSrgb, pixels, srgbToLin } from '/kit.js';

/** Never drawn: collision, placeholders, NH's shadow cards, the snow of a winter look. */
const HIDE = new Set(['mSoftMesh', 'mDummy', 'mShadow', 'mShadowShake', 'mChimneyhole', 'mWinterSnow']);
/** The occlusion's weight in the baked albedo (three applies an AO map to the ambient only: baked, it darkens all light). */
const AO = 0.35;

/** The textures each material's Collada effect samples, by the material's name → their files' stem (`mBody` for
 *  `mBody_Alb.png`): a material may sample another's (a tank's mLight samples mBody's, the frozen series' mReBody
 *  their mBody's), which its own name doesn't find. From the .dae's text: material → effect → its surfaces' images. */
async function samples(url) {
  const out = new Map();
  const r = await fetch(url);
  if (!r.ok) return out;
  const x = new DOMParser().parseFromString(await r.text(), 'application/xml');
  const files = new Map([...x.querySelectorAll('library_images > image')].map((im) => [im.getAttribute('id'), im.querySelector('init_from')?.textContent?.trim() ?? '']));
  for (const m of x.querySelectorAll('library_materials > material')) {
    const fx = x.getElementById((m.querySelector('instance_effect')?.getAttribute('url') ?? '').slice(1));
    const alb = [...(fx?.querySelectorAll('surface > init_from') ?? [])].map((i) => files.get(i.textContent.trim()) ?? '').find((f) => /_Alb(Gry)?\.png$/.test(f));
    if (alb) out.set(m.getAttribute('name') ?? m.getAttribute('id'), alb.replace(/_Alb(Gry)?\.png$/, ''));
  }
  return out;
}

/** One material baked: { mat, tex: px or 0, lit }; `own`: the stem of the textures its effect samples, when its name
 *  has none of its own. */
async function bake(name, files, o, own) {
  const has = (n, suffix) => files.some(([, list]) => list.includes(`${n}_${suffix}.png`));
  const stem = !has(name, 'Alb') && !has(name, 'AlbGry') && own ? own : name;
  const find = (suffix) => {
    for (const [folder, list] of files) if (list.includes(`${stem}_${suffix}.png`)) return `/src/${folder}/${stem}_${suffix}.png`;
    return null;
  };
  const allGrd = files.flatMap(([f, l]) => l.filter((x) => x.endsWith('_Grd.png')).map((x) => `/src/${f}/${x}`));
  const albU = find('Alb') || find('AlbGry');
  const gray = !find('Alb') && !!find('AlbGry');
  const grdU = gray || !albU ? grdFor(name, allGrd) : null;
  const [alb, mix, op, emi, grd] = await Promise.all([bitmap(albU), bitmap(find('Mix')), bitmap(find('OP')), bitmap(find('Emi')), bitmap(grdU)]);
  const glass = /Glass|Window/.test(name);
  const row = o.grdRow ?? 0.5;
  const grdPx = grd ? pixels(grd, grd.width, grd.height) : null;
  const grdAt = (u) => {
    const x = Math.min(grdPx.width - 1, Math.max(0, Math.round(u * (grdPx.width - 1))));
    const y = Math.min(grdPx.height - 1, Math.max(0, Math.round(row * (grdPx.height - 1))));
    const i = (y * grdPx.width + x) * 4;
    return [grdPx.data[i] / 255, grdPx.data[i + 1] / 255, grdPx.data[i + 2] / 255];
  };
  const std = { name, roughness: 1, metalness: 0, side: THREE.DoubleSide };
  if (name === 'mMyDesign') return { mat: new THREE.MeshStandardMaterial({ ...std, color: 0xede3cf }), tex: 0 };
  if (!alb && o.ice && grdPx && mix) return iceOf(std, mix, grdAt, o.maxTex);
  if (!alb) {
    // a gradient's colour (a painted part), or a glass pane (no texture at all)
    if (grdPx) {
      const [r, g, b] = grdAt(0.5);
      return { mat: new THREE.MeshStandardMaterial({ ...std, color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace) }), tex: 0 };
    }
    return { mat: new THREE.MeshStandardMaterial({ ...std, color: 0x6f8fa8, transparent: true, opacity: 0.55, depthWrite: false }), tex: 0 };
  }
  const s = Math.min(1, o.maxTex / Math.max(alb.width, alb.height));
  const w = Math.max(4, Math.round(alb.width * s)), h = Math.max(4, Math.round(alb.height * s));
  const a = pixels(alb, w, h), d = a.data;
  const m = mix ? pixels(mix, w, h).data : null;
  const p = op ? pixels(op, w, h).data : null;
  let cutout = false, blend = false;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    if (gray && grdPx) {
      const [gr, gg, gb] = grdAt(Math.min(0.99, Math.max(0.01, r)));
      // three: the gray albedo raw (no colour space) × the gradient in linear light, encoded to sRGB on output
      r = linToSrgb(r * srgbToLin(gr));
      g = linToSrgb(g * srgbToLin(gg));
      b = linToSrgb(b * srgbToLin(gb));
    }
    if (m) {
      const ao = 1 - AO * (1 - m[i + 2] / 255);
      r = linToSrgb(srgbToLin(r) * ao);
      g = linToSrgb(srgbToLin(g) * ao);
      b = linToSrgb(srgbToLin(b) * ao);
    }
    d[i] = Math.round(r * 255);
    d[i + 1] = Math.round(g * 255);
    d[i + 2] = Math.round(b * 255);
    // the opacity: the _OP map's (three's alphaMap reads green), else the albedo's own alpha
    const al = p ? p[i + 1] : d[i + 3];
    d[i + 3] = al;
    if (al < 250) (glass ? (blend = true) : (cutout = true));
  }
  const map = new THREE.CanvasTexture(canvasOf(a));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.flipY = true;
  const mat = new THREE.MeshStandardMaterial({
    ...std, map,
    ...(blend ? { transparent: true, depthWrite: false } : {}),
    ...(cutout && !blend ? { alphaTest: 0.45 } : {})
  });
  let lit = false;
  if (emi && (o.emissive ?? true)) {
    const es = Math.min(1, o.maxEmi / Math.max(emi.width, emi.height));
    const e = pixels(emi, Math.max(4, Math.round(emi.width * es)), Math.max(4, Math.round(emi.height * es)));
    let any = false;
    for (let i = 0; i < e.data.length; i += 4) if (e.data[i] + e.data[i + 1] + e.data[i + 2] > 30) { any = true; break; }
    if (any) {
      const em = new THREE.CanvasTexture(canvasOf(e));
      em.colorSpace = THREE.SRGBColorSpace;
      em.flipY = true;
      mat.emissiveMap = em;
      mat.emissive = new THREE.Color(0xffe2a8);
      lit = true;
    }
  }
  return { mat, tex: w, lit };
}

/** NH's ice (the Frozen series' `FtrIce…` pieces, `o.ice`): no albedo, its shade the gradient's row looked up by the
 *  _Mix map, its green the blocks' shade and its red the ice's crackle, its blue the occlusion as elsewhere. The row is
 *  a grey-teal NH's shader turns into lit, see-through ice; a Lambert room only has its lightness, so that picks a
 *  colour on ICE_RAMP (deep blue in the cracks to blue-white on the faces), with a faint cool glow of its own (ICE_GLOW:
 *  ice under the room's warm light still reads cold). Baked into a texture of the _Mix map's size. */
function iceOf(std, mix, grdAt, maxTex) {
  const s = Math.min(1, maxTex / Math.max(mix.width, mix.height));
  const w = Math.max(4, Math.round(mix.width * s)), h = Math.max(4, Math.round(mix.height * s));
  const a = pixels(mix, w, h), d = a.data;
  const [lo, hi] = [grdAt(ICE_LOW), grdAt(0.99)].map(([r, g, b]) => 0.3 * r + 0.55 * g + 0.15 * b);
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = grdAt(Math.min(0.99, ICE_LOW + (1 - ICE_LOW) * (ICE_SHADE * (d[i + 1] / 255) + (1 - ICE_SHADE) * (d[i] / 255))));
    const t = Math.min(1, Math.max(0, (0.3 * r + 0.55 * g + 0.15 * b - lo) / (hi - lo)));
    const ao = 1 - AO * (1 - d[i + 2] / 255);
    for (let k = 0; k < 3; k++) d[i + k] = Math.round(linToSrgb(srgbToLin(ICE_RAMP[0][k] + (ICE_RAMP[1][k] - ICE_RAMP[0][k]) * t) * ao) * 255);
    d[i + 3] = 255;
  }
  const map = new THREE.CanvasTexture(canvasOf(a));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.flipY = true;
  return { mat: new THREE.MeshStandardMaterial({ ...std, map, emissive: ICE_GLOW }), tex: w, lit: false };
}
/** The blocks' shade's share of the ice's colour (the rest its crackle), and the gradient's least used: its dark end
 *  is NH's shading of the ice's depth, which a lit room adds anyway (without it the ice read as grey marble). */
const ICE_SHADE = 0.6, ICE_LOW = 0.4;
/** The ice's colours (sRGB 0..1) from the row's darkest used to its lightest (nookipedia's Frozen icons: a pale
 *  cyan-white with blue cracks), and its glow (an emissive colour, no map: the room's Lambert keeps it). */
const ICE_RAMP = [[0.3, 0.6, 0.86], [0.88, 0.98, 1]];
const ICE_GLOW = new THREE.Color().setRGB(0.1, 0.2, 0.27, THREE.SRGBColorSpace);

const dae = new ColladaLoader();
const exporter = new GLTFExporter();

/** A mesh's triangles in the model's space at its rest pose: position, normal and uv only, never indexed. */
function plain(mesh) {
  mesh.updateWorldMatrix(true, false);
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const n = src.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < n; i++) {
    if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v);
    else v.fromBufferAttribute(src.attributes.position, i);
    v.applyMatrix4(mesh.matrixWorld);
    pos.set([v.x, v.y, v.z], i * 3);
    if (src.attributes.normal) {
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize();
      nrm.set([v.x, v.y, v.z], i * 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (src.attributes.normal) g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  else g.computeVertexNormals();
  g.setAttribute('uv', src.attributes.uv ? src.attributes.uv.clone() : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** A critter's tank (o.fit): NH's caught fish, bug or sea creature in its tank, bucket or cage. NH swims it there by its
 *  animation, which the files don't have: at its bind pose it pokes out (a fish along z, half under the floor). So when
 *  it does, it's turned side on (its long side across, as NH shows one) and fitted in the middle of its container's
 *  glass (its tank's mGlass, a bucket's where its water meets its pail, a cage's mGlassIn, else its body), a little
 *  under its middle, at most TANK_FILL of it each way. */
const TANK = new Set(['mBody', 'mGlass', 'mGlassBack', 'mGlassIn', 'mGlassOut', 'mWater', 'mLight']);
const TANK_FILL = 0.72;
function fitCritter(byKey) {
  const mat = (k) => k.split('|').pop();
  const box = (gs) => gs.reduce((b, g) => (g.computeBoundingBox(), b.union(g.boundingBox)), new THREE.Box3());
  const critter = [...byKey].filter(([k]) => !TANK.has(mat(k))).flatMap(([, gs]) => gs);
  const glass = [...byKey].filter(([k]) => mat(k) === 'mGlass' || mat(k) === 'mGlassIn').flatMap(([, gs]) => gs);
  const body = [...byKey].filter(([k]) => mat(k) === 'mBody').flatMap(([, gs]) => gs);
  // (a bucket's glass is its water over the pail: where the two meet)
  const both = glass.length && body.length ? box(glass).intersect(box(body)) : null;
  const into = both && !both.isEmpty() ? both : glass.length ? box(glass) : body.length ? box(body) : null;
  if (!critter.length || !into) return;
  const c = box(critter);
  if (into.containsBox(c)) return;
  const size = c.getSize(new THREE.Vector3()), room = into.getSize(new THREE.Vector3());
  const m = new THREE.Matrix4().makeTranslation(-(c.min.x + c.max.x) / 2, -(c.min.y + c.max.y) / 2, -(c.min.z + c.max.z) / 2);
  // side on: its longer side across (x), facing the room's front
  const turn = size.z > size.x;
  if (turn) m.premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
  const [sx, sz] = turn ? [size.z, size.x] : [size.x, size.z];
  const k = Math.min(1, (room.x * TANK_FILL) / sx, (room.y * TANK_FILL) / size.y, (room.z * TANK_FILL) / sz);
  m.premultiply(new THREE.Matrix4().makeScale(k, k, k));
  // (a little under the middle: seen from the room's camera above, the lid hides a tank's top)
  const mid = into.getCenter(new THREE.Vector3());
  m.premultiply(new THREE.Matrix4().makeTranslation(mid.x, into.min.y + room.y * 0.42, mid.z));
  for (const g of critter) g.applyMatrix4(m);
}

/** o: { parts: [{folder, dae}], files: [[folder, names]], maxTex, maxEmi, grdRow?, hide?, fit? } → the glTF (JSON, images
 *  as PNG data URIs), the bounds, triangles and materials. */
window.convert = async (o) => {
  const group = new THREE.Group();
  const sampled = new Map();
  for (const p of o.parts) {
    const c = await dae.loadAsync(`/src/${p.folder}/${p.dae}`);
    c.scene.traverse((n) => { if (n.isMesh) n.userData.folder = p.folder; });
    group.add(c.scene);
    sampled.set(p.folder, await samples(`/src/${p.folder}/${p.dae}`));
  }
  group.updateMatrixWorld(true);
  const meshes = [];
  group.traverse((n) => { if (n.isMesh) meshes.push(n); });
  const baked = new Map(), byKey = new Map();
  let tris = 0;
  for (const m of meshes) {
    const name = (Array.isArray(m.material) ? m.material[0] : m.material).name || (m.name || m.parent?.name || '').split('__').pop();
    if (HIDE.has(name) || (o.hide || []).some((h) => m.name.includes(h) || name === h)) continue;
    const key = `${m.userData.folder}|${name}`;
    if (!baked.has(key)) {
      const others = new Set(o.parts.map((q) => q.folder).filter((f) => f !== m.userData.folder));
      const files = [...o.files.filter(([f]) => !others.has(f)), ...o.files.filter(([f]) => others.has(f))];
      baked.set(key, await bake(name, files, o, sampled.get(m.userData.folder)?.get(name)));
    }
    const g = plain(m);
    tris += g.attributes.position.count / 3;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(g);
  }
  if (o.fit) fitCritter(byKey);
  const scene = new THREE.Scene();
  const box = new THREE.Box3();
  let lit = false;
  for (const [key, gs] of byKey) {
    const b = baked.get(key);
    const mesh = new THREE.Mesh(gs.length > 1 ? mergeGeometries(gs) : gs[0], b.mat);
    mesh.name = key.split('|').pop();
    mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox);
    if (b.lit) lit = true;
    scene.add(mesh);
  }
  const gltf = await exporter.parseAsync(scene, { binary: false, onlyVisible: true });
  return {
    gltf: JSON.stringify(gltf), box: [box.min.toArray(), box.max.toArray()], tris: Math.round(tris),
    mats: [...baked.keys()].map((k) => k.split('|').pop()), lit
  };
};

window.ready = true;
