<script lang="ts">
  // 設定: アクセントカラー (this phone's), 言語 (お金's own, this phone's: lang.svelte.ts), 定期の支出, 変更履歴, the config read-only (edited on the desk), a pairing code
  // for another device (in the island also the home-screen steps and link), and in the /money app この端末を外す and
  // this build's line (ui/AppVersion).
  // 定期の支出 (and a cost's form over it) and 変更履歴 are levels inside it (ui-state/levels.svelte.ts: ‹ back one, to
  // where it was scrolled and the row that opened it; ✕ closes 設定 from any of them, a cost's form as typed asking
  // first). The top level half-height (its handle), a level the whole screen. A question (a cost's 削除, この端末を
  // 外す) is MoneyView's, over it (`onconfirm`).
  import Phrases from '../ui/Phrases.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import { resolve } from '$app/paths';
  import type { FinTemplate } from '#lib/contract/finance.ts';
  import { defaultSplitFor, percentOf } from '#lib/finance/split.ts';
  import { restoredTemplate, retiredTemplate } from '#lib/finance/recurring.ts';
  import { post } from '#lib/sync/transport.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import type { Locale } from '#lib/i18n/index.ts';
  import { finLang, setFinLang, t } from './lang.svelte.ts';
  import FinSheet from './FinSheet.svelte';
  import FinSegmented from './FinSegmented.svelte';
  import FinIcon from './FinIcon.svelte';
  import AppVersion from '../ui/AppVersion.svelte';
  import RecurringSheet from './RecurringSheet.svelte';
  import { ACCENTS, finAccent, setAccent } from './accent.svelte.ts';
  import { deleteTemplate, newTemplateId, saveTemplate, type MoneySource } from './source.ts';
  import { PEOPLE_AB, type Ask, type People } from './view.ts';
  import { newTemplate, tplDraftOf, type TplDraft } from './template.ts';

  interface Props {
    src: MoneySource;
    people: People;
    /** The month on screen (定期の支出 says what it says of each cost). */
    month: string;
    thisMonth: string;
    onconfirm: (a: Ask) => void;
    /** The /money app's この端末を外す (its question). */
    onunpair?: (() => void) | null;
    onclose: () => void;
  }
  let { src, people, month, thisMonth, onconfirm, onunpair = null, onclose }: Props = $props();
  const config = $derived(src.ledger.config);
  /** 言語's two, each in its own language (as the island's 設定 → 言語), marked so (VoiceOver's voice). */
  const LANGS: readonly { id: Locale; label: string; lang: Locale }[] = [{ id: 'ja', label: '日本語', lang: 'ja' }, { id: 'en', label: 'English', lang: 'en' }];

  type Level = { k: 'recurring' } | { k: 'history' } | { k: 'template'; template: FinTemplate; draft: TplDraft; editing: boolean };
  const NAMES = { recurring: 'money.recurring', history: 'money.history', template: 'money.template' } as const;
  let box: HTMLElement | undefined = $state();
  let sheet: FinSheet | undefined = $state();
  /** The cost's form shown (its draft, its verb). */
  let tpl: { dirty(): boolean; blank(): boolean; save(): void } | undefined = $state();
  const levels: NavLevels<Level> = new NavLevels<Level>({
    scroller: () => box?.parentElement, root: () => box?.closest('dialog'),
    title: (l) => !l ? t('fin.set.title') : l.k === 'recurring' ? t('fin.rec.title') : l.k === 'history' ? t('fin.hist.title') : l.editing ? t('fin.rec.editTitle') : t('fin.rec.addTitle'),
    dirty: (l) => l.k === 'template' && !!tpl?.dirty(),
    ask: (run) => (sheet ? sheet.guard(run) : run())
  });
  const top = $derived(levels.top);
  const openTemplate = (template: FinTemplate, editing: boolean) =>
    levels.go({ k: 'template', template, draft: tplDraftOf(template, config), editing }, editing ? `[data-fin-tpl="${CSS.escape(template.id)}"] button` : '[data-fin-tpl-add]');
  /** A cost written (saved, stopped, started again, deleted): back to 定期の支出, nothing asked. */
  function wrote(tpl: FinTemplate, key: string, opened?: FinTemplate) {
    saveTemplate(src, tpl, key, opened);
    levels.backTo(1);
  }
  /** A cost's delete: the name as typed only in the question, never written. */
  const askDelete = (tpl: FinTemplate, typed: string) => onconfirm({
    title: t('fin.confirm.deleteTemplateTitle'), body: t('fin.confirm.deleteTemplateBody', { name: typed || tpl.desc || t('fin.entry.expense') }), verb: t('fin.rec.delete'),
    onyes: () => (deleteTemplate(src, tpl), levels.backTo(1))
  });

  /** In the /money app (already on the home screen): only the code for another device. */
  const app = $derived(!!onunpair);
  let code = $state<string | null>(null);
  let copied = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  /** The code has run out (5 minutes on this phone's clock, the relay's PAIR_TTL): 期限切れ and a button for another. */
  let expired = $state(false);
  const CODE_MS = 5 * 60_000;
  let codeTimer: ReturnType<typeof setTimeout> | undefined;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => (clearTimeout(codeTimer), clearTimeout(copyTimer)));
  const link = `${location.origin}${resolve('/')}money/`;

  async function mint() {
    if (busy) return;
    busy = true;
    failed = false;
    const r = await post<{ code: string }>('paircode');
    busy = false;
    if (r.ok && typeof r.code === 'string') {
      code = r.code;
      expired = false;
      clearTimeout(codeTimer);
      codeTimer = setTimeout(() => ((code = null), (expired = true)), CODE_MS);
    } else failed = true;
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1800);
    } catch {
      /* no clipboard: the link is on screen to select */
    }
  }
</script>

{#snippet add()}
  <button type="button" class="fbtn fbtn--primary fbtn--block" data-fin-tpl-add data-sfx="open"
    onclick={() => openTemplate(newTemplate(newTemplateId(), src.me, thisMonth, config), false)}><FinIcon name="plus" />{t('fin.rec.add')}</button>
{/snippet}

<FinSheet bind:this={sheet} title={levels.title} name="money.settings" shown={top ? NAMES[top.k] : undefined} {onclose} full={levels.depth > 0}
  footer={top?.k === 'recurring' ? add : undefined} dirty={() => top?.k === 'template' && !!tpl?.dirty()}
  verb={top?.k === 'template' ? { label: top.editing ? t('fin.save') : t('fin.add'), onclick: () => tpl?.save(), disabled: tpl?.blank() ?? true, hook: 'fin-tpl-save' } : undefined}
  depth={levels.depth} backTo={levels.under} onback={() => levels.back()}>
  <div class="lvls" bind:this={box}>
  <div class="stack" data-fin-settings-sheet style:display={levels.depth > 0 ? 'none' : null}>
    <div class="field">
      <span class="field__label" id="fin-accent-label">{t('fin.set.accent')}</span>
      <div class="swatches" role="radiogroup" aria-labelledby="fin-accent-label" data-fin-accents>
        {#each ACCENTS as preset (preset)}
          <label class="swatch">
            <input type="radio" name="fin-accent" value={preset} checked={finAccent.current === preset} data-fin-accent-option={preset} data-sfx="tick"
              onchange={() => setAccent(preset)} />
            <!-- (the preset's own accent scoped on the disc it paints) -->
            <span class="swatch__disc" data-fin-swatch={preset} aria-hidden="true"></span>
            <span class="sr-only">{t(`fin.accent.${preset}`)}</span>
          </label>
        {/each}
      </div>
      <p class="field__hint"><Phrases text={t('fin.set.accentHint')} /></p>
    </div>

    <FinSegmented name="lang" label={t('fin.set.lang')} value={finLang.locale} options={LANGS} attr="fin-lang"
      onpick={(l) => l !== finLang.locale && setFinLang(l)} />

    <div class="field">
      <span class="field__label">{t('fin.rec.title')}</span>
      <p class="field__hint"><Phrases text={t('fin.set.recurringHint')} /></p>
      <div class="frow">
        <button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-open-recurring data-sfx="open" onclick={() => levels.go({ k: 'recurring' }, '[data-fin-open-recurring]')}>
          {src.ledger.templates.length ? t('fin.set.recurringCount', { count: src.ledger.templates.length }) : t('fin.set.recurringEmpty')}
        </button>
      </div>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.set.history')}</span>
      <p class="field__hint"><Phrases text={t('fin.set.historyHint')} /></p>
      <div class="frow">
        <button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-open-history data-sfx="open" onclick={() => levels.go({ k: 'history' }, '[data-fin-open-history]')}>{t('fin.set.historyOpen')}</button>
      </div>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.set.configTitle')}</span>
      <p class="field__hint"><Phrases text={t('fin.set.configHint')} /></p>
      <p class="settings__value" data-fin-set-cats><Phrases text={config.cats.join(t('fin.sep'))} /></p>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.set.defaultSplit')}</span>
      {#each PEOPLE_AB as p (p)}
        <p class="settings__value"><Phrases text={t('fin.set.defaultSplitValue', { name: people.label(p), percent: percentOf(defaultSplitFor(config, p)) })} /></p>
      {/each}
      <p class="field__hint"><Phrases text={t('fin.set.defaultSplitHint')} /></p>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.notePresets')}</span>
      {#if config.notes.length}
        <p class="settings__value" data-fin-set-notes><Phrases text={config.notes.join(t('fin.sep'))} /></p>
      {:else}
        <p class="field__hint"><Phrases text={t('fin.set.notePresetsEmpty')} /></p>
      {/if}
    </div>

    <div class="field" data-fin-pairhome>
      <span class="field__label">{t(app ? 'fin.home.other' : 'fin.home')}</span>
      <p class="field__hint"><Phrases text={t(app ? 'fin.home.otherHint' : 'fin.home.hint')} /></p>
      {#if !app}
        <ol class="home-steps">
          <li>{t('fin.home.s1')}</li>
          <li>{t('fin.home.s2')}</li>
          <li>{t('fin.home.s3')}</li>
        </ol>
        <div class="frow"><span class="home-link">{link}</span><button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-copy data-sfx="tick" onclick={copy}>{t(copied ? 'fin.home.copied' : 'fin.home.copy')}</button></div>
      {/if}
      {#if code}
        <p class="field__hint"><Phrases text={t('fin.home.code')} /></p>
        <p class="home-code" data-fin-code={code}><Phrases text={code} /></p>
      {:else}
        {#if expired}<p class="field__hint" data-fin-code-expired><Phrases text={t('fin.home.expired')} /></p>{/if}
        <div class="frow"><button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-mint disabled={busy} data-sfx="confirm" onclick={mint}>{t('fin.home.mint')}</button></div>
        {#if failed}<p class="field__error" role="alert" data-fin-mint-fail><Phrases text={t('fin.home.fail')} /></p>{/if}
      {/if}
    </div>

    {#if onunpair}
      <div class="field">
        <span class="field__label">{t('fin.unpairTitle')}</span>
        <p class="field__hint"><Phrases text={t('fin.unpairHint')} /></p>
        <button type="button" class="danger-row" aria-haspopup="dialog" data-fin-unpair data-sfx="tick" onclick={onunpair}>{t('fin.unpair')}</button>
      </div>
      <p class="field__hint ver"><AppVersion locale={finLang.locale} /></p>
    {/if}
  </div>
  {#key top}<div in:levelMotion={levels} out:levelMotion={levels}>
    {#if top?.k === 'recurring'}
      <!-- (in this chunk: back on it from a cost's form, the row that opened it is there to focus at once) -->
      <RecurringSheet templates={src.ledger.templates} ids={src.ledger.all} {month} {thisMonth} {people} onedit={(x) => openTemplate(x, true)} />
    {:else if top?.k === 'template'}
      {@const o = top}
      <Lazy load={() => import('./TemplateForm.svelte')}>{#snippet children(TemplateForm)}
        <TemplateForm bind:this={tpl} template={o.template} draft={o.draft} editing={o.editing} {config} {people}
          onsave={(x) => wrote(x, o.editing ? 'fin.toast.saved' : 'fin.toast.added', o.editing ? o.template : undefined)}
          onretire={(x) => wrote(retiredTemplate(x, thisMonth), 'fin.toast.retired', o.template)}
          onrestart={(x) => wrote(restoredTemplate(x), 'fin.toast.restored', o.template)}
          ondelete={askDelete} />
      {/snippet}</Lazy>
    {:else if top?.k === 'history'}
      <Lazy load={() => import('./HistorySheet.svelte')}>{#snippet children(HistorySheet)}
        <HistorySheet names={src.names} offline={src.offline} />
      {/snippet}</Lazy>
    {/if}
  </div>{/key}
  </div>
</FinSheet>

<style>
  /* (a level popped leaves over the one below, absolute in this box) */
  .lvls { position: relative; }
  .ver { text-align: center; }
</style>
