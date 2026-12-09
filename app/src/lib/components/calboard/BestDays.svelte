<script lang="ts">
  // 候補日 (docs/calendar.md "The viewer"): the five best days across every month from today on (summary.ts
  // bestDays), each a 44 px row `1/16（土） ○18 · △5 · ✕2` opening its detail.
  import type { BestDay } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { days, label, onopen }: { days: readonly BestDay[]; label: (date: string) => string; onopen: (date: string) => void } = $props();
</script>

<section class="best" data-cal-best>
  <h3>{t('calboard.best')}</h3>
  {#if days.length}
    <div class="card dense">
      {#each days as d (d.date)}
        <button type="button" class="row" data-cal-best-day={d.date} aria-label={t('calboard.day.results', { date: label(d.date), counts: t('calboard.counts', { ...d }) })} data-sfx="tick" onclick={() => onopen(d.date)}>
          <span class="d">{label(d.date)}</span>
          <span class="n">○{d.o} · △{d.a} · <span class:x={d.x > 0}>✕{d.x}</span></span>
          <Icon name="chevron-right" size={18} />
        </button>
      {/each}
    </div>
  {:else}
    <p class="none"><Phrases text={t('calboard.bestNone')} /></p>
  {/if}
</section>

<style>
  .best { display: grid; gap: 6px; }
  h3 { margin: 0; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  .row { font-variant-numeric: tabular-nums; }
  .d { flex: 1; min-width: 0; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  .n { font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); white-space: nowrap; }
  .x { color: var(--coral-text); }
  .row :global(svg) { flex: none; color: var(--text-soft); }
  .none { margin: 0; font-size: var(--fs-s); color: var(--text-soft); }
</style>
