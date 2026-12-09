<script lang="ts">
  // The board's month (docs/calendar.md "The board"): ‹ 2027年1月 › with the kit's 44 px discs (an end's glyph faded). Under the label
  // `children`: the board's one status line when something's wrong, laid over the row's foot (the month stays put,
  // nothing under it moves).
  import type { Snippet } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';

  let { months, month, label, onstep, children }: { months: readonly string[]; month: string; label: string; onstep: (m: string) => void; children?: Snippet } = $props();
  const i = $derived(months.indexOf(month));
</script>

<div class="step" data-month={month}>
  <button type="button" class="disc" aria-label={t('calboard.month.prev')} aria-disabled={i <= 0 || undefined} data-month-prev data-sfx="tick" onclick={() => i > 0 && onstep(months[i - 1])}><Icon name="back" size={20} /></button>
  <div class="mid">
    <h3 aria-live="polite">{label}</h3>
    {@render children?.()}
  </div>
  <button type="button" class="disc" aria-label={t('calboard.month.next')} aria-disabled={i >= months.length - 1 || undefined} data-month-next data-sfx="tick" onclick={() => i < months.length - 1 && onstep(months[i + 1])}><Icon name="chevron-right" size={20} /></button>
</div>

<style>
  .step { display: flex; align-items: center; justify-content: space-between; gap: 4px; height: 44px; }
  /* (the month always centred: the status line laid over the row's foot, never moving it) */
  .mid { flex: 1; min-width: 0; align-self: stretch; position: relative; display: grid; place-items: center; }
  h3 { margin: 0; font: 700 var(--fs-talk)/1.1 var(--font-ui); }
</style>
