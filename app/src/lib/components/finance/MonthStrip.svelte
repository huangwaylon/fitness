<script lang="ts">
  // お金's month switcher: ‹ the month and its spend ›, › stopping at this month and ‹ at the oldest with data. The
  // month's name is a live region (a step is heard).
  import NavButton from '../ui/NavButton.svelte';
  import { shiftMonth } from '#lib/finance/dates.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { monthLabel } from './view.ts';

  interface Props {
    month: string;
    first: string;
    last: string;
    /** The month's spend (expenses only). */
    spend: number;
    onpick: (month: string) => void;
  }
  let { month, first, last, spend, onpick }: Props = $props();
  const label = $derived(monthLabel(month, last, i18n.locale));
</script>

<div class="strip" data-fin-month={month}>
  <span class="nb" class:off={month <= first}>
    <NavButton kind="back" label={t('fin.monthPrev')} sfx="tick" data-fin-prev onclick={() => month > first && onpick(shiftMonth(month, -1))} />
  </span>
  <div class="mid">
    <h3 class="m" aria-live="polite">{label}</h3>
    <p class="s"><span>{t('fin.spend')}</span> <b class="yen" data-fin-spend={spend}>{formatYen(spend)}</b></p>
  </div>
  <span class="nb next" class:off={month >= last}>
    <NavButton kind="back" label={t('fin.monthNext')} sfx="tick" data-fin-next onclick={() => month < last && onpick(shiftMonth(month, 1))} />
  </span>
</div>

<style>
  .strip { display: flex; align-items: center; gap: 4px; min-height: 52px; }
  .mid { flex: 1; min-width: 0; text-align: center; display: grid; gap: 2px; }
  .m { margin: 0; font: 700 var(--fs-talk)/1.2 var(--font-ui); }
  .s { margin: 0; font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .s b { font: 600 var(--fs-body)/1 var(--font-num); color: var(--text); font-variant-numeric: tabular-nums; }
  .nb { flex: none; display: flex; }
  .nb.next :global(svg) { rotate: 180deg; }
  .nb.off { visibility: hidden; }
</style>
