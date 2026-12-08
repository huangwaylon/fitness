<script lang="ts">
  // A trail pushed as a level inside another feature (旅行's hike day: docs/design.md "Navigation" › Cross-feature): its
  // view (TrailView) on the app's source, ‹ back to where it was opened (`backTo` that level's title), ✕ the whole sheet.
  // Its own chunk (旅行 loads it on the tap: the trails, the map, the record's hikes and photos with it).
  import TrailView from './TrailView.svelte';
  import { appSource } from './appSource.ts';
  import { provideSource } from './source.ts';

  let { slug, backTo, onback, onclose }: { slug: string; backTo: string; onback: () => void; onclose: () => void } = $props();
  provideSource(appSource);
  const trail = $derived(appSource.trail(slug));
  let view: { escape(): boolean } | undefined = $state();
  /** Esc: the trail's place card, the full sheet folded (true: done). */
  export const escape = (): boolean => !!view?.escape();
</script>

{#if trail}<TrailView bind:this={view} {trail} {backTo} {onback} {onclose} />{/if}
