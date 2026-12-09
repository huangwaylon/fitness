<script lang="ts">
  // 入力状況 (docs/calendar.md "The board", results): one row, 入力済み 21 / 30人 · 未入力 9人 ›, opening a paper sheet of
  // the names still to answer (chips); everyone in, 全員入力済みです and no sheet.
  import type { CalData } from '#lib/contract/calendar.ts';
  import { answered } from '#lib/calendar/summary.ts';
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import Sheet from '#lib/components/ui/Sheet.svelte';

  let { data }: { data: CalData } = $props();
  const a = $derived(answered(data));
  let open = $state(false);
</script>

<div class="card dense" data-cal-progress>
  {#if a.todo.length}
    <button type="button" class="row" aria-haspopup="dialog" data-cal-todo-open data-sfx="open" onclick={() => (open = true)}>
      <span class="l"><Phrases text={t('calboard.answered', { n: a.done.length, m: data.members.length })} /></span>
      <span class="r">{t('calboard.todo', { n: a.todo.length })}</span>
      <Icon name="chevron-right" size={18} />
    </button>
  {:else}
    <div class="row"><span class="l"><Phrases text={t('calboard.everyone')} /></span></div>
  {/if}
</div>

<Sheet bind:open title={t('calboard.todo', { n: a.todo.length })} name="cal-todo">
  <ul class="chips" data-cal-todo>{#each a.todo as m (m.id)}<li>{m.name}</li>{/each}</ul>
</Sheet>

<style>
  .l { flex: 1; min-width: 0; font: 700 var(--fs-body)/1.3 var(--font-ui); }
  .r { flex: none; font: 600 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .row :global(.ic) { flex: none; color: var(--text-soft); }
  .chips { list-style: none; margin: 0; padding: 0 0 8px; display: flex; flex-wrap: wrap; gap: 6px; }
  .chips li { display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: var(--r-pill); background: var(--card); font: 600 var(--fs-s)/1 var(--font-ui); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
