<script lang="ts">
  // `/money/`: お金's own installable app (docs/finance.md): its own manifest, service worker and cache, the finance slice
  // only. Served bare (ui-state/paths.ts isMoney): no app shell, no island, no three.js.
  // its own Zen Maru Gothic, the characters its text can hold (scripts/font-subsets.ts `money`): never the app's six
  import '#lib/styles/fonts-money.css';
  import MoneyApp from '#lib/components/finance/MoneyApp.svelte';
</script>

<MoneyApp />
