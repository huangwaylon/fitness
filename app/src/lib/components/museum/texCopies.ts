// The museum's own textures (static/room/museum/tex/<name>.webp: its floors and walls), each a copy with its own
// repeat (and offset): one image a name, decoded and sent to the GPU once (three shares a Source's upload among its
// copies of the same settings), every repeat a copy of it. One that fails to load (offline, a 404) is counted
// (`swallow:museum.tex`) and drawn blank (a white pixel: the material's own colour shows) rather than black (three's
// empty texture) or never.
import { RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { swallowed } from '#lib/quiet.ts';

/** Three's TextureLoader, as used here (a test's fake). */
export interface TexLoader {
  load(url: string, onLoad: () => void, onProgress: undefined, onError: () => void): Texture;
}

/** A white pixel: a failed texture's image (one, shared). */
let white: HTMLCanvasElement | undefined;
function whitePixel(): HTMLCanvasElement {
  if (!white) {
    white = document.createElement('canvas');
    white.width = white.height = 1;
    const g = white.getContext('2d');
    if (g) (g.fillStyle = '#fff'), g.fillRect(0, 0, 1, 1);
  }
  return white;
}

/** `url(name)` its image's URL; `arrived` once an image is in (or given up on: blank); `blank` a failed one's image. */
export function textureCopies(o: { url: (name: string) => string; loader: TexLoader; arrived: () => void; disposables: { dispose(): void }[]; blank?: () => TexImageSource }) {
  const texCache = new Map<string, Texture>(), texBase = new Map<string, Texture>(), texWaiting = new Map<string, Texture[]>();
  /** A texture's copy with its own repeat (and offset). */
  function texCopy(name: string): Texture {
    let base = texBase.get(name);
    if (!base) {
      const copies: Texture[] = [];
      texWaiting.set(name, copies);
      // (each copy made meanwhile sent once it's there: all of them before the first upload, so one upload)
      const sendAll = () => {
        for (const c of copies) c.needsUpdate = true;
        texWaiting.delete(name);
        o.arrived();
      };
      const b: Texture = (base = o.loader.load(o.url(name), sendAll, undefined, () => {
        swallowed('museum.tex');
        b.image = (o.blank ?? whitePixel)();
        sendAll();
      }));
      base.colorSpace = SRGBColorSpace;
      base.wrapS = base.wrapT = RepeatWrapping;
      base.anisotropy = 4;
      texBase.set(name, base);
      o.disposables.push(base);
    }
    // (clone() marks the shared source for upload again: kept as it was, so a copy made after the upload sends nothing;
    // one made before the image is in waits for it, unmarked, not drawn without it)
    const v = base.source.version, t = base.clone(), waiting = texWaiting.get(name);
    t.source.version = v;
    if (waiting) (t.version = 0), waiting.push(t);
    o.disposables.push(t);
    return t;
  }
  /** The copy for this name and repeat (one each, shared). */
  function tex(name: string, repeat: [number, number] = [1, 1]): Texture {
    const k = `${name}|${repeat}`;
    let t = texCache.get(k);
    if (!t) texCache.set(k, (t = texCopy(name))), t.repeat.set(repeat[0], repeat[1]);
    return t;
  }
  return { tex, texCopy };
}
