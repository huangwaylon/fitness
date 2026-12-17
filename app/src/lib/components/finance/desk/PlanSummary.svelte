<script lang="ts">
  // A previewed batch's balance before → after (the header's sentence, labels.ts balanceLine) and its first rows'
  // change (BulkPreview, GridPreview).
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import type { Batch } from './batches.ts';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { balanceLine, entryTitle, fieldLabel, fieldValue } from './labels.ts';
  import { diffFields } from '../history.ts';

  interface Props {
    batch: Batch;
    netBefore: number;
    netAfter: number;
    names: Record<PersonId, string>;
  }
  let { batch, netBefore, netAfter, names }: Props = $props();

  /** The rows shown (the rest counted). */
  const SAMPLE = 6;
  const delta = $derived(netAfter - netBefore);
  const sample = $derived(batch.ops.slice(0, SAMPLE));
</script>

<div class="bal">
  <span class="soft">Balance</span>
  <span>{balanceLine(netBefore, names)}</span>
  <span aria-hidden="true">→</span>
  <strong>{balanceLine(netAfter, names)}</strong>
  <span class="soft">{delta ? `(difference ${formatYen(Math.abs(delta))})` : '(no change)'}</span>
</div>
{#if sample.length}
  <ul class="sample">
    {#each sample as op (op.after.id)}
      <li>
        <span class="what">{op.before ? entryTitle(op.before as Pick<FinEntry, 'd' | 'desc'>) : ''}</span>
        {#each diffFields(op.before, op.after) as [k, a, b] (k)}
          <span class="chg">{fieldLabel(k)}: {fieldValue(k, a, names)} → {fieldValue(k, b, names)}</span>
        {/each}
      </li>
    {/each}
    {#if batch.ops.length > sample.length}<li class="soft">and {batch.ops.length - sample.length} more</li>{/if}
  </ul>
{/if}

<style>
  .soft { color: var(--ink-2); }
  .bal { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; padding: 8px 12px; border-radius: 4px; background: var(--sunken); }
  .bal strong { font-weight: 600; }
  .sample { margin: 0; padding: 0; list-style: none; display: grid; font-size: 13px; max-height: 220px; overflow: auto; border-top: 1px solid var(--line); }
  .sample li { display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 4px 0; border-bottom: 1px solid var(--line); }
  .what { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chg { color: var(--ink-2); }
</style>
