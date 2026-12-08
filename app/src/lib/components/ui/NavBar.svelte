<script lang="ts">
  // The one title bar (docs/design.md "Navigation"), on every sheet and the island panel: the title centred, one line
  // (a long one ellipsized), ‹ top-left only when the presentation has a level below (`onback`; `depth` 0 hides it),
  // ✕ top-right always (it closes the whole presentation, from any level). ‹ and ✕ never swap places, never do the same.
  // VoiceOver: ‹ 「{backTo}に戻る」 (the level below's title), ✕ 「{closes}を閉じる」 (a page's) or 閉じる (a paper sheet's).
  // In a Sheet, ✕ goes through its discard ask (ui/discard.svelte.ts): a half-filled form asks before it closes (‹ asks
  // for the level it leaves: ui-state/levels.svelte.ts `dirty`).
  // The tools: `lead` a control in ‹'s place on the top level (けんこう's and ごはん's data pill); `trailing` controls before
  // ✕ (＋, ⚙): a top level ≤ 2 tools + ✕, a level ≤ 1 + ✕, more in a ⋯ (an ActionSheet); お金's band 3 (＋ ↻ ⚙) + ✕.
  // The sides share the row evenly so the title stays centred. `middle`: a control in the title's place on a top level
  // (健康 | ごはん's page switch), the title kept as the bar's hidden heading.
  // One size on every sheet: 48px, the title 18 (--fs-talk, --font-ui 700), the NavButtons' 32px discs. `over`: laid
  // over a photo (a trip's hero, a trail's map): no title shown (it stays the bar's name), ‹ ✕ the same discs.
  // `pad`: at a full-screen sheet's top edge (the info sheets): the safe area's top and sides inside it. `float`: over a
  // full-bleed map (TrailView, 保存した場所): ‹ ✕ the HUD's world discs at the map chrome's insets (--hud-top, --chrome-x
  // past the safe area), the title unseen (`over`).
  // The scroll edge: once the content under it is scrolled, a dashed stitch under the bar (an IntersectionObserver on a
  // sentinel at the top of its scroller: the bar's own scrolling ancestor, a paper sheet's, else the first scroller after
  // it in its column; an unpositioned scroller's scroll read instead). The heading takes the focus a level push gives it (tabindex -1: ui-state/levels.svelte.ts).
  //   <NavBar title="記録" backTo="きろく" onback={…} onclose={…} />   <NavBar title="りょこう" closes="旅行" onclose={…} trailing={add} />
  import type { Snippet } from 'svelte';
  import NavButton from './NavButton.svelte';
  import { navGuard } from './discard.svelte.ts';

  interface Props {
    title?: string;
    /** ‹ back: shown only when there is a previous level. */
    onback?: (() => void) | null;
    onclose?: (() => void) | null;
    /** How many levels are under this one (0: the top level, no ‹ whatever `onback`). */
    depth?: number;
    /** The level below's title (‹'s name: 「〇〇に戻る」). */
    backTo?: string;
    /** What ✕ closes (a page's: 「〇〇を閉じる」; none, a paper sheet's: 閉じる). */
    closes?: string;
    /** `self`: the handlers play their own cues (the panel). */
    sfx?: 'back' | 'self';
    /** Left of the title when there is no ‹ (ignored with one). */
    lead?: Snippet | null;
    /** Right of the title, before ✕. */
    trailing?: Snippet | null;
    /** On a photo: the title hidden (‹ ✕ unchanged). */
    over?: boolean;
    /** In the title's place (the title still its heading, unseen). */
    middle?: Snippet | null;
    /** At the screen's top edge: --ui-top above it, the sheet's side padding (and the safe area) beside it. */
    pad?: boolean;
    /** Over a full-bleed map: world discs at the map chrome's insets, the title unseen. */
    float?: boolean;
  }
  let { title = '', onback = null, onclose = null, depth, backTo, closes, sfx = 'back', lead = null, trailing = null, over = false, middle = null, pad = false, float = false }: Props = $props();
  const back = $derived(depth === 0 ? null : onback);
  const led = $derived((!back && !!lead) || !!trailing || !!middle);
  /** The sheet's discard ask round ✕ (none outside a sheet: at once). */
  const guard = navGuard();
  let scrolled = $state(false);

  const scrolls = (el: Element) => /^(auto|scroll)$/.test(getComputedStyle(el).overflowY);
  /** The bar's scroller: its own scrolling ancestor (a sticky bar), else the first scroller after it in its column
   *  (a sibling of the bar or of a box round it, or one in such a sibling, three deep at most; never a sheet's inside it). */
  function scrollerOf(bar: HTMLElement): Element | null {
    const dlg = bar.closest('dialog'), stop = dlg ?? document.body;
    for (let n = bar.parentElement; n; n = n === stop ? null : n.parentElement) if (scrolls(n)) return n;
    const find = (el: Element, deep: number): Element | null => {
      if (el.tagName === 'DIALOG') return null;
      if (scrolls(el)) return el;
      if (deep === 0) return null;
      for (const c of el.children) {
        const f = find(c, deep - 1);
        if (f) return f;
      }
      return null;
    };
    for (let n: Element | null = bar; n && n !== stop; n = n.parentElement)
      for (let s = n.nextElementSibling; s; s = s.nextElementSibling) {
        const f = find(s, 3);
        if (f) return f;
      }
    return null;
  }
  /** The scroll edge's stitch: a sentinel at its scroller's top; out of its sight, the bar is `scrolled`. A scroller that
   *  isn't positioned (the sentinel's containing block would be outside it: it wouldn't scroll) is read on its scroll
   *  instead (passive; its style never touched: a box positioned against an outer one inside it stays where it is). */
  function edge(bar: HTMLElement) {
    let stop = () => {};
    const f = requestAnimationFrame(() => {
      const sc = scrollerOf(bar);
      if (!(sc instanceof HTMLElement)) return;
      if (typeof IntersectionObserver === 'undefined' || getComputedStyle(sc).position === 'static') {
        const read = () => void (scrolled = sc.scrollTop > 1);
        read();
        sc.addEventListener('scroll', read, { passive: true });
        stop = () => sc.removeEventListener('scroll', read);
        return;
      }
      const dot = document.createElement('div');
      dot.setAttribute('aria-hidden', 'true');
      dot.dataset.navEdge = '';
      // (absolute: no flex or grid item, so no gap or track of its own)
      dot.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:1px;pointer-events:none;visibility:hidden';
      sc.prepend(dot);
      const io = new IntersectionObserver(([e]) => {
        // (a keyed list emptied clears its parent: the sentinel goes back)
        if (!dot.isConnected) return void (sc.isConnected && sc.prepend(dot));
        scrolled = !e.isIntersecting && !!e.rootBounds && e.rootBounds.height > 0;
      }, { root: sc });
      io.observe(dot);
      stop = () => (io.disconnect(), dot.remove());
    });
    return () => {
      cancelAnimationFrame(f);
      stop();
    };
  }
</script>

<div class="navbar" class:led class:over class:pad class:float data-scrolled={scrolled || undefined} {@attach edge}>
  <span class="side">{#if back}<NavButton kind="back" to={backTo} onclick={back} {sfx} {float} data-nav-back />{:else if lead}{@render lead()}{/if}</span>
  {#if middle}<div class="mid"><h2 class="sr-only" tabindex="-1">{title}</h2>{@render middle()}</div>{:else if title}<h2 class="ttl" class:sr-only={over || float} tabindex="-1">{title}</h2>{:else}<span></span>{/if}
  <span class="side end">{#if trailing}{@render trailing()}{/if}{#if onclose}<NavButton kind="close" to={closes} onclick={() => guard(onclose)} {sfx} {float} data-nav-close />{/if}</span>
</div>

<style>
  .navbar { position: relative; display: grid; grid-template-columns: var(--hit) minmax(0, 1fr) var(--hit); align-items: center; gap: 4px; min-height: 48px;
    /* the disc (6px in its hit) on the container's content edge */
    margin-inline: -6px; }
  .navbar.pad { box-sizing: content-box; margin-inline: 0; padding: var(--ui-top) calc(6px + var(--safe-right)) 0 calc(6px + var(--safe-left)); }
  /* the scroll edge: a dashed stitch under the bar once its content is scrolled (inset 12, as the TabBar's top stitch) */
  .navbar::after {
    content: ''; position: absolute; bottom: -1px; left: 6px; right: 6px; border-top: 1.5px dashed var(--stitch);
    opacity: 0; transition: opacity var(--dur-quick); pointer-events: none;
  }
  .navbar.pad::after { left: calc(12px + var(--safe-left)); right: calc(12px + var(--safe-right)); }
  .navbar[data-scrolled]::after { opacity: 1; }
  .navbar.over::after, .navbar.float::after { display: none; }
  /* over a map: the world discs (48 hits) at the map chrome's insets */
  .navbar.float { --hit: calc(var(--disc-world) + 4px); box-sizing: content-box; margin-inline: 0; padding: var(--hud-top) calc(var(--chrome-x) + var(--safe-right)) 0 calc(var(--chrome-x) + var(--safe-left)); }
  /* (each in its own column: a title hidden for `over` / `float` is out of the grid's flow, ✕ never slides into its place) */
  .side { grid-column: 1; display: flex; width: var(--hit); }
  .end { grid-column: 3; justify-content: flex-end; }
  /* one line: a long title ellipsized short of ‹ and ✕ */
  .ttl { margin: 0; min-width: 0; text-align: center; font: 700 var(--fs-talk)/1.2 var(--font-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ttl:focus { outline: none; }
  /* with a lead or trailing controls: two equal sides (the title still centred), each as wide as it needs */
  /* (each side at least its buttons: a long title ellipsizes, a little off centre, rather than run under them) */
  .navbar.led { grid-template-columns: minmax(max-content, 1fr) auto minmax(max-content, 1fr); container: navbar / inline-size; }
  .led .side { width: auto; min-width: 0; align-items: center; gap: 0; }
  .mid { display: flex; min-width: 0; }
  /* over a photo: only the two buttons, at the band's sides */
  .navbar.over { display: flex; justify-content: space-between; }
  .over .side { width: auto; }
</style>
