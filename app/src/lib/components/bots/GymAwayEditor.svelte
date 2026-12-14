<script lang="ts">
  // ジム's away period (docs/bots.md): ジムの切り替え, the sheet behind the ジム row (GymPage). The gym (one now: 名古屋・千種店
  // Aブース), the kind its lessons may be (どちらでも · ウェイト · マシンピラティス), the days (開始 / 終了: the bot's days,
  // at most AWAY_MAX_NIGHTS nights), 保存 sends it (GymPage `send`, with 取り消す). `note`: the last act's refusal. Its fields are
  // picks, nothing typed (a gym, a kind, two days, set again from the period at each open): navNoDraft, a close loses no draft.
  import Sheet from '../ui/Sheet.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import { t } from '#lib/i18n/index.ts';
  import { shortDay } from '#lib/i18n/when.ts';
  import { gymName } from '#lib/gym/calendar.ts';
  import { AWAY_GYMS, AWAY_KINDS, AWAY_MAX_NIGHTS, addDays, awayRefusal, type ActInput, type Away, type AwayGym, type AwayKind, type Day } from '#lib/gym/contract.ts';

  interface Props {
    open: boolean;
    /** The period set now, or null. */
    away: Away | null;
    /** The bot's today and its last settable day (the rows'). */
    today: Day;
    last: Day;
    onsave: (input: ActInput) => void;
    note: { text: string; retry?: () => void } | null;
    viewOnly?: boolean;
  }
  let { open = $bindable(), away, today, last, onsave, note, viewOnly = false }: Props = $props();

  let gym = $state<AwayGym>(AWAY_GYMS[0]);
  let kind = $state<AwayKind>('any');
  let from = $state<Day>('');
  let to = $state<Day>('');
  // opened: the choices start from the period set; a new one with no days picked (保存 off till both are: one tap never
  // sets a one-day period by accident)
  let was = false;
  $effect(() => {
    if (open && !was) {
      gym = away?.gym ?? AWAY_GYMS[0];
      kind = away?.kind ?? 'any';
      from = away?.from ?? '';
      to = away?.to ?? '';
    }
    was = open;
  });

  const days = (a: Day, b: Day): Day[] => {
    const out: Day[] = [];
    for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
    return out;
  };
  /** 開始: today … the last day (a period under way keeps its own start, before today). */
  const froms = $derived(today && last ? [...(away && away.from < today ? [away.from] : []), ...days(today, last)] : []);
  /** 終了: the start … AWAY_MAX_NIGHTS nights on, at most the last day (never before today). */
  const tos = $derived(from && last ? days(from < today ? today : from, addDays(from, AWAY_MAX_NIGHTS) < last ? addDays(from, AWAY_MAX_NIGHTS) : last) : []);
  const refusal = $derived(from && to ? awayRefusal(from, to, today) : 'bad_away');
  const same = $derived(!!away && away.gym === gym && away.kind === kind && away.from === from && away.to === to);
  const kinds = AWAY_KINDS.map((k) => ({ id: k, label: t(`gym.away.kind.${k}`) }));

  function pickFrom(e: Event) {
    from = (e.currentTarget as HTMLSelectElement).value;
    // (an end picked follows: never before the start, never past its nights)
    if (!to) return;
    if (to < from) to = from;
    if (to > addDays(from, AWAY_MAX_NIGHTS)) to = addDays(from, AWAY_MAX_NIGHTS);
    if (to > last) to = last;
  }

  function save() {
    if (refusal || same || viewOnly) return;
    open = false;
    onsave({ a: 'away', gym, from, to, kind });
  }
</script>

<Sheet bind:open title={t('gym.away.editor')} name="gym.away"
  verb={{ label: t('gym.away.save'), disabled: !!refusal || same || viewOnly, hook: 'gym-away-save', sfx: 'confirm', onclick: save }}>
  <div class="ed" data-gym-away-editor>
    {#if note}
      <LoadError tone="bad" role="alert" data-gym-note text={note.text} onretry={note.retry} />
    {/if}
    {#if viewOnly}<p class="hint" data-gym-view-only><Phrases text={t('bots.viewOnly')} /></p>{/if}
    <div class="ctl" role={viewOnly ? 'group' : undefined} aria-disabled={viewOnly ? 'true' : undefined}>
      <span class="sec-label">{t('gym.away.gym')}</span>
      <!-- (one gym now: a checked row, not a one-pill choice) -->
      <p class="gym" data-gym-away-gym={gym}><Phrases text={gymName(gym)} /></p>

      <span class="sec-label">{t('gym.away.kind')}</span>
      <Segmented items={kinds} value={kind} label={t('gym.away.kind')} attr="gym-away-kind" size="s" grow onpick={(k) => (kind = k as AwayKind)} />
      <p class="hint"><Phrases text={t('gym.away.kindNote')} /></p>

      <span class="sec-label">{t('gym.away.period')}</span>
      <div class="when">
        <label class="sec-label" for="gym-away-from">{t('gym.away.from')}</label>
        <label class="sec-label" for="gym-away-to">{t('gym.away.to')}</label>
        <select id="gym-away-from" class="input pick" data-gym-away-from data-sfx="none" value={from} onchange={pickFrom}>
          {#if !from}<option value="" disabled>{t('gym.away.pick')}</option>{/if}
          {#each froms as d (d)}<option value={d}>{shortDay(d)}</option>{/each}
        </select>
        <select id="gym-away-to" class="input pick" data-gym-away-to data-sfx="none" value={to} onchange={(e) => (to = (e.currentTarget as HTMLSelectElement).value)}>
          {#if !to}<option value="" disabled>{t('gym.away.pick')}</option>{/if}
          {#each tos as d (d)}<option value={d}>{shortDay(d)}</option>{/each}
        </select>
      </div>
      <p class="hint"><Phrases text={t('gym.away.periodNote')} /></p>
      {#if refusal === 'bad_away' && from && to}<p class="hint bad" role="status"><Phrases text={t('gym.away.tooLong', { n: AWAY_MAX_NIGHTS })} /></p>{/if}
    </div>
  </div>
</Sheet>

<style>
  .ed, .ctl { display: grid; gap: 10px; }
  .ed { padding-bottom: 12px; }
  .sec-label { margin: 4px 4px 0; }
  .hint { margin: 0 4px; font-size: var(--fs-s); font-weight: 700; line-height: var(--lh); color: var(--text-soft); }
  .hint.bad { color: var(--coral-text); }
  .gym { margin: 0; padding: 12px 14px; border-radius: var(--r-card); background: var(--card); font: 700 var(--fs-body)/1.3 var(--font-ui); box-shadow: inset 0 0 0 2px var(--c-leaf); }
  /* the start and end side by side, each under its label (the day editor's) */
  .when { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 8px; }
  .when .sec-label { margin-top: 0; }
  .pick { font-family: var(--font-num); }
</style>
