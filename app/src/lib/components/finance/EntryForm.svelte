<script lang="ts">
  // Add or edit one entry: 金額, メモ, カテゴリー, 支払った人, 日付, 分担 (a settlement: 金額, 支払った人, 日付); an edit's 履歴
  // last, then its trash. A refused amount is said at its field. The verb is the title bar's (FinSheet `action`: ✕ ·
  // title · 追加 / 保存, iOS's modal bar), sunk while 金額 is blank; Return in 金額 goes on to メモ.
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { defaultSplitFor, otherOf } from '#lib/finance/split.ts';
  import { FIN_DESC, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinSegmented from './FinSegmented.svelte';
  import FinIcon from './FinIcon.svelte';
  import SplitField from './SplitField.svelte';
  import { PEOPLE_AB, PERSON_MARK, type People } from './view.ts';
  import { draftYen, entryFromDraft, shownSplit, type Draft } from './entryDraft.ts';

  interface Props {
    draft: Draft;
    /** What the form first showed (`draft` after a delete's キャンセル is what was typed): the discard question's measure. */
    base?: Draft;
    /** The entry's id (a new UUID, a recurring month's instance, or the edited entry's). */
    id: string;
    /** The stored entry (an edit: its delete), else null. */
    editing: FinEntry | null;
    config: FinConfig;
    people: People;
    onsave: (e: FinEntry) => void;
    ondelete: (e: FinEntry, typed: Draft) => void;
    /** An edit's 履歴 (HistorySheet of this entry; hands back what was typed, as a delete's キャンセル does). */
    onhistory?: ((e: FinEntry, typed: Draft) => void) | null;
    onclose: () => void;
  }
  let { draft, base, id, editing, config, people, onsave, ondelete, onhistory = null, onclose }: Props = $props();

  // (the form's own copy: what's typed; `draft` is only where it starts)
  let d = $state<Draft>(untrack(() => ({ ...draft })));
  let rejected = $state<string | null>(null);
  /** Typed and not saved: every close asks first (ui/discard.svelte.ts's question). */
  const dirty = () => JSON.stringify($state.snapshot(d)) !== JSON.stringify(base ?? draft);
  const uid = $props.id();
  const settlement = $derived(d.k === 's');
  const configured = $derived(defaultSplitFor(config, d.payer));
  const split = $derived(shownSplit(d.held, configured));
  const yen = $derived(draftYen(d.amt));
  const cats = $derived(config.cats.includes(d.cat) || !d.cat ? config.cats : [d.cat, ...config.cats]);
  const amountError = $derived(rejected !== null && d.amt === rejected ? t('fin.form.amountError', { example: '1250' }) : null);
  const title = $derived(settlement ? t('fin.form.editSettlementTitle') : editing ? t('fin.form.editTitle') : t('fin.form.addTitle'));
  let amountInput: HTMLInputElement | undefined = $state();
  let noteInput: HTMLInputElement | undefined = $state();
  /** Nothing typed: the verb sunk (anything typed can be tried, a refusal said at the field). */
  const blank = $derived(!d.amt.trim());
  /** Return in 金額 (enterkeyhint next): on to メモ, never a submit; a settlement has none, so it submits. */
  function amountKey(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || !noteInput) return;
    e.preventDefault();
    noteInput.focus();
  }

  function submit(e?: SubmitEvent) {
    e?.preventDefault();
    const out = entryFromDraft(d, id, config);
    if (!out) {
      rejected = d.amt;
      amountInput?.focus();
      return;
    }
    onsave(out);
  }
</script>

{#snippet action()}
  <button type="submit" form="{uid}-f" class="fbtn fbtn--primary fbtn--sm fbtn--bar" disabled={blank} data-fin-save data-sfx="confirm">{editing ? t('fin.save') : t('fin.add')}</button>
{/snippet}

<FinSheet {title} name="money.form" {onclose} {action} {dirty} focusField={!editing} full={!settlement}>
  <form id="{uid}-f" class="stack" data-fin-form={settlement ? 'settle' : 'expense'} onsubmit={submit} novalidate>
    <div class="field">
      <label class="field__label" for="{uid}-amt">{t('fin.form.amount')}{#if d.refund}{' '}<span class="field__hint" data-fin-refund>{t('fin.form.refund')}</span>{/if}</label>
      <div class="amount-input">
        <span class="amount-input__symbol" aria-hidden="true">¥</span>
        <input id="{uid}-amt" bind:this={amountInput} class="finput input--amount tnum" type="text" inputmode="numeric" autocomplete="off" placeholder="0"
          enterkeyhint={settlement ? 'done' : 'next'} onkeydown={amountKey} bind:value={d.amt} data-fin-field="amt" data-sfx="none" aria-invalid={amountError ? 'true' : undefined} aria-describedby={amountError ? `${uid}-ae` : undefined} />
      </div>
      {#if amountError}<p class="field__error" id="{uid}-ae" role="status" data-fin-error="amt"><Phrases text={amountError} /></p>{/if}
    </div>

    {#if !settlement}
      <div class="field">
        <label class="field__label" for="{uid}-note">{t('fin.form.note')} <span class="field__hint">{t('fin.optional')}</span></label>
        <input id="{uid}-note" bind:this={noteInput} class="finput" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done"
          maxlength={FIN_DESC} placeholder={t('fin.form.notePlaceholder')} bind:value={d.desc} data-fin-field="desc" data-sfx="none" />
        {#if config.notes.length}
          <div class="frow" role="group" aria-label={t('fin.notePresets')}>
            {#each config.notes as n (n)}
              <button type="button" class="fbtn fbtn--sm fbtn--ghost" aria-pressed={d.desc === n} data-fin-note={n} data-sfx="tick" onclick={() => (d.desc = d.desc === n ? '' : n)}>{n}</button>
            {/each}
          </div>
        {/if}
      </div>

      <div class="field">
        <label class="field__label" for="{uid}-cat">{t('fin.form.category')}</label>
        <select id="{uid}-cat" class="fselect" bind:value={d.cat} data-fin-field="cat" data-sfx="none">
          {#each cats as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </div>
    {/if}

    <FinSegmented name="payer" label={t('fin.whoPaid')} value={d.payer} attr="fin-payer" onpick={(p: PersonId) => (d.payer = p)}
      options={PEOPLE_AB.map((p) => ({ id: p, label: people.label(p), mark: PERSON_MARK[p] }))}
      hint={settlement ? t('fin.form.settlementHint', { payer: people.label(d.payer), other: people.label(otherOf(d.payer)) }) : null} />

    <div class="field">
      <label class="field__label" for="{uid}-date">{t('fin.form.date')}</label>
      <!-- (iOS's picker has a Reset that empties it: a date is never optional, so the last one stays) -->
      <input id="{uid}-date" class="finput" type="date" value={d.d} data-fin-field="date" data-sfx="none"
        onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v) d.d = v; else (e.currentTarget as HTMLInputElement).value = d.d; }} />
    </div>

    {#if !settlement}
      <SplitField {split} {people} payer={d.payer} {configured} amountYen={yen !== null && d.refund ? -yen : yen} onset={(s) => (d.held = s)} />
    {/if}

    {#if editing}
      <div class="frow form-end">
        {#if onhistory}<button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-haspopup="dialog" data-fin-entry-history data-sfx="open"
          onclick={() => onhistory?.(editing, $state.snapshot(d))}>{t('fin.hist.link')}</button>{/if}
        <button type="button" class="fbtn fbtn--icon form-end__trash" aria-label={t('fin.form.deleteEntry')} data-fin-remove data-sfx="tick"
          onclick={() => ondelete(editing, $state.snapshot(d))}><FinIcon name="trash" /></button>
      </div>
    {/if}
  </form>
</FinSheet>
