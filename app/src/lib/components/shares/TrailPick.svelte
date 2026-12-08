<script lang="ts">
  // 共有's trail picker (docs/sharing.md "UI"), NewShare's for a `trails` share, its own chunk (the guide's trails and
  // this phone's hikes and photos come with it, never with the 共有 page): every trail in トレイル's order (予定,
  // 行きたい, 歩いた: lib/hiking/list.ts), a row each with its tick; a picked trail opens its photos (our record's, never
  // the guide's shipped ones), each picked one by one: none by default. The caps (contract/share.ts: 30 trails, 60
  // photos a trail, 300 in all) stop a pick past them, said once.
  import { SHARE_PICS_MAX, SHARE_TRAIL_PICS_MAX, SHARE_TRAILS_MAX, type ShareTrailItem } from '#lib/contract/share.ts';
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
  const picked = $derived(new Map(items.map((x) => [x.slug, x])));
  const total = $derived(items.reduce((n, x) => n + x.pics.length, 0));

  const capped = () => toasts.show(t('share.trails.cap'));
  function toggleTrail(tr: Trail) {
    if (picked.has(tr.slug)) return onchange(items.filter((x) => x.slug !== tr.slug));
    if (items.length >= SHARE_TRAILS_MAX) return capped();
    onchange([...items, { slug: tr.slug, pics: [] }]);
  }
  function togglePic(slug: string, id: string) {
    const it = picked.get(slug);
    if (!it) return;
    const on = it.pics.includes(id);
    if (!on && (it.pics.length >= SHARE_TRAIL_PICS_MAX || total >= SHARE_PICS_MAX)) return capped();
    // (in the order shown: the trail's photos', oldest first)
    const order = photos.of(slug).map((p) => p.id);
    const pics = on ? it.pics.filter((x) => x !== id) : order.filter((x) => x === id || it.pics.includes(x));
    onchange(items.map((x) => (x.slug === slug ? { slug, pics } : x)));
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
      {@const it = picked.get(tr.slug)}
      {@const pics = it ? photos.of(tr.slug) : []}
      <div class="trail" data-share-trail={tr.slug} data-picked={!!it}>
        <div class="row">
          <Tick checked={!!it} label={pick(tr.name, L)} onchange={() => toggleTrail(tr)} />
          {#if thumbOf(tr)}
            <img class="thumb" src={thumbOf(tr)} alt="" loading="lazy" decoding="async" {@attach photoFallback} />
          {:else}
            <span class="thumb ph" aria-hidden="true"><Icon name="mountain" size={20} /></span>
          {/if}
          <span class="txt">
            <span class="name">{pick(tr.name, L)}</span>
            <span class="sub">{it ? t('share.trails.photos', { n: it.pics.length, m: pics.length }) : pick(tr.area, L)}</span>
          </span>
        </div>
        {#if it}
          {#if pics.length}
            <div class="pics" role="group" aria-label={t('share.trails.photos', { n: it.pics.length, m: pics.length })}>
              {#each pics as p, i (p.id)}
                {@const on = it.pics.includes(p.id)}
                <button type="button" class="pic" aria-pressed={on} aria-label={t('share.trails.photo', { n: i + 1 })} data-share-pic={p.id}
                  data-sfx={on ? 'toggle-off' : 'toggle-on'} onclick={() => togglePic(tr.slug, p.id)}>
                  <img src={photos.thumb(p)} alt="" loading="lazy" decoding="async" />
                  <span class="mark" aria-hidden="true">{#if on}<Icon name="check" size={16} stroke={3} />{/if}</span>
                </button>
              {/each}
            </div>
          {:else}
            <p class="none"><Phrases text={t('share.trails.noPhotos')} /></p>
          {/if}
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .pick { display: grid; gap: 8px; }
  .hint { margin: 0 4px; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .rows { display: grid; padding: 0; overflow: hidden; }
  .trail { display: grid; gap: 8px; padding: 6px 12px 6px 4px; }
  .trail + .trail { border-top: 2px solid color-mix(in srgb, var(--lip) 45%, transparent); }
  .trail[data-picked='true'] { padding-bottom: 12px; }
  .row { display: flex; align-items: center; gap: 8px; min-height: var(--hit); }
  .thumb { flex: none; width: 44px; height: 44px; border-radius: 10px; object-fit: cover; background: var(--ctl-off); }
  .ph { display: grid; place-items: center; background: var(--c-paper); color: #A88B68; }
  .txt { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .name { font: 700 var(--fs-body)/1.25 var(--font-ui); color: var(--text); overflow-wrap: anywhere; }
  .sub { font: 600 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); font-variant-numeric: tabular-nums; }
  .pics { display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); gap: 6px; padding-left: 44px; }
  .pic {
    appearance: none; border: 0; padding: 0; margin: 0; cursor: pointer; position: relative; aspect-ratio: 1; border-radius: 10px; overflow: hidden;
    background: var(--ctl-off); box-shadow: inset 0 0 0 2px transparent;
  }
  .pic img { width: 100%; height: 100%; object-fit: cover; display: block; transition: opacity 120ms; }
  .pic[aria-pressed='false'] img { opacity: .72; }
  .pic[aria-pressed='true'] { box-shadow: 0 0 0 3px var(--c-leaf-edge); }
  .mark {
    position: absolute; top: 4px; right: 4px; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
    background: var(--ctl); box-shadow: inset 0 0 0 2px var(--edge); color: #fff;
  }
  .pic[aria-pressed='true'] .mark { background: var(--c-leaf-lip); box-shadow: inset 0 0 0 2px var(--c-leaf-edge); }
  .none { margin: 0 0 0 44px; font: 600 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
</style>
