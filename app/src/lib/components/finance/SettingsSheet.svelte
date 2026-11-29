<script lang="ts">
  // 設定 (SettingsSheet.jsx): アクセントカラー (its five swatches, this phone's only: accent.svelte.ts), 定期の支出 (its
  // count: the recurring page), 変更履歴 (HistorySheet: ours, not the old app's), the config read-only (categories, each person's default split, the note presets: edited
  // on the desk's 設定), ホームに追加 (お金 as its own home-screen app: the three Safari steps, the link, a one-time code:
  // the relay's `paircode`, 8 letters, 5 minutes, once, this member's), and in the /money app この端末を外す last. Its
  // footer: 閉じる. The old app's identity, language, Sheet link and compaction have no place here (the key says who, the
  // app's locale is the island's, the record keeps every row); so its hint drops 「言語と同じく、」.
  import Phrases from '../ui/Phrases.svelte';
  import { resolve } from '$app/paths';
  import type { FinConfig } from '#lib/contract/finance.ts';
  import { defaultSplitFor, percentOf } from '#lib/finance/split.ts';
  import { post } from '#lib/sync/transport.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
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

  let code = $state<{ code: string; exp: number } | null>(null);
  let busy = $state(false);
  let failed = $state(false);
  /** The code shown has run out (its 5 minutes on this phone's clock: the relay's PAIR_TTL; a skew between the two
   *  clocks never hides it early): the code goes, 「期限切れ」 and the button for another. */
  let expired = $state(false);
  const CODE_MS = 5 * 60_000;
  let codeTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(codeTimer));
  const link = `${location.origin}${resolve('/')}money/`;

  async function mint() {
    if (busy) return;
    busy = true;
    failed = false;
    const r = await post<{ code: string; exp: number }>('paircode');
    busy = false;
    if (r.ok && typeof r.code === 'string') {
      code = { code: r.code, exp: r.exp };
      expired = false;
      clearTimeout(codeTimer);
      codeTimer = setTimeout(() => ((code = null), (expired = true)), CODE_MS);
    } else failed = true;
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toasts.show(t('fin.home.copied'), 1800, { low: true });
    } catch {
      /* no clipboard: the link is on screen to select */
    }
  }
</script>

{#snippet footer()}
  <button type="button" class="fbtn fbtn--primary fbtn--block" data-fin-settings-close data-sfx="back" onclick={onclose}>{t('fin.close')}</button>
{/snippet}

<FinSheet title={t('fin.set.title')} name="money.settings" {onclose} {footer}>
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
      <div class="frow">{#each config.cats as c (c)}<span class="fpill">{c}</span>{/each}</div>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.set.defaultSplit')}</span>
      {#each PEOPLE_AB as p (p)}
        <p class="settings__value"><Phrases text={t('fin.set.defaultSplitValue', { name: people.name(p), percent: percentOf(defaultSplitFor(config, p)) })} /></p>
      {/each}
      <p class="field__hint"><Phrases text={t('fin.set.defaultSplitHint')} /></p>
    </div>

    <div class="field">
      <span class="field__label">{t('fin.notePresets')}</span>
      {#if config.notes.length}
        <div class="frow">{#each config.notes as n (n)}<span class="fpill">{n}</span>{/each}</div>
      {:else}
        <p class="field__hint"><Phrases text={t('fin.set.notePresetsEmpty')} /></p>
      {/if}
    </div>

    <div class="field" data-fin-pairhome>
      <span class="field__label">{t('fin.home')}</span>
      <p class="field__hint"><Phrases text={t('fin.home.hint')} /></p>
      <ol class="home-steps">
        <li>{t('fin.home.s1')}</li>
        <li>{t('fin.home.s2')}</li>
        <li>{t('fin.home.s3')}</li>
      </ol>
      <div class="frow"><span class="home-link">{link}</span><button type="button" class="fbtn fbtn--ghost fbtn--sm" data-fin-copy data-sfx="tick" onclick={copy}>{t('fin.home.copy')}</button></div>
      {#if code}
        <p class="field__hint"><Phrases text={t('fin.home.code')} /></p>
        <p class="home-code" data-fin-code={code.code}><Phrases text={code.code} /></p>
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
