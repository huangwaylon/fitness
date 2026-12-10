<script lang="ts">
  // A place's photos full screen (PlacePhotos' tap) on the kit's frame (ui/PhotoPager: over the places sheet, Esc
  // closes, a swipe through them all). The card's own URLs (already in the cache: nothing new to fetch for the one
  // tapped); the shown one and the next load (ui/photoStrip.ts), as far as the card had. Closing hands back the
  // shown one (the card's strip goes there).
  import { untrack } from 'svelte';
  import { photoOf, photosOf } from '#lib/places/strings.ts';
  import { reachOf } from '../ui/photoStrip.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import PhotoPager from '../ui/PhotoPager.svelte';
  import { photoFallback } from '../ui/photoFallback.ts';

  interface Props {
    urls: string[];
    /** The place's name (the dialog's and each photo's). */
    name: string;
    /** The tapped photo. */
    start: number;
    /** The last photo the card loaded. */
    reach: number;
    onclose: (shown: number) => void;
  }
  let { urls, name, start, reach: cardReach, onclose }: Props = $props();
  const L = $derived(i18n.locale);
  const n = $derived(urls.length);

  // (the props as opened: the viewer is made again on each opening)
  let at = $state(untrack(() => start));
  let reach = $state(untrack(() => Math.max(cardReach, Math.min(urls.length - 1, start + 1))));
  const look = (left: number, w: number) => (reach = Math.max(reach, reachOf(left, w, w, n, true)));
</script>

<PhotoPager {n} {start} bind:at label={photosOf(name, L)} onlook={look} onclose={() => onclose(at)} data-photo-viewer>
  {#snippet page(i)}
    <!-- (a photo that can't load: the kit's paper and glyph, as in the card's strip: R9c TR-L7) -->
    {#if i <= reach}
      <img src={urls[i]} alt={photoOf(name, i, n, L)} width="600" height="338" crossorigin="anonymous" referrerpolicy="no-referrer" decoding="async" {@attach photoFallback} />
    {/if}
  {/snippet}
</PhotoPager>

<style>
  img { width: 100%; height: auto; max-height: 100%; aspect-ratio: 600 / 338; object-fit: contain; background: var(--ctl-off); }
</style>
