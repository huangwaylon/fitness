<script lang="ts">
  // A day on the board (docs/calendar.md "The board"): a button, its day number top-left (土 sky, 日・祝 coral, today
  // a filled disc). Results: ◎ when everyone answered ○, else the ○ count (blank when nobody answered), `✕2` under it
  // when any, the cell tinted in four steps of the ○ share. Input: my mark big (○ leaf, △ gold, ✕ coral, – soft), the
  // group's `○18` under it. Symbols always beside the colour; every text ≥ 13 px. A past day soft, still markable.
  import type { CalMark } from '#lib/contract/calendar.ts';
  import { allIn, tintOf, type DayTally } from '#lib/calendar/summary.ts';

  interface Props {
    date: string;
    mode: 'input' | 'results';
    tally: DayTally;
    mine: CalMark | '';
    /** 0 Monday … 6 Sunday. */
    col: number;
    holiday: boolean;
    today: boolean;
    past: boolean;
    label: string;
    onclick: () => void;
  }
  let { date, mode, tally, mine, col, holiday, today, past, label, onclick }: Props = $props();
  const SIGN = { o: '○', a: '△', x: '✕', '': '–' } as const;
  const answered = $derived(tally.o + tally.a + tally.x > 0);
  const tint = $derived(mode === 'results' && answered ? tintOf(tally) : 0);
</script>

<button type="button" class="day" class:past class:sat={col === 5} class:red={col === 6 || holiday} data-day={date} data-tint={tint || undefined} aria-label={label} data-sfx="tick" {onclick}>
  <span class="n" class:today>{Number(date.slice(8))}</span>
  {#if mode === 'results'}
    {#if answered}<b class="big" data-count>{allIn(tally) ? '◎' : tally.o}</b>{/if}
    {#if tally.x}<span class="sub x" data-x>✕{tally.x}</span>{/if}
  {:else}
    <b class="big mark" data-mine={mine || 'none'}>{SIGN[mine]}</b>
    {#if tally.o}<span class="sub">○{tally.o}</span>{/if}
  {/if}
</button>

<style>
  .day {
    appearance: none; border: 0; margin: 0; padding: 18px 0 0; position: relative; min-width: 0; height: 100%;
    display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 1px;
    border-radius: 10px; background: var(--card); color: var(--text); cursor: pointer; overflow: hidden;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-edge) 16%, transparent);
    font-variant-numeric: tabular-nums; -webkit-tap-highlight-color: transparent;
    transition: background-color 120ms;
  }
  .day:active { background: var(--hl); }
  .day[data-tint='1'] { background: color-mix(in srgb, var(--c-leaf) 14%, var(--card)); }
  .day[data-tint='2'] { background: color-mix(in srgb, var(--c-leaf) 26%, var(--card)); }
  .day[data-tint='3'] { background: color-mix(in srgb, var(--c-leaf) 38%, var(--card)); }
  .day.past { background: color-mix(in srgb, var(--card) 45%, transparent); box-shadow: none; }
  .n { position: absolute; top: 3px; left: 4px; min-width: 18px; height: 18px; padding: 0 3px; box-sizing: border-box; border-radius: 9px;
    display: grid; place-items: center; font: 600 var(--fs-s)/1 var(--font-num); }
  .sat .n { color: var(--sky-text); }
  .red .n { color: var(--coral-text); }
  .past .n { color: var(--text-soft); }
  .n.today { background: var(--text); color: var(--card); }
  .big { font: 700 17px/1 var(--font-num); }
  .mark { font-size: 22px; }
  [data-mine='o'] { color: var(--leaf-text); }
  [data-mine='a'] { color: var(--gold-text); }
  [data-mine='x'] { color: var(--coral-text); }
  [data-mine='none'] { color: var(--text-soft); font-weight: 500; }
  .sub { font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  .sub.x { color: var(--coral-text); }
  @media (max-height: 700px) { .day { padding-top: 16px; } }
</style>
