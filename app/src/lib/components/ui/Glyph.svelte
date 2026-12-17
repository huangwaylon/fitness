<script module lang="ts">
  // The three line icons the island's first load draws (NavButton's ‹ ✕, the sync chip's ↻, the preview chip's ✕):
  // ui/Icon's drawings and look (24 grid, round stroke in currentColor, class `ic`) without its 89-drawing table, which
  // stays in the sheets' chunks (scripts/load-budget.ts LAZY_SOURCES). Icon takes these three from here.
  //   <Glyph name="refresh" size={14} stroke={2.2} />
  export const GLYPH = {
    back: ['m15 18-6-6 6-6'],
    close: ['M18 6 6 18', 'm6 6 12 12'],
    refresh: ['M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'M8 16H3v5']
  } as const;
</script>

<script lang="ts">
  let { name, size = 20, stroke = 2 }: { name: keyof typeof GLYPH; size?: number; stroke?: number } = $props();
</script>

<svg class="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#each GLYPH[name] as d (d)}<path {d} />{/each}
</svg>

<style>
  .ic { flex: none; display: inline-block; vertical-align: middle; }
</style>
