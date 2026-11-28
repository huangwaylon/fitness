<script module lang="ts">
  // The old app's own glyphs (sharedfinances components/icons.jsx: the gear generated there, never retouched), so
  // お金's page draws what the old app drew; stroke 1.75, currentColor, hidden from a screen reader (the control is
  // named).
  const PATHS = {
    plus: ['M12 5v14M5 12h14'],
    close: ['M18 6L6 18M6 6l12 12'],
    left: ['M15 18l-6-6 6-6'],
    right: ['M9 18l6-6-6-6'],
    gear: ['M10.54 5.67L9.93 3.04A9.2 9.2 0 0 1 14.07 3.04L13.46 5.67A6.5 6.5 0 0 1 15.44 6.49L16.88 4.2A9.2 9.2 0 0 1 19.8 7.12L17.51 8.56A6.5 6.5 0 0 1 18.33 10.54L20.96 9.93A9.2 9.2 0 0 1 20.96 14.07L18.33 13.46A6.5 6.5 0 0 1 17.51 15.44L19.8 16.88A9.2 9.2 0 0 1 16.88 19.8L15.44 17.51A6.5 6.5 0 0 1 13.46 18.33L14.07 20.96A9.2 9.2 0 0 1 9.93 20.96L10.54 18.33A6.5 6.5 0 0 1 8.56 17.51L7.12 19.8A9.2 9.2 0 0 1 4.2 16.88L6.49 15.44A6.5 6.5 0 0 1 5.67 13.46L3.04 14.07A9.2 9.2 0 0 1 3.04 9.93L5.67 10.54A6.5 6.5 0 0 1 6.49 8.56L4.2 7.12A9.2 9.2 0 0 1 7.12 4.2L8.56 6.49A6.5 6.5 0 0 1 10.54 5.67Z'],
    refresh: ['M21 12a9 9 0 11-3.2-6.9', 'M21 3v6h-6'],
    trash: ['M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6'],
    retire: ['M12 7v5l3.5 2'],
    check: ['M5 12.5l4.5 4.5L19 7'],
    swap: ['M7 10h13l-3-3M17 14H4l3 3'],
    repeat: ['M4 12V10.5A4 4 0 018 6.5h11', 'M16 3.5l3.5 3-3.5 3', 'M20 12v1.5a4 4 0 01-4 4H5', 'M8 20.5l-3.5-3 3.5-3'],
    wallet: ['M2.5 10h19M16 14.5h2']
  } as const;
  export type FinIconName = keyof typeof PATHS;
</script>

<script lang="ts">
  let { name, size = 20 }: { name: FinIconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'gear'}<circle cx="12" cy="12" r="2.9" />{/if}
  {#if name === 'retire'}<circle cx="12" cy="12" r="9" />{/if}
  {#if name === 'wallet'}<rect x="2.5" y="6" width="19" height="13" rx="2.5" />{/if}
  {#each PATHS[name] as d (d)}<path {d} />{/each}
</svg>
