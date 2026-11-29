<script lang="ts">
  // A paste, a fill down (⌘D) or one value into a column (⌘Enter) asked first (EntryTable.svelte): how many rows, the
  // balance before → after, the first few rows' change, and every cell the record would refuse (which row, which column,
  // what was there, why) with a box to put it right: the plan is made again as it's typed. The verb sends it as ONE
  // batch (all or none); nothing is sent while a cell is wrong.
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { BATCH_MAX } from './batches.ts';
  import { sendable, type GridPlan, type Write } from './gridPlan.ts';
  import { balanceLine, fieldLabel, fieldValue } from './labels.ts';
  import { diffFields } from './deskParts.ts';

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

  const TITLE = { paste: '貼り付け', fill: '下へコピー', multi: 'まとめて入力', clear: '消去' } as const;
  let open = $state(false);
  $effect(() => {
    open = !!plan;
  });
  const ok = $derived(!!plan && sendable(plan));
  const delta = $derived(plan ? plan.netAfter - plan.netBefore : 0);
  const sample = $derived(plan ? plan.batch.ops.slice(0, 6) : []);
  const issueOf = (w: Write) => plan?.issues.find((i) => i.id === w.id && i.col === w.col) ?? null;
  const textOf = (w: Write) => plan?.writes.find((x) => x.id === w.id && x.col === w.col)?.text ?? w.text;

  function send(): void {
    if (!plan || !ok) return;
    const p = plan;
    open = false;
    onsend(p);
  }
</script>

<Sheet name="money.desk.grid" bind:open title={plan ? TITLE[plan.kind] : ''} onclose={onclose}
  confirm={{ verb: plan?.kind === 'paste' ? '貼り付ける' : '反映する', disabled: !ok, yes: 'desk-grid-yes', no: 'desk-grid-no', onyes: send }}>
  {#if plan}
    <div class="pv" data-desk-grid-preview data-kind={plan.kind} data-count={plan.batch.ops.length} data-delta={delta} data-issues={plan.issues.length}>
      <p class="big"><strong>{plan.batch.ops.length}件</strong>の行が変わります</p>
      {#if plan.skipped}<p class="soft"><Phrases text={`${plan.skipped}セルはそのまま（同じ値か、読み取り専用）`} /></p>{/if}
      {#if plan.beyond.rows || plan.beyond.cols}
        <p class="soft" data-grid-beyond><Phrases text={`表の外の${plan.beyond.rows ? `${plan.beyond.rows}行` : ''}${plan.beyond.rows && plan.beyond.cols ? '・' : ''}${plan.beyond.cols ? `${plan.beyond.cols}列` : ''}は貼り付けません（新しい行は最下行で入力）`} /></p>
      {/if}
      {#if plan.tooMany}<p class="err" data-grid-toomany>一度に変えられるのは{BATCH_MAX}行までです。範囲を分けるか、絞り込んでから貼り付けてください。</p>{/if}
      {#if fixes.length}
        <div class="issues" data-grid-issues>
          <p class:err={plan.issues.length > 0}>{plan.issues.length ? `${plan.issues.length}セルが読めません。直すと貼り付けられます。` : 'すべて直りました。'}</p>
          <ul>
            {#each fixes as w (`${w.id}|${w.col}`)}
              {@const bad = issueOf(w)}
              <li class:bad={!!bad}>
                <span class="what">{rowLabel(w.id)} · {fieldLabel(w.col)}</span>
                <input class="input" value={textOf(w)} aria-label="{rowLabel(w.id)}の{fieldLabel(w.col)}" aria-invalid={bad ? 'true' : undefined}
                  oninput={(e) => onfix(w, e.currentTarget.value)} data-grid-fix="{w.id}|{w.col}" />
                <span class="why" role={bad ? 'alert' : undefined}>{bad ? bad.error : '✓'}</span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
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
              <span class="what">{op.before?.d} {op.before?.desc || '（メモなし）'}</span>
              {#each diffFields(op.before, op.after) as [k, a, b] (k)}
                <span class="chg">{fieldLabel(k)}: {fieldValue(k, a, names)} → {fieldValue(k, b, names)}</span>
              {/each}
            </li>
          {/each}
          {#if plan.batch.ops.length > sample.length}<li class="soft">ほか{plan.batch.ops.length - sample.length}件</li>{/if}
        </ul>
      {/if}
      <p class="soft small">⌘Zでまとめて取り消せます</p>
    </div>
  {/if}
</Sheet>

<style>
  .pv { display: grid; gap: 12px; padding: 0 0 8px; font: 400 var(--fs-body)/1.45 var(--font-ui); }
  p { margin: 0; }
  .big { font: 700 var(--fs-talk)/1.4 var(--font-ui); }
  .soft { color: var(--ink-2); }
  .small { font-size: 13px; }
  .err { color: var(--danger); font-weight: 700; }
  .bal { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; padding: 10px 12px; border-radius: 12px; background: var(--sunken); }
  .issues { display: grid; gap: 8px; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--danger); }
  .issues ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; max-height: 200px; overflow: auto; }
  .issues li { display: grid; grid-template-columns: minmax(0, 1fr) 140px minmax(0, 1fr); gap: 8px; align-items: center; font-size: 13px; }
  .issues .input { font-size: var(--fs-input); padding: 4px 8px; }
  .why { color: var(--ink-2); }
  li.bad .why { color: var(--danger); font-weight: 700; }
  .sample { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; font-size: 13px; max-height: 200px; overflow: auto; }
  .sample li { display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .what { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chg { color: var(--ink-2); }
</style>
