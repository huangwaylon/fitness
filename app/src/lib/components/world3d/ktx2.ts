// The island's model textures as GPU-compressed KTX2: a GLTFLoader plugin that draws an
// embedded WebP from its KTX2 (in its model's pack, static/room/tex/<id>.ktx2p: scripts/world3d-ktx2.ts) transcoded for this GPU
// (ktx2Format.ts: ASTC on an iPhone, a quarter of the WebP's RGBA in GPU memory, no decode, no mipmap pass). A warm
// start reads the transcoded mip levels from IndexedDB (texCache.ts): no fetch, no transcoder. A miss fetches the
// KTX2 (the service worker keeps it under /room/) and transcodes it in a worker (ktx2.worker.ts, three's Basis
// transcoder: its wasm from static/room/basis/, fetched on the first miss only). Anything amiss, and the model's own
// WebP is drawn, as before the plugin: from the WebP fallbacks' packs (room/tex/webp-*.pak, ~1 MB each, their index
// fetched on the first fallback only: fallbackWebp). The loose WebPs the models wear (a home's other colours, in those
// packs too; a player's face and garments, from their own packs: loadTexture, textureFrom) likewise.
import { ClampToEdgeWrapping, CompressedTexture, LinearFilter, LinearMipmapLinearFilter, MirroredRepeatWrapping, NearestFilter, RGBAFormat, RGBA_ASTC_4x4_Format, RGBA_BPTC_Format, RGBA_ETC2_EAC_Format, RGBA_S3TC_DXT5_Format, RGB_ETC2_Format, RGB_S3TC_DXT1_Format, RepeatWrapping, TextureLoader, UnsignedByteType, type CompressedPixelFormat, type PixelFormat, type Texture, type WebGLRenderer } from 'three';
import type { GLTFLoader, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import meta from './ktx2.json';
import { pickTarget, type Target, type Transcoded } from './ktx2Format.ts';
import type { Answer, Ask } from './ktx2.worker.ts';
import { hasTex, readTex, writeTex } from './texCache.ts';
import { texHash, texKey, type GlbImage } from './texHash.ts';
import { entries, packId } from './ktx2Pack.ts';
import { fetchBytes } from './fetchBytes.ts';
import { quiet, swallowed } from '#lib/quiet.ts';
import { PackStore } from '#lib/packStore.ts';
import { warmToo } from '#lib/ui-state/swLate.ts';

/** Bumped when what's kept changes shape or meaning (the encoder's settings and the transcoder are in the key anyway). */
const TEX_V = 1;
/** The encoder's settings' hash. */
const ENC = texHash(new TextEncoder().encode(meta.enc));
/** The cache's key prefix: this pipeline's (texCache.ts lets another's go). */
const PIPE = `${TEX_V}.${ENC}.${meta.wasm}.`;
/** The embedded textures capped smaller than their WebP (texHash.ts texKey). */
const CAPS: Partial<Record<string, number>> = meta.caps;
/** `path` under the site. */
const site = (path: string) => new URL(path, new URL(document.baseURI)).href;
/** The transcoder's worker is let go of as the page hides, or this long after its last answer (ms): its wasm's memory
 *  back. It was 10 s: a critter's texture each minute or so made the worker and fetched its 527 KB wasm again each time
 *  (perf review 12-07). */
const IDLE_MS = 300_000;

const FORMATS: Record<Target, [PixelFormat | CompressedPixelFormat, PixelFormat | CompressedPixelFormat]> = {
  etc: [RGB_ETC2_Format, RGBA_ETC2_EAC_Format],
  astc: [RGBA_ASTC_4x4_Format, RGBA_ASTC_4x4_Format],
  bptc: [RGBA_BPTC_Format, RGBA_BPTC_Format],
  dxt: [RGB_S3TC_DXT1_Format, RGBA_S3TC_DXT5_Format],
  rgba: [RGBAFormat, RGBAFormat]
};

/** This page's GPU format (set by the first renderer: ktx2Target), or null: the plugin stands aside. */
let target: Target | null = null;
/** Whether a renderer said the format yet (ktx2Target). */
let said = false;
/** The island's renderer takes KTX2 textures (`on` false: `?ktx2=0`, the WebPs as before, for an A/B). The cache is
 *  opened now, ahead of the models' textures; none kept (a first launch, a new pipeline), the transcoder starts too,
 *  while the models download. */
export function ktx2Target(r: Pick<WebGLRenderer, 'extensions'>, on = true): void {
  said = true;
  target = on ? pickTarget((e) => r.extensions.has(e)) : null;
  ktx2Stats.target = target;
  if (target && !worker) void hasTex(PIPE).then((kept) => kept || post());
}

/** Every renderer (stage.ts makeRenderer): the format said if none was yet, so a room reached by a reload or a link
 *  (the shop, the tent, the museum: no island renderer made) draws its players and villagers from their KTX2s too, not
 *  their WebPs (the players' 757 KB webp pack); the island's own ktx2Target after it has the last word. */
export function ktx2Default(r: Pick<WebGLRenderer, 'extensions'>): void {
  if (!said) ktx2Target(r);
}

// ---- the transcoder's worker: made on the first miss (or ahead, on a first launch), let go of hidden or long idle ----
let worker: Worker | null = null, idle: ReturnType<typeof setTimeout> | 0 = 0, stall: ReturnType<typeof setTimeout> | 0 = 0, seq = 0;
/** The page's hide stops the worker (listened for from its first making), once nothing's asked of it (a texture asked
 *  for as it hid still has its answer: the worker stops after it). */
let hideStops = false;
const offHidden = () => document.hidden && !asks.size && stop();
/** The worker failed (an error, or silent past STALL_MS): misses draw their WebPs from then on. */
let broken = false;
const asks = new Map<number, (t: Transcoded | null) => void>();
/** Waiting this long (ms) for the worker's next answer, it's given up on. */
const STALL_MS = 8000;
const fail = () => {
  if (!broken) swallowed('ktx2.off');
  broken = ktx2Stats.off = true;
  stop();
};
/** To the worker (made if need be): a file to transcode, or with none its transcoder loaded (no answer). */
function post(buf?: ArrayBuffer, t?: Target, ok?: (t: Transcoded | null) => void) {
  if (!worker) {
    worker = new Worker(new URL('./ktx2.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      asks.get(data.id)?.(data.tex);
      asks.delete(data.id);
      clearTimeout(stall);
      if (asks.size) stall = setTimeout(fail, STALL_MS);
      else if (document.hidden) stop();
      else idle = setTimeout(stop, IDLE_MS);
    };
    worker.onerror = fail;
    hideStops ||= (addEventListener('pagehide', offHidden), document.addEventListener('visibilitychange', offHidden), true);
  }
  clearTimeout(idle);
  const wasm = site(`room/basis/basis_transcoder.wasm?v=${meta.wasm}`);
  warmToo(wasm);
  if (!buf || !t || !ok) {
    if (!asks.size) idle = setTimeout(stop, IDLE_MS);
    return worker.postMessage({ id: 0, wasm } satisfies Ask);
  }
  if (!asks.size) stall = setTimeout(fail, STALL_MS);
  const id = ++seq;
  asks.set(id, ok);
  worker.postMessage({ id, wasm, buf, target: t } satisfies Ask, [buf]);
}
function transcode(buf: ArrayBuffer, t: Target): Promise<Transcoded | null> {
  return new Promise((ok) => {
    if (broken) return ok(null);
    try {
      post(buf, t, ok);
    } catch {
      ok(null);
    }
  });
}
function stop() {
  clearTimeout(stall);
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  for (const f of asks.values()) f(null);
  asks.clear();
}

/** This page's textures so far: read back from the cache, transcoded, not had as KTX2 (`fail`: any trouble, a null
 *  too: each also the log's `swallow:ktx2.fail`), drawn from their WebP (those, and every one with `?ktx2=0`), the
 *  worker given up (`off`: `swallow:ktx2.off`); and the format (window.__world3d.ktx2: a spec's, a measure's; perf.boot
 *  its tx fields). */
export const ktx2Stats = { kept: 0, made: 0, fail: 0, webp: 0, off: false, target: null as Target | null };
/** A texture whose KTX2 couldn't be had: counted, drawn from its WebP. */
const failed = () => (ktx2Stats.fail++, swallowed('ktx2.fail'));
/** Whether textures with a KTX2 are drawn from it on this page (a GPU format said: ktx2Target). */
export const ktx2On = (): boolean => target !== null && !broken;

/** Where a texture's KTX2 is: a file under the site, or `entry` in that pack (ktx2Pack.ts). */
type Where = { path: string; entry?: string };
/** A texture's mip levels for `t` (`id`: its WebP's key, texHash.ts texKey, or a loose file's address), kept, or fetched (`get`, asked
 *  only then: its KTX2's bytes) and transcoded (then kept); null on any trouble. Asked twice at once, done once. Read
 *  back from the cache, its KTX2's file (`file`: its address) is told to the service worker as used (usedFile). */
const pending = new Map<string, Promise<Transcoded | null>>();
function levels(id: string, get: () => Promise<ArrayBuffer | null>, t: Target, file?: () => Promise<string>): Promise<Transcoded | null> {
  const key = PIPE + t + '.' + id;
  let p = pending.get(key);
  if (!p) {
    p = quiet((async () => {
      const kept = await readTex(key);
      if (kept?.target === t) {
        if (file) void file().then(usedFile, () => {});
        return ktx2Stats.kept++, kept;
      }
      if (broken) return null;
      const buf = await get();
      const tex = buf && (await transcode(buf, t));
      // (plain RGBA isn't kept: as much to read back as to transcode)
      if (tex && t !== 'rgba') writeTex(key, tex, PIPE);
      if (tex) ktx2Stats.made++;
      return tex;
    })(), 'ktx2.load', null);
    pending.set(key, p);
    void p.finally(() => pending.delete(key));
  }
  return p;
}
/** A KTX2 file's address as fetched (the encoder's settings in it: a new encoding is never an old one from the service
 *  worker's cache). */
const ktx2Url = (path: string): string => site(`${path}${path.includes('?') ? '&' : '?'}e=${ENC}`);

/** The KTX2 files whose textures were read back from the cache (texCache.ts), told to the service worker (its room
 *  cache's index, service-worker/index.ts `used`) a moment after a burst, each once a page: a warm launch fetches none,
 *  so else the island's own (~3.4 MB) looked least recently used and were the first let go past the room's cap, then
 *  fetched again at the next pipeline's bump (review 11-13 r2 N-B). */
const toTell = new Set<string>(), told = new Set<string>();
let telling: ReturnType<typeof setTimeout> | 0 = 0;
function usedFile(url: string): void {
  if (told.has(url)) return;
  told.add(url);
  toTell.add(url);
  telling ||= setTimeout(() => {
    telling = 0;
    const urls = [...toTell];
    toTell.clear();
    globalThis.navigator?.serviceWorker?.controller?.postMessage({ k: 'used', urls });
  }, 2000);
}

/** The files fetched lately (a pack's entries are asked for one by one, about together: one fetch). */
const files = new Map<string, Promise<ArrayBuffer | null>>();
/** A pack's entries, read once per fetched buffer (a model pack's textures each ask: its header parsed once). */
const packEntries = new WeakMap<ArrayBuffer, Map<string, [number, number]> | null>();
function entriesOf(buf: ArrayBuffer): Map<string, [number, number]> | null {
  if (!packEntries.has(buf)) packEntries.set(buf, entries(buf));
  return packEntries.get(buf)!;
}
/** A KTX2's bytes (a copy: the worker takes them), a file's or a pack entry's; null on any trouble. */
async function fetchKtx2(w: Where): Promise<ArrayBuffer | null> {
  let f = files.get(w.path);
  if (!f) {
    f = fetchBytes(ktx2Url(w.path)).catch(() => null);
    files.set(w.path, f);
    void f.then(() => setTimeout(() => files.delete(w.path), 5000));
  }
  const buf = await f;
  if (!buf || w.entry === undefined) return buf && buf.slice(0);
  const at = entriesOf(buf)?.get(w.entry);
  return at ? buf.slice(at[0], at[0] + at[1]) : null;
}

/** A loose WebP texture of the island's models (`url`: under room/, its content's hash or its model's in `?v=`): a
 *  home's other colour (a player's face or garment: textureFrom, from its pack). With `ktx2` and a GPU format, drawn from its KTX2 (texHash.ts
 *  looseTextures): `true` a file beside it, or `<pack>#<entry>` (a pack beside it); else, or on any trouble, its WebP
 *  (in the WebP fallbacks' packs by its path under room/, else the file at `url`) as TextureLoader draws it (`flipY`:
 *  how it's drawn, the KTX2 encoded so: a compressed texture isn't flipped on upload). The caller sets its colour
 *  space, wrapping and the rest. */
export async function loadTexture(url: string, o: { flipY: boolean; ktx2: boolean | string }): Promise<Texture> {
  const t = target, u = new URL(url, document.baseURI), room = u.pathname.indexOf('/room/'), name = u.pathname.slice(u.pathname.lastIndexOf('/') + 1);
  const dir = room >= 0 ? u.pathname.slice(room + 1, -name.length) : '';
  if (t && o.ktx2) {
    if (room >= 0 && name.endsWith('.webp')) {
      const v = `?v=${u.searchParams.get('v') ?? ''}`;
      const [file, entry] = o.ktx2 === true ? [`${name.slice(0, -5)}.ktx2`] : o.ktx2.split('#');
      const tex = await levels(`${dir}${file}${v}${entry ? `#${entry}` : ''}`, () => fetchKtx2({ path: dir + file + v, entry }), t, async () => ktx2Url(dir + file + v));
      if (tex) {
        const c = compressed(tex);
        c.name = name;
        c.userData.mimeType = 'image/ktx2';
        return c;
      }
      failed();
    }
  }
  if (o.ktx2) ktx2Stats.webp++;
  const packed = room >= 0 && name.endsWith('.webp') ? await fallbackWebp(`${dir.slice(5)}${name.slice(0, -5)}`) : null;
  if (packed) return fromWebp(packed, o.flipY);
  const w = await (plain ??= new TextureLoader()).loadAsync(url);
  w.flipY = o.flipY;
  return w;
}
let plain: TextureLoader | null = null;
/** A WebP's bytes as TextureLoader draws them (`flipY`). */
async function fromWebp(buf: ArrayBuffer, flipY: boolean): Promise<Texture> {
  const url = URL.createObjectURL(new Blob([buf], { type: 'image/webp' }));
  try {
    const w = await (plain ??= new TextureLoader()).loadAsync(url);
    w.flipY = flipY;
    return w;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The WebP fallbacks' index (room/tex/webp.<hash>.json, its hash ktx2.json `webp`: scripts/world3d-ktx2.ts): each
 *  WebP's pack, by id (an embedded image's hash; a home albedo's path under room/ less `.webp`); fetched on the first
 *  fallback only (asked again after a failure). */
type WebpIndex = { packs: string[]; ids: Record<string, number> };
let webpIndex: Promise<WebpIndex | null> | null = null;
/** The packs, fetched whole (~1 MB each: the service worker's room cache keeps them), held while in use. */
const webpPacks = new PackStore({ url: (stem) => site(`room/tex/${stem}.pak`), tag: 'webp', cap: 12_000_000, idleMs: 10_000, dropOnHide: true });
/** A WebP fallback's bytes (a copy), by its id; null when it can't be had. */
async function fallbackWebp(id: string): Promise<ArrayBuffer | null> {
  webpIndex ??= quiet(fetch(site(`room/tex/webp.${meta.webp}.json`)).then((r) => (r.ok ? (r.json() as Promise<WebpIndex>) : null)), 'webp.index', null).then((ix) => {
    if (!ix) webpIndex = null;
    return ix;
  });
  const ix = await webpIndex, n = ix?.ids[id];
  if (!ix || n === undefined) return null;
  const buf = await webpPacks.pack(ix.packs[n]);
  if (!buf) return null;
  const at = entriesOf(buf)?.get(id);
  return at ? buf.slice(at[0], at[0] + at[1]) : null;
}

/** A texture from its bytes (a file of a pack: the players' parts, player3d/parts.ts): with a GPU format and a KTX2
 *  (`ktx2`: its bytes, asked for only when it isn't kept), drawn from it (kept as `id`: the KTX2's address under
 *  room/); else, or on any trouble, its WebP's bytes (`webp`) as TextureLoader draws them (`flipY`). Rejects when
 *  neither can be had. */
export async function textureFrom(id: string, o: { flipY: boolean; ktx2?: () => Promise<ArrayBuffer | null>; webp: () => Promise<ArrayBuffer | null> }): Promise<Texture> {
  const t = target;
  if (t && o.ktx2) {
    const tex = await levels(id, o.ktx2, t);
    if (tex) {
      const c = compressed(tex);
      c.name = id.slice(id.lastIndexOf('/') + 1).replace(/\.ktx2(\?.*)?$/, '.webp');
      c.userData.mimeType = 'image/ktx2';
      return c;
    }
    failed();
  }
  if (o.ktx2) ktx2Stats.webp++;
  const buf = await o.webp();
  if (!buf) throw new Error(`texture: no bytes for ${id}`);
  return fromWebp(buf, o.flipY);
}

/** A three texture of `tex`'s levels (its sampler and colour space set by the loader, as for any glTF texture). */
function compressed(tex: Transcoded): CompressedTexture {
  const c = new CompressedTexture(tex.mips, tex.width, tex.height, FORMATS[tex.target][tex.alpha ? 1 : 0] as CompressedPixelFormat, UnsignedByteType);
  c.generateMipmaps = false;
  c.needsUpdate = true;
  return c;
}

type Json = { textures: { source?: number; sampler?: number; name?: string; extensions?: { EXT_texture_webp?: { source?: number } } }[]; images?: GlbImage[]; samplers?: { magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }[] };
type Parser = GLTFParser & { json: Json; textureLoader: unknown; loadTextureImage(i: number, source: number, loader: unknown): Promise<Texture | null> };

/** `loader`'s models' embedded WebPs drawn from their KTX2 (once the island's renderer said which format). It stands
 *  in for GLTFLoader's own EXT_texture_webp (the models' textures are WebPs by that extension; a plugin by its name
 *  takes its place, ahead of the loader's default), drawing the WebP as that one does when there's no KTX2: the
 *  model's own, or, the island's models carrying none (scripts/glb-webp.ts), the WebP fallbacks' packs'. */
export function ktx2Plugin(loader: GLTFLoader): GLTFLoader {
  return loader.register((p) => {
    const parser = p as Parser;
    return {
      name: 'EXT_texture_webp',
      loadTexture(i: number): Promise<Texture> | null {
        const def = parser.json.textures[i], source = def?.extensions?.EXT_texture_webp?.source;
        const t = target, src = source === undefined ? undefined : parser.json.images?.[source];
        if (source === undefined || !src) return null;
        if (src.mimeType !== 'image/webp' || (src.bufferView === undefined && !src.extras?.tex)) return parser.loadTextureImage(i, source, parser.textureLoader) as Promise<Texture>;
        if (!t) return webpOf(parser, i, source) as Promise<Texture>;
        return hashOf(parser, src).then(async (h) => {
          const key = texKey(h, CAPS);
          const pack = async () => `room/tex/${(await packsOf(parser)).ktx2}.ktx2p`;
          const tex = await levels(key, async () => fetchKtx2({ path: await pack(), entry: key }), t, async () => ktx2Url(await pack()));
          if (!tex) return failed(), webpOf(parser, i, source);
          const c = compressed(tex);
          // (GLTFLoader's loadTextureImage's settings: glTF's UVs unflipped, its sampler's filters and wrapping)
          const s = parser.json.samplers?.[def.sampler ?? -1] ?? {};
          c.name = def.name || src.name || '';
          c.flipY = false;
          c.magFilter = s.magFilter === NEAREST ? NearestFilter : LinearFilter;
          c.minFilter = s.minFilter === NEAREST ? NearestFilter : s.minFilter === LINEAR ? LinearFilter : LinearMipmapLinearFilter;
          c.wrapS = WRAP[s.wrapS ?? 0] ?? RepeatWrapping;
          c.wrapT = WRAP[s.wrapT ?? 0] ?? RepeatWrapping;
          c.userData.mimeType = 'image/ktx2';
          parser.associations.set(c, { textures: i });
          return c;
        }) as Promise<Texture>;
      }
    };
  });
}
/** An embedded texture's hash: kept by a model without its WebPs (`extras.tex`), else its WebP's. */
const hashOf = (parser: Parser, im: GlbImage): Promise<string> =>
  im.bufferView === undefined ? Promise.resolve(im.extras!.tex!) : (parser.getDependency('bufferView', im.bufferView) as Promise<ArrayBuffer>).then((b) => texHash(new Uint8Array(b)));
/** A model's KTX2 pack (ktx2Pack.ts packId, as scripts/world3d-ktx2.ts names it: by its images' keys); asked on a
 *  miss. */
const packIds = new WeakMap<Parser, Promise<{ ktx2: string }>>();
function packsOf(parser: Parser): Promise<{ ktx2: string }> {
  let p = packIds.get(parser);
  if (!p) {
    const ims = ((parser.json.images ?? []) as GlbImage[]).filter((im) => im.bufferView !== undefined || im.extras?.tex);
    p = Promise.all(ims.map((im) => hashOf(parser, im))).then((hs) => ({ ktx2: packId(hs.map((h) => texKey(h, CAPS))) }));
    packIds.set(parser, p);
  }
  return p;
}
/** Texture `i` from its WebP, as GLTFLoader draws one: a model without its WebPs (scripts/glb-webp.ts) has it from
 *  the WebP fallbacks' packs, a blob: URL in its image's place while GLTFLoader reads it (its source then cached: a second
 *  texture of the image asks no URL; not a data: URL, which Chromium's ImageBitmapLoader fetches: the CSP's
 *  connect-src). */
const webpLoads = new WeakMap<GlbImage, Promise<unknown>>();
function webpOf(parser: Parser, i: number, source: number): Promise<Texture | null> {
  ktx2Stats.webp++;
  const im = parser.json.images![source];
  if (im.bufferView !== undefined) return parser.loadTextureImage(i, source, parser.textureLoader);
  let first = webpLoads.get(im);
  if (!first) {
    first = (async () => {
      const buf = await fallbackWebp(im.extras!.tex!);
      if (!buf) throw new Error(`world3d: no WebP for ${im.extras!.tex}`);
      im.uri = URL.createObjectURL(new Blob([buf], { type: 'image/webp' }));
      return parser.loadTextureImage(i, source, parser.textureLoader).finally(() => URL.revokeObjectURL(im.uri!));
    })();
    webpLoads.set(im, first);
    return first as Promise<Texture | null>;
  }
  return first.then(() => parser.loadTextureImage(i, source, parser.textureLoader));
}
/** glTF's sampler values (WebGL's enums): filters, and wrap modes → three's. */
const NEAREST = 9728, LINEAR = 9729;
const WRAP: Record<number, Texture['wrapS']> = { 10497: RepeatWrapping, 33071: ClampToEdgeWrapping, 33648: MirroredRepeatWrapping };
