<script lang="ts">
  // お金 in the island app (docs/finance.md): the menu's tile opens it, full height (Sheet's `full`), its own chunk with its
  // strings: the old app's screen (MoneyView) with the app's ✕ in its band, back to the island. ホームに追加 lives in its
  // 設定. A member's only: the guest has no tile, and its snapshot no money.
  import '#lib/i18n/money.ts';
  import Sheet from '../ui/Sheet.svelte';
  import MoneyView from './MoneyView.svelte';
  import { islandMoney } from './island.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let { open = $bindable() }: { open: boolean } = $props();
</script>

<Sheet bind:open tunes label={t('fin.title')} variant="full" name="money">
  <div class="ms">
    <MoneyView src={islandMoney} onclose={() => (open = false)} />
  </div>
</Sheet>

<style>
  .ms { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 var(--safe-right) 0 var(--safe-left); --fin-top: var(--ui-top); }
</style>
