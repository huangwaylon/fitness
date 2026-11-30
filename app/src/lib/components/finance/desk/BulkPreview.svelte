<script lang="ts">
  // A bulk change asked first (DeskApp.svelte): how many rows, the balance before → after, the first few rows' change;
  // a delete only once 「削除」 is typed. The verb sends the batch as one group (all or none).
  import Sheet from '../../ui/Sheet.svelte';
  import { t } from '#lib/i18n/index.ts';
  import Phrases from '../../ui/Phrases.svelte';
  import type { PersonId } from '#lib/types.ts';
  import { BATCH_MAX, type BulkPlan } from './batches.ts';
  import PlanSummary from './PlanSummary.svelte';

  interface Props {
    plan: BulkPlan | null;
    names: Record<PersonId, string>;
    onsend: (p: BulkPlan) => void;
    onclose: () => void;
  }
  let { plan, names, onsend, onclose }: Props = $props();

  const WORD = '削除';
  let open = $state(false);
  let typed = $state('');
  $effect(() => {
    open = !!plan;
    typed = '';
  });
  const ok = $derived(!!plan && plan.batch.ops.length > 0 && !plan.tooMany && (!plan.destructive || typed.trim() === WORD));
  const delta = $derived(plan ? plan.netAfter - plan.netBefore : 0);

  function send(): void {
    if (!plan || !ok) return;
    const p = plan;
    open = false;
    onsend(p);
  }
</script>

<!-- a centred dialog with ✕ (DeskApp's desk dialogs), キャンセル + the verb at its foot -->
<Sheet name="money.desk.bulk" bind:open title="まとめて変更" onclose={onclose}>
  {#snippet footer()}
    <div class="two-cta">
      <button type="button" class="btn paper" data-sfx="back" onclick={() => (open = false)} {@attach plan?.destructive && ((el) => queueMicrotask(() => el.focus()))}
        data-desk-bulk-no>{t('common.cancel')}</button>
      <button type="button" class="btn" class:danger={plan?.destructive} aria-disabled={!ok || undefined} data-sfx="confirm" onclick={send} data-desk-bulk-yes>
        {plan?.destructive ? '削除する' : '変更する'}</button>
    </div>
  {/snippet}
  {#if plan}
    <div class="pv" data-desk-preview data-count={plan.batch.ops.length} data-delta={delta}>
      <p class="big"><strong>{plan.batch.ops.length}件</strong> · {plan.batch.label.replace(/（.*$/, '')}</p>
      {#if plan.unchanged}<p class="soft"><Phrases text={`${plan.unchanged}件はそのまま（もう同じか、精算の分担）`} /></p>{/if}
      {#if plan.tooMany}<p class="err">一度に変えられるのは{BATCH_MAX}件までです。絞り込んでください。</p>{/if}
      <PlanSummary batch={plan.batch} netBefore={plan.netBefore} netAfter={plan.netAfter} {names} />
      {#if plan.destructive && !plan.tooMany}
        <label class="word">
          <span>確認のため「{WORD}」と入力してください（⌘Zで取り消せます）</span>
          <input class="input" type="text" bind:value={typed} autocomplete="off" spellcheck="false" data-desk-word
            onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), send())} />
        </label>
      {/if}
    </div>
  {/if}
</Sheet>

<style>
  .pv { display: grid; gap: 12px; padding: 0 0 8px; font: 400 var(--fs-body)/1.45 var(--font-ui); }
  p { margin: 0; }
  .big { font: 700 var(--fs-talk)/1.4 var(--font-ui); }
  .soft { color: var(--ink-2); }
  .err { color: var(--danger); font-weight: 700; }
  .word { display: grid; gap: 6px; font-weight: 700; }
  .word input { font-size: var(--fs-input); }
</style>
