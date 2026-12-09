<script lang="ts" generics="T extends string">
  // A segmented switch (けんこう's かつどう · からだ, ごはん's きろく · グラフ): pills side by side, each an optional emoji
  // (drawn by CSS from `data-emoji`, so it is no part of the pill's text or name) and its name, the picked one pressed; the panel's tab look, smaller. `attr` names each pill's data attribute
  // (`data-group="body"`, `data-tab="chart"`), what the specs and the sounds read (a tap on the picked one is silent).
  // `size="s"`: the kit's small one (32 × 40px drawn in a 44px hit, as `.chip.s`); `grow`: its pills share the row's
  // width, each at least its text (すがた's トップス…帽子, in a sideways scroller). An item's `name`: its spoken name where its
  // label is a symbol (the calendar's ○ △ ✕); its `lang`: a label in another language than the page's (a language
  // switch's 日本語 | English, each read in its own voice).
  // `variant="page"`: the health sheet's page switch 健康 | ごはん in its title bar (docs/design.md "Kenkou"; NavBar's
  // `middle`): one cream track, the shown page on the yuzu thumb, its name always shown; drawn 40px, taller than the
  // control pills under it (36) and joined, so it reads as the page, not a filter. A <nav>, the shown one
  // aria-current="page".
  interface Props {
    items: readonly { id: T; label: string; emoji?: string; name?: string; lang?: string }[];
    value: T;
    /** The group's accessible name. */
    label: string;
    attr: string;
    onpick: (id: T) => void;
    size?: 'm' | 's';
    grow?: boolean;
    variant?: 'pill' | 'page';
  }
  let { items, value, label, attr, onpick, size = 'm', grow = false, variant = 'pill' }: Props = $props();
  const page = $derived(variant === 'page');
</script>

<svelte:element this={page ? 'nav' : 'div'} class="seg" class:s={size === 's'} class:grow class:page role={page ? undefined : 'group'} aria-label={label}>
  {#each items as it (it.id)}
    <button type="button" class="sb" class:press={!page} aria-pressed={page ? undefined : value === it.id} aria-current={page && value === it.id ? 'page' : undefined} aria-label={it.name} lang={it.lang}
      {...{ [`data-${attr}`]: it.id }} data-sfx={value === it.id ? 'none' : 'tick'}
      onclick={() => onpick(it.id)}>{#if it.emoji}<span class="gi" aria-hidden="true" data-emoji={it.emoji}></span>{/if}{it.label}</button>
  {/each}
</svelte:element>

<style>
  .seg { display: flex; gap: 6px; }
  .sb {
    appearance: none; border: 0; cursor: pointer; position: relative; flex: 1 1 0; min-width: 0; min-height: 36px; padding: 0 4px; border-radius: var(--r-pill);
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;
    font: 700 var(--fs-body)/1 var(--font-ui); color: var(--text); background: var(--ctl); box-shadow: var(--sh-ctl);
  }
  /* 36px drawn in the 44px hit (docs/design.md "Sizes") */
  .sb::after { content: ''; position: absolute; inset: -4px -2px; }
  .sb[aria-pressed='true'] { background: var(--ctl-sel); color: var(--c-ink); box-shadow: inset 0 0 0 2px var(--c-edge), 0 2px 0 var(--c-edge); }
  .s { gap: 4px; }
  .s .sb { flex: none; min-height: 32px; min-width: 40px; padding: 0 10px; font: 700 var(--fs-s)/1 var(--font-num); box-shadow: var(--sh-ctl-s); }
  .s .sb::after { inset: -6px -2px; }
  .s.grow .sb { flex: 1 0 auto; padding: 0 8px; }
  .s .sb:active { box-shadow: var(--sh-ctl-s-press); }
  .gi { flex: none; font-size: 18px; line-height: 1; }
  .gi::before { content: attr(data-emoji); }
  /* the page switch's track: the dock's cream plate (--card) inset in the bar, 40px drawn in the 44px hit */
  .page { gap: 2px; padding: 3px; margin: 2px auto; min-width: 0; border-radius: var(--r-pill); background: var(--card); box-shadow: inset 0 0 0 1.5px var(--lip), 0 2px 0 var(--lip); }
  .page .sb {
    flex: 1 1 auto; height: 34px; min-height: 0; padding: 0 14px 0 10px; color: var(--text-soft); background: none; box-shadow: none;
    -webkit-tap-highlight-color: transparent; transition: background-color var(--dur-quick);
  }
  /* 34px drawn, the hit the bar's 44 */
  .page .sb::after { inset: -5px -1px; }
  .page .sb[aria-current='page'] { background: var(--c-yuzu); color: var(--c-ink); box-shadow: 0 2px 0 var(--c-yuzu-lip); }
  .page .sb:active { transform: translateY(1px); }
  .page .gi { font-size: 20px; }
  /* a narrow phone (320): the names alone (they always show) */
  @container navbar (max-width: 340px) { .page .gi { display: none; } .page .sb { padding: 0 10px; } }
</style>
