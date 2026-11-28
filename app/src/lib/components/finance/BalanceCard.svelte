<script lang="ts">
  // お金's head (docs/finance.md): the all-time balance as a sentence, its figure in the debtor's colour (the words carry
  // it: 「うめがウェイに払う分」, never the hue alone; the whole sentence is the figure's aria-label), and 精算 (a
  // settlement squaring it, the form prefilled). Yen in the number font and the ink, never ベル's gold or glyph.
  import Phrases from '../ui/Phrases.svelte';
  import { formatYen } from '#lib/finance/money.ts';
  import type { Balance } from '#lib/finance/balance.ts';
  import { t } from '#lib/i18n/index.ts';
  import { balanceWords, type Names } from './view.ts';

  let { balance, names, onsettle }: { balance: Balance; names: Names; onsettle: () => void } = $props();
  const w = $derived(balanceWords(balance, names, (n) => formatYen(n)));
</script>

<section class="card bal" data-fin-balance={balance.net}>
  <div class="txt">
    <p class="fig yen" data-who={w.who ?? undefined} aria-label={t(w.say.key, w.say.params)} data-fin-say={t(w.say.key, w.say.params)}>
      <span aria-hidden="true">{w.amt ? formatYen(w.amt) : formatYen(0)}</span>
    </p>
    <p class="line" aria-hidden="true"><Phrases text={t(w.line.key, w.line.params)} /></p>
  </div>
  {#if w.amt}
    <button type="button" class="btn small paper" data-fin-settle data-sfx="tick" aria-haspopup="dialog" onclick={onsettle}>{t('fin.settle')}</button>
  {/if}
</section>

<style>
  .bal { display: flex; align-items: center; gap: 12px; padding: 14px 16px; }
  .txt { flex: 1; min-width: 0; display: grid; gap: 4px; }
  .fig { margin: 0; font: 700 var(--fs-hero)/1.05 var(--font-num); font-variant-numeric: tabular-nums; color: var(--text); letter-spacing: .01em; }
  .fig[data-who='A'] { color: var(--person-a); }
  .fig[data-who='B'] { color: var(--person-b); }
  .line { margin: 0; font: 700 var(--fs-body)/1.3 var(--font-ui); color: var(--text-soft); }
  .btn { flex: none; margin: 0; }
</style>
