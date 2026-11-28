<script lang="ts">
  // `/money/`: お金's own installable app (docs/finance.md): its own manifest, service worker and cache, the finance slice
  // only. Served bare (ui-state/paths.ts isMoney): no app shell, no island, no three.js.
  // A window ≥ 900 px wide is the desk view instead (お金の管理: components/finance/desk/, its own lazy chunk;
  // docs/finance.md "The desktop"); narrower, the phone's.
  // its own Zen Maru Gothic, the characters its text can hold (scripts/font-subsets.ts `money`): never the app's six
  import '#lib/styles/fonts-money.css';
  import { onMount } from 'svelte';
  import MoneyApp from '#lib/components/finance/MoneyApp.svelte';
  import Lazy from '#lib/components/ui/Lazy.svelte';

  const wideQuery = matchMedia('(min-width: 900px)');
  let wide = $state(wideQuery.matches);
  onMount(() => {
    const on = () => (wide = wideQuery.matches);
    wideQuery.addEventListener('change', on);
    return () => wideQuery.removeEventListener('change', on);
  });
</script>

{#if wide}
  <Lazy load={() => import('#lib/components/finance/desk/DeskApp.svelte')}>{#snippet children(Desk)}<Desk />{/snippet}</Lazy>
{:else}
  <MoneyApp />
{/if}
