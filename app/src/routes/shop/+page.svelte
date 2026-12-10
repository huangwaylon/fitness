<script lang="ts">
  // タヌキ商店: the shop's inside (docs/design.md "The shop"), its own screen behind the shop's door on the island.
  import ShopRoom from '#lib/components/shop/ShopRoom.svelte';
  import { week } from '#lib/store/week.svelte.ts';
  import { noteUse } from '#lib/ui-state/featureUse.ts';
  import { onMount } from 'svelte';

  const view = $derived(week.view);
  // (this phone's use: its page and room engine made ready after its next launches, island/sheetChunks.ts)
  onMount(() => noteUse('shop'));
</script>

{#if view}<ShopRoom {view} />{/if}
