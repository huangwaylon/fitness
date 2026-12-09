<script lang="ts">
  // A mark drawn (docs/calendar.md "The board"): ○ △ ✕ as one set of strokes, the same size and weight, so the shape
  // alone tells them apart (the font's ✕ fell back to a thin small ×). 1em square in the text's colour; never read
  // out (its word is beside it, or the button's label says it).
  import type { CalMark } from '#lib/contract/calendar.ts';

  let { v }: { v: CalMark } = $props();
</script>

<svg class="mk" viewBox="0 0 24 24" aria-hidden="true" data-mk={v}>
  {#if v === 'o'}<circle cx="12" cy="12" r="8.5" />{:else if v === 'a'}<path d="M12 3.8 21 19.6H3Z" />{:else}<path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />{/if}
</svg>

<style>
  .mk { width: 1em; height: 1em; flex: none; vertical-align: -0.125em; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
</style>
