<script lang="ts">
  // The sky in first person (docs/design.md "First person"): a skybox's sun (or moon and stars) and clouds, each in its
  // world direction (skyDirs.ts), placed through the eyes' lens as their view changes: a transform on each of these few
  // nodes, nothing at rest, no frame of its own, no layout read. Drawn over the stage's top (scene px, as the horizon's)
  // with third person's looks (Sky.svelte, Clouds.svelte), sized with the lens (a fixed angle of sky); fading in as the
  // eyes come in. The stars and the clouds repeat each PERIOD of azimuth; the clouds drift east at third person's pace,
  // stepped in the island's frames (clouds.ts onCloudStep).
  import { CLOUD_SHAPES, holdLoop, onCloudStep } from './clouds.ts';
  import { skyMix } from './skyFade.ts';
  import { CLOUDS, CLOUD_LAP_MS, MOON, PERIOD, STARS, SUN, lensOf, place, type EyesSky, type Spot } from './skyDirs.ts';
  import type { Tod } from '#lib/world/scene.ts';

  interface Props {
    /** The sky's layer (the clouds, under the tint) or its lights (the sun or moon and the stars, over it). */
    layer: 'sky' | 'lights';
    tod: Tod;
    eyes: EyesSky;
  }
  let { layer, tod, eyes }: Props = $props();
  const uid = $props.id();
  const night = $derived(tod === 'night');
  /** Half an orb's glow and a cloud's width at the 70° lens (px): kept drawn while any of it is on screen. */
  const ORB_HALF = 42, CLOUD_HALF = 60;
  const lens = $derived(lensOf(eyes));
  /** The frame's time at the last cloud step (the strip's drift). */
  let t = $state(performance.now());
  $effect(() => {
    if (layer !== 'sky') return;
    onCloudStep((now) => (t = now));
    return () => onCloudStep(null);
  });
  // (translate and scale, not transform: a star's twinkle animates its transform)
  const xy = (p: Spot) => `calc(${p.x.toFixed(1)}px - 50%) calc(${p.y.toFixed(1)}px - 50%)`;
  const sc = $derived(lens.s.toFixed(3));
  const at = (d: { az: number; el: number }, half: number, period?: number, drift = 0) => place(lens, d, { x: -1e4, y: -1e4, on: false }, half * lens.s, period, drift);
  const orb = $derived(layer === 'lights' ? at(night ? MOON : SUN[tod as Exclude<Tod, 'night'>], ORB_HALF) : null);
  const stars = $derived(layer === 'lights' && night ? STARS.map((d) => at(d, 6, PERIOD)) : []);
  const clouds = $derived(layer === 'sky' ? CLOUDS.map((d) => at(d, CLOUD_HALF, PERIOD, (t / CLOUD_LAP_MS) * PERIOD)) : []);
</script>

<div class="eyes" data-sky-eyes={layer} aria-hidden="true" style:opacity={skyMix(eyes.mix) < 1 ? skyMix(eyes.mix) : undefined}>
  {#if layer === 'lights'}
    {#each stars as p, i (i)}
      <svg class="star" class:still={i !== 2 && i !== 7} {@attach i === 2 || i === 7 ? holdLoop : undefined} data-sky="star" viewBox="0 0 24 24"
        style:width="{6 + (i % 3) * 2}px" style:animation-duration="{2.4 + (i % 5) * 0.4}s" style:animation-delay="{-i * 0.37}s"
        style:translate={xy(p)} style:scale={sc} style:visibility={p.on ? undefined : 'hidden'}>
        <path d="M12 0 C13 8 16 11 24 12 C16 13 13 16 12 24 C11 16 8 13 0 12 C8 11 11 8 12 0 Z" />
      </svg>
    {/each}
    {#if orb}
      <span class="orb" class:sun={!night} class:moon={night} data-sky={night ? 'moon' : 'sun'} style:translate={xy(orb)} style:scale={sc} style:visibility={orb.on ? undefined : 'hidden'}>
        {#if night}<svg viewBox="12 12 36 36"><path d="M34 12 A18 18 0 1 0 48 40 A14 14 0 1 1 34 12 Z" /></svg>{/if}
      </span>
    {/if}
  {:else}
    {#each clouds as p, i (i)}
      {@const c = CLOUD_SHAPES[i % 2]}
      <svg class="cloud" data-sky="cloud" viewBox="-4 -4 {c.w + 8} {c.h + 8}" style:width="{i % 2 ? 86 : 120}px" style:--op={c.op}
        style:translate={xy(p)} style:scale={sc} style:visibility={p.on ? undefined : 'hidden'}>
        <defs>
          <linearGradient id="{uid}-{i}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={c.h}>
            <stop offset="0" style:stop-color="var(--cloud-top)" /><stop offset=".55" style:stop-color="var(--cloud-top)" />
            <stop offset=".8" style:stop-color="var(--cloud-mid)" /><stop offset="1" style:stop-color="var(--cloud-under)" />
          </linearGradient>
        </defs>
        <g fill="url(#{uid}-{i})">
          <ellipse cx={c.w / 2} cy={c.h * 0.74} rx={c.w / 2} ry={c.h * 0.26} />
          {#each c.circles as [x, y, r], j (j)}<circle cx={x} cy={y} {r} />{/each}
        </g>
      </svg>
    {/each}
  {/if}
</div>

<style>
  /* the stage's top corner: the horizon's px are the scene's; each node's middle put on its spot */
  .eyes { position: absolute; inset: 0 0 auto 0; height: 0; z-index: 0; pointer-events: none; }
  .eyes > * { position: absolute; left: 0; top: 0; will-change: translate; }
  .orb { width: 84px; height: 84px; border-radius: 50%; z-index: 2; }
  .sun { background: radial-gradient(closest-side, var(--sun-core) 0 35%, var(--sun-ring) 50%, transparent 100%); }
  .moon { background: radial-gradient(closest-side, var(--moon-glow) 45%, transparent 100%); display: grid; place-items: center; }
  .moon svg { width: calc(84px / 2.2); height: auto; fill: var(--moon); overflow: visible; }
  .star { height: auto; fill: #FFF6D6; animation: if-twinkle 3s var(--ease-idle) infinite; }
  .star.still { animation: none; opacity: .75; }
  .cloud { height: auto; overflow: visible; opacity: calc(var(--op) * var(--cloud-op, 1)); }
</style>
