<script lang="ts">
  // A paste, a fill down (⌘D), one value into a column (⌘Enter) or a clear of more than one row asked first (EntryTable.svelte): how many rows, the
  // balance before → after, the first few rows' change, and every cell the record would refuse (which row, which column,
  // what was there, why) with a box to put it right: the plan is made again as it's typed. The verb sends it as ONE
  // batch (all or none); nothing is sent while a cell is wrong.
  import Sheet from '../../ui/Sheet.svelte';
  import { t } from '#lib/i18n/index.ts';
  import type { PersonId } from '#lib/types.ts';
  import { BATCH_MAX } from './batches.ts';
  import { sendable, type GridPlan, type Write } from './gridPlan.ts';
  import { fieldLabel } from './labels.ts';
  import PlanSummary from './PlanSummary.svelte';

  interface Props {
    plan: GridPlan | null;
    /** The cells to put right (the first plan's issues: kept as they're fixed). */
    fixes: Write[];
    names: Record<PersonId, string>;
    /** A row's words (its date and memo). */
    rowLabel: (id: string) => string;
    onfix: (w: Write, text: string) => void;
    onsend: (p: GridPlan) => void;
    onclose: () => void;
  }
  let { plan, fixes, names, rowLabel, onfix, onsend, onclose }: Props = $props();

  const TITLE = { paste: 'Paste', fill: 'Fill down', multi: 'Fill range', clear: 'Clear' } as const;
  const VERB = { paste: 'Paste', fill: 'Apply', multi: 'Apply', clear: 'Clear' } as const;
  let open = $state(false);
  $effect(() => {
    open = !!plan;
  });
  const ok = $derived(!!plan && sendable(plan));
  const delta = $derived(plan ? plan.netAfter - plan.netBefore : 0);
  const issueOf = (w: Write) => plan?.issues.find((i) => i.id === w.id && i.col === w.col) ?? null;
  const textOf = (w: Write) => plan?.writes.find((x) => x.id === w.id && x.col === w.col)?.text ?? w.text;

  function send(): void {
    if (!plan || !ok) return;
    const p = plan;
    open = false;
    onsend(p);
  }
</script>

<!-- a centred dialog with ✕ (DeskApp's desk dialogs), キャンセル + the verb at its foot -->
<Sheet name="money.desk.grid" bind:open title={plan ? TITLE[plan.kind] : ''} onclose={onclose}>
  {#snippet footer()}
    <div class="two-cta">
      <button type="button" class="btn paper" data-sfx="back" onclick={() => (open = false)} data-desk-grid-no>{t('common.cancel')}</button>
      <button type="button" class="btn" aria-disabled={!ok || undefined} data-sfx="confirm" onclick={send} data-desk-grid-yes>{plan ? VERB[plan.kind] : ''}</button>
    </div>
  {/snippet}
  {#if plan}
    <div class="pv" data-desk-grid-preview data-kind={plan.kind} data-count={plan.batch.ops.length} data-delta={delta} data-issues={plan.issues.length}>
      <p class="big"><strong>{plan.batch.ops.length} {plan.batch.ops.length === 1 ? 'row changes' : 'rows change'}</strong></p>
      {#if plan.skipped}<p class="soft">{plan.skipped} {plan.skipped === 1 ? 'cell' : 'cells'} left as they are (the same value, or read-only)</p>{/if}
      {#if plan.beyond.rows || plan.beyond.cols}
        <p class="soft" data-grid-beyond>{[plan.beyond.rows ? `${plan.beyond.rows} ${plan.beyond.rows === 1 ? 'row' : 'rows'}` : '', plan.beyond.cols ? `${plan.beyond.cols} ${plan.beyond.cols === 1 ? 'column' : 'columns'}` : ''].filter(Boolean).join(' and ')} past the table’s edge won’t be pasted (type new rows in the last line)</p>
      {/if}
      {#if plan.tooMany}<p class="err" data-grid-toomany>At most {BATCH_MAX} rows can change at once. Split the range, or narrow the filter and paste again.</p>{/if}
      {#if fixes.length}
        <div class="issues" data-grid-issues>
          <p class:err={plan.issues.length > 0}>{plan.issues.length ? `${plan.issues.length} ${plan.issues.length === 1 ? 'cell can’t' : 'cells can’t'} be read. Fix them to paste.` : 'All fixed.'}</p>
          <ul>
            {#each fixes as w (`${w.id}|${w.col}`)}
              {@const bad = issueOf(w)}
              <li class:bad={!!bad}>
                <span class="what">{rowLabel(w.id)} · {fieldLabel(w.col)}</span>
                <input class="input" value={textOf(w)} aria-label="{fieldLabel(w.col)} of {rowLabel(w.id)}" aria-invalid={bad ? 'true' : undefined}
                  oninput={(e) => onfix(w, e.currentTarget.value)} data-grid-fix="{w.id}|{w.col}" />
                <span class="why" role={bad ? 'alert' : undefined}>{bad ? bad.error : '✓'}</span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      <PlanSummary batch={plan.batch} netBefore={plan.netBefore} netAfter={plan.netAfter} {names} />
      <p class="soft small">⌘Z undoes it all at once</p>
    </div>
  {/if}
</Sheet>

<style>
  .pv { display: grid; gap: 12px; padding: 0 0 8px; font: 400 14px/1.45 var(--f-sans); }
  p { margin: 0; }
  .big { font-size: 16px; font-weight: 400; }
  .big strong { font-weight: 600; }
  .soft { color: var(--ink-2); }
  .small { font-size: 13px; }
  .err { color: var(--danger); font-weight: 600; }
  /* the cells to fix: a plain list under a 1px danger line, one row each */
  .issues { display: grid; gap: 8px; padding: 8px 0 0; border-top: 1px solid var(--danger); }
  .issues ul { margin: 0; padding: 0; list-style: none; display: grid; max-height: 200px; overflow: auto; border-top: 1px solid var(--line); }
  .issues li { display: grid; grid-template-columns: minmax(0, 1fr) 140px minmax(0, 1fr); gap: 8px; align-items: center; font-size: 13px; padding: 4px 0; border-bottom: 1px solid var(--line); }
  .why { color: var(--ink-2); }
  li.bad .why { color: var(--danger); font-weight: 600; }
  .what { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
