<script lang="ts">
  // Add or edit one entry: 金額 (grouped off focus, ¥7,300), メモ, カテゴリー (chips), 支払った人, 日付, 分担 (a settlement:
  // 金額, 支払った人, 日付); an edit's 履歴, then its 削除 on a row of its own, last. A refused amount is said at its field
  // (past 1億, as such). The verb is the slim footer bar's (FinSheet `verb`: 追加 / 保存 at its end, above the keyboard),
  // sunk while 金額 is blank; a hardware keyboard's Return in 金額 goes on to メモ (the number pad has none), elsewhere it
  // saves. 履歴 is a level inside the form's sheet (‹ back to the form as typed, ✕ closes both); 削除 asks over it.
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import { partnerOf } from '#lib/types.ts';
  import { defaultSplitFor } from '#lib/finance/split.ts';
  import { FIN_DESC, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinSegmented from './FinSegmented.svelte';
  import CategoryField from './CategoryField.svelte';
  import SplitField from './SplitField.svelte';
  import { PEOPLE_AB, PERSON_MARK, titleOf, type Names, type People } from './view.ts';
  import { amountMessage, draftOf, draftYen, entryFromDraft, groupedAmount, sameTyped, typedAmount, shownSplit, type Draft, type Opening } from './entryDraft.ts';

  interface Props {
    /** What it opens on (entryDraft draftOf: a new expense, an entry to edit, a recurring month). */
    opening: Opening;
    /** The entry's id (a new UUID, a recurring month's instance, or the edited entry's). */
    id: string;
    /** The stored entry (an edit: its delete), else null. */
    editing: FinEntry | null;
    config: FinConfig;
    people: People;
    /** An edit's 履歴 level (HistorySheet): the names, and whether the phone is offline. */
    names: Names;
    offline: boolean;
    onsave: (e: FinEntry) => void;
    /** 削除: its question, over the form. */
    ondelete: (e: FinEntry) => void;
    onclose: () => void;
  }
  let { opening, id, editing, config, people, names, offline, onsave, ondelete, onclose }: Props = $props();

  /** Where the form starts (what's typed is `d`). */
  const draft = untrack(() => draftOf(opening, config));
  let d = $state<Draft>(untrack(() => ({ ...draft, amt: groupedAmount(draft.amt) })));
  let rejected = $state<string | null>(null);
  /** Typed and not saved: every close asks first (ui/discard.svelte.ts's question). */
  const dirty = () => !sameTyped($state.snapshot(d), draft);
  const uid = $props.id();
  const settlement = $derived(d.k === 's');
  const configured = $derived(defaultSplitFor(config, d.payer));
  const split = $derived(shownSplit(d.held, configured));
  const yen = $derived(draftYen(d.amt));
  const cats = $derived(config.cats.includes(d.cat) || !d.cat ? config.cats : [d.cat, ...config.cats]);
  const amountError = $derived(rejected !== null && d.amt === rejected
    ? amountMessage(d.amt) : null);
  const title = $derived(settlement ? t('fin.form.editSettlementTitle') : editing ? t('fin.form.editTitle') : t('fin.form.addTitle'));
  let amountInput: HTMLInputElement | undefined = $state();
  let noteInput: HTMLInputElement | undefined = $state();
  /** Nothing typed: the verb sunk (anything typed can be tried, a refusal said at the field). */
  const blank = $derived(!d.amt.trim());
  /** Return in 金額 (a hardware keyboard's): on to メモ, never a submit; a settlement has none, so it submits. */
  function amountKey(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || !noteInput) return;
    e.preventDefault();
    noteInput.focus();
  }

  /** Return elsewhere (a hardware keyboard's): 追加 / 保存, as the bar's verb (not while it's sunk). */
  function enter(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (!blank) submit();
  }

  /** The level over the form: its 履歴 (the form kept as typed under it). */
  let box: HTMLElement | undefined = $state();
  const levels = new NavLevels<'history'>({
    scroller: () => box?.parentElement, root: () => box?.closest('dialog'),
    title: (l) => (l && editing ? t('fin.hist.entryTitle', { name: titleOf(editing, t) }) : title)
  });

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

<FinSheet title={levels.title} name="money.form" shown={levels.top ? 'money.history' : undefined} {onclose} {dirty} focusField={!editing} full={!settlement || levels.depth > 0}
  verb={levels.top ? undefined : { label: editing ? t('fin.save') : t('fin.add'), onclick: submit, disabled: blank, hook: 'fin-save' }}
  depth={levels.depth} backTo={levels.under} onback={() => levels.back()}>
  <div class="lvls" bind:this={box}>
  <div hidden={levels.depth > 0}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Return in its fields: a hardware keyboard's save) -->
  <form class="stack" data-fin-form={settlement ? 'settle' : 'expense'} onsubmit={submit} onkeydown={enter} novalidate>
    <div class="field">
      <label class="field__label" for="{uid}-amt">{t('fin.form.amount')}{#if d.refund}{' '}<span class="field__hint" data-fin-refund>{t('fin.form.refund')}</span>{/if}</label>
      <div class="amount-input">
        <span class="amount-input__symbol" aria-hidden="true">¥</span>
        <input id="{uid}-amt" bind:this={amountInput} class="finput input--amount tnum" type="text" inputmode="numeric" autocomplete="off" placeholder="0"
          onkeydown={amountKey} onblur={() => (d.amt = groupedAmount(d.amt))} value={d.amt} oninput={(e) => (d.amt = typedAmount(e.currentTarget.value))} data-fin-field="amt" data-sfx="none" aria-invalid={amountError ? 'true' : undefined} aria-describedby={amountError ? `${uid}-ae` : undefined} />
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

      <CategoryField label={t('fin.form.category')} value={d.cat} {cats} attr="cat" onpick={(c) => (d.cat = c)} />
    {/if}

    <FinSegmented name="payer" label={t('fin.whoPaid')} value={d.payer} attr="fin-payer" onpick={(p: PersonId) => (d.payer = p)}
      options={PEOPLE_AB.map((p) => ({ id: p, label: people.label(p), mark: PERSON_MARK[p] }))}
      hint={settlement ? t('fin.form.settlementHint', { payer: people.label(d.payer), other: people.label(partnerOf(d.payer)) }) : null} />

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
      <div class="frow"><button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-entry-history data-sfx="open"
        onclick={() => levels.go('history', '[data-fin-entry-history]')}>{t('fin.hist.link')}</button></div>
      <button type="button" class="danger-row" aria-haspopup="dialog" data-fin-remove data-sfx="tick" onclick={() => ondelete(editing)}>{t('fin.form.deleteEntry')}</button>
    {/if}
  </form>
  </div>
  {#if levels.top === 'history' && editing}
    <div in:levelMotion={levels} out:levelMotion={levels}>
      <Lazy load={() => import('./HistorySheet.svelte')}>{#snippet children(HistorySheet)}
        <HistorySheet {names} {offline} target={{ type: 'fin_e', id: editing.id, title: titleOf(editing, t) }} />
      {/snippet}</Lazy>
    </div>
  {/if}
  </div>
</FinSheet>

<style>
  /* (a level popped leaves over the form, absolute in this box) */
  .lvls { position: relative; }
</style>
