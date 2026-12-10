<script lang="ts">
  // What an amount holds, label over value (FoodAmount's head, FoodOpen's): P · F · C · 塩分, 食物繊維 a fifth when known,
  // then 「量を確認」 past one sitting's salt or kcal (`slip`: amountCheck), counted once a mount. Rest: data-* on the dl.
  import { g1 } from '#lib/food/index.ts';
  import type { Nutrients } from '#lib/food/nutrition.ts';
  import { formatNum, t } from '#lib/i18n/index.ts';
  import { count } from '#lib/sync/log.ts';
  import Phrases from '../ui/Phrases.svelte';

  interface Props {
    n: Nutrients;
    /** Fibre at this amount, or null (unknown or none: no fifth cell). */
    fib: number | null;
    slip: 'salt' | 'kcal' | 'mix' | null;
    /** The grams shown (a seasoning mix's 「量を確認」 says them). */
    shownG: number;
  }
  let { n, fib, slip, shownG, ...rest }: Props & Record<`data-${string}`, unknown> = $props();

  let slipSeen = false;
  $effect(() => {
    if (slip && !slipSeen) (slipSeen = true), count('act:food.big.shown');
  });
</script>

<dl class="nut" {...rest}>
  <div><dt>{t('food.p')}</dt><dd class="money">{g1(n.p)}{#if n.p !== null}<small>g</small>{/if}</dd></div>
  <div><dt>{t('food.fa')}</dt><dd class="money">{g1(n.fa)}{#if n.fa !== null}<small>g</small>{/if}</dd></div>
  <div><dt>{t('food.c')}</dt><dd class="money">{g1(n.c)}{#if n.c !== null}<small>g</small>{/if}</dd></div>
  <div><dt>{t('food.s')}</dt><dd class="money" data-salt>{g1(n.s)}{#if n.s !== null}<small>g</small>{/if}</dd></div>
  {#if fib !== null}<div data-food-fib><dt>{t('food.fi')}</dt><dd class="money">{fib.toFixed(1)}<small>g</small></dd></div>{/if}
</dl>
{#if slip}<p class="slip" data-food-big={slip}><b>{t('food.big.head')}</b>{' '}<Phrases text={t(`food.big.${slip}`, { n: formatNum(slip === 'salt' ? Math.round(n.s ?? 0) : slip === 'mix' ? shownG : n.kcal) })} /></p>{/if}

<style>
  .nut { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; margin: 0; padding-top: 10px; border-top: 1.5px dashed var(--stitch); }
  .nut div { min-width: 0; }
  /* five (fibre too): each as wide as its label, spread (たんぱく質 whole on an iPhone 15) */
  .nut:has(> :nth-child(5)) { display: flex; justify-content: space-between; }
  .nut:has(> :nth-child(5)) div { min-width: auto; }
  .nut dt { font-size: var(--fs-s); font-weight: 700; color: var(--text-soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nut dd { margin: 2px 0 0; font-size: var(--fs-body); }
  .nut small { margin-left: 2px; font-size: var(--fs-s); color: var(--text-soft); }
  /* 量を確認: quiet (the soft text, no colour of alarm), as 表示値を確認 */
  .slip { margin: -4px 0 0; font-size: var(--fs-s); color: var(--text-soft); line-height: 1.4; }
  .slip b { color: var(--text); }
</style>
