// A 3D engine made on its canvas (the rooms': the tent's, the homes', the shop's, the museum's; 英語すごろく's board): a
// throw is in IslandLog (js.error), and a WebGL context refused (world3d/stage.ts NoWebGL: WebKit under load, or a few
// rooms' contexts at once, gives one back a moment later) is asked for once more ON A NEW CANVAS, as the island's mount
// does (world3d/Island3D.svelte canvasGen): WebKit (macOS) loses a context it has just given, and that canvas then hands
// back the lost one to every ask. The caller keys its canvas on a generation ({#key}); `renew` bumps it.
// By name, not instanceof: the screens load before three (their engines' chunks).
import { tick } from 'svelte';
import { logError } from '#lib/sync/log.ts';

/** The second ask's wait (ms). */
const AGAIN_MS = 1000;

/** The canvas an engine is made on: the one shown now, and a new one asked for (its {#key}'s generation bumped). */
export interface GLCanvas {
  now(): HTMLCanvasElement | undefined;
  renew(): void;
}

/** `make(canvas)`, or once more on a new canvas AGAIN_MS after a refused context while `open()` (the screen still
 *  shown); rejects with what it threw otherwise (the screen's failure). */
export async function madeGL<E>(make: (canvas: HTMLCanvasElement) => E, on: GLCanvas, open: () => boolean): Promise<E> {
  // (logged once it's the screen's failure: a refused context that the retry gets past is none)
  const failed = (err: unknown) => (logError('error', err), err);
  const tryMake = () => {
    const c = on.now();
    if (!c) throw new Error('No canvas to draw on.');
    return make(c);
  };
  try {
    return tryMake();
  } catch (err) {
    if ((err as Error | null)?.name !== 'NoWebGL') throw failed(err);
    await new Promise((ok) => setTimeout(ok, AGAIN_MS));
    if (!open()) throw failed(err);
    on.renew();
    await tick();
    if (!open()) throw failed(err);
    try {
      return tryMake();
    } catch (again) {
      throw failed(again);
    }
  }
}
