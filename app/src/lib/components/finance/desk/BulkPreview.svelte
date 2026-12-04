<script lang="ts">
  // A bulk change asked first (DeskApp.svelte): how many rows, the balance before → after, the first few rows' change;
  // a delete only once "delete" is typed. The verb sends the batch as one group (all or none).
  import Sheet from '../../ui/Sheet.svelte';
  import { t } from '#lib/i18n/index.ts';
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

  const WORD = 'delete';
  let open = $state(false);
  let typed = $state('');
  $effect(() => {
    open = !!plan;
    typed = '';
  });
  const ok = $derived(!!plan && plan.batch.ops.length > 0 && !plan.tooMany && (!plan.destructive || typed.trim().toLowerCase() === WORD));
  const delta = $derived(plan ? plan.netAfter - plan.netBefore : 0);

  function send(): void {
    if (!plan || !ok) return;
    const p = plan;
    open = false;
    onsend(p);
  }
</script>

<!-- a centred dialog with ✕ (DeskApp's desk dialogs), キャンセル + the verb at its foot -->
<Sheet name="money.desk.bulk" bind:open title="Bulk change" onclose={onclose}>
  {#snippet footer()}
    <div class="two-cta">
      <button type="button" class="btn paper" data-sfx="back" onclick={() => (open = false)} {@attach plan?.destructive && ((el) => queueMicrotask(() => el.focus()))}
        data-desk-bulk-no>{t('common.cancel')}</button>
      <button type="button" class="btn" class:danger={plan?.destructive} aria-disabled={!ok || undefined} data-sfx="confirm" onclick={send} data-desk-bulk-yes>
        {plan?.destructive ? 'Delete' : 'Change'}</button>
    </div>
  {/snippet}
  {#if plan}
    <div class="pv" data-desk-preview data-count={plan.batch.ops.length} data-delta={delta}>
      <p class="big"><strong>{plan.batch.ops.length} {plan.batch.ops.length === 1 ? 'row' : 'rows'}</strong> · {plan.batch.label.replace(/ \(\d+\)$/, '')}</p>
      {#if plan.unchanged}<p class="soft">{plan.unchanged} left as they are (already the same, or a settlement’s share)</p>{/if}
      {#if plan.tooMany}<p class="err">At most {BATCH_MAX} rows can change at once. Narrow the filter.</p>{/if}
      <PlanSummary batch={plan.batch} netBefore={plan.netBefore} netAfter={plan.netAfter} {names} />
      {#if plan.destructive && !plan.tooMany}
        <label class="word">
          <span>Type “{WORD}” to confirm (⌘Z undoes it)</span>
          <input class="input" type="text" bind:value={typed} autocomplete="off" spellcheck="false" data-desk-word
            onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), send())} />
        </label>
      {/if}
    </div>
  {/if}
</Sheet>

<style>
  .pv { display: grid; gap: 12px; padding: 0 0 8px; font: 400 14px/1.45 var(--f-sans); }
  p { margin: 0; }
  .big { font-size: 16px; font-weight: 400; }
  .big strong { font-weight: 600; }
  .soft { color: var(--ink-2); }
  .err { color: var(--danger); font-weight: 600; }
  .word { display: grid; gap: 4px; }
  .word span { font-size: 13px; font-weight: 500; color: var(--ink-2); }
</style>
