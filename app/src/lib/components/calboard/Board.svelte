<script lang="ts">
  // The calendar board (docs/calendar.md "The board"): the friends' viewer's page and the app's カレンダー sheet's, over
  // a CalSync (lib/calendar/sync.svelte.ts: the data, the name, the mode, the saving). Top to bottom: the who row
  // (sticky, the status line under it), the month stepper, 月…日, the month's grid (7 columns, 52 px rows on a short
  // screen, 58 otherwise: a whole month above the fold at 375×667), then the legend, the month's holidays, and either
  // まとめて入力… (input) or 候補日 (results), then 入力状況. A day tapped: input, my mark cycles (the live region says
  // 1月11日（月） 参加できる: the marks read out by their words); results, its detail. A name picked, the focus on it.
  // No column per person anywhere: counts, the detail's chips, the searchable picker. `pad`: the page's sides (12 px
  // and the safe areas), where nothing round it pads.
  import '#lib/i18n/calboard.ts';
  import { tick } from 'svelte';
  import { calDates, type CalMark } from '#lib/contract/calendar.ts';
  import { calWeeks, dayCol, firstMonth } from '#lib/calendar/grid.ts';
  import { jpHoliday } from '#lib/calendar/jpHolidays.ts';
  import { bestDays, dayName, dayTally, monthName, myMark, shortDay } from '#lib/calendar/summary.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { md } from '#lib/i18n/format.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import BestDays from './BestDays.svelte';
  import BulkFill from './BulkFill.svelte';
  import DayCell from './DayCell.svelte';
  import DayDetail from './DayDetail.svelte';
  import MonthStepper from './MonthStepper.svelte';
  import NamePick from './NamePick.svelte';
  import Progress from './Progress.svelte';
  import WhoRow from './WhoRow.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { sync, pad = false }: { sync: CalSync; pad?: boolean } = $props();
  const L = $derived(i18n.locale);
  const today = $derived(dayKey(minuteNow()));
  const data = $derived(sync.data);
  const dates = $derived(calDates(data.months));
  let stepped = $state<string | null>(null);
  const month = $derived(stepped && data.months.includes(stepped) ? stepped : firstMonth(data.months, today));
  const weeks = $derived(calWeeks(month));
  const name = $derived(data.members.find((m) => m.id === sync.me)?.name ?? null);
  const input = $derived(sync.mode === 'input' && !!sync.me);
  const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
  const holidays = $derived(calDates([month]).flatMap((d) => { const h = jpHoliday(d); return h ? [`${md(d)} ${pick(h, L)}`] : []; }));
  const best = $derived(input ? [] : bestDays(data, dates, today));

  let picking = $state(false);
  let detail = $state(false);
  let day = $state('');
  /** The live region's words for the last tap. */
  let said = $state('');

  let el = $state<HTMLElement>();

  const word = (v: CalMark | '') => t(v ? `calboard.mark.${v}` : 'calboard.mark.none');
  /** A week's name: its first and last day in the month. */
  function weekName(w: readonly (string | null)[]) {
    const ds = w.filter((d) => d !== null);
    return t('calboard.week', { a: md(ds[0]), b: md(ds[ds.length - 1]) });
  }

  function tapDay(d: string) {
    if (!input) return openDay(d);
    sync.tap(d);
    said = `${dayName(d, L)} ${word(myMark(sync.data, sync.me, d))}`;
  }
  async function pickName(id: string | null) {
    sync.setMe(id);
    // (名前を選んで入力 is gone: the focus on the name now, not lost to the page)
    await tick();
    if (id) el?.querySelector<HTMLElement>('[data-cal-me]')?.focus();
  }
  function openDay(d: string) {
    day = d;
    detail = true;
  }
</script>

<div class="board" class:pad data-cal-board data-mode={sync.mode} bind:this={el}>
  <WhoRow {sync} {name} onpick={() => (picking = true)} />
  <MonthStepper months={data.months} {month} label={monthName(month, L)} onstep={(m) => (stepped = m)} />
  <div class="wk" aria-hidden="true">{#each WEEK as n (n)}<span class:sat={n === 6} class:sun={n === 7}>{L === 'ja' ? t(`weekday.${n}`) : t(`weekday.${n}`).slice(0, 2)}</span>{/each}</div>
  <div class="grid" data-cal-grid>
    {#each weeks as w, wi (wi)}
      <div class="week" role="group" aria-label={weekName(w)}>
        {#each w as d, ci (ci)}
          {#if d}
            {@const n = dayTally(data, d)}
            {@const mine = myMark(data, sync.me, d)}
            <DayCell date={d} mode={input ? 'input' : 'results'} tally={n} {mine} col={dayCol(d)} holiday={!!jpHoliday(d)} today={d === today} past={d < today}
              label={input ? t('calboard.day.input', { date: dayName(d, L), mark: word(mine) }) : t('calboard.day.results', { date: dayName(d, L), counts: t('calboard.counts', { ...n }) })} onclick={() => tapDay(d)} />
          {:else}<span></span>{/if}
        {/each}
      </div>
    {/each}
  </div>
  <div class="key">
    <p class="legend" data-cal-legend><Phrases text={t(input ? 'calboard.legend.input' : 'calboard.legend.results')} /></p>
    {#if holidays.length}<p class="hol" data-cal-holidays><Phrases text={t('calboard.holidays', { list: holidays.join(' · ') })} /></p>{/if}
  </div>
  <div class="below">
    {#if input}
      <BulkFill {sync} {month} title={monthName(month, L)} />
    {:else}
      <BestDays days={best} label={(d) => shortDay(d, L)} onopen={openDay} />
    {/if}
    <Progress {data} />
  </div>
  <p class="sr-only" aria-live="polite" data-cal-said><Phrases text={said} /></p>
</div>

<NamePick bind:open={picking} {data} me={sync.me} onpick={pickName} />
{#if day}<DayDetail bind:open={detail} date={day} {dates} {data} me={sync.me} title={dayName(day, L)} onset={(v) => sync.set(day, v)} ongo={(d) => (day = d)} />{/if}

<style>
  .board { --gold-text: color-mix(in srgb, var(--c-gold-lip) 50%, var(--c-ink)); display: flex; flex-direction: column; }
  .pad { padding: 0 calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 32px) calc(12px + var(--safe-left)); }
  .wk { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; height: 20px; margin-top: 4px; align-items: center; text-align: center; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .wk .sat { color: var(--sky-text); }
  .wk .sun { color: var(--coral-text); }
  .grid { display: grid; gap: 4px; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 4px; height: 58px; }
  @media (max-height: 700px) { .week { height: 52px; } }
  .key { display: grid; gap: 6px; margin-top: 10px; }
  .below { display: grid; gap: 16px; margin-top: 10px; }
  .legend, .hol { margin: 0; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); text-align: center; }
  .hol { color: var(--coral-text); }
</style>
