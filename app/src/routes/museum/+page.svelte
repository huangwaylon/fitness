<script lang="ts">
  // はくぶつかん: the museum's inside (docs/design.md "The museum"), its own screen behind the museum's door on the island.
  // (MuseumRoom in its own chunk, vite.config.ts `museum`: kept once used, never precached, like its models)
  import Lazy from '#lib/components/ui/Lazy.svelte';
  import { week } from '#lib/store/week.svelte.ts';

  const view = $derived(week.view);
</script>

{#if view}<Lazy load={() => import('#lib/components/museum/MuseumRoom.svelte')}>{#snippet children(MuseumRoom)}<MuseumRoom {view} />{/snippet}</Lazy>{/if}
