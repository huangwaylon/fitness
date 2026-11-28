<script lang="ts">
  // お金's グラフ: the month's spend by category, the biggest few as bars (each its yen beside it, so the bar is never the
  // only reading), the rest summed as one. Expenses only (a settlement moves money between the two).
  import Phrases from '../ui/Phrases.svelte';
  import { formatYen } from '#lib/finance/money.ts';
  import { t } from '#lib/i18n/index.ts';
  import { chartBars } from './view.ts';

  let { byCat }: { byCat: readonly { cat: string; amt: number }[] } = $props();
  const bars = $derived(chartBars(byCat));
</script>

{#if !bars.length}
  <p class="card pad none"><Phrases text={t('fin.chart.none')} /></p>
{:else}
  <ul class="card pad bars" aria-label={t('fin.chart.label')} data-fin-chart>
    {#each bars as b, i (b.cat ?? '')}
      <li class="bar" style:--i={i}>
        <span class="lbl">{b.cat === null ? t('fin.chart.rest') : b.cat || t('fin.noCat')}</span>
        <span class="track" aria-hidden="true"><i style:width="{Math.max(2, Math.round(b.frac * 100))}%"></i></span>
        <span class="v yen">{formatYen(b.amt)}</span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .none { margin: 0; text-align: center; font-weight: 700; color: var(--text-soft); }
  .bars { list-style: none; margin: 0; display: grid; gap: 12px; }
  .bar { display: grid; grid-template-columns: 5.5em 1fr auto; align-items: center; gap: 10px; min-height: 28px; }
  .lbl { font: 700 var(--fs-s)/1.2 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .track { height: 14px; border-radius: var(--r-pill); background: var(--c-sunk); overflow: hidden; }
  /* the series: CVD-safe in order, on the card (never ベル's gold) */
  .track i { display: block; height: 100%; border-radius: inherit; background: var(--s, var(--person-a)); }
  .bar:nth-child(2) .track i { --s: var(--person-b); }
  .bar:nth-child(3) .track i { --s: var(--c-leaf-edge); }
  .bar:nth-child(4) .track i { --s: var(--c-grape); }
  .bar:nth-child(5) .track i { --s: var(--c-coral-text); }
  .bar:nth-child(6) .track i { --s: var(--c-slate); }
  .v { font: 600 var(--fs-body)/1 var(--font-num); font-variant-numeric: tabular-nums; text-align: end; }
</style>
