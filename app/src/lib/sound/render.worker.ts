// Renders the procedural sounds off the main thread (engine.ts, offThread.ts): an ambience bed (ambientSynth.ts: 17–66 ms
// each on a Mac, a long task on the phone that landed mid-frame, iOS having no requestIdleCallback) or a long
// placeholder (synth.ts: the rooms' riffs, ~3 s, ~50 ms each), its samples handed back (transferred, not copied).
import { RATE, renderBed } from './ambientSynth.ts';
import { render } from './synth.ts';
import type { AmbientId, BedVariant } from './ambient.ts';
import type { SynthId } from './ids.ts';

/** What to render: a bed (and its season), or a placeholder at the context's rate; asked with an `n` its answer has. */
export type RenderWhat = { bed: AmbientId; v?: BedVariant } | { synth: SynthId; sr: number };
export type RenderAsk = { n: number } & RenderWhat;
export type RenderAnswer = { n: number; data: Float32Array; rate: number };

self.onmessage = ({ data: a }: MessageEvent<RenderAsk>) => {
  const [data, rate] = 'bed' in a ? [renderBed(a.bed, a.v), RATE] : [render(a.synth, a.sr), a.sr];
  self.postMessage({ n: a.n, data, rate } satisfies RenderAnswer, { transfer: [data.buffer] });
};
