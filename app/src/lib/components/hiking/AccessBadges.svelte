<script lang="ts">
  // How a guide trail is reached from Tokyo (lib/hiking/access.ts), as a row of small badges: each mode's icon (the
  // first the usual one), and with `time` the door-to-door minutes (約3時間). An entry not yet checked by us is drawn
  // softer with a 「?」 (its name says 未確認). A trail with none (a registered hike): nothing.
  import Icon, { type IconName } from '../ui/Icon.svelte';
  import { accessOf, type AccessMode } from '#lib/hiking/access.ts';
  import { S, fmtTime } from '#lib/hiking/strings.ts';
  import { guideTime } from '#lib/hiking/user.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { pick } from '../travel/text.ts';

  let { slug, time = false }: { slug: string; time?: boolean } = $props();
  const L = $derived(i18n.locale);
  const a = $derived(accessOf(slug));
  const ICON: Record<AccessMode, IconName> = { car: 'car', shinkansen: 'shinkansen', train: 'train', flight: 'plane-takeoff' };
  const NAME: Record<AccessMode, keyof typeof S> = { car: 'modeCar', shinkansen: 'modeShinkansen', train: 'modeTrain', flight: 'modeFlight' };
  const mins = $derived(time && a?.minutes ? fmtTime(guideTime(`${Math.floor(a.minutes / 60)}:${String(a.minutes % 60).padStart(2, '0')}`), L) : '');
  const label = $derived(a ? `${pick(S.accessFrom, L)}: ${a.modes.map((m) => pick(S[NAME[m]], L)).join('・')}${mins ? ` ${mins}` : ''}${a.confirmed ? '' : `（${pick(S.accessUnsure, L)}）`}` : '');
</script>

{#if a}
  <span class="acc" class:unsure={!a.confirmed} data-access={a.modes.join(' ')} data-confirmed={a.confirmed ? 1 : 0} role="img" aria-label={label}>
    {#each a.modes as m (m)}<span class="m" data-mode={m}><Icon name={ICON[m]} size={14} /></span>{/each}
    {#if mins}<span class="t">{mins}</span>{/if}
    {#if !a.confirmed}<span class="q" aria-hidden="true">?</span>{/if}
  </span>
{/if}

<style>
  .acc { display: inline-flex; align-items: center; gap: 3px; min-width: 0; color: var(--text); font: 600 var(--fs-s)/1 var(--font-num); font-variant-numeric: tabular-nums; }
  .m { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; background: var(--ctl); box-shadow: inset 0 0 0 1.5px var(--edge); }
  .t { margin-left: 2px; white-space: nowrap; }
  /* not yet checked: lighter, and a 「?」 */
  .unsure { color: var(--text-soft); }
  .unsure .m { opacity: .7; box-shadow: inset 0 0 0 1.5px var(--edge); }
  .q { font: 700 var(--fs-xs)/1 var(--font-ui); color: var(--text-soft); }
</style>
