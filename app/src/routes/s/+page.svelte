<script lang="ts">
  // `/s#<token>`: a 共有リンク's page (components/share/SharePage.svelte; docs/travel.md "Sharing"). Served as its own
  // shell (build-pages/s.html: scripts/headers.ts) without the island's preloads; the root layout runs bare here.
  import SharePage from '#lib/components/share/SharePage.svelte';
  import { islandKitLoader } from '#lib/components/ui/islandKit.svelte.ts';

  // its toasts' figures, fetched when one is drawn (ui/islandKit.svelte.ts: here, never in the root layout, so their
  // stylesheets stay out of お金's first load)
  islandKitLoader(() => import('#lib/components/ui/islandKitParts.ts'));
</script>

<SharePage />
