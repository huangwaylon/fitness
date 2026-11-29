// The tent's own pictures (engine.ts): the ones it draws itself on a canvas (the first person's ceiling, the doormat,
// the handle over what I hold, a surface's colour till its picture comes), and the ones it loads (a wallpaper, a
// flooring, a villager's render): a load that fails is counted (IslandLog swallow:tex.tent) and the room goes on
// without it (the swatch stays, the card stays undrawn).
import { CanvasTexture, DataTexture, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { quiet } from '#lib/quiet.ts';

/** A clear pixel: the card of one with no render (its model only). */
export const BLANK_PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';

const loader = new TextureLoader();
/** A picture as a texture, or null once it fails (counted: swallow:tex.tent). Never rejects. */
export const loadTexture = (url: string): Promise<Texture | null> => quiet(loader.loadAsync(url), 'tex.tent', null);

/** The ceiling from below (the first person's): warm plaster crossed by two wooden beams, tiled. */
export function beams(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#efe3cc';
  g.fillRect(0, 0, 128, 128);
  for (const y of [0, 64]) {
    g.fillStyle = '#b48a5c';
    g.fillRect(0, y, 128, 10);
    g.fillStyle = '#8e6a44';
    g.fillRect(0, y + 8, 128, 2);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(4, 4);
  return t;
}

/** NH's doormat at the door: a woven mat, its stripes. */
export function matTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 48;
  const g = c.getContext('2d')!;
  g.fillStyle = '#B98A55';
  g.beginPath();
  g.roundRect(2, 2, 124, 44, 12);
  g.fill();
  g.strokeStyle = '#8E6236';
  g.lineWidth = 3;
  for (let x = 14; x < 120; x += 10) {
    g.beginPath();
    g.moveTo(x, 9);
    g.lineTo(x, 39);
    g.stroke();
  }
  g.strokeStyle = '#E9D2A8';
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(6, 6, 116, 36, 9);
  g.stroke();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** The handle bobbing over what I hold (NH's raised piece): a yellow arrow down, rimmed white. */
export function handleTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ffd84d';
  x.strokeStyle = '#fff';
  x.lineWidth = 6;
  x.lineJoin = 'round';
  x.beginPath();
  x.moveTo(10, 14);
  x.lineTo(54, 14);
  x.lineTo(32, 52);
  x.closePath();
  x.stroke();
  x.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** A 1×1 map of a surface's colour till its own arrives: the material has its map from the first frame, so the
 *  wallpaper's and the flooring's arrival only swaps it (the same program; a map added later compiled another). */
export function swatch(hex: number): DataTexture {
  const t = new DataTexture(new Uint8Array([hex >> 16, (hex >> 8) & 255, hex & 255, 255]), 1, 1);
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
