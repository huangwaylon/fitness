<script lang="ts">
  // お金 in the island app (docs/finance.md): the menu's tile opens it, full height (Sheet's `full`, the kit), its own
  // chunk with its strings. One title bar (お金, ＋ before ✕), MoneyView (the balance, the month, 記録 · 定期 · グラフ),
  // and under 記録 the row that makes お金 an app of its own on the home screen (PairHome: the three Safari steps and a
  // one-time code). A member's only: the guest has no tile, and its snapshot no money.
  import '#lib/i18n/money.ts';
  import Sheet from '../ui/Sheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import Icon from '../ui/Icon.svelte';
  import MoneyView from './MoneyView.svelte';
  import PairHome from './PairHome.svelte';
  import { islandMoney } from './island.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  let view: MoneyView | undefined = $state();
  let home = $state(false);
</script>

{#snippet add()}<NavButton kind="tool" icon="plus" popup sfx="open" label={t('fin.add')} data-fin-add onclick={() => view?.add()} />{/snippet}
{#snippet extra()}
  <button type="button" class="prow go" data-fin-home aria-haspopup="dialog" data-sfx="tick" onclick={() => (home = true)}>
    <span class="prl">{t('fin.home')}<small>{t('fin.home.sub')}</small></span>
    <span class="chev"><Icon name="chevron-right" size={22} stroke={2.6} /></span>
  </button>
{/snippet}

<Sheet bind:open tunes label={t('fin.title')} variant="full" name="money">
  <div class="ms">
    <NavBar title={t('fin.title')} trailing={add} onclose={() => (open = false)} />
    <MoneyView bind:this={view} src={islandMoney} {extra} />
  </div>
  {#if home}<PairHome bind:open={home} />{/if}
</Sheet>

<style>
  .ms { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding: var(--ui-top) var(--safe-right) 0 var(--safe-left); }
  .ms > :global(.navbar) { margin-inline: 6px; }
  .chev { flex: none; display: flex; color: var(--text-soft); }
</style>
