<script lang="ts">
  // The month's spending (SummaryCard.jsx + DonutChart.jsx): 支出 and its total, ひとりあたり as a meter (two values:
  // the number is the chart) with each person's line (負担 by default, 支払い toggled: a per-device preference), and
  // カテゴリー別 as a donut (hand-rolled SVG, a circumference of exactly 100, at most six slices, the tail folded into
  // その他) with its legend (name, value, share). Nothing when the month spent nothing.
  import Phrases from '../ui/Phrases.svelte';
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import { PEOPLE_AB, type People } from './view.ts';

  interface Props {
    total: number;
    byCat: readonly { cat: string; amt: number }[];
    paid: Record<PersonId, number>;
    share: Record<PersonId, number>;
    people: People;
  }
  let { total, byCat, paid, share, people }: Props = $props();

  const KEY = 'island.money.summary';
  let showPaid = $state(globalThis.localStorage?.getItem(KEY) === 'paid');
  function toggle() {
    showPaid = !showPaid;
    try {
      localStorage.setItem(KEY, showPaid ? 'paid' : 'share');
    } catch {
      /* private mode: this visit only */
    }
  }
  const totals = $derived(showPaid ? paid : share);

  const RADIUS = 15.91549431, C = 21, MAX = 6;
  const slices = $derived.by(() => {
    const list = byCat.filter((c) => c.amt > 0).map((c) => ({ key: c.cat, label: c.cat || t('fin.sum.uncategorized'), amt: c.amt }));
    const folded = list.length <= MAX ? list : [...list.slice(0, MAX - 1), { key: '\u0000other', label: t('fin.sum.other'), amt: list.slice(MAX - 1).reduce((n, c) => n + c.amt, 0) }];
    const sum = folded.reduce((n, c) => n + c.amt, 0);
    const gap = folded.length > 1 ? 0.6 : 0;
    let offset = 0;
    return folded.map((s, i) => {
      const pct = (s.amt / sum) * 100;
      const out = { ...s, pct, color: `var(--series-${i + 1})`, dash: Math.max(0, pct - gap), offset: -offset };
      offset += pct;
      return out;
    });
  });
</script>

{#if total}
  <section class="fcard summary" data-fin-summary>
    <div>
      <h3 class="eyebrow">{t('fin.sum.spent')}</h3>
      <p class="summary__total tnum" data-fin-spend={total}><Phrases text={formatYen(total)} /></p>
    </div>

    <div class="summary__section">
      <div class="summary__heading">
        <h3 class="eyebrow">{t('fin.sum.perPerson')}</h3>
        <button type="button" class="fbtn fbtn--sm fbtn--ghost" aria-pressed={showPaid} data-fin-paid-toggle data-sfx="tick" onclick={toggle}>{t('fin.sum.paidToggle')}</button>
      </div>
      {#if totals.A + totals.B > 0}
        <div class="summary__meter" role="img" aria-label={t('fin.sum.meterLabel', { name1: people.label('A'), amount1: formatYen(totals.A), name2: people.label('B'), amount2: formatYen(totals.B) })}>
          <span class="summary__meter-fill" style:flex-grow={totals.A} style:flex-basis="0"></span>
          <span class="summary__meter-fill summary__meter-fill--other" style:flex-grow={totals.B} style:flex-basis="0"></span>
        </div>
      {/if}
      <div class="summary__people">
        {#each PEOPLE_AB as p (p)}
          <span class="summary__person" data-fin-person={p}>
            <span class="summary__person-swatch" class:summary__person-swatch--other={p === 'B'} aria-hidden="true"></span>
            <span class="summary__person-name">{showPaid ? t('fin.paid', { name: people.label(p) }) : t('fin.share', { owner: people.possessive(p) })}</span>
            <span class="summary__person-amount tnum">{formatYen(totals[p])}</span>
          </span>
        {/each}
      </div>
    </div>

    {#if slices.length}
      <div class="summary__section">
        <h3 class="eyebrow">{t('fin.sum.byCategory')}</h3>
        <div class="chart" data-fin-chart>
          <div class="chart__figure">
            <svg class="chart__svg" viewBox="0 0 42 42" role="img" aria-label={t('fin.sum.chartLabel')} focusable="false">
              {#each slices as s (s.key)}
                <circle cx={C} cy={C} r={RADIUS} fill="none" style:stroke={s.color} style:stroke-width="5" stroke-dasharray="{s.dash} {100 - s.dash}" stroke-dashoffset={s.offset}
                  transform="rotate(-90 {C} {C})"><title>{`${s.label} ${formatYen(s.amt)}`}</title></circle>
              {/each}
            </svg>
          </div>
          <ul class="chart__legend">
            {#each slices as s (s.key)}
              <li class="chart__item">
                <span class="chart__swatch" style:background-color={s.color} aria-hidden="true"></span>
                <span class="chart__name">{s.label}</span>
                <span class="chart__value tnum">{formatYen(s.amt)}</span>
                <span class="chart__share tnum">{t('fin.sum.share', { percent: Math.round(s.pct) })}</span>
              </li>
            {/each}
          </ul>
        </div>
      </div>
    {/if}
  </section>
{/if}
