<script lang="ts">
  // A day's detail (docs/calendar.md "The viewer"): a paper sheet titled 1月11日（月）成人の日 (✕ only: no ‹ in its
  // bar), the counts ○ · △ · ✕ · 未入力 between 前の日 and 次の日 (every chosen day in turn), then everyone's name under
  // ○ / △ / ✕ / 未入力 as chips, none folded (30 fit one scroll). With a name, 自分： ○ △ ✕ 消す sets my mark that day.
  // The symbols are read out by their words (calboard.mark.*); a step to another day says it and its counts.
  import { markAt, type CalData, type CalMark } from '#lib/contract/calendar.ts';
  import { MARK_SIGN, dayTally, myMark } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Segmented from '#lib/components/ui/Segmented.svelte';
  import Sheet from '#lib/components/ui/Sheet.svelte';
  import StatStrip from '#lib/components/ui/StatStrip.svelte';

  interface Props {
    open: boolean;
    date: string;
    dates: readonly string[];
    data: CalData;
    me: string | null;
    title: string;
    onset: (v: CalMark | '') => void;
    ongo: (date: string) => void;
  }
  let { open = $bindable(), date, dates, data, me, title, onset, ongo }: Props = $props();
  const i = $derived(dates.indexOf(date));
  const n = $derived(dayTally(data, date));
  const KINDS = ['o', 'a', 'x', 'none'] as const;
  const groups = $derived(KINDS.map((k) => ({ k, names: data.members.filter((m) => (markAt(data.marks[m.id] ?? {}, date) || 'none') === k) })));
  const mine = $derived(myMark(data, me, date) || 'clear');
  const MINE = $derived((['o', 'a', 'x', 'clear'] as const).map((id) => (id === 'clear' ? { id, label: t('calboard.mark.clear') } : { id, label: MARK_SIGN[id], name: t(`calboard.mark.${id}`) })));
  const counts = $derived(t('calboard.counts', { ...n }));
  /** A step to another day, said (with its counts) till the sheet closes. */
  let stepped = $state(false);
  $effect(() => {
    if (!open) stepped = false;
  });
  const go = (d: string) => ((stepped = true), ongo(d));
  const head = (k: (typeof KINDS)[number]) => (k === 'none' ? t('calboard.none') : t(`calboard.mark.${k}`));
</script>

<Sheet bind:open {title} name="cal-day">
  <div class="dd" data-cal-detail={date}>
    <div class="strip">
      <button type="button" class="disc" aria-label={t('calboard.prev')} aria-disabled={i <= 0 || undefined} data-cal-prev data-sfx="tick" onclick={() => i > 0 && go(dates[i - 1])}><Icon name="back" size={20} /></button>
      <span class="sr-only">{counts}</span>
      <div class="counts" aria-hidden="true"><StatStrip items={[{ label: MARK_SIGN.o, value: n.o }, { label: MARK_SIGN.a, value: n.a }, { label: MARK_SIGN.x, value: n.x }, { label: t('calboard.none'), value: n.none }]} /></div>
      <button type="button" class="disc" aria-label={t('calboard.next')} aria-disabled={i >= dates.length - 1 || undefined} data-cal-next data-sfx="tick" onclick={() => i < dates.length - 1 && go(dates[i + 1])}><Icon name="chevron-right" size={20} /></button>
    </div>
    {#if me}
      <div class="mine"><span>{t('calboard.mine')}</span><Segmented items={MINE} value={mine} label={t('calboard.mine')} attr="cal-set" onpick={(v) => onset(v === 'clear' ? '' : v)} /></div>
    {/if}
    {#each groups as g (g.k)}
      {#if g.names.length}
        <section data-cal-group={g.k}>
          <h4>{#if g.k !== 'none'}<span aria-hidden="true">{`${MARK_SIGN[g.k]} `}</span>{/if}{head(g.k)} <small>{g.names.length}</small></h4>
          <ul class="chips">{#each g.names as m (m.id)}<li class:me={m.id === me}>{m.name}</li>{/each}</ul>
        </section>
      {/if}
    {/each}
    <span class="sr-only" aria-live="polite" data-cal-detail-said>{stepped ? t('calboard.day.results', { date: title, counts }) : ''}</span>
  </div>
</Sheet>

<style>
  .dd { display: grid; gap: 12px; padding-bottom: 4px; }
  .strip { display: flex; align-items: center; gap: 4px; border-radius: var(--r-row); background: var(--card); box-shadow: var(--sh-lip-s); padding: 0 2px; }
  .counts { flex: 1; min-width: 0; }
  /* (the kit's labels 11 px: here they are the symbols themselves, ≥ 13) */
  .strip :global(dt) { font-size: var(--fs-s); }
  .disc[aria-disabled='true'] { color: color-mix(in srgb, var(--text-soft) 40%, transparent); cursor: default; }
  .disc[aria-disabled='true']::before { background: none; box-shadow: none; }
  .mine { display: flex; align-items: center; gap: 10px; }
  .mine span { flex: none; font: 700 var(--fs-body)/1 var(--font-ui); }
  .mine :global(.seg) { flex: 1; }
  section { display: grid; gap: 6px; }
  h4 { margin: 0; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  h4 small { font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  [data-cal-group='x'] h4 { color: var(--coral-text); }
  [data-cal-group='o'] h4 { color: var(--leaf-text); }
  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chips li { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: var(--r-pill); background: var(--card); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-edge) 22%, transparent); font: 600 var(--fs-s)/1 var(--font-ui); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chips li.me { background: var(--ctl-sel); }
</style>
