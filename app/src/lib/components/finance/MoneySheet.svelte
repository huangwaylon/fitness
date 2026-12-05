<script lang="ts">
  // お金 in the island app (docs/finance.md): the menu tile opens it full height, its own chunk with its strings, the
  // app's ✕ in its band. Members only: the guest has no tile.
  import '#lib/i18n/money.ts';
  import Sheet from '../ui/Sheet.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import MoneyView from './MoneyView.svelte';
  import { islandMoney } from './island.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let { open = $bindable() }: { open: boolean } = $props();
</script>

{#snippet closer()}<NavButton kind="close" onclick={() => (open = false)} data-fin-close />{/snippet}

<Sheet bind:open tunes label={t('fin.title')} variant="full" name="money">
  <div class="ms">
    <MoneyView src={islandMoney} {closer} />
  </div>
</Sheet>

<style>
  .ms { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 var(--safe-right) 0 var(--safe-left); --fin-top: var(--ui-top); }
</style>
