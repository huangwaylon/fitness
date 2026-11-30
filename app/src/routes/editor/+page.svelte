<script lang="ts">
  // しまの エディター (docs/island-layout.md "The editor"): components/editor/EditorPage.svelte, in its own chunk (vite.config.ts
  // `editor`: kept once used, never precached).
  import Lazy from '#lib/components/ui/Lazy.svelte';
</script>

<svelte:head>
  <meta name="robots" content="noindex,nofollow" />
  <title>島のエディター</title>
</svelte:head>

<Lazy load={() => import('#lib/components/editor/EditorPage.svelte')}>{#snippet children(EditorPage)}<EditorPage />{/snippet}</Lazy>
