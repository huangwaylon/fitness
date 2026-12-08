<script lang="ts">
  // お金 in the island app (docs/finance.md): the menu tile opens it full height, its own chunk with its strings, its ✕
  // お金's own icon button in its band beside ↻ and ⚙ (no island in it: no kit disc, no figure). Members only: the guest
  // has no tile. While it's up the page's ground and theme-color are お金's (holdTint): Safari's bars, the keyboard's
  // accessory bar among them, never the island's paper.
  import '#lib/i18n/money.ts';
  import Sheet from '../ui/Sheet.svelte';
  import FinIcon from './FinIcon.svelte';
  import MoneyView from './MoneyView.svelte';
  import { islandMoney } from './island.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { holdTint } from '#lib/ui-state/theme.svelte.ts';
  import { FIN_GROUND } from './skeleton.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  $effect(() => {
    if (open) return holdTint(FIN_GROUND);
  });
</script>

{#snippet closer()}<button type="button" class="fbtn fbtn--icon" aria-label={t('common.closeOf', { name: t('fin.title') })} data-fin-close data-sfx="back" onclick={() => (open = false)}><FinIcon name="close" /></button>{/snippet}

<Sheet bind:open tunes label={t('fin.title')} variant="full" name="money">
  <div class="ms">
    <MoneyView src={islandMoney} {closer} />
  </div>
</Sheet>

<style>
  .ms { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 var(--safe-right) 0 var(--safe-left); --fin-top: var(--ui-top); }
</style>
