<script lang="ts">
  // ‹ the month › (MonthNav.jsx): › stops at this month; the month's name is a heading and a live region (the arrows
  // change everything under it and say nothing themselves).
  import { shiftMonth } from '#lib/finance/dates.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import FinIcon from './FinIcon.svelte';
  import { monthLabel } from './view.ts';

  let { month, thisMonth, onpick }: { month: string; thisMonth: string; onpick: (m: string) => void } = $props();
</script>

<div class="month-nav" data-fin-month={month}>
  <button type="button" class="fbtn fbtn--icon" aria-label={t('fin.monthPrev')} data-fin-prev data-sfx="tick" onclick={() => onpick(shiftMonth(month, -1))}><FinIcon name="left" /></button>
  <h2 class="month-nav__label" aria-live="polite">{monthLabel(month, thisMonth, i18n.locale)}</h2>
  <button type="button" class="fbtn fbtn--icon" disabled={month >= thisMonth} aria-label={t('fin.monthNext')} data-fin-next data-sfx="tick" onclick={() => onpick(shiftMonth(month, 1))}><FinIcon name="right" /></button>
</div>
