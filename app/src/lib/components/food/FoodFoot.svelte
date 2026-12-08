<script lang="ts">
  // A ごはん level's form footer (the amount, マイ食品, マイレシピ, いつもの): the kit's slim one-line bar (ui/Sheet `verb`'s look:
  // 48 with its padding, a hairline over it, the one verb a normal-size button at its trailing edge, each button's hit 44), held at the foot
  // of the sheet's scroller while the level is longer than the screen and over the keyboard while a field is typed in
  // (sticky clear of the scroller's bottom padding, --body-pad, which holds the home indicator and Sheet's --kb; its
  // ::after paper over that padding). These levels share ごはん's one sheet, so the bar is theirs, not the Sheet's.
  // `children`: what goes with the verb, small ones at the leading edge (けす, コピーして編集, 開く); then `verb`.
  // The undo banner stands over it (ui/Toast's floor).
  import type { Snippet } from 'svelte';

  let { children, verb }: { children?: Snippet; verb: Snippet } = $props();
</script>

<div class="foot" data-toast-floor data-food-foot>
  {#if children}<div class="more">{@render children()}</div>{/if}
  {@render verb()}
</div>

<style>
  .foot {
    position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; justify-content: flex-end; gap: 8px;
    margin: 0 calc(-1 * var(--side)); padding: 4px var(--side) 6px; min-height: 48px; box-sizing: border-box;
    background: var(--surface); box-shadow: 0 -1.5px 0 var(--line-soft, rgb(0 0 0 / .08));
  }
  .foot::after { content: ''; position: absolute; left: 0; right: 0; top: 100%; height: var(--body-pad, 0px); background: var(--surface); }
  .more { display: flex; align-items: center; gap: 8px; min-width: 0; margin-right: auto; }
  /* (each drawn 36, its hit 44: an ::after 4px over and under it, inside the bar's padding) */
  .foot :global(.btn) { position: relative; flex: none; width: auto; min-height: 36px; margin: 0; padding: 0 16px; white-space: nowrap;
    box-shadow: inset 0 0 0 2px var(--lip-c), 0 var(--lip-s) 0 var(--lip-c); }
  .foot :global(.btn)::after { content: ''; position: absolute; inset: -4px 0; }
  .foot :global(.btn:is(:disabled, [aria-disabled='true'])) { box-shadow: none; transform: translateY(2px); }
</style>
