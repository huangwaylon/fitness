<script lang="ts">
  // The board's who row (docs/calendar.md "The board"): no name yet, one wide primary button 名前を選んで入力; with one,
  // the name (▾: the picker) and 入力 | 結果.
  import { t } from '#lib/i18n/index.ts';
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import Segmented from '#lib/components/ui/Segmented.svelte';

  let { sync, name, onpick }: { sync: CalSync; name: string | null; onpick: () => void } = $props();
  const MODES = $derived([{ id: 'input', label: t('calboard.mode.input') }, { id: 'results', label: t('calboard.mode.results') }] as const);
</script>

<div class="row">
  {#if name === null}
    <button type="button" class="btn" aria-haspopup="dialog" data-cal-pick data-sfx="tick" onclick={onpick}>{t('calboard.pick')}</button>
  {:else}
    <button type="button" class="me" aria-haspopup="dialog" aria-label={t('calboard.who', { name })} data-cal-me data-sfx="tick" onclick={onpick}><span>{name}</span><i aria-hidden="true">▾</i></button>
    <div class="modes"><Segmented items={MODES} value={sync.mode} label={t('calboard.mode')} attr="cal-mode" onpick={(m) => sync.setMode(m)} /></div>
  {/if}
</div>

<style>
  .row { display: flex; align-items: center; gap: 8px; height: 52px; }
  .row .btn { margin: 0; min-height: 44px; }
  .me {
    appearance: none; border: 0; flex: 1; min-width: 0; height: 44px; padding: 0 10px 0 14px; display: flex; align-items: center; gap: 6px;
    border-radius: var(--r-btn); background: var(--ctl); color: var(--text); box-shadow: var(--sh-ctl-s); cursor: pointer;
    font: 700 var(--fs-body)/1 var(--font-ui); text-align: start;
  }
  .me span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .me i { flex: none; font-style: normal; color: var(--text-soft); }
  .me:active { box-shadow: var(--sh-ctl-s-press); transform: translateY(2px); }
  .modes { flex: none; width: 144px; }
</style>
