<script lang="ts">
  // お金 in the island app (docs/finance.md): the menu tile opens it full height, its own chunk with its strings, its ✕
  // お金's own icon button in its band beside ↻ and ⚙ (no island in it: no kit disc, no figure). Members only: the guest
  // has no tile. While it's up the page's ground and theme-color are お金's (holdTint): Safari's bars, the keyboard's
  // accessory bar among them, never the island's paper. In お金's own language (lang.svelte.ts), not the island's: the
  // ui parts in it too (pinLocale), its dialog's name (Sheet's `lang`).
  import Sheet from '../ui/Sheet.svelte';
  import FinIcon from './FinIcon.svelte';
  import MoneyView from './MoneyView.svelte';
  import { islandMoney } from './island.svelte.ts';
  import { finLang, t } from './lang.svelte.ts';
  import { pinLocale } from '#lib/i18n/index.ts';
  import { holdTint } from '#lib/ui-state/theme.svelte.ts';
  import { FIN_GROUND } from './skeleton.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  pinLocale(() => finLang.locale);
  $effect(() => {
    if (open) return holdTint(FIN_GROUND);
  });
</script>

{#snippet closer()}<button type="button" class="fbtn fbtn--icon" aria-label={t('common.closeOf', { name: t('fin.title') })} data-fin-close data-sfx="back" onclick={() => (open = false)}><FinIcon name="close" /></button>{/snippet}

<Sheet bind:open tunes label={t('fin.title')} lang={finLang.locale} variant="full" name="money">
  <div class="ms">
    <MoneyView src={islandMoney} {closer} />
  </div>
</Sheet>

<style>
  .ms { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 var(--safe-right) 0 var(--safe-left); --fin-top: var(--ui-top); }
</style>
