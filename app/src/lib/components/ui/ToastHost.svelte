<script lang="ts" module>
  import type { Component } from 'svelte';
  /** A lasting banner in the toasts' slot (英語すごろく's invitation: the root layout binds it, so the kit imports no
   *  feature), under a toast shown there (`below`). */
  let lasting = $state<Component<{ below?: boolean }> | null>(null);
  export const hostBanner = (c: Component<{ below?: boolean }>): void => void (lasting = c);
</script>

<script lang="ts">
  // The one banner (toasts.current, ui-state/toast.svelte.ts). Mounted by the shell (AppShell, always) and by every open
  // sheet; the `active` one draws it: the topmost open sheet's, inside its <dialog> (Sheet.svelte), so its 取り消す stays
  // tappable while a modal is up, else the shell's. A sheet closing hands it to the next host (the sheet under it, else
  // the shell's) with its time left: an undo outlives the sheet it was made in. A lasting banner with it (hostBanner: on
  // every screen, under a toast in the same slot), but while お金 shows (toasts.plain: its banners plain, no island in
  // them; the invitation is back when it closes).
  // Each host is a live region mounted before any banner comes (VoiceOver reads a banner added into one; a region added
  // with its text is often not read): no box of its own, the banner a popover in the top layer.
  import Toast from './Toast.svelte';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';

  let { active = true }: { active?: boolean } = $props();
</script>

<div class="live" aria-live="polite" data-toast-live>
  {#if active && toasts.current}
    {@const c = toasts.current}
    {#key c.id}<Toast text={c.text} person={c.person} npc={c.npc} reaction={c.reaction ?? 'happiness'} action={c.action} low={c.low} leaving={c.leaving} plain={toasts.plain}
      onhold={(on) => (on ? toasts.pause() : toasts.resume())} ondismiss={() => toasts.dismiss()} />{/key}
  {/if}
  {#if active && lasting && !toasts.plain}
    {@const Lasting = lasting}
    <Lasting below={!!toasts.current && !toasts.current.action && !toasts.current.low} />
  {/if}
</div>

<style>
  /* (its banners fixed or in the top layer: nothing here takes room) */
  .live { position: absolute; width: 0; height: 0; }
</style>
