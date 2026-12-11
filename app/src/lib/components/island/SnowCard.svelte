<script lang="ts">
  // The snowballs' VoiceOver path (docs/design.md "Snowballs"): a visually hidden button per ball, labelled with its
  // size (the island's canvas has no DOM a screen reader reaches), and the small card it opens at the bottom left:
  // 前へ押す / もう一つの雪玉の方へ, running the same kick and push as the taps (snowballs.svelte.ts act), and a live line
  // saying what happened. The buttons are clipped to nothing on screen: a finger never lands on them (the island's taps
  // stay the canvas's). The card shuts on its ✕, Esc, a tap outside it or a sheet opening.
  //   <SnowCard />   (in .if-scene, in winter)
  import NavButton from '../ui/NavButton.svelte';
  import { dismiss } from '../ui/dismiss.ts';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { snowUi, type SnowRow } from './snowballs.svelte.ts';

  const balls = $derived.by<SnowRow[]>(() => (void snowUi.rev, (snowUi.api?.rows() ?? []).filter((b) => !b.gone)));
  const sizeOf = (s: number) => t(`snowball.size.${s < 0.3 ? 0 : s < 0.7 ? 1 : 2}`);
  const label = (b: SnowRow) => t('snowball.ball', { n: b.id.slice(2), size: sizeOf(b.s) });
  const open = $derived(balls.find((b) => b.id === snowUi.open) ?? null);
  let said = $state('');
  const close = () => ((snowUi.open = null), (said = ''));
  const act = (how: 'fwd' | 'other') => {
    if (!open) return;
    said = t(`snowball.did.${snowUi.api?.act(open.id, how) ?? 'none'}`);
  };
  $effect(() => {
    if (ui.sheets.length) close();
  });
</script>

<div class="sr-only" data-snow-list>
  {#each balls as b (b.id)}
    <button type="button" aria-haspopup="dialog" data-sfx="open" data-snow-open={b.id} onclick={() => ((snowUi.open = b.id), (said = ''))}>{label(b)}</button>
  {/each}
</div>
{#if open}
  <div class="card" role="dialog" aria-label={label(open)} data-snow-card {@attach dismiss(close)}>
    <div class="head">
      <p class="ph">{label(open)}</p>
      <NavButton kind="close" to={t('snowball.title')} onclick={close} />
    </div>
    <div class="row">
      <button type="button" class="act" data-sfx="tick" data-snow-act="fwd" onclick={() => act('fwd')}>{t('snowball.fwd')}</button>
      {#if balls.length > 1}<button type="button" class="act" data-sfx="tick" data-snow-act="other" onclick={() => act('other')}>{t('snowball.other')}</button>{/if}
    </div>
    <p class="said" aria-live="polite" data-snow-said>{said}</p>
  </div>
{/if}

<style>
  .card {
    position: absolute; z-index: 2; left: calc(var(--safe-left, 0px) + 8px); bottom: calc(var(--pad-bottom, 8px) + 72px + var(--news-lift, 0px));
    max-width: calc(100cqw - 24px); padding: 10px 12px 8px; border-radius: var(--r-card, 18px); background: var(--c-cream); color: var(--c-ink);
    box-shadow: 0 var(--lip-h) 0 var(--c-lip), 0 8px 18px rgb(60 40 20 / .18);
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -6px -8px 4px 0; }
  .ph { margin: 0; font: 700 var(--fs-s)/1.4 var(--font-ui); }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  .act { min-height: 44px; padding: 0 14px; border: 0; border-radius: 12px; background: rgb(255 255 255 / .7); font: 700 var(--fs-s)/1.2 var(--font-ui); color: inherit; cursor: pointer; }
  .said { margin: 6px 0 0; min-height: 1.2em; font: 400 var(--fs-xs)/1.3 var(--font-ui); color: var(--text-soft); }
</style>
