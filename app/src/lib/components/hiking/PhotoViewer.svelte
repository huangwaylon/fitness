<script lang="ts" module>
  let viewers = 0;
</script>

<script lang="ts">
  // A trail's photos full screen (PhotoStrip's tap) on the kit's frame (ui/PhotoPager: Esc closes, a swipe through
  // them, the shown one and its neighbours load), and under them the shown photo's acts: リストの写真にする (the card's
  // photo in the list, anyone's choice: `hike_cover`), on the list's one もとの写真にもどす where the trail ships a photo,
  // and 削除 on one's own (held for the banner's 取り消す: the record keeps a removal for good). Open, it is the topmost
  // sheet (ui.sheets), so the banner and its 取り消す render inside it (ToastHost), over the photos.
  import { untrack } from 'svelte';
  import ToastHost from '../ui/ToastHost.svelte';
  import PhotoPager from '../ui/PhotoPager.svelte';
  import Icon from '../ui/Icon.svelte';
  import { ui } from '#lib/ui-state/ui.svelte.ts';
  import { photos } from './photos.svelte.ts';
  import { useSource } from './source.ts';
  import { S } from '#lib/hiking/strings.ts';
  import type { Trail } from '#lib/hiking/types.ts';
  import { pick } from '../travel/text.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { undoBanner, UNDO_MS } from '#lib/store/actions.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';

  let { trail, start, onclose }: { trail: Trail; start: number; onclose: () => void } = $props();
  const L = $derived(i18n.locale);
  const src = useSource();
  const list = $derived(src.pics(trail.slug));
  const n = $derived(list.length);
  const shipped = $derived(src.shipped(trail));

  let at = $state(untrack(() => start));
  const cur = $derived(list[Math.min(at, n - 1)] ?? null);
  const onList = $derived(!!cur && src.cover(trail)?.id === cur.id);
  const mine = $derived(!!cur && !!cur.who && cur.who === photos.me);

  /** Its place among the open sheets (a Sheet's are positive). */
  const id = -++viewers;
  const hosts = $derived(ui.sheets.at(-1) === id);
  $effect(() => {
    untrack(() => (ui.sheets = [...ui.sheets, id]));
    return () => untrack(() => (ui.sheets = ui.sheets.filter((x) => x !== id)));
  });
  // (the last photo gone: closed)
  $effect(() => {
    if (!n) untrack(onclose);
  });
  function setCover() {
    if (!cur) return;
    // (on the list already: back to the default where the trail ships a photo)
    if (photos.setCover(trail.slug, onList ? null : cur.id)) toasts.show(pick(S.photoCoverSet, L));
  }
  function remove() {
    if (!cur) return;
    const p = photos.of(trail.slug).find((x) => x.id === cur.id);
    if (p) undoBanner(pick(S.photoRemoved, L), photos.removeHeld(p, UNDO_MS));
  }
</script>

<PhotoPager {n} {start} bind:at label={pick(S.secPhotos, L)} {onclose} data-hike-viewer>
  {#snippet page(i)}
    {@const p = list[i]}
    {#if p && Math.abs(i - at) <= 1}
      <img src={p.full} alt="{pick(S.photoOf, L)} {i + 1} / {n}" decoding="async" style:aspect-ratio="{p.w} / {p.h}" />
    {/if}
  {/snippet}
  {#snippet foot()}
    {#if cur && !src.ro}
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
  {/snippet}
</PhotoPager>

<style>
  img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; background: var(--ctl-off); }
  .acts {
    flex: none; display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;
    padding: 10px calc(12px + var(--safe-right)) calc(10px + var(--safe-bottom, 0px)) calc(12px + var(--safe-left));
  }
  .acts .btn { width: auto; margin: 0; }
  .on { display: inline-flex; align-items: center; gap: 4px; min-height: 40px; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--leaf-text); }
  .del { color: var(--c-coral-text); }
</style>
