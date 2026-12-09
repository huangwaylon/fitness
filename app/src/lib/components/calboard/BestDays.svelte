<script lang="ts">
  // 候補日 (docs/calendar.md "The board", results): the five best days across every month from today on (summary.ts
  // bestDays), each a 44 px row `1/16（土）  ○18  △5 ✕2` (the ○ count first and bold, a zero left out) opening its
  // detail. The heading says what a cell's number is (数字は○の人数), beside the list that uses it.
  import type { BestDay } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import { shortDay } from '#lib/i18n/format.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Mark from './Mark.svelte';

  let { days, onopen }: { days: readonly BestDay[]; onopen: (date: string) => void } = $props();
</script>

{#if days.length}
  <section class="best" data-cal-best>
    <h3 class="sec-label head">{t('calboard.best')}<span class="cap">{t('calboard.caption')}</span></h3>
    <div class="card dense">
      {#each days as d (d.date)}
        <button type="button" class="row" data-cal-best-day={d.date} aria-label={t('calboard.day.results', { date: shortDay(d.date), counts: t('calboard.counts', { ...d }) })} data-sfx="tick" onclick={() => onopen(d.date)}>
          <span class="d">{shortDay(d.date)}</span>
          <span class="n" aria-hidden="true">
            {#if d.o}<b><Mark v="o" />{d.o}</b>{/if}
            {#if d.a}<span><Mark v="a" />{d.a}</span>{/if}
            {#if d.x}<span><Mark v="x" />{d.x}</span>{/if}
          </span>
          <Icon name="chevron-right" size={18} />
        </button>
      {/each}
    </div>
  </section>
{/if}

<style>
  .best { display: grid; gap: 6px; }
  h3 { margin: 0 4px; }
  .cap { margin-left: auto; font-weight: 600; letter-spacing: 0; }
  .row { font-variant-numeric: tabular-nums; }
  .d { flex: 1; min-width: 0; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  .n { display: flex; align-items: baseline; gap: 10px; white-space: nowrap; font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  .n > * { display: inline-flex; align-items: center; gap: 3px; }
  .n b { font: 700 var(--fs-body)/1 var(--font-num); color: var(--text); }
  .row :global(.ic) { flex: none; color: var(--text-soft); }
</style>
