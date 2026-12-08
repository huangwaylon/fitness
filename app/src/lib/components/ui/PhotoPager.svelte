<script lang="ts">
  // A set of photos full screen (places/PhotoViewer, hiking/PhotoViewer): a modal <dialog> (Esc closes), the light
  // paper (no dark chrome), 「2 / 5」 and ✕ on top, the pages a full-width scroll-snap row opened at `start`, a swipe
  // through them; `at` the one shown (bindable), `page(i)` draws each, `foot` sits under them; `onlook` hears each
  // scroll (the places viewer's loading reach). Made again on each opening (`start` read once).
  import { untrack, type Snippet } from 'svelte';
  import { shownOf } from '#lib/places/photoStrip.ts';
  import { lockScroll } from './scrollLock.ts';
  import NavButton from './NavButton.svelte';

  interface Props {
    n: number;
    start: number;
    at?: number;
    label: string;
    page: Snippet<[number]>;
    foot?: Snippet;
    onlook?: (scrollLeft: number, width: number) => void;
    onclose: () => void;
    [data: `data-${string}`]: unknown;
  }
  let { n, start, at = $bindable(untrack(() => start)), label, page, foot, onlook, onclose, ...rest }: Props = $props();

  let dlg: HTMLDialogElement | undefined = $state();
  let pages: HTMLElement | undefined = $state();
  const s0 = untrack(() => start);
  $effect(() => {
    if (!dlg || !pages) return;
    dlg.showModal();
    pages.scrollLeft = s0 * pages.clientWidth;
    return lockScroll();
  });
  function look() {
    const w = pages?.clientWidth;
    if (!pages || !w) return;
    at = shownOf(pages.scrollLeft, w, n);
    onlook?.(pages.scrollLeft, w);
  }
</script>

<dialog bind:this={dlg} class="viewer" aria-label={label} oncancel={(e) => (e.preventDefault(), onclose())} {...rest}>
  <div class="bar">
    <span class="count" aria-live="polite" data-photo-count>{Math.min(at, n - 1) + 1} / {n}</span>
    <NavButton kind="close" onclick={onclose} data-photo-close />
  </div>
  <div class="pages" class:end={!foot} bind:this={pages} onscroll={look}>
    {#each { length: n } as _, i (i)}
      <div class="page" data-photo-page={i}>{@render page(i)}</div>
    {/each}
  </div>
  {@render foot?.()}
</dialog>

<style>
  .viewer {
    width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0;
    display: flex; flex-direction: column; background: var(--c-paper); color: var(--text);
  }
  .viewer:not([open]) { display: none; }
  .viewer::backdrop { background: var(--c-paper); }
  .bar {
    flex: none; display: grid; grid-template-columns: var(--hit) 1fr var(--hit); align-items: center;
    padding: var(--ui-top) calc(6px + var(--safe-right)) 0 calc(6px + var(--safe-left));
  }
  .count { grid-column: 2; text-align: center; font: 700 var(--fs-body)/1 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--text-soft); }
  .bar :global(.nav) { grid-column: 3; }
  .pages {
    flex: 1; min-height: 0; display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior: contain;
  }
  .pages.end { padding-bottom: var(--safe-bottom, 0px); }
  .pages::-webkit-scrollbar { display: none; }
  .page { flex: none; width: 100%; height: 100%; display: grid; place-items: center; scroll-snap-align: center; scroll-snap-stop: always; }
</style>
