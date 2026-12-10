<script lang="ts">
  // A 絵 picture (pictures.ts: hotlinked, never kept by the worker: offline each one fails) with its fallback, the one
  // way (R9b S-L6: written seven times, two with no onerror of their own): the picture, else its Japanese (`ja`), else
  // nothing; a new picture is tried again. `shadow`: the card's lift under it.
  //   <Pic p={PICTURES[i]} size={48} ja shadow />
  import { pictureSrc, type Picture } from '../pictures.ts';

  let { p, size, ja = false, shadow = false }: { p: Picture; size: number; ja?: boolean; shadow?: boolean } = $props();
  /** The source that failed (another picture since: tried again). */
  let failed = $state<string | null>(null);
  const src = $derived(pictureSrc(p));
</script>

{#if failed === src}{#if ja}<span class="cja">{p.ja}</span>{/if}{:else}<img {src} alt="" width={size} height={size} class:shadow referrerpolicy="no-referrer" onerror={() => (failed = src)} />{/if}

<style>
  img { flex: none; object-fit: contain; }
  img.shadow { filter: drop-shadow(0 2px 0 rgb(0 0 0 / .12)); }
  .cja { font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--c-ink); padding: 0 6px; }
</style>
