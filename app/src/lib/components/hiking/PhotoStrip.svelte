<script lang="ts">
  // A trail's photos in its sheet (docs/hiking.md "Photos"): 写真 and a dense card, a horizontal scroll-snap strip of
  // square thumbs (the relay's 640 px thumbs, lazy), ＋ 写真を追加 first (the phone's picker, several at once: photos.add
  // makes each on the phone, no location), the list's photo marked; a tap opens the viewer (PhotoViewer: full screen,
  // a swipe through them all, リストの写真にする, 削除 for one's own). Anyone's photos, the guest's too. Opening a trail
  // sends what's waiting from earlier (drainHikePhotos), and again back online.
  import { onMount } from 'svelte';
  import Icon from '../ui/Icon.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { photoFallback } from '../ui/photoFallback.ts';
  import PhotoViewer from './PhotoViewer.svelte';
  import { useSource } from './source.ts';
  import { S } from '#lib/hiking/strings.ts';
  import type { Trail } from '#lib/hiking/types.ts';
  import { pick } from '../travel/text.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';

  let { trail }: { trail: Trail } = $props();
  const L = $derived(i18n.locale);
  const src = useSource();
  const app = src.app;
  const list = $derived(src.pics(trail.slug));
  const cover = $derived(src.cover(trail));

  onMount(() => {
    if (!app) return;
    app.photos.resume();
    const on = () => app.photos.resume();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  });

  let input: HTMLInputElement | undefined = $state();
  let busy = $state(false);
  async function picked() {
    const files = [...(input?.files ?? [])];
    if (input) input.value = '';
    if (!files.length) return;
    busy = true;
    if (!app) return;
    const r = await app.photos.add(trail.slug, files).finally(() => (busy = false));
    const why = r.why === 'photo' ? S.photoFail : r.why === 'send' ? S.errSend : null;
    if (why) toasts.show(pick(why, L));
  }

  let open = $state<number | null>(null);
</script>

<!-- (a share's trail with none: no section) -->
{#if app || list.length}
<h3 class="sec-label head" data-photo-head>{pick(S.secPhotos, L)}{#if list.length}<span class="n">{list.length}</span>{/if}</h3>
<div class="card dense strip-card" data-photo-strip>
  <div class="strip">
    {#if app}
      <button type="button" class="cell add" data-sfx="page" data-photo-add aria-busy={busy} disabled={busy} onclick={() => input?.click()}>
        <Icon name="camera" size={26} />
        <span>{pick(busy ? S.photoAdding : S.photoAdd, L)}</span>
      </button>
    {/if}
    {#each list as p, i (p.id)}
      <button type="button" class="cell" data-sfx="page" data-photo={p.id} data-photo-cover={cover?.id === p.id || undefined}
        aria-label="{pick(S.photoOf, L)} {i + 1} / {list.length}" onclick={() => (open = i)}>
        <img src={p.thumb} alt="" loading="lazy" decoding="async" {@attach photoFallback} />
        {#if cover?.id === p.id}<span class="mark"><Icon name="check" size={14} />{pick(S.photoCoverOn, L)}</span>{/if}
      </button>
    {/each}
    <!-- (none yet: the line beside ＋, not a row of its own under it) -->
    {#if !list.length}<p class="none"><Phrases text={pick(S.photoNone, L)} /></p>{/if}
  </div>
  {#if app}<input bind:this={input} type="file" accept="image/*" multiple hidden data-sfx="none" data-photo-input onchange={picked} />{/if}
</div>
{/if}

{#if open !== null && list.length}
  <PhotoViewer {trail} start={Math.min(open, list.length - 1)} onclose={() => (open = null)} />
{/if}

<style>
  /* (never shrunk to the sheet's scroller: its body's `.body > *` rule is TrailView's own) */
  .strip-card, .sec-label { flex: none; }
  .sec-label.head { margin: 8px 4px -2px; }
  .strip-card { padding: 10px 0; }
  .strip {
    display: flex; gap: 8px; overflow-x: auto; scroll-snap-type: x proximity; scrollbar-width: none; padding: 0 10px;
    scroll-padding: 0 10px; overscroll-behavior-x: contain;
  }
  .strip::-webkit-scrollbar { display: none; }
  .cell {
    position: relative; flex: none; width: 104px; height: 104px; padding: 0; border: 0; border-radius: var(--r-row); overflow: hidden;
    scroll-snap-align: start; background: var(--ctl-off); cursor: pointer;
  }
  .cell img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .cell.add {
    display: grid; place-content: center; justify-items: center; gap: 4px; color: var(--text-soft);
    border: 2px dashed color-mix(in srgb, var(--c-edge) 55%, transparent); background: color-mix(in srgb, var(--lip) 18%, transparent);
    font: 700 var(--fs-s)/1.2 var(--font-ui);
  }
  .cell.add[aria-busy='true'] { opacity: .6; }
  .mark {
    position: absolute; left: 6px; bottom: 6px; display: inline-flex; align-items: center; gap: 2px; padding: 2px 6px 2px 4px;
    border-radius: var(--r-pill); background: var(--c-paper); color: var(--leaf-text); font: 700 var(--fs-s)/1.2 var(--font-ui);
    box-shadow: 0 1px 0 var(--edge);
  }
  .none { flex: 1; min-width: 0; align-self: center; margin: 0 4px; font-size: var(--fs-s); color: var(--text-soft); }
</style>
