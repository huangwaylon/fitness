<script lang="ts">
  // How a guide trail is reached from Tokyo (lib/hiking/access.ts), as a row of small badges: each mode's icon (the
  // first the usual one), and with `time` the door-to-door minutes (約3時間). An entry not yet checked by us is drawn
  // softer with a 「?」 (its name says 未確認). A trail with none (a registered hike): nothing.
  import Icon, { type IconName } from '../ui/Icon.svelte';
  import { ACCESS, type AccessMode } from '#lib/hiking/access.ts';
  import { S, fmtTime } from '#lib/hiking/strings.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { pick } from '#lib/i18n/pair.ts';

  let { slug, time = false }: { slug: string; time?: boolean } = $props();
  const L = $derived(i18n.locale);
  const a = $derived(ACCESS[slug]);
  const ICON: Record<Exclude<AccessMode, 'bus'>, IconName> = { car: 'car', shinkansen: 'shinkansen', train: 'train', flight: 'plane-takeoff' };
  const NAME: Record<AccessMode, keyof typeof S> = { car: 'modeCar', shinkansen: 'modeShinkansen', train: 'modeTrain', bus: 'modeBus', flight: 'modeFlight' };
  const mins = $derived(time && a?.minutes ? fmtTime(`${a.minutes} min`, L) : '');
  const label = $derived(a ? `${pick(S.accessFrom, L)}: ${a.modes.map((m) => pick(S[NAME[m]], L)).join('・')}${mins ? ` ${mins}` : ''}${a.confirmed ? '' : `（${pick(S.accessUnsure, L)}）`}` : '');
</script>

{#if a}
  <span class="acc" class:unsure={!a.confirmed} data-access={a.modes.join(' ')} data-confirmed={a.confirmed ? 1 : 0} role="img" aria-label={label}>
    {#each a.modes as m (m)}<span class="m" data-mode={m}>
      {#if m === 'bus'}
        <!-- the bus drawn here, not in ui/Icon: Icon is in /money's first load, at its budget (lucide bus) -->
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6v6M15 6v6M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2s-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg>
      {:else}<Icon name={ICON[m]} size={14} />{/if}
    </span>{/each}
    {#if mins}<span class="t">{mins}</span>{/if}
    {#if !a.confirmed}<span class="q" aria-hidden="true">{pick(S.accessUnsure, L)}</span>{/if}
  </span>
{/if}

<style>
  .acc { display: inline-flex; align-items: center; gap: 3px; min-width: 0; color: var(--text); font: 600 var(--fs-s)/1 var(--font-num); font-variant-numeric: tabular-nums; }
  .m { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; background: var(--ctl); box-shadow: inset 0 0 0 1.5px var(--edge); }
  .t { margin-left: 2px; white-space: nowrap; }
  /* not yet checked: lighter, and 「未確認」 (a bare 「?」 said nothing) */
  .unsure { color: var(--text-soft); }
  .unsure .m { opacity: .7; }
  .q { margin-left: 2px; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); white-space: nowrap; }
</style>
