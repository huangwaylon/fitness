<script lang="ts">
  // 入力状況 (docs/calendar.md "The viewer"): 入力済み 21 / 30人, and the names still to answer as chips.
  import type { CalData } from '#lib/contract/calendar.ts';
  import { answered } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import ProgressBar from '#lib/components/ui/ProgressBar.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  let { data }: { data: CalData } = $props();
  const a = $derived(answered(data));
</script>

<section class="prog" data-cal-progress>
  <h3>{t('calboard.progress')}</h3>
  <p class="n"><Phrases text={t('calboard.answered', { n: a.done.length, m: data.members.length })} /></p>
  <ProgressBar value={a.done.length} max={data.members.length} decor />
  {#if a.todo.length}
    <p class="lb"><Phrases text={t('calboard.none')} /></p>
    <ul class="chips" data-cal-todo>{#each a.todo as m (m.id)}<li>{m.name}</li>{/each}</ul>
  {:else}
    <p class="lb"><Phrases text={t('calboard.everyone')} /></p>
  {/if}
</section>

<style>
  .prog { display: grid; gap: 6px; }
  h3 { margin: 0; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  .n { margin: 0; font: 600 var(--fs-s)/1.3 var(--font-ui); }
  .lb { margin: 4px 0 0; font: 600 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chips li { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: var(--r-pill); background: var(--card); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-edge) 22%, transparent); font: 600 var(--fs-s)/1 var(--font-ui); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
