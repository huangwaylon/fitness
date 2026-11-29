<script lang="ts">
  // Who covers how much (SplitField.jsx): 半分ずつ · カスタム (and 既定 first on a recurring cost: its blank share keeps
  // following the payer's default); カスタム opens the presets 「<the other>が全額 · 半分 · <the payer>が全額」, in the
  // slider's order, over the payer's share slider (5 % steps), and the breakdown in yen under it all (finSplit: the
  // two parts add back to the amount).
  import Phrases from '../ui/Phrases.svelte';
  import { finSplit } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import FinSegmented from './FinSegmented.svelte';
  import { otherOf, type People } from './view.ts';
  import { nextSplit, savedShare, splitAtPercent, type Split } from './entryDraft.ts';

  interface Props {
    split: Split;
    people: People;
    payer: PersonId;
    /** The share the payer's default is now (basis points). */
    configured: number;
    amountYen: number | null;
    onset: (s: Split) => void;
    /** A recurring cost's: offer 既定. */
    withDefault?: boolean;
  }
  let { split, people, payer, configured, amountYen, onset, withDefault = false }: Props = $props();
  const other = $derived(otherOf(payer));
  const ps = $derived(savedShare(split));
  const parts = $derived(amountYen === null || ps === null ? null : finSplit(amountYen, ps));
  const options = $derived([
    ...(withDefault ? [{ id: 'default' as const, label: t('fin.rec.splitDefault') }] : []),
    { id: 'even' as const, label: t('fin.form.splitEven') },
    { id: 'custom' as const, label: t('fin.form.splitCustom') }
  ]);
</script>

<FinSegmented name="split" label={t('fin.form.split')} value={split.mode} {options} attr="fin-split" onpick={(m) => onset(nextSplit(m, configured))}>
  {#if split.mode === 'default'}
    <p class="field__hint" role="status"><Phrases text={t('fin.rec.splitDefaultHint', { owner: people.possessive(payer), percent: Math.round(configured / 100) })} /></p>
  {/if}
  {#if split.mode === 'custom'}
    <div class="split-control">
      <div class="split-control__presets">
        {#each [[0, t('fin.form.splitAll', { owner: people.independent(other) })], [50, t('fin.form.splitHalf')], [100, t('fin.form.splitAll', { owner: people.independent(payer) })]] as const as [pct, label] (pct)}
          <button type="button" class="fbtn fbtn--sm fbtn--ghost" data-fin-preset={pct} data-sfx="tick" onclick={() => onset(splitAtPercent(pct))}>{label}</button>
        {/each}
      </div>
      <label class="split-control__slider">
        <span class="field__hint">{t('fin.share', { owner: people.possessive(payer) })}</span>
        <input type="range" min="0" max="100" step="5" value={split.pct} data-fin-slider data-sfx="none"
          aria-valuetext={t('fin.form.splitValue', { owner: people.possessive(payer), percent: split.pct })}
          oninput={(e) => onset(splitAtPercent(Number((e.currentTarget as HTMLInputElement).value)))} />
        <output aria-hidden="true">{t('fin.sum.share', { percent: split.pct })}</output>
      </label>
    </div>
  {/if}
  {#if parts}
    <p class="field__hint" role="status" data-fin-parts><Phrases text={t('fin.form.breakdown', { payer: people.label(payer), payerAmount: formatYen(parts.payerYen), other: people.label(other), otherAmount: formatYen(parts.otherYen) })} /></p>
  {/if}
</FinSegmented>
