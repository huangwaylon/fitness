<script lang="ts" module>
  let viewers = 0;
</script>

<script lang="ts">
  // A trail's photos full screen (PhotoStrip's tap; places/PhotoViewer's frame): a modal <dialog> (Esc closes), the
  // light paper, 「2 / 5」 and ✕ on top, the full pictures a scroll-snap row opened at the tapped one (the shown one and
  // its neighbours load), and under them the shown photo's acts: リストの写真にする (the card's photo in the list, anyone's
  // choice: `hike_cover`), on the list's one もとの写真にもどす where the trail ships a photo, and 削除 on one's own
  // (held for the banner's 取り消す: the record keeps a removal for good). Open, it is the topmost sheet (ui.sheets), so
  // the banner and its 取り消す render inside it (ToastHost), over the photos.
  import { untrack } from 'svelte';
  import ToastHost from '../ui/ToastHost.svelte';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import NavButton from '../ui/NavButton.svelte';
  import Icon from '../ui/Icon.svelte';
  import { lockScroll } from '../ui/scrollLock.ts';
  import { photos } from './photos.svelte.ts';
  import { S } from '#lib/hiking/strings.ts';
  import type { Trail } from '#lib/hiking/types.ts';
  import { pick } from '../travel/text.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { undoBanner, UNDO_MS } from '#lib/store/actions.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';

  let { trail, start, onclose }: { trail: Trail; start: number; onclose: () => void } = $props();
  const L = $derived(i18n.locale);
  const list = $derived(photos.of(trail.slug));
  const n = $derived(list.length);
  const shipped = $derived(!trail.user);

  let dlg: HTMLDialogElement | undefined = $state();
  let pages: HTMLElement | undefined = $state();
  const s0 = untrack(() => start);
  let at = $state(s0);
  const cur = $derived(list[Math.min(at, n - 1)] ?? null);
  const onList = $derived(!!cur && photos.cover(trail.slug, shipped)?.id === cur.id);
  const mine = $derived(!!cur && cur.who === photos.me);

  /** Its place among the open sheets (a Sheet's are positive). */
  const id = -++viewers;
  const hosts = $derived(ui.sheets.at(-1) === id);
  $effect(() => {
    if (!dlg || !pages) return;
    dlg.showModal();
    pages.scrollLeft = s0 * pages.clientWidth;
    untrack(() => (ui.sheets = [...ui.sheets, id]));
    const unlock = lockScroll();
    return () => (unlock(), untrack(() => (ui.sheets = ui.sheets.filter((x) => x !== id))));
  });
  // (the last photo gone: closed)
  $effect(() => {
    if (!n) untrack(onclose);
  });
  function look() {
    const w = pages?.clientWidth;
    if (pages && w) at = Math.max(0, Math.min(n - 1, Math.round(pages.scrollLeft / w)));
  }
  function setCover() {
    if (!cur) return;
    // (on the list already: back to the default where the trail ships a photo)
    if (photos.setCover(trail.slug, onList ? null : cur.id)) toasts.show(pick(S.photoCoverSet, L));
  }
  function remove() {
    if (!cur) return;
    undoBanner(pick(S.photoRemoved, L), photos.removeHeld(cur, UNDO_MS));
  }
</script>

<dialog bind:this={dlg} class="viewer" aria-label={pick(S.secPhotos, L)} data-hike-viewer oncancel={(e) => (e.preventDefault(), onclose())}>
  <div class="bar">
    <span class="count" aria-live="polite" data-photo-count>{Math.min(at, n - 1) + 1} / {n}</span>
    <NavButton kind="close" onclick={onclose} data-photo-close />
  </div>
  <div class="pages" bind:this={pages} onscroll={look}>
    {#each list as p, i (p.id)}
      <div class="page" data-photo-page={i}>
        {#if Math.abs(i - at) <= 1}
          <img src={photos.full(p)} alt="{pick(S.photoOf, L)} {i + 1} / {n}" decoding="async" style:aspect-ratio="{p.w} / {p.h}" />
        {/if}
      </div>
    {/each}
  </div>
  {#if cur}
    <div class="acts">
      {#if !onList || shipped}
        <button type="button" class="btn paper small" data-sfx="tick" data-photo-set-cover aria-pressed={onList} onclick={setCover}>
          <Icon name={onList ? 'undo' : 'check'} size={18} />{pick(onList ? S.photoCoverBack : S.photoCover, L)}
        </button>
      {:else}
        <span class="on" data-photo-on-list><Icon name="check" size={18} />{pick(S.photoCoverOn, L)}</span>
      {/if}
      {#if mine}
        <button type="button" class="btn paper small del" data-sfx="tick" data-photo-remove onclick={remove}><Icon name="trash" size={18} />{pick(S.remove, L)}</button>
      {/if}
    </div>
  {/if}
  {#if hosts}<ToastHost />{/if}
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
  .pages::-webkit-scrollbar { display: none; }
  .page { flex: none; width: 100%; height: 100%; display: grid; place-items: center; scroll-snap-align: center; scroll-snap-stop: always; }
  .page img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; background: var(--ctl-off); }
  .acts {
    flex: none; display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;
    padding: 10px calc(12px + var(--safe-right)) calc(10px + var(--safe-bottom, 0px)) calc(12px + var(--safe-left));
  }
  .acts .btn { width: auto; margin: 0; }
  .on { display: inline-flex; align-items: center; gap: 4px; min-height: 40px; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--leaf-text); }
  .del { color: var(--c-coral-text); }
</style>
