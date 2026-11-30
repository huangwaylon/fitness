<script lang="ts">
  // 設定: アクセントカラー (this phone's), 定期の支出, 変更履歴, the config read-only (edited on the desk), a pairing code
  // for another device (in the island also the home-screen steps and link), and in the /money app この端末を外す.
  import Phrases from '../ui/Phrases.svelte';
  import { resolve } from '$app/paths';
  import type { FinConfig } from '#lib/contract/finance.ts';
  import { defaultSplitFor, percentOf } from '#lib/finance/split.ts';
  import { post } from '#lib/sync/transport.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSheet from './FinSheet.svelte';
  import { ACCENTS, finAccent, setAccent } from './accent.svelte.ts';
  import { PEOPLE_AB, type People } from './view.ts';

  interface Props {
    config: FinConfig;
    people: People;
    templateCount: number;
    onrecurring: () => void;
    /** 変更履歴 (HistorySheet). */
    onhistory: () => void;
    /** The /money app's この端末を外す. */
    onunpair?: (() => void) | null;
    onclose: () => void;
  }
  let { config, people, templateCount, onrecurring, onhistory, onunpair = null, onclose }: Props = $props();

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

<FinSheet title={t('fin.set.title')} name="money.settings" {onclose}>
  <div class="stack" data-fin-settings-sheet>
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

    <div class="field">
      <span class="field__label">{t('fin.rec.title')}</span>
      <p class="field__hint"><Phrases text={t('fin.set.recurringHint')} /></p>
      <div class="frow">
        <button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-haspopup="dialog" data-fin-open-recurring data-sfx="open" onclick={onrecurring}>
          {templateCount ? t('fin.set.recurringCount', { count: templateCount }) : t('fin.set.recurringEmpty')}
        </button>
      </div>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.set.history')}</span>
      <p class="field__hint"><Phrases text={t('fin.set.historyHint')} /></p>
      <div class="frow">
        <button type="button" class="fbtn fbtn--ghost fbtn--sm" aria-haspopup="dialog" data-fin-open-history data-sfx="open" onclick={onhistory}>{t('fin.set.historyOpen')}</button>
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
        <div class="frow"><button type="button" class="fbtn fbtn--danger fbtn--sm" aria-haspopup="dialog" data-fin-unpair data-sfx="tick" onclick={onunpair}>{t('fin.unpair')}</button></div>
      </div>
    {/if}
  </div>
</FinSheet>
