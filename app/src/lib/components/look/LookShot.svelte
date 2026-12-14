<script lang="ts">
  // A closet tile's picture (look/shots.svelte.ts): the look given (the user's own with the tile's option worn) as
  // the stage's renderer draws it, once the tile comes near view. A plain disc while it's on its way, the last
  // picture meanwhile when the look changes (a new hair colour: the old one till the new one's drawn), the
  // `fallback` (a number, a name) where nothing will be drawn (no 3D, the logic mode).
  import type { Snippet } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import type { PlayerLook } from '#lib/contract/look.ts';
  import type { PortraitFrame } from '../player3d/portrait.ts';
  import { nearView, shotKey, shotOf, want } from './shots.svelte.ts';

  interface Props {
    look: PlayerLook;
    frame: PortraitFrame;
    /** Pixels a side (the tile's size at the phone's 3×, roughly). */
    px: number;
    /** Its place in the grid: the higher up, the sooner drawn. */
    order: number;
    fallback: Snippet;
  }
  let { look, frame, px, order, fallback }: Props = $props();

  const key = $derived(shotKey(look, frame, px));
  let near = $state(false);
  const seen: Attachment = (el) => nearView(el, (v) => (near = v));
  $effect(() => {
    if (near) return want(key, look, frame, px, order);
  });
  /** The last picture shown (a plain variable: what's shown till the next one lands). */
  let last: string | null = null;
  const url = $derived(shotOf(key));
  const src = $derived.by(() => (url ? (last = url) : url === null ? null : last));
</script>

<!-- data-shot: on (this look's picture), old (the last one while this one's drawn), off (none will be), wait -->
<span class="shot" data-frame={frame} data-shot={url ? 'on' : url === null ? 'off' : src ? 'old' : 'wait'} {@attach seen}>
  {#if src}<img {src} alt="" draggable="false" />{:else if url === null}{@render fallback()}{:else}<i class="disc"></i>{/if}
</span>

<style>
  .shot { width: 100%; height: 100%; display: grid; place-items: center; pointer-events: none; }
  .shot img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; -webkit-user-drag: none; }
  /* a face close up fills its square: inset, rounded, the tile's yuzu round it when it's worn */
  .shot[data-frame='face'] img { width: calc(100% - 12px); height: calc(100% - 12px); border-radius: 13px; }
  /* on its way: a soft disc where the head will be */
  .disc { width: 58%; height: 58%; border-radius: 50%; background: var(--ctl-off); opacity: .7; }
</style>
