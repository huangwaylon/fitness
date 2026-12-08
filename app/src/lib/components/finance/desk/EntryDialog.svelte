<script lang="ts">
  // A new entry from the desk (DeskApp.svelte): an expense (＋ 追加) or a settlement (精算: prefilled with who owes whom
  // and how much, so one click brings the balance to 0: From → To). The phone's draft in the desk's look (entryDraft.ts:
  // defaults, the share the payer's until one is typed, what a save refuses, the fin_e) and strings, two to a row: Amount
  // | Memo, Date | Paid by, Category | Split (the payer's %); よく使うメモ as chips; ✕ and Save, no Cancel (anything
  // typed: ✕, Esc and the backdrop ask first, ui/Sheet `dirty`). Saved as one batch (⌘Z undoes it).
  // 保存 always answers: a refused field says why at the field (from the value refused, cleared as it's edited), focused.
  // Centred on the desk's window (DeskApp's desk dialogs).
  import { untrack } from 'svelte';
  import Sheet from '../../ui/Sheet.svelte';
  import { FIN_DESC, finSplit, splitText, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { otherOf } from '#lib/finance/split.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import { amountMessage, draftProblems, draftShare, draftYen, entryFromDraft, newDraft, sameTyped, settleDraft, shareText, withShareText, type Draft } from '../entryDraft.ts';

  interface Props {
    /** The kind to make (null: closed); `settle` the prefill. */
    kind: 'x' | 's' | null;
    settle: { payer: PersonId; amt: number } | null;
    config: FinConfig;
    names: Record<PersonId, string>;
    me: PersonId;
    today: string;
    /** The entry (its id blank: the caller's to give). */
    onsave: (e: FinEntry) => void;
    onclose: () => void;
  }
  let { kind, settle, config, names, me, today, onsave, onclose }: Props = $props();

  let open = $state(false);
  let d = $state<Draft>(untrack(() => newDraft(me, today, config)));
  /** The payer's share as typed (null: not typed, so the box shows the share the draft follows: the payer's default). */
  let typedShare = $state<string | null>(null);
  /** The values 保存 refused (each field's error shows while it still holds that value). */
  let refused = $state<{ amt: string; d: string; share: string } | null>(null);
  /** What it opened with: anything else typed is unsaved (the discard question). */
  let start: Draft | null = null;
  const dirty = () => typedShare !== null || (!!start && !sameTyped($state.snapshot(d), start));
  // the form filled when it opens (on `kind` alone: reading the payer or the config here re-ran it on a payer picked or
  // a read of the record, putting every field back)
  $effect(() => {
    const k = kind;
    untrack(() => {
      open = k !== null;
      if (!k) return;
      d = k === 's' ? settleDraft(settle, me, today, t('fin.entry.settled')) : newDraft(me, today, config);
      start = $state.snapshot(d);
      typedShare = null;
      refused = null;
    });
  });

  const shareBox = $derived(typedShare ?? shareText(draftShare(d, config)));
  /** The draft with the typed share set (null: the share typed is junk). */
  const typed = $derived(typedShare === null || d.k === 's' ? d : withShareText(d, typedShare));
  const yen = $derived(draftYen(d.amt));
  const parts = $derived(yen !== null && typed ? finSplit(yen, draftShare(typed, config)) : null);
  const other = $derived(otherOf(d.payer));
  const problems = $derived(draftProblems(d));
  const amtError = $derived(refused && refused.amt === d.amt && problems.includes('amt') ? amountMessage(d.amt, t('fin.form.amountError', { example: '1250' })) : null);
  const dateError = $derived(refused && refused.d === d.d && problems.includes('d') ? t('fin.form.dateError') : null);
  const shareError = $derived(refused && refused.share === shareBox && !typed ? t('fin.form.shareError') : null);
  let form = $state<HTMLFormElement>();

  function save(): void {
    if (!kind) return;
    const e = typed && entryFromDraft(typed, '', config);
    if (!e) {
      refused = { amt: d.amt, d: d.d, share: shareBox };
      queueMicrotask(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    onsave(e);
    open = false;
  }
</script>

<Sheet name="money.desk.add" bind:open title={kind === 's' ? t('fin.form.settleTitle') : t('fin.form.addTitle')} onclose={onclose} focusField dirty={dirty}>
  <form class="f" bind:this={form} onsubmit={(e) => (e.preventDefault(), save())} novalidate data-desk-form={kind}>
    <div class="two">
      <label><span>{t('fin.form.amount')}</span>
        <span class="yen"><span aria-hidden="true">¥</span><input class="input" inputmode="numeric" bind:value={d.amt} placeholder="1250" aria-invalid={amtError ? 'true' : undefined}
          aria-describedby={amtError ? 'desk-f-amt-e' : undefined} data-f-amt /></span>
        {#if amtError}<small class="err" id="desk-f-amt-e" role="status" data-f-error="amt">{amtError}</small>{/if}</label>
      <!-- the memo and its frequent memos under it, in the one column -->
      <div class="col">
        <label><span>{t('fin.form.note')}</span><input class="input" bind:value={d.desc} maxlength={FIN_DESC} data-f-desc /></label>
        {#if kind === 'x' && config.notes.length}
          <div class="chips" role="group" aria-label={t('fin.notePresets')} data-f-chips>
            {#each config.notes as n (n)}<button type="button" class="chip" aria-pressed={d.desc === n} onclick={() => (d.desc = d.desc === n ? '' : n)}>{n}</button>{/each}
          </div>
        {/if}
      </div>
    </div>
    <div class="two">
      <label><span>{t('fin.form.date')}</span><input class="input" type="date" bind:value={d.d} aria-invalid={dateError ? 'true' : undefined}
        aria-describedby={dateError ? 'desk-f-date-e' : undefined} data-f-date />
        {#if dateError}<small class="err" id="desk-f-date-e" role="status" data-f-error="date">{dateError}</small>{/if}</label>
      {#if kind === 's'}
        <!-- a settlement: From (who pays back) → To (the other) -->
        <div class="fromto"><label><span>From</span>
          <select class="input" bind:value={d.payer} data-f-payer><option value="A">{names.A}</option><option value="B">{names.B}</option></select></label>
          <span class="arrow" aria-hidden="true">→</span><span class="to"><span>To</span><strong data-f-to>{names[other]}</strong></span></div>
      {:else}
        <label><span>{t('fin.whoPaid')}</span>
          <select class="input" bind:value={d.payer} data-f-payer><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
        </label>
      {/if}
    </div>
    {#if kind === 'x'}
      <div class="two">
        <label><span>{t('fin.form.category')}</span>
          <select class="input" bind:value={d.cat} data-f-cat>
            <option value="">{t('fin.sum.uncategorized')}</option>
            {#each config.cats as c (c)}<option value={c}>{c}</option>{/each}
          </select>
        </label>
        <label><span>{t('fin.form.split')}</span>
          <span class="yen"><input class="input" inputmode="decimal" value={shareBox} oninput={(e) => (typedShare = e.currentTarget.value)} aria-invalid={shareError ? 'true' : undefined}
            title="The payer’s share" aria-label="{t('fin.form.split')} ({t('fin.share', { owner: t('fin.namePossessive', { name: names[d.payer] }) })} %)" data-f-share /><span aria-hidden="true">%</span>
            {#if typed}<span class="ratio" title="payer : other" data-f-ratio>{splitText(draftShare(typed, config))}</span>{/if}</span>
          {#if shareError}<small class="err" role="status" data-f-error="share">{shareError}</small>
          {:else if parts}<small class="soft" data-f-parts>{t('fin.form.breakdown', { payer: names[d.payer], payerAmount: formatYen(parts.payerYen), other: names[other], otherAmount: formatYen(parts.otherYen) })}</small>{/if}
        </label>
      </div>
    {/if}
    <div class="acts">
      <button type="submit" class="btn small" data-f-save>{kind === 's' ? t('fin.form.settleSave') : t('fin.add')}</button>
    </div>
  </form>
</Sheet>

<style>
  /* the phone's form: labels 13px --ink-2 over plain 1px fields (the desk's .input), the flat Save at the end */
  .f { display: grid; gap: 12px; padding: 0 0 12px; font: 400 14px/1.4 var(--f-sans); }
  label { display: grid; gap: 4px; }
  label > span { font-size: 13px; font-weight: 500; color: var(--ink-2); }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: start; }
  .soft { color: var(--ink-2); margin: 0; font-size: 13px; }
  .err { color: var(--danger); font-size: 13px; font-weight: 600; }
  .col { display: grid; gap: 6px; align-content: start; min-width: 0; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { font: inherit; font-size: 13px; min-height: 28px; padding: 0 10px; border-radius: 4px; border: 1px solid var(--edge); background: var(--f-surface); cursor: pointer; color: var(--ink); }
  .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .acts { display: flex; justify-content: flex-end; gap: 8px; }
  /* ¥ before the amount, % after the split, in the field's row */
  .yen { display: flex; align-items: center; gap: 6px; color: var(--ink-2); font-size: 14px; font-weight: 400; }
  .yen .input { flex: 1; min-width: 0; }
  /* the split as the desk writes it everywhere: payer : other (% only in the box) */
  .ratio { flex: none; color: var(--ink); font-variant-numeric: tabular-nums; }
  .fromto { display: flex; align-items: end; gap: 10px; }
  .fromto label { flex: 1; }
  .arrow { line-height: var(--input-h); color: var(--ink-2); }
  .to { flex: 1; display: grid; gap: 4px; }
  .to > span { font-size: 13px; font-weight: 500; color: var(--ink-2); }
  .to strong { min-height: var(--input-h); display: flex; align-items: center; font-weight: 600; }
</style>
