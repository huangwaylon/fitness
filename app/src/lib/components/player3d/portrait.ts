// A player's head as a still (the 2D heads' portraits, the closet's tiles: docs/players.md "Portraits"), drawn
// by a renderer the page already has (the island's, the preview's) into a render target: never a second WebGL
// context. The player is borrowed for the shot (its group's parent, place and pose put back after).
import {
  AmbientLight, Box3, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3,
  WebGLRenderTarget, type WebGLRenderer
} from 'three';
import type { Villager3D } from '../villager3d/villager3d.ts';

/** How a still is framed (`h` its height and `mid` its middle over the eyes, in eye-to-crown heights; `turn` the
 *  camera's, radians; `at` faced and centred as the head is posed, else on the figure's axis): `head` the head and shoulders, a little
 *  turned (the portraits); `hair` the whole head and its hair (the closet's hairstyles); `face` the face close and
 *  front on (the closet's eyes, mouths, noses and cheeks). */
const FRAMES = {
  head: { h: 2.6, mid: -0.17, turn: -0.3, at: false },
  hair: { h: 3.4, mid: 0.15, turn: -0.3, at: true },
  face: { h: 1.3, mid: -0.2, turn: 0, at: true }
} as const;
export type PortraitFrame = keyof typeof FRAMES;

/** A still's scene: its lights and `v` at its origin, unturned. */
function studio(v: Villager3D, bg: string | null): Scene {
  const g = v.group, scene = new Scene();
  if (bg) scene.background = new Color(bg);
  scene.add(new HemisphereLight(0xffffff, 0xb8c4b8, 1.5), new AmbientLight(0xffffff, 0.25));
  const key = new DirectionalLight(0xfff3e0, 1.2);
  key.position.set(-0.6, 1, 1.2);
  scene.add(key);
  g.position.set(0, 0, 0);
  g.rotation.set(0, 0, 0);
  scene.add(g);
  g.updateMatrixWorld(true);
  return scene;
}

/** `v` framed by `frame` at `size` px square, on `bg` (null: see-through), as a 2D canvas (toDataURL / toBlob it for a
 *  cache). Its face as it is now (set one first: v.face('happy'), v.step(t)).
 *  @public (re-exported by player3d.ts) */
export function portrait(renderer: WebGLRenderer, v: Villager3D, size = 192, bg: string | null = null, frame: PortraitFrame = 'head'): HTMLCanvasElement {
  const rt = draw(renderer, v, size, bg, frame), px = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
  rt.dispose();
  return canvasOf(px, size);
}

/** portrait(), its pixels read back without waiting on the GPU (WebGL 2's fence: a sync read stalls the page ~12 ms
 *  a still on the iOS Simulator). @public (the closet's pictures: look/preview3d.ts) */
export async function portraitAsync(renderer: WebGLRenderer, v: Villager3D, size = 192, bg: string | null = null, frame: PortraitFrame = 'head'): Promise<HTMLCanvasElement> {
  const rt = draw(renderer, v, size, bg, frame), px = new Uint8Array(size * size * 4);
  try {
    await renderer.readRenderTargetPixelsAsync(rt, 0, 0, size, size, px);
  } finally {
    rt.dispose();
  }
  return canvasOf(px, size);
}

/** `v` drawn into a render target of its own (the caller reads and disposes it); the player put back. */
function draw(renderer: WebGLRenderer, v: Villager3D, size: number, bg: string | null, frame: PortraitFrame): WebGLRenderTarget {
  const g = v.group, parent = g.parent, pos = g.position.clone(), rot = g.rotation.clone();
  const scene = studio(v, bg);
  // the frame: around the eyes, by the head's height over them (to the crown); `at`: faced as the head is turned (its
  // crown to its eyes), centred on the eyes (the face) or the crown (the hair)
  const eye = v.eyes(new Vector3()) ?? new Box3().setFromObject(g).getCenter(new Vector3());
  const crown = v.crown(new Vector3()), top = crown?.y ?? eye.y * 1.2;
  const f = FRAMES[frame], H = top - eye.y, h = H * f.h, cy = eye.y + H * f.mid;
  const head = f.at && crown ? Math.atan2(eye.x - crown.x, eye.z - crown.z) : 0;
  const [cx, cz] = !f.at || !crown ? [0, 0] : frame === 'face' ? [eye.x, eye.z] : [crown.x, crown.z];
  const cam = new PerspectiveCamera(22, 1, 1, 5000);
  const d = h / 2 / Math.tan((22 / 2) * Math.PI / 180);
  cam.position.set(cx + d * Math.sin(head + f.turn), cy + d * 0.05, cz + d * Math.cos(head + f.turn));
  cam.lookAt(cx, cy, cz);
  const rt = new WebGLRenderTarget(size, size, { samples: 4 });
  rt.texture.colorSpace = SRGBColorSpace;
  const prev = renderer.getRenderTarget(), clear = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearAlpha(bg ? 1 : 0);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  renderer.setClearAlpha(clear);
  // put back
  scene.remove(g);
  parent?.add(g);
  g.position.copy(pos);
  g.rotation.copy(rot);
  return rt;
}

/** A target's pixels (rows bottom up) flipped into a 2D canvas. */
function canvasOf(px: Uint8Array, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
  ctx.putImageData(img, 0, 0);
  return c;
}
