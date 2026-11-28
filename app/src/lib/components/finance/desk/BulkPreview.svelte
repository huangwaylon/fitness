<script lang="ts">
  // A bulk change asked first (DeskApp.svelte): how many rows, the balance before → after, the first few rows' change;
  // a delete only once 「削除」 is typed. The verb sends the batch as one group (all or none).
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { BATCH_MAX, type BulkPlan } from './batches.ts';
  import { balanceLine, fieldLabel, fieldValue } from './labels.ts';
  import { diffFields } from './deskParts.ts';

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
  const sample = $derived(plan ? plan.batch.ops.slice(0, 6) : []);

  function send(): void {
    if (!plan || !ok) return;
    const p = plan;
    open = false;
    onsend(p);
  }
</script>

<Sheet name="money.desk.bulk" bind:open title="まとめて変更" onclose={onclose}
  confirm={{ verb: plan?.destructive ? '削除する' : '変更する', danger: plan?.destructive, disabled: !ok, focusNo: !!plan?.destructive, yes: 'desk-bulk-yes', no: 'desk-bulk-no', onyes: send }}>
  {#if plan}
    <div class="pv" data-desk-preview data-count={plan.batch.ops.length} data-delta={delta}>
      <p class="big"><strong>{plan.batch.ops.length}件</strong> · {plan.batch.label.replace(/（.*$/, '')}</p>
      {#if plan.unchanged}<p class="soft"><Phrases text={`${plan.unchanged}件はそのまま（もう同じか、精算の分担）`} /></p>{/if}
      {#if plan.tooMany}<p class="err">一度に変えられるのは{BATCH_MAX}件までです。絞り込んでください。</p>{/if}
      <div class="bal">
        <span class="soft">残高</span>
        <span>{balanceLine(plan.netBefore, names)}</span>
        <span aria-hidden="true">→</span>
        <strong>{balanceLine(plan.netAfter, names)}</strong>
        {#if delta}<span class="soft">（{names.A}側 {delta > 0 ? '+' : '−'}{formatYen(Math.abs(delta))}）</span>{:else}<span class="soft">（変わらない）</span>{/if}
      </div>
      {#if sample.length}
        <ul class="sample">
          {#each sample as op (op.after.id)}
            <li>
              <span class="what">{op.before?.d} {op.before?.desc || '（内容なし）'}</span>
              {#each diffFields(op.before, op.after) as [k, a, b] (k)}
                <span class="chg">{fieldLabel(k)}: {fieldValue(k, a, names)} → {fieldValue(k, b, names)}</span>
              {/each}
            </li>
          {/each}
          {#if plan.batch.ops.length > sample.length}<li class="soft">ほか{plan.batch.ops.length - sample.length}件</li>{/if}
        </ul>
      {/if}
      {#if plan.destructive && !plan.tooMany}
        <label class="word">
          <span>確認のため「{WORD}」と入力してください（⌘Zで元に戻せます）</span>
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
  .soft { color: var(--text-soft); }
  .err { color: var(--coral-text); font-weight: 700; }
  .bal { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; padding: 10px 12px; border-radius: 12px; background: var(--c-card); }
  .sample { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; font-size: 13px; max-height: 220px; overflow: auto; }
  .sample li { display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .what { font-weight: 700; }
  .chg { color: var(--text-soft); }
  .word { display: grid; gap: 6px; font-weight: 700; }
  .word input { font-size: var(--fs-input); }
</style>
