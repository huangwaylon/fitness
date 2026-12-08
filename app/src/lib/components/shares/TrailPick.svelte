<script lang="ts">
  // 共有's trail picker (docs/sharing.md "The 共有 page"), NewShare's for a `trails` share, its own chunk (the guide's trails and
  // this phone's hikes and photos come with it, never with the 共有 page): every trail in トレイル's order (予定,
  // 行きたい, 歩いた: lib/hiking/list.ts), a row each with its tick and how many photos it has (anyone's: a picked trail
  // takes them all, contract/share.ts sharedTrails). None picked by default; at most SHARE_TRAILS_MAX, said once.
  import { SHARE_TRAILS_MAX, type ShareTrailItem } from '#lib/contract/share.ts';
  import { TRAILS } from '#lib/hiking/trails.ts';
  import { sections } from '#lib/hiking/list.ts';
  import type { Trail } from '#lib/hiking/types.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import { staticUrl } from '#lib/staticUrl.ts';
  import { pick } from '../travel/text.ts';
  import { hikes } from '../hiking/hikes.svelte.ts';
  import { photos } from '../hiking/photos.svelte.ts';
  import Tick from '../ui/Tick.svelte';
  import Icon from '../ui/Icon.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { photoFallback } from '../ui/photoFallback.ts';

  let { items, onchange }: { items: readonly ShareTrailItem[]; onchange: (next: ShareTrailItem[]) => void } = $props();

  const L = $derived(i18n.locale);
  const today = $derived(dayKey(minuteNow()));
  const all = $derived(sections([...TRAILS, ...hikes.trails], { region: null, diffs: new Set() }, 'auto', today).flatMap((s) => s.trails));
  const picked = $derived(new Set(items.map((x) => x.slug)));

  function toggle(tr: Trail) {
    if (picked.has(tr.slug)) return onchange(items.filter((x) => x.slug !== tr.slug));
    if (items.length >= SHARE_TRAILS_MAX) return void toasts.show(t('share.trails.cap'));
    onchange([...items, { slug: tr.slug }]);
  }

  /** A row's thumb: the trail's chosen photo, else the guide's shipped one; a registered hike without one, paper. */
  const thumbOf = (tr: Trail): string | null => {
    const p = photos.cover(tr.slug, !tr.user);
    return p ? photos.thumb(p) : tr.user ? null : staticUrl(`hiking/thumbs/${tr.slug}.webp`);
  };
</script>

<div class="pick" data-share-trails>
  <p class="hint"><Phrases text={t('share.trails.photosHint')} /></p>
  <div class="card dense rows">
    {#each all as tr (tr.slug)}
      {@const thumb = thumbOf(tr)}
      {@const n = photos.of(tr.slug).length}
      <div class="row" data-share-trail={tr.slug} data-picked={picked.has(tr.slug)}>
        <Tick checked={picked.has(tr.slug)} label={pick(tr.name, L)} onchange={() => toggle(tr)} />
        {#if thumb}
          <img class="thumb" src={thumb} alt="" loading="lazy" decoding="async" {@attach photoFallback} />
        {:else}
          <span class="thumb ph" aria-hidden="true"><Icon name="mountain" size={20} /></span>
        {/if}
        <span class="txt">
          <span class="name">{pick(tr.name, L)}</span>
          <span class="sub" data-share-trail-pics={n}>{[pick(tr.area, L), t('share.trails.photos', { n })].filter(Boolean).join(' · ')}</span>
        </span>
      </div>
    {/each}
  </div>
</div>

<style>
  .pick { display: grid; gap: 8px; }
  .hint { margin: 0 4px; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .rows { display: grid; padding: 0; overflow: hidden; }
  .row { display: flex; align-items: center; gap: 8px; min-height: var(--hit); padding: 6px 12px 6px 4px; }
  .row + .row { border-top: 2px solid color-mix(in srgb, var(--lip) 45%, transparent); }
  .thumb { flex: none; width: 44px; height: 44px; border-radius: 10px; object-fit: cover; background: var(--ctl-off); }
  .ph { display: grid; place-items: center; background: var(--c-paper); color: #A88B68; }
  .txt { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .name { font: 700 var(--fs-body)/1.25 var(--font-ui); color: var(--text); overflow-wrap: anywhere; }
  .sub { font: 600 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); font-variant-numeric: tabular-nums; }
</style>
