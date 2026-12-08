<script lang="ts">
  // Add or edit one recurring cost: 名前, 金額 (blank: a variable bill), カテゴリー, 支払う人, 毎月の日付, 分担. Its months
  // and from / to ride along untouched (the desk edits them). Each refusal at its own field. 追加 / 保存 is the title
  // bar's (FinSheet `action`, as the entry form's), sunk while 名前 is blank; an edit's stop / start again, then 完全に
  // 削除 (red words on a row of their own, behind the confirmation), sit last. 金額 grouped off focus (¥7,300).
  import { untrack } from 'svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { defaultSplitFor } from '#lib/finance/split.ts';
  import { isRetired } from '#lib/finance/recurring.ts';
  import { FIN_DESC, type FinConfig, type FinTemplate } from '#lib/contract/finance.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import FinSegmented from './FinSegmented.svelte';
  import FinIcon from './FinIcon.svelte';
  import SplitField from './SplitField.svelte';
  import CategoryField from './CategoryField.svelte';
  import { PEOPLE_AB, PERSON_MARK, templateOf, templateProblem, type People, type TplDraft } from './view.ts';
  import { amountProblem, draftYen, groupedAmount, sameTyped, typedAmount } from './entryDraft.ts';

  interface Props {
    template: FinTemplate;
    draft: TplDraft;
    /** What the form first showed (`draft` after a delete's キャンセル is what was typed): the discard question's measure. */
    base?: TplDraft;
    editing: boolean;
    config: FinConfig;
    people: People;
    onsave: (t: FinTemplate) => void;
    onretire: (t: FinTemplate) => void;
    onrestart: (t: FinTemplate) => void;
    ondelete: (t: FinTemplate, typed: TplDraft) => void;
    onclose: () => void;
  }
  let { template, draft, base, editing, config, people, onsave, onretire, onrestart, ondelete, onclose }: Props = $props();

  let d = $state<TplDraft>(untrack(() => ({ ...draft, amt: groupedAmount(draft.amt) })));
  let rejected = $state<Pick<TplDraft, 'desc' | 'amt' | 'day'> | null>(null);
  /** Typed and not saved: every close asks first (ui/discard.svelte.ts's question). */
  const dirty = () => !sameTyped($state.snapshot(d), base ?? draft);
  const uid = $props.id();
  const refused = $derived(rejected && templateProblem(rejected));
  const nameError = $derived(refused === 'desc' && rejected?.desc === d.desc);
  const amountError = $derived(refused === 'amt' && rejected?.amt === d.amt);
  const dayError = $derived(refused === 'day' && rejected?.day === d.day);
  const cats = $derived(config.cats.includes(d.cat) || !d.cat ? config.cats : [d.cat, ...config.cats]);
  const retired = $derived(isRetired(template));
  const els: Record<'desc' | 'amt' | 'day', HTMLInputElement | undefined> = $state({ desc: undefined, amt: undefined, day: undefined });

  function collect(): FinTemplate | null {
    const problem = templateProblem(d);
    if (problem) {
      rejected = { desc: d.desc, amt: d.amt, day: d.day };
      els[problem]?.focus();
      return null;
    }
    return templateOf(template, d);
  }
  function run(write: (t: FinTemplate) => void) {
    const out = collect();
    if (out) write(out);
  }
</script>

{#snippet action()}
  <button type="submit" form="{uid}-f" class="fbtn fbtn--primary fbtn--sm fbtn--bar" disabled={!d.desc.trim()} data-fin-tpl-save data-sfx="confirm">{editing ? t('fin.save') : t('fin.add')}</button>
{/snippet}

<FinSheet title={editing ? t('fin.rec.editTitle') : t('fin.rec.addTitle')} name="money.template" {onclose} {action} {dirty} focusField={!editing} full>
  <form id="{uid}-f" class="stack" data-fin-tpl-form onsubmit={(e) => (e.preventDefault(), run(onsave))} novalidate>
    <div class="field">
      <label class="field__label" for="{uid}-n">{t('fin.rec.name')}</label>
      <input id="{uid}-n" bind:this={els.desc} class="finput" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength={FIN_DESC}
        placeholder={t('fin.rec.namePlaceholder')} bind:value={d.desc} data-fin-field="tpl-name" data-sfx="none" aria-invalid={nameError ? 'true' : undefined} />
      {#if nameError}<p class="field__error" role="status" data-fin-error="tpl-name"><Phrases text={t('fin.err.name')} /></p>{/if}
    </div>

    <div class="field">
      <label class="field__label" for="{uid}-a">{t('fin.form.amount')} <span class="field__hint">{t('fin.optional')}</span></label>
      <div class="amount-input">
        <span class="amount-input__symbol" aria-hidden="true">¥</span>
        <input id="{uid}-a" bind:this={els.amt} class="finput input--amount input--word tnum" type="text" inputmode="numeric" autocomplete="off" placeholder={t('fin.rec.amountVaries')}
          onblur={() => (d.amt = groupedAmount(d.amt))} value={d.amt} oninput={(e) => (d.amt = typedAmount(e.currentTarget.value))} data-fin-field="tpl-amt" data-sfx="none" aria-invalid={amountError ? 'true' : undefined} />
      </div>
      {#if amountError}<p class="field__error" role="status" data-fin-error="tpl-amt"><Phrases text={amountProblem(d.amt) === 'max' ? t('fin.form.amountMax') : t('fin.err.tplAmount')} /></p>{/if}
      <p class="field__hint"><Phrases text={t('fin.rec.amountHint')} /></p>
    </div>

    <CategoryField label={t('fin.form.category')} value={d.cat} {cats} attr="tpl-cat" onpick={(c) => (d.cat = c)} />

    <FinSegmented name="tpl-payer" label={t('fin.whoPays')} value={d.payer} attr="fin-tpl-payer" onpick={(p) => (d.payer = p)}
      options={PEOPLE_AB.map((p) => ({ id: p, label: people.label(p), mark: PERSON_MARK[p] }))} />

    <div class="field">
      <label class="field__label" for="{uid}-d">{t('fin.rec.day')}</label>
      <input id="{uid}-d" bind:this={els.day} class="finput tnum" type="text" inputmode="numeric" autocomplete="off" maxlength="2" bind:value={d.day} data-fin-field="tpl-day" data-sfx="none"
        aria-invalid={dayError ? 'true' : undefined} />
      {#if dayError}<p class="field__error" role="status" data-fin-error="tpl-day"><Phrases text={t('fin.err.day')} /></p>{/if}
      <p class="field__hint"><Phrases text={t('fin.rec.dayHint')} /></p>
    </div>

    <SplitField split={d.held} {people} payer={d.payer} configured={defaultSplitFor(config, d.payer)} amountYen={d.amt.trim() ? draftYen(d.amt) : null} withDefault onset={(s) => (d.held = s)} />

    {#if editing}
      {#if template.months.length}<p class="field__hint" data-fin-tpl-desk-only><Phrases text={t('fin.rec.deskOnlyHint')} /></p>{/if}
      <p class="field__hint"><Phrases text={t('fin.rec.editScopeHint')} /></p>
      <div class="frow">
        <button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-tpl-retire data-sfx="tick"
          onclick={() => run(retired ? onrestart : onretire)}><FinIcon name="retire" />{retired ? t('fin.rec.restore') : t('fin.rec.retire')}</button>
      </div>
      <div class="field">
        <span class="field__label">{t('fin.rec.deleteTitle')}</span>
        <p class="field__hint"><Phrases text={t('fin.rec.deleteHint')} /></p>
        <button type="button" class="danger-row" aria-haspopup="dialog" data-fin-tpl-delete data-sfx="tick"
          onclick={() => ondelete(template, $state.snapshot(d))}>{t('fin.rec.delete')}</button>
      </div>
    {/if}
  </form>
</FinSheet>
