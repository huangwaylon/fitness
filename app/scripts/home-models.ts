// NH's homes (docs/island-layout.md "Homes"): the campsite tent, the move-in tents and NH's modular houses (a wall, a
// roof and a door, each a style and a colour), from the game files the user supplied (the same `<Model>.Nin_NX_NVN`
// folders scripts/world3d-models.ts reads), converted its way (scripts/world3d-page.js: NH's materials baked into one
// WebP each; gltfpack quantises and meshopt-compresses) into static/room/homes/:
//   <family>.glb                    one per shape and material (a wall NA in brick, a roof NC thatched, a door's style
//                                   and shape): the geometry is the same in every colour, so it ships once, in its
//                                   first colour
//   <family>.<colour>.<mat>.webp    a colour's own baked albedo for each material that differs from the first's (then
//                                   npm run world3d-ktx2: its KTX2 made, the WebP into the fallbacks' packs)
//   picker.<hash>.webp              the picker's atlas (HomePicker.svelte): every colour's swatch (48 px, its main
//                                   material's albedo) and NH's own picker icons (72 px: the doors, the player house's
//                                   walls and roofs), indexed by src/lib/layout/homes-picker.json; a run's new cells
//                                   replace theirs in it, the rest are read back out of it
//   <family>-snow.glb               its winter look (--snow: the first colour with NH's settled snow, mWinterSnow,
//                                   drawn; the roofs, the tents, the first house's wall), the same textures (one KTX2 pack)
// plus src/lib/layout/homes.json: each family's bounds, triangles, KB, hash and colours (with the materials each
// swaps), `snow` its winter look's triangles, KB and hash, and a wall's doorway (its DoorModel0 joint: where the door family stands; a tent's own door is put there in its
// GLB). layout/homes.ts names them; components/world3d/home.ts puts them together.
//
// With --structures it converts the island's structures instead (NH's bridges, their shortest span, and its
// inclines), into static/room/structures/ and src/lib/layout/structures.json (world3d/structure.ts draws them).
//
// Usage (from app/): NH_MODELS=~/Downloads/Model npm run homes:models [-- --only=wall-na,door-simple]
//                    npm run homes:models -- --atlas    (the atlas alone, re-packed: no NH_MODELS)
//                    NH_MODELS=~/Downloads/Model npm run homes:models -- --snow [--only=roof-]   (the winter looks)
//                    NH_MODELS=~/Downloads/Model npm run homes:structures
// The model folder is untrusted input and never part of the repo: only the named folders' .dae and .png files are
// copied into a scratch dir (three.js reads them in the page; nothing in them is run). Needs Google Chrome
// (Playwright's channel 'chrome'), cwebp and dwebp.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SUFFIX } from './nh-folders.ts';
import { arg, copyFolder, cwebp, F, gltfpack, nhRoot, openConverterPage, SAFE, sha8, sha8File } from './nh.ts';

const APP = join(import.meta.dirname, '..');
const STRUCT = process.argv.includes('--structures');
/** Each family's winter look instead (`<family>-snow.glb`: its first colour with NH's settled snow, mWinterSnow, drawn;
 *  homes.json `snow`), for the families whose model has it. */
const SNOW = !STRUCT && process.argv.includes('--snow');
const OUT = join(APP, 'static', 'room', STRUCT ? 'structures' : 'homes');
const META = join(APP, 'src', 'lib', 'layout', STRUCT ? 'structures.json' : 'homes.json');
const only = (arg('only') ?? '').split(',').filter(Boolean);
const TRIS = 6000;

// ---- the picker's atlas ----
const PICKER = join(APP, 'src', 'lib', 'layout', 'homes-picker.json');
// (an icon drawn small reaches into what's beside it: each in a transparent gutter of PAD px)
const CELL = 48, ICON = 72, PAD = 2, COLS = 24;
interface Picker { file: string; w: number; h: number; cell: number; icon: number; pad: number; iconY: number; sw: Record<string, [number, string]>; icons: string[] }
type Px = { w: number; h: number; px: Buffer };
const decode = (file: string): Px => {
  const b = execFileSync('dwebp', ['-quiet', '-pam', file, '-o', '-'], { maxBuffer: 1 << 28 });
  const end = b.indexOf('ENDHDR\n') + 7, head = b.subarray(0, end).toString();
  return { w: +/WIDTH (\d+)/.exec(head)![1], h: +/HEIGHT (\d+)/.exec(head)![1], px: b.subarray(end) };
};
const crop = (img: Px, x: number, y: number, n: number): Px => {
  const px = Buffer.alloc(n * n * 4);
  for (let r = 0; r < n; r++) img.px.copy(px, r * n * 4, ((y + r) * img.w + x) * 4, ((y + r) * img.w + x + n) * 4);
  return { w: n, h: n, px };
};
/** The atlas re-packed: its cells as they stand, any `<family>.<colour>.swatch.webp` and `icon.<name>.webp` in `dirs`
 *  over them (those in OUT then deleted); one lossy WebP named by its hash, and its index. */
function packAtlas(dirs: string[]) {
  const cells = new Map<string, Px>();
  const old = existsSync(PICKER) ? (JSON.parse(readFileSync(PICKER, 'utf8')) as Picker) : null;
  if (old) {
    const img = decode(join(OUT, old.file)), cols = old.w / old.cell, step = old.icon + 2 * old.pad, icols = Math.floor(old.w / step);
    for (const [fam, [i0, cs]] of Object.entries(old.sw)) [...cs].forEach((c, k) => cells.set(`${fam}.${c}`, crop(img, ((i0 + k) % cols) * old.cell, Math.floor((i0 + k) / cols) * old.cell, old.cell)));
    old.icons.forEach((n, j) => cells.set(`icon.${n}`, crop(img, (j % icols) * step + old.pad, old.iconY + Math.floor(j / icols) * step + old.pad, old.icon)));
  }
  const loose: string[] = [];
  let fresh = 0;
  for (const d of dirs)
    for (const f of readdirSync(d)) {
      const m = /^(.+\.[A-J])\.swatch\.webp$/.exec(f) ?? /^(icon\..+)\.webp$/.exec(f);
      if (!m) continue;
      const img = decode(join(d, f));
      if (img.w !== img.h || img.w !== (m[1].startsWith('icon.') ? ICON : CELL)) throw new Error(`${f}: ${img.w}×${img.h}`);
      cells.set(m[1], img);
      fresh++;
      if (d === OUT) loose.push(join(d, f));
    }
  // (nothing new: left as it is, never re-encoded)
  if (!fresh) return console.log(`atlas ${old?.file ?? 'none'}: no new cells`);
  const sws = [...cells.keys()].filter((k) => !k.startsWith('icon.')).sort(), icons = [...cells.keys()].filter((k) => k.startsWith('icon.')).sort();
  const w = COLS * CELL, step = ICON + 2 * PAD, icols = Math.floor(w / step), iconY = Math.ceil(sws.length / COLS) * CELL, h = iconY + Math.ceil(icons.length / icols) * step;
  const px = Buffer.alloc(w * h * 4);
  const put = (img: Px, x: number, y: number) => {
    for (let r = 0; r < img.h; r++) img.px.copy(px, ((y + r) * w + x) * 4, r * img.w * 4, (r + 1) * img.w * 4);
  };
  const sw: Picker['sw'] = {};
  sws.forEach((k, i) => {
    const fam = k.slice(0, -2);
    (sw[fam] ??= [i, ''])[1] += k.slice(-1);
    put(cells.get(k)!, (i % COLS) * CELL, Math.floor(i / COLS) * CELL);
  });
  icons.forEach((k, j) => put(cells.get(k)!, (j % icols) * step + PAD, iconY + Math.floor(j / icols) * step + PAD));
  const tmp = mkdtempSync(join(tmpdir(), 'nh-picker-')), pam = join(tmp, 'a.pam'), webpOut = join(tmp, 'a.webp');
  writeFileSync(pam, Buffer.concat([Buffer.from(`P7\nWIDTH ${w}\nHEIGHT ${h}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`), px]));
  execFileSync('cwebp', ['-quiet', '-q', '80', '-alpha_q', '90', '-m', '6', pam, '-o', webpOut]);
  const bytes = readFileSync(webpOut), file = `picker.${sha8(bytes)}.webp`;
  writeFileSync(join(OUT, file), bytes);
  rmSync(tmp, { recursive: true, force: true });
  if (old && old.file !== file) rmSync(join(OUT, old.file), { force: true });
  for (const f of loose) rmSync(f);
  const index: Picker = { file, w, h, cell: CELL, icon: ICON, pad: PAD, iconY, sw, icons: icons.map((k) => k.slice(5)) };
  writeFileSync(PICKER, `{\n  "_": "scripts/home-models.ts: the picker's atlas (static/room/homes/<file>): each family's first swatch cell (${CELL} px, ${COLS} a row) and its colours in order, then NH's picker icons (${ICON} px in a ${PAD} px gutter, from iconY)",\n${Object.entries(index).map(([k, v]) => k === 'sw' ? `  "sw": {\n${Object.entries(sw).map(([f, e]) => `    ${JSON.stringify(f)}: ${JSON.stringify(e)}`).join(',\n')}\n  }` : `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
  console.log(`atlas ${file}: ${sws.length} swatches, ${icons.length} icons, ${w}×${h}, ${(bytes.length / 1024).toFixed(1)} KB`);
}
if (process.argv.includes('--atlas')) {
  packAtlas([OUT]);
  process.exit(0);
}

const ROOT = nhRoot('npm run homes:models');

/** A family: one shape in every colour (`colours`: the colour's letter → its folders, the first the GLB's). */
interface Family {
  name: string;
  kind: 'wall' | 'roof' | 'door' | 'tent' | 'bridge' | 'stairs';
  colours: [string, string[]][];
  maxTex: number;
}
const kebab = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
const folders = STRUCT ? [] : readdirSync(ROOT).filter((d) => d.endsWith(SUFFIX)).map((d) => d.slice(0, -SUFFIX.length)).filter((d) => SAFE.test(d) && d.startsWith('House'));
const fams = new Map<string, Family>();
const add = (name: string, kind: Family['kind'], colour: string, parts: string[], maxTex: number) => {
  const f = fams.get(name) ?? fams.set(name, { name, kind, colours: [], maxTex }).get(name)!;
  f.colours.push([colour, parts]);
};
for (const d of folders.sort()) {
  let m: RegExpExecArray | null;
  if ((m = /^HouseWall(N[A-D]|PA0[04])([A-Z][a-z]+)([A-J])$/.exec(d))) add(`wall-${m[1].toLowerCase()}-${kebab(m[2])}`, 'wall', m[3], [d], 256);
  else if ((m = /^HouseRoof(N[A-D]|PA0[04])([A-Z][a-z]+)([A-J])$/.exec(d))) add(`roof-${m[1].toLowerCase()}-${kebab(m[2])}`, 'roof', m[3], [d], 256);
  else if ((m = /^HouseDoor([A-Z][A-Za-z]*?)([A-J])([RS])$/.exec(d))) add(`door-${kebab(m[1])}-${m[3].toLowerCase()}`, 'door', m[2], [d], 128);
}
// the move-in tents: NA and NB are one tent in two colours; PA the player's own
if (!STRUCT) {
  for (const [c, t] of [['A', 'HouseTentNA'], ['B', 'HouseTentNB']] as const) add('tent-n', 'tent', c, [t, `${t}Door`], 512);
  add('tent-p', 'tent', 'A', ['HouseTentPA', 'HouseTentPADoor'], 512);
} else {
  // a part `<folder>:<dae>` when the model isn't named after its folder (a bridge's spans)
  for (const b of ['Stone', 'Wood', 'Log', 'Bricks', 'Red', 'Iron', 'Japanese', 'Suspension'])
    if (existsSync(join(ROOT, F(`Bridge${b}`)))) add(`bridge-${kebab(b === 'Bricks' ? 'Brick' : b)}`, 'bridge', 'A', [`Bridge${b}:Bridge${b}03`], 512);
  for (const sl of ['StoneStair', 'BrickStair', 'IronStair', 'WoodStair', 'Wood', 'Natural'])
    if (existsSync(join(ROOT, F(`Slope${sl}`)))) add(`stairs-${kebab(sl)}`, 'stairs', 'A', [`Slope${sl}`], 512);
}

const todo = [...fams.values()].filter((f) => !only.length || only.some((o) => f.name.startsWith(o)));
const scratch = mkdtempSync(join(tmpdir(), 'nh-homes-'));
const work = mkdtempSync(join(tmpdir(), 'nh-homes-out-'));
/** This run's picker cells (swatches and icons), packed into the atlas at the end. */
const cellDir = mkdtempSync(join(tmpdir(), 'nh-homes-cells-'));
const copy = (folder: string) => copyFolder(ROOT, scratch, folder);
const folderOf = (p: string) => p.split(':')[0];
const daeOf = (p: string) => `${p.split(':')[1] ?? p}.dae`;
for (const f of todo) for (const [, parts] of f.colours) for (const p of parts) copy(folderOf(p));
mkdirSync(OUT, { recursive: true });
mkdirSync(dirname(META), { recursive: true });

const PAGE = join(import.meta.dirname, 'world3d-page.js');

const { browser, page } = await openConverterPage(PAGE, { routes: { '/src/': scratch } });

interface GltfJson {
  buffers: { uri: string }[];
  images?: { uri?: string; mimeType?: string }[];
  textures?: { source?: number; extensions?: object }[];
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}
type Converted = { gltf: string; box: [number[], number[]]; tris: number; lit: boolean; door: number[] | null };
const convert = (f: Family, parts: string[], snow = false) => {
  const files = parts.map((p) => [F(folderOf(p)), readdirSync(join(scratch, F(folderOf(p))))]);
  return page.evaluate((o) => (window as unknown as { convert: (o: unknown) => Promise<Converted> }).convert(o), {
    parts: parts.map((p) => ({ folder: F(folderOf(p)), dae: daeOf(p) })), files, maxTex: f.maxTex, maxEmi: 128, snow
  });
};
/** A converted model written as `<name>.glb` (its images WebP, gltfpack'd, its materials kept apart: a colour swaps one
 *  by its name; simplified to `cap` triangles); its glTF and size. */
const writeGlb = (r: Converted, name: string, cap: number) => {
  const g = JSON.parse(r.gltf) as GltfJson;
  const dir = join(work, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const base = albedos(g);
  g.buffers.forEach((b, i) => {
    writeFileSync(join(dir, `b${i}.bin`), Buffer.from(b.uri.split(',')[1], 'base64'));
    b.uri = `b${i}.bin`;
  });
  (g.images ?? []).forEach((im, i) => {
    const png = join(dir, `i${i}.png`);
    writeFileSync(png, Buffer.from(im.uri!.split(',')[1], 'base64'));
    cwebp(png, join(dir, `i${i}.webp`), 80);
    im.uri = `i${i}.webp`;
    im.mimeType = 'image/webp';
  });
  if (g.images?.length) {
    for (const t of g.textures ?? []) {
      t.extensions = { EXT_texture_webp: { source: t.source } };
      delete t.source;
    }
    g.extensionsUsed = [...new Set([...(g.extensionsUsed ?? []), 'EXT_texture_webp'])];
    g.extensionsRequired = [...new Set([...(g.extensionsRequired ?? []), 'EXT_texture_webp'])];
  }
  writeFileSync(join(dir, 'm.gltf'), JSON.stringify(g));
  const out = join(OUT, `${name}.glb`);
  const si = r.tris > cap ? ['-si', (cap / r.tris).toFixed(3)] : [];
  gltfpack(['-i', join(dir, 'm.gltf'), '-o', out, '-cc', '-ce', 'ext', '-km', ...si]);
  return { base, dir, out, bytes: statSync(out).size };
};
/** Each material's base colour image (its data URI), by name. */
const albedos = (g: GltfJson): Map<string, string> => {
  const out = new Map<string, string>();
  for (const m of g.materials ?? []) {
    const t = m.pbrMetallicRoughness?.baseColorTexture?.index;
    const src = t !== undefined ? g.textures?.[t]?.source : undefined;
    const uri = src !== undefined ? g.images?.[src]?.uri : undefined;
    if (m.name && uri) out.set(m.name, uri);
  }
  return out;
};

interface Meta { kind: Family['kind']; min: number[]; max: number[]; tris: number; kb: number; v: string; lit?: 1; door?: number[]; colours: Record<string, string[]>; snow?: { tris: number; kb: number; v: string } }
const metas: Record<string, Meta> = existsSync(META) ? (JSON.parse(readFileSync(META, 'utf8')) as { families: Record<string, Meta> }).families : {};
let total = 0;
for (const f of todo) {
  const [[first, parts], ...rest] = f.colours;
  if (SNOW) {
    // (only a model with NH's snow in it; the other colours wear it too, their albedos swapped as in summer)
    if (!parts.some((p) => readFileSync(join(scratch, F(folderOf(p)), daeOf(p)), 'utf8').includes('mWinterSnow'))) continue;
    if (!metas[f.name]) throw new Error(`${f.name}: no summer model (convert it first)`);
    // the summer's triangles kept for the house: the winter's cut by the summer's share
    const [rs, r] = [await convert(f, parts), await convert(f, parts, true)];
    const cap = rs.tris > TRIS ? Math.round((r.tris * TRIS) / rs.tris) : r.tris, w = writeGlb(r, `${f.name}-snow`, cap);
    total += w.bytes;
    metas[f.name].snow = { tris: Math.min(r.tris, cap), kb: +(w.bytes / 1024).toFixed(1), v: sha8File(w.out) };
    console.log(`${f.name}-snow: ${(w.bytes / 1024).toFixed(1)} KB, ${r.tris} tris (summer ${rs.tris})`);
    continue;
  }
  const r = await convert(f, parts);
  const { base, dir, out } = writeGlb(r, f.name, TRIS);
  let bytes = statSync(out).size;
  const colours: Record<string, string[]> = { [first]: [] };
  // each colour's swatch for the picker's atlas (homes only): its main material's albedo (the wall's, the roof's, the
  // door's, the tent's), small
  const main = (m: Map<string, string>) => [...m.keys()].find((k) => /^m(Wall|Roof|Door|Tent)/.test(k)) ?? [...m.keys()][0];
  const swatch = (c: string, m: Map<string, string>) => {
    const k = main(m), uri = k && m.get(k);
    if (!uri || STRUCT) return;
    const png = join(dir, `sw-${c}.png`);
    writeFileSync(png, Buffer.from(uri.split(',')[1], 'base64'));
    execFileSync('cwebp', ['-quiet', '-q', '90', '-resize', String(CELL), String(CELL), png, '-o', join(cellDir, `${f.name}.${c}.swatch.webp`)]);
  };
  swatch(first, base);
  // each other colour: only its albedos that differ from the first's
  for (const [c, cparts] of rest) {
    const rc = await convert(f, cparts);
    const own = albedos(JSON.parse(rc.gltf) as GltfJson);
    swatch(c, own);
    colours[c] = [];
    for (const [mat, uri] of own) {
      if (base.get(mat) === uri) continue;
      const png = join(dir, `${c}-${mat}.png`), w = join(OUT, `${f.name}.${c}.${mat}.webp`);
      writeFileSync(png, Buffer.from(uri.split(',')[1], 'base64'));
      cwebp(png, w, 80);
      bytes += statSync(w).size;
      colours[c].push(mat);
    }
  }
  total += bytes;
  const v = sha8File(out);
  metas[f.name] = {
    kind: f.kind, min: r.box[0].map((n) => +n.toFixed(2)), max: r.box[1].map((n) => +n.toFixed(2)), tris: Math.min(r.tris, TRIS),
    kb: +(bytes / 1024).toFixed(1), v, ...(r.lit ? { lit: 1 as const } : {}), ...(f.kind === 'wall' && r.door ? { door: r.door } : {}), colours,
    // (its winter look kept: --snow makes it)
    ...(metas[f.name]?.snow ? { snow: metas[f.name].snow } : {})
  };
  console.log(`${f.name}: ${(bytes / 1024).toFixed(1)} KB (${f.colours.length} colours), ${r.tris} tris, box ${r.box[0].map((n) => n.toFixed(1))} … ${r.box[1].map((n) => n.toFixed(1))}`);
}
await browser.close();
// NH's own picker icons (its house-customising menu): each door's style and shape, the player house's walls and roofs
for (const n of STRUCT || SNOW ? [] : readdirSync(ROOT)) {
  const m = /^Layout_House(Door|Wall|Roof)Icon_House(?:Door([A-Z][A-Za-z]*?)A([RS])|(Wall|Roof)PA04([A-Z][a-z]+)A)\.Nin_NX_NVN$/.exec(n);
  if (!m) continue;
  const name = m[1] === 'Door' ? `icon.door-${kebab(m[2])}-${m[3].toLowerCase()}` : `icon.${m[4].toLowerCase()}-pa04-${kebab(m[5])}`;
  const src = join(ROOT, n), png = readdirSync(src).find((f) => /^[A-Za-z0-9_]+\.png$/.test(f));
  if (!png) continue;
  const tmp = join(scratch, `${name}.png`);
  cpSync(join(src, png), tmp);
  execFileSync('cwebp', ['-quiet', '-q', '90', '-resize', String(ICON), String(ICON), tmp, '-o', join(cellDir, `${name}.webp`)]);
}
if (!STRUCT && !SNOW) packAtlas([cellDir]);
const sorted = Object.fromEntries(Object.entries(metas).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(META, `{\n  "_": "scripts/home-models.ts${STRUCT ? ' --structures' : ''}: NH's ${STRUCT ? "bridges and inclines" : "homes' parts"} (bounds in model units, triangles, KB with the colours' textures, content hash, each colour's swapped materials)",\n  "families": {\n${Object.entries(sorted).map(([k, m]) => `    ${JSON.stringify(k)}: ${JSON.stringify(m)}`).join(',\n')}\n  }\n}\n`);
console.log(`${todo.length} families, ${(total / 1024 / 1024).toFixed(2)} MB`);
rmSync(scratch, { recursive: true, force: true });
rmSync(work, { recursive: true, force: true });
rmSync(cellDir, { recursive: true, force: true });
