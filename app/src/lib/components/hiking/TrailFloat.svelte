<script lang="ts">
  // A pin's floating card on トレイル's overview map (docs/hiking.md "Screens" › 地図): the level's sticker, the name and
  // area, distance · gain, how it's reached from Tokyo (AccessBadges, with its minutes), and ✕. The card is the button
  // that opens the trail (as a list row does); ✕, a tap on empty map, Esc or the other tab close it (the parent's).
  // Over the map, its foot `bottom` px up.
  import Icon from '../ui/Icon.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import AccessBadges from './AccessBadges.svelte';
  import type { Trail } from '#lib/hiking/types.ts';
  import { DIFF } from '#lib/hiking/strings.ts';
  import { fmtM, pick } from '../travel/text.ts';
  import { fmtKm } from '../travel/units.ts';
  import { i18n } from '#lib/i18n/index.ts';

  let { trail, bottom, onopen, onclose }: { trail: Trail; bottom: number; onopen: () => void; onclose: () => void } = $props();
  const L = $derived(i18n.locale);
  const fig = $derived([trail.lengthKm ? fmtKm(trail.lengthKm) : '', trail.gainM ? fmtM(trail.gainM) : ''].filter(Boolean).join(' · '));
  const TONE = { easy: 'sky', moderate: 'leaf', hard: '', veryhard: 'hot' } as const;
</script>

<div class="tf" style:bottom="{bottom}px" data-trail-float={trail.slug} role="dialog" aria-label={pick(trail.name, L)}>
  <button type="button" class="go" data-sfx="page" data-trail-open onclick={onopen}>
    <span class="sticker {TONE[trail.diff]}">{pick(DIFF[trail.diff], L)}</span>
    <span class="tt">
      <span class="nm">{pick(trail.name, L)}</span>
      {#if trail.area.ja}<span class="ar">{pick(trail.area, L)}</span>{/if}
      <span class="ln">{#if fig}<span class="fig">{fig}</span>{/if}<AccessBadges slug={trail.slug} time /></span>
    </span>
    <Icon name="chevron-right" size={20} />
  </button>
  <span class="x"><NavButton kind="close" onclick={onclose} /></span>
</div>

<style>
  .tf {
    position: absolute; z-index: 560; left: calc(12px + var(--safe-left)); right: calc(12px + var(--safe-right)); display: flex; align-items: center; gap: 4px;
    padding: 4px 6px 4px 4px; border-radius: var(--r-card); background: var(--c-cream);
    box-shadow: inset 0 0 0 2px var(--c-edge), 0 3px 0 var(--c-edge), var(--sh-float);
  }
  .go {
    appearance: none; border: 0; margin: 0; flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 8px 4px 8px 8px; border-radius: calc(var(--r-card) - 4px);
    background: none; color: var(--c-ink-soft); text-align: start; cursor: pointer; -webkit-tap-highlight-color: transparent;
  }
  .go:active { background: var(--hl); }
  .go:focus-visible { outline-offset: -3px; }
  .sticker { flex: none; align-self: flex-start; }
  .tt { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .nm { font: 700 15px/1.3 var(--font-ui); color: var(--c-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ar { font: 600 var(--fs-s)/1.3 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ln { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; margin-top: 2px; }
  .fig { font: 600 var(--fs-s)/1.3 var(--font-num); color: var(--c-ink); font-variant-numeric: tabular-nums; }
  .x { flex: none; align-self: flex-start; }
  /* the list's stickers (TrailList's): the hardest coral, 初級 the sky's tint */
  .sticker.hot { background: var(--c-coral); box-shadow: 0 2px 0 var(--c-coral-text); }
  .sticker.sky { background: color-mix(in srgb, var(--c-sky) 45%, var(--c-cream)); box-shadow: 0 2px 0 var(--c-edge); }
</style>
