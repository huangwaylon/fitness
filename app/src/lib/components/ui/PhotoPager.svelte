<script lang="ts">
  // A set of photos full screen (places/PhotoViewer, hiking/PhotoViewer): a modal <dialog> (Esc closes), the light
  // paper (no dark chrome), the title bar with 「2 / 5」 in the title's place and ✕ (NavBar), the pages a full-width
  // scroll-snap row opened at `start`, a swipe through them, a swipe down closes (as iOS's Photos); `at` the one shown
  // (bindable), `page(i)` draws each, `foot` sits under them; `onlook` hears each scroll (the places viewer's loading
  // reach). Made again on each opening (`start` read once). Open, it is the topmost sheet (ui.sheets): a banner and its
  // 取り消す render inside it (ToastHost), over the photos, whichever viewer it is (R9c UI-L2: the places viewer's
  // banner was drawn in the inert sheet under the modal, its taps dead).
  import { untrack, type Snippet } from 'svelte';
  import { shownOf } from './photoStrip.ts';
  import { lockScroll } from './scrollLock.ts';
  import NavBar from './NavBar.svelte';
  import ToastHost from './ToastHost.svelte';
  import { useSheetSlot } from '#lib/ui-state/ui.svelte.ts';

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

  const slot = useSheetSlot();
  let dlg: HTMLDialogElement | undefined = $state();
  let pages: HTMLElement | undefined = $state();
  const s0 = untrack(() => start);
  $effect(() => {
    if (!dlg || !pages) return;
    dlg.showModal();
    pages.scrollLeft = s0 * pages.clientWidth;
    return lockScroll();
  });
  /** A swipe down on the photos (mostly down, past 80 px): closed. */
  let from: { x: number; y: number } | null = null;
  const down = (e: TouchEvent) => (from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null);
  function up(e: TouchEvent) {
    const t = e.changedTouches[0];
    if (from && t && t.clientY - from.y > 80 && Math.abs(t.clientX - from.x) < (t.clientY - from.y) / 2) onclose();
    from = null;
  }
  function look() {
    const w = pages?.clientWidth;
    if (!pages || !w) return;
    at = shownOf(pages.scrollLeft, w, n);
    onlook?.(pages.scrollLeft, w);
  }
</script>

<dialog bind:this={dlg} class="viewer" aria-label={label} oncancel={(e) => (e.preventDefault(), onclose())} {...rest}>
  {#snippet count()}<span class="count" aria-live="polite" data-photo-count>{Math.min(at, n - 1) + 1} / {n}</span>{/snippet}
  <NavBar pad title={label} middle={count} {onclose} />
  <div class="pages" class:end={!foot} role="group" aria-label={label} bind:this={pages} onscroll={look} ontouchstart={down} ontouchend={up}>
    {#each { length: n } as _, i (i)}
      <div class="page" data-photo-page={i}>{@render page(i)}</div>
    {/each}
  </div>
  {@render foot?.()}
  {#if slot.top}<ToastHost />{/if}
</dialog>

<style>
  .viewer {
    width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0;
    display: flex; flex-direction: column; background: var(--c-paper); color: var(--text);
  }
  .viewer:not([open]) { display: none; }
  .viewer::backdrop { background: var(--c-paper); }
  .count { font: 700 var(--fs-body)/1 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--text-soft); }
  .pages {
    flex: 1; min-height: 0; display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior: contain;
  }
  .pages.end { padding-bottom: var(--safe-bottom, 0px); }
  .pages::-webkit-scrollbar { display: none; }
  .page { flex: none; width: 100%; height: 100%; display: grid; place-items: center; scroll-snap-align: center; scroll-snap-stop: always; }
</style>
