<script lang="ts">
  // Add or edit one entry (EntryFormSheet.jsx), its fields by how often they're touched: 金額 → メモ (the config's
  // presets as toggles) → カテゴリー (a select, the stored one always offered) → 支払った人 (🐼 / 🐻 and the name) →
  // 日付 → 分担. A settlement (from the import: nothing here makes one) keeps 金額, 支払った人 (and what it records) and
  // 日付; an edit's small 履歴 last (the entry's history). Only a refused amount is said, at its field, from the value
  // refused (it clears as it's edited). The footer: its trash (an edit's: the confirmation, which hands back what was typed), キャンセル, then 追加 / 保存.
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { defaultSplitFor } from '#lib/finance/split.ts';
  import { FIN_DESC, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinSegmented from './FinSegmented.svelte';
  import FinIcon from './FinIcon.svelte';
  import SplitField from './SplitField.svelte';
  import { otherOf, PEOPLE_AB, PERSON_MARK, type People } from './view.ts';
  import { draftYen, entryOf, shownSplit, type Draft } from './entryDraft.ts';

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
  /** Typed and not saved: every close but キャンセル asks first (ui/discard.svelte.ts's question). */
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

  function setPayer(p: PersonId) {
    d.payer = p;
  }
  function submit(e?: SubmitEvent) {
    e?.preventDefault();
    const out = entryOf(d, id, config);
    if (!out) {
      rejected = d.amt;
      amountInput?.focus();
      return;
    }
    onsave(out);
  }
</script>

{#snippet footer()}
  {#if editing}
    <button type="button" class="fbtn fbtn--icon push-end" aria-label={t('fin.form.deleteEntry')} data-fin-remove data-sfx="tick" onclick={() => ondelete(editing, $state.snapshot(d))}><FinIcon name="trash" /></button>
  {/if}
  <button type="button" class="fbtn fbtn--ghost" data-fin-cancel data-sfx="back" onclick={onclose}>{t('fin.cancel')}</button>
  <button type="submit" form="{uid}-f" class="fbtn fbtn--primary" data-fin-save data-sfx="confirm">{editing ? t('fin.save') : t('fin.add')}</button>
{/snippet}

<FinSheet {title} name="money.form" {onclose} {footer} {dirty} focusField={!editing} full={!settlement}>
  <form id="{uid}-f" class="stack" data-fin-form={settlement ? 'settle' : 'expense'} onsubmit={submit} novalidate>
    <div class="field">
      <label class="field__label" for="{uid}-amt">{t('fin.form.amount')}</label>
      <div class="amount-input">
        <span class="amount-input__symbol" aria-hidden="true">¥</span>
        <input id="{uid}-amt" bind:this={amountInput} class="finput input--amount tnum" type="text" inputmode="numeric" autocomplete="off" placeholder="0"
          bind:value={d.amt} data-fin-field="amt" data-sfx="none" aria-invalid={amountError ? 'true' : undefined} aria-describedby={amountError ? `${uid}-ae` : undefined} />
      </div>
      {#if amountError}<p class="field__error" id="{uid}-ae" role="status" data-fin-error="amt"><Phrases text={amountError} /></p>{/if}
    </div>

    {#if !settlement}
      <div class="field">
        <label class="field__label" for="{uid}-note">{t('fin.form.note')} <span class="field__hint">{t('fin.optional')}</span></label>
        <input id="{uid}-note" class="finput" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done"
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

    <FinSegmented name="payer" label={t('fin.whoPaid')} value={d.payer} attr="fin-payer" onpick={setPayer}
      options={PEOPLE_AB.map((p) => ({ id: p, label: people.label(p), mark: PERSON_MARK[p] }))}
      hint={settlement ? t('fin.form.settlementHint', { payer: people.label(d.payer), other: people.label(otherOf(d.payer)) }) : null} />

    <div class="field">
      <label class="field__label" for="{uid}-date">{t('fin.form.date')}</label>
      <!-- (iOS's picker has a Reset that empties it: a date is never optional, so the last one stays) -->
      <input id="{uid}-date" class="finput" type="date" value={d.d} data-fin-field="date" data-sfx="none"
        onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v) d.d = v; else (e.currentTarget as HTMLInputElement).value = d.d; }} />
    </div>

    {#if !settlement}
      <SplitField {split} {people} payer={d.payer} {configured} amountYen={yen} onset={(s) => (d.held = s)} />
    {/if}

    {#if editing && onhistory}
      <div class="frow form-history"><button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-haspopup="dialog" data-fin-entry-history data-sfx="open"
        onclick={() => onhistory?.(editing, $state.snapshot(d))}>{t('fin.hist.link')}</button></div>
    {/if}
  </form>
</FinSheet>
