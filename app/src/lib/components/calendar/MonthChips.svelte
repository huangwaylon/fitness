<script lang="ts">
  // The form's months (月（6か月まで）): a chip a month, six to a row under a heading a year (this year's and next's; a
  // past month only when it's already chosen), each a toggle (aria-pressed, 44px). A seventh pick takes nothing and says
  // so under the chips.
  import { CAL_MONTHS_MAX } from '#lib/contract/calendar.ts';
  import { t } from '#lib/i18n/index.ts';
  import { monthName } from '#lib/i18n/month.ts';
  import { cue } from '#lib/sound/cues.ts';
  import Phrases from '../ui/Phrases.svelte';

  let { value = $bindable(), thisMonth }: { value: string[]; thisMonth: string } = $props();

  const pad = (n: number) => String(n).padStart(2, '0');
  /** The years shown and their months: this year from this month on, next year whole; a chosen month of any other
   *  time where it falls. */
  const years = $derived.by(() => {
    const y0 = Number(thisMonth.slice(0, 4));
    const all = new Set([...[0, 1].flatMap((d) => Array.from({ length: 12 }, (_, i) => `${y0 + d}-${pad(i + 1)}`)).filter((m) => m >= thisMonth), ...value]);
    const by = new Map<string, string[]>();
    for (const m of [...all].sort()) by.set(m.slice(0, 4), [...(by.get(m.slice(0, 4)) ?? []), m]);
    return [...by];
  });
  let full = $state(false);
  function flip(m: string) {
    if (value.includes(m)) {
      value = value.filter((x) => x !== m);
      full = false;
    } else if (value.length >= CAL_MONTHS_MAX) {
      full = true;
      return cue('boop');
    } else value = [...value, m].sort();
    cue('tick');
  }
</script>

<div class="months" data-cal-months={value.length}>
  {#each years as [y, ms] (y)}
    <h4 class="yr" id="cal-yr-{y}">{t('cal.year', { y })}</h4>
    <div class="grid" role="group" aria-labelledby="cal-yr-{y}">
      {#each ms as m (m)}
        <button type="button" class="chip" aria-pressed={value.includes(m)} data-cal-month={m} data-sfx="self" onclick={() => flip(m)}>{monthName(Number(m.slice(5, 7)))}</button>
      {/each}
    </div>
  {/each}
  {#if full}<p class="hint" role="status" data-cal-months-max><Phrases text={t('cal.fMonthsMax')} /></p>{/if}
</div>

<style>
  .months { display: grid; gap: 6px; }
  .yr { margin: 4px 0 0; font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
  .chip {
    appearance: none; cursor: pointer; min-height: var(--hit); padding: 0; border-radius: 12px; border: 0;
    background: var(--c-cream); color: var(--text); box-shadow: inset 0 0 0 1.5px var(--stitch);
    font: 700 var(--fs-s)/1 var(--font-ui); font-variant-numeric: tabular-nums;
  }
  .chip[aria-pressed='true'] { background: var(--tile-calendar); color: #fff; box-shadow: none; }
  .hint { margin: 0; font: 700 var(--fs-s)/1.35 var(--font-ui); color: var(--c-coral-text); }
</style>
