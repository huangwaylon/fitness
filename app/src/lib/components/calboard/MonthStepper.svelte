<script lang="ts">
  // The board's month (docs/calendar.md "The board"): ‹ 2027年1月 › with 44 px discs, the ends disabled; a dot per
  // chosen month (six at most), the shown one filled.
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';

  let { months, month, label, onstep }: { months: readonly string[]; month: string; label: string; onstep: (m: string) => void } = $props();
  const i = $derived(months.indexOf(month));
</script>

<div class="step" data-month={month}>
  <button type="button" class="disc" aria-label={t('calboard.month.prev')} aria-disabled={i <= 0 || undefined} data-month-prev data-sfx="tick" onclick={() => i > 0 && onstep(months[i - 1])}><Icon name="back" size={20} /></button>
  <div class="mid">
    <h3 aria-live="polite">{label}</h3>
    {#if months.length > 1}<span class="dots" aria-hidden="true">{#each months as m (m)}<i class:on={m === month}></i>{/each}</span>{/if}
  </div>
  <button type="button" class="disc" aria-label={t('calboard.month.next')} aria-disabled={i >= months.length - 1 || undefined} data-month-next data-sfx="tick" onclick={() => i < months.length - 1 && onstep(months[i + 1])}><Icon name="chevron-right" size={20} /></button>
</div>

<style>
  .step { display: flex; align-items: center; justify-content: space-between; height: 44px; }
  /* (the kit's .disc; an end's sunk) */
  .disc[aria-disabled='true'] { color: color-mix(in srgb, var(--text-soft) 45%, transparent); cursor: default; }
  .disc[aria-disabled='true']::before { background: none; box-shadow: none; }
  .mid { display: grid; justify-items: center; gap: 4px; }
  h3 { margin: 0; font: 700 var(--fs-talk)/1.1 var(--font-ui); }
  .dots { display: flex; gap: 5px; }
  .dots i { width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, var(--text-soft) 30%, transparent); }
  .dots i.on { background: var(--text); }
</style>
