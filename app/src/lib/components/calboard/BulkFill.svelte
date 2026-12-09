<script lang="ts">
  // まとめて入力… (docs/calendar.md "The board", input mode): a small pill under the grid, an action sheet over the month shown, 空欄をすべて○ · 平日を○ ·
  // 土日を○ · この月をクリア, one batch each, then a 取り消す snackbar (undoBanner) that takes it back.
  import type { CalFill, CalSync } from '#lib/calendar/sync.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { undoBanner } from '#lib/ui-state/toast.svelte.ts';
  import ActionSheet from '#lib/components/ui/ActionSheet.svelte';

  let { sync, month, title }: { sync: CalSync; month: string; title: string } = $props();
  let open = $state(false);
  const KINDS: readonly CalFill[] = ['empty-o', 'weekdays-o', 'weekends-o'];
  const groups = $derived([KINDS.map((id) => ({ id, label: t(`calboard.fill.${id}`) })), [{ id: 'clear', label: t('calboard.fill.clear'), danger: true }]]);

  function fill(kind: string) {
    const before = sync.data;
    sync.fill(kind as CalFill, month);
    if (sync.data !== before) undoBanner(t('calboard.filled'), () => sync.undo());
  }
</script>

<button type="button" class="btn small paper" data-cal-bulk data-sfx="tick" onclick={() => (open = true)}>{t('calboard.bulk')}</button>
<ActionSheet bind:open {title} name="cal-fill" {groups} onpick={fill} />

<style>
  .btn { margin: 0; }
</style>
