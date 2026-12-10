// The procedural sounds' worker (render.worker.ts), for engine.ts: made on the first ask, let go of once nothing has been
// asked for a while (IDLE_MS) or the page hides; a failed or silent worker (STALL_MS) is given up on for the session,
// and every ask answers null: the engine renders on the main thread as it did before (and where there's no Worker:
// the unit tests).
import type { RenderAnswer, RenderAsk, RenderWhat } from './render.worker.ts';

const IDLE_MS = 15_000, STALL_MS = 8000;
let worker: Worker | null = null, broken = false, seq = 0;
let idle: ReturnType<typeof setTimeout> | undefined, stall: ReturnType<typeof setTimeout> | undefined;
const asks = new Map<number, (r: { data: Float32Array; rate: number } | null) => void>();

function stop(): void {
  clearTimeout(idle);
  clearTimeout(stall);
  if (worker) document.removeEventListener('visibilitychange', onHide);
  worker?.terminate();
  worker = null;
  for (const done of asks.values()) done(null);
  asks.clear();
}
const fail = () => {
  broken = true;
  stop();
};
const onHide = () => document.hidden && stop();

/** Whether asks go to the worker (else the caller renders on the main thread). */
export const offThread = (): boolean => !broken && typeof Worker !== 'undefined';

/** Render off the main thread: the samples and their rate, or null (no worker, or it failed: render here instead). */
export function renderOff(what: RenderWhat): Promise<{ data: Float32Array; rate: number } | null> {
  if (!offThread()) return Promise.resolve(null);
  if (!worker) {
    try {
      worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      fail();
      return Promise.resolve(null);
    }
    worker.onmessage = ({ data }: MessageEvent<RenderAnswer>) => {
      asks.get(data.n)?.({ data: data.data, rate: data.rate });
      asks.delete(data.n);
      clearTimeout(stall);
      if (asks.size) stall = setTimeout(fail, STALL_MS);
      else idle = setTimeout(stop, IDLE_MS);
    };
    worker.onerror = fail;
    document.addEventListener('visibilitychange', onHide);
  }
  clearTimeout(idle);
  if (!asks.size) stall = setTimeout(fail, STALL_MS);
  const n = ++seq;
  return new Promise((done) => {
    asks.set(n, done);
    worker!.postMessage({ ...what, n } satisfies RenderAsk);
  });
}
