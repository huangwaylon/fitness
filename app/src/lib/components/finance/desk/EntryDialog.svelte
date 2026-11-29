<script lang="ts">
  // A new entry from the desk (DeskApp.svelte): an expense (＋ 追加) or a settlement (精算: prefilled with who owes whom
  // and how much, so one click brings the balance to 0). The phone's form in the desk's look: the same draft
  // (entryDraft.ts: defaults, the share the payer's until one is typed, what a save refuses, the fin_e) and strings, in
  // its order (金額 → メモ → カテゴリー → 支払った人 → 日付 → 分担); よく使うメモ as chips. Saved as one batch (⌘Z undoes
  // it). 保存 always answers: a refused field says why at the field (from the value refused, cleared as it's edited),
  // focused. A dialog centred on the desk's window, not a bottom sheet.
  import { untrack } from 'svelte';
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import { FIN_DESC, finSplit, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import { draftProblems, draftShare, draftYen, entryOf, newDraft, settleDraft, shareText, withShareText, type Draft } from '../entryDraft.ts';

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
  // the form filled when it opens (on `kind` alone: reading the payer or the config here re-ran it on a payer picked or
  // a read of the record, putting every field back)
  $effect(() => {
    const k = kind;
    untrack(() => {
      open = k !== null;
      if (!k) return;
      d = k === 's' ? settleDraft(settle, me, today, t('fin.entry.settled')) : newDraft(me, today, config);
      typedShare = null;
      refused = null;
    });
  });

  const shareBox = $derived(typedShare ?? shareText(draftShare(d, config)));
  /** The draft with the typed share set (null: the share typed is junk). */
  const typed = $derived(typedShare === null || d.k === 's' ? d : withShareText(d, typedShare));
  const yen = $derived(draftYen(d.amt));
  const parts = $derived(yen !== null && typed ? finSplit(yen, draftShare(typed, config)) : null);
  const other = $derived<PersonId>(d.payer === 'A' ? 'B' : 'A');
  const problems = $derived(draftProblems(d));
  const amtError = $derived(refused && refused.amt === d.amt && problems.includes('amt') ? t('fin.form.amountError', { example: '1250' }) : null);
  const dateError = $derived(refused && refused.d === d.d && problems.includes('d') ? t('fin.form.dateError') : null);
  const shareError = $derived(refused && refused.share === shareBox && !typed ? t('fin.form.shareError') : null);
  let form = $state<HTMLFormElement>();

  function save(): void {
    if (!kind) return;
    const e = typed && entryOf(typed, '', config);
    if (!e) {
      refused = { amt: d.amt, d: d.d, share: shareBox };
      queueMicrotask(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    onsave(e);
    open = false;
  }
</script>

<Sheet name="money.desk.add" bind:open title={kind === 's' ? t('fin.form.settleTitle') : t('fin.form.addTitle')} onclose={onclose} focusField>
  <form class="f" bind:this={form} onsubmit={(e) => (e.preventDefault(), save())} novalidate data-desk-form={kind}>
    <label><span>{t('fin.form.amount')}</span><input class="input" inputmode="numeric" bind:value={d.amt} placeholder="0" aria-invalid={amtError ? 'true' : undefined}
      aria-describedby={amtError ? 'desk-f-amt-e' : undefined} data-f-amt />
      {#if amtError}<small class="err" id="desk-f-amt-e" role="status" data-f-error="amt">{amtError}</small>{/if}</label>
    {#if kind === 's'}
      <p class="soft"><Phrases text={t('fin.form.settlementHint', { payer: names[d.payer], other: names[other] })} /></p>
    {/if}
    <label><span>{t('fin.form.note')}</span><input class="input" bind:value={d.desc} maxlength={FIN_DESC} data-f-desc /></label>
    {#if kind === 'x' && config.notes.length}
      <div class="chips" role="group" aria-label={t('fin.notePresets')}>
        {#each config.notes as n (n)}<button type="button" class="chip" aria-pressed={d.desc === n} onclick={() => (d.desc = d.desc === n ? '' : n)}>{n}</button>{/each}
      </div>
    {/if}
    {#if kind === 'x'}
      <label><span>{t('fin.form.category')}</span>
        <select class="input" bind:value={d.cat} data-f-cat>
          <option value="">{t('fin.sum.uncategorized')}</option>
          {#each config.cats as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
    {/if}
    <div class="two">
      <label><span>{t('fin.whoPaid')}</span>
        <select class="input" bind:value={d.payer} data-f-payer>
          <option value="A">{names.A}</option><option value="B">{names.B}</option>
        </select>
      </label>
      <label><span>{t('fin.form.date')}</span><input class="input" type="date" bind:value={d.d} aria-invalid={dateError ? 'true' : undefined}
        aria-describedby={dateError ? 'desk-f-date-e' : undefined} data-f-date />
        {#if dateError}<small class="err" id="desk-f-date-e" role="status" data-f-error="date">{dateError}</small>{/if}</label>
    </div>
    {#if kind === 'x'}
      <label><span>{t('fin.form.split')}（{t('fin.share', { owner: t('fin.namePossessive', { name: names[d.payer] }) })} %）</span>
        <input class="input" inputmode="decimal" value={shareBox} oninput={(e) => (typedShare = e.currentTarget.value)} aria-invalid={shareError ? 'true' : undefined} data-f-share />
        {#if shareError}<small class="err" role="status" data-f-error="share">{shareError}</small>
        {:else if parts}<small class="soft" data-f-parts>{t('fin.form.breakdown', { payer: names[d.payer], payerAmount: formatYen(parts.payerYen), other: names[other], otherAmount: formatYen(parts.otherYen) })}</small>{/if}
      </label>
    {/if}
    <button type="submit" class="btn small" data-f-save>{kind === 's' ? t('fin.form.settleSave') : t('fin.save')}</button>
  </form>
</Sheet>

<style>
  .f { display: grid; gap: 12px; padding: 0 0 12px; font: 700 var(--fs-body)/1.35 var(--font-ui); }
  label { display: grid; gap: 4px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .soft { color: var(--ink-2); font-weight: 400; margin: 0; }
  .err { color: var(--danger); font-weight: 700; }
  /* centred in the window with a margin (a dialog on the desk, not the phone's bottom sheet) */
  :global(dialog:has(> .inner > [data-desk-form])) {
    margin: auto; max-width: 480px; width: calc(100% - 64px); max-height: calc(100dvh - 64px); border-radius: var(--r-sheet);
  }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { font: inherit; font-size: 13px; padding: 4px 10px; border-radius: 999px; border: 2px solid var(--edge); background: var(--f-surface); cursor: pointer; color: var(--ink); }
  .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .btn { justify-self: end; }
</style>
