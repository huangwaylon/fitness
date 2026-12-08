<script lang="ts">
  // A trail's page in the viewer (docs/sharing.md "The viewer"), over the tabs: ‹ and the name (NavBar), the photo band (a
  // guide trail's Wikimedia photo, else the card's photo), トレイル's figures (StatStrip, trailStats) and how it's reached
  // from Tokyo (AccessBadges), the elevation chart (ElevCard, scrubbable), the guide's write-ups and facts as TrailView's
  // cards, the picked photos (thumbs; a tap opens them full screen, ui/PhotoPager), and the credits. No map, no hike
  // mode, no adding: a friend reads.
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import StatStrip from '#lib/components/ui/StatStrip.svelte';
  import PhotoPager from '#lib/components/ui/PhotoPager.svelte';
  import ElevCard from '#lib/components/hiking/ElevCard.svelte';
  import AccessBadges from '#lib/components/hiking/AccessBadges.svelte';
  import { trailStats } from '#lib/components/hiking/stats.ts';
  import { prepare, type Prepared } from '#lib/hiking/track.ts';
  import { DOGS, ROUTE, S, fmtSeason } from '#lib/hiking/strings.ts';
  import { fmtM, pick } from '#lib/components/travel/text.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import type { Share, ViewTrail } from './share.ts';
  import { P } from './strings.ts';

  let { v, share, onback }: { v: ViewTrail; share: Share; onback: () => void } = $props();
  const L = $derived(i18n.locale);
  const trail = $derived(v.trail);
  const guide = $derived(!v.own);
  const band = $derived(v.guidePhoto?.band ?? (v.photos.length ? share.photo(v, v.cover ?? 0, 'th') : null));
  const has = (l: { ja?: string; en?: string }) => !!(l.ja || l.en);

  let prep = $state.raw<Prepared | null>(null);
  let track = $state<'loading' | 'ok' | 'failed' | 'none'>('none');
  let held = $state<number | null>(null);
  $effect.pre(() => {
    if (!v.hasTrack) return;
    track = 'loading';
    void share.track(v).then((t) => (t ? ((prep = prepare(t)), (track = 'ok')) : (track = 'failed')));
  });

  let shown = $state<number | null>(null);
  let at = $state(0);
  const g = $derived(v.guidePhoto);
</script>

<section class="page" data-pub-trail={v.key}>
  <div class="top"><NavBar pad title={pick(trail.name, L)} {onback} /></div>
  <div class="body sheet-scroll">
    {#if band}<img class="band" src={band} alt="" data-band />{/if}
    <StatStrip items={trailStats(trail, L, true)} />
    {#if guide}<div class="acc"><AccessBadges slug={trail.slug} time /></div>{/if}
    {#if track === 'ok' && prep}
      <ElevCard {prep} bind:held />
    {:else if track === 'loading'}
      <div class="card dense track-msg" aria-busy="true"></div>
    {:else if track === 'failed'}
      <p class="card dense txt soft" data-track-failed>{pick(S.trackFailed, L)}</p>
    {/if}

    {#if v.photos.length}
      <h3 class="sec-label head">{pick(S.secPhotos, L)}</h3>
      <div class="grid" data-pub-photos>
        {#each v.photos as p, i (p.n)}
          <button type="button" class="ph" data-photo={i} aria-label="{pick(S.photoOf, L)} {i + 1} / {v.photos.length}" onclick={() => (shown = i)}>
            <img src={share.photo(v, i, 'th')} alt="" loading="lazy" decoding="async" />
          </button>
        {/each}
      </div>
    {/if}

    {#if has(trail.summary)}
      <h3 class="sec-label head">{pick(S.secOverview, L)}</h3>
      <p class="card dense txt">{pick(trail.summary, L)}</p>
    {/if}
    {#if has(trail.description)}
      <h3 class="sec-label head">{pick(S.secHike, L)}</h3>
      <p class="card dense txt">{pick(trail.description, L)}</p>
    {/if}
    {#if trail.tips.length}
      <h3 class="sec-label head">{pick(S.secTips, L)}</h3>
      <ul class="card dense tips">
        {#each trail.tips as tip, i (i)}<li class="row"><Icon name="check" size={16} />{pick(tip, L)}</li>{/each}
      </ul>
    {/if}

    <h3 class="sec-label head">{pick(S.secDetails, L)}</h3>
    <dl class="card dense facts">
      {#if guide}
        <div class="row kv"><dt>{pick(S.factRoute, L)}</dt><dd>{pick(ROUTE[trail.route], L)}</dd></div>
        {#if trail.season}<div class="row kv"><dt>{pick(S.factSeason, L)}</dt><dd>{fmtSeason(trail.season, L)}</dd></div>{/if}
        <div class="row kv"><dt>{pick(S.factDogs, L)}</dt><dd>{pick(DOGS[trail.dogs], L)}</dd></div>
        {#if has(trail.permit)}<div class="row kv"><dt>{pick(S.factPermit, L)}</dt><dd>{pick(trail.permit, L)}</dd></div>{/if}
        <div class="row kv"><dt>{pick(S.factLocation, L)}</dt><dd>{pick(trail.area, L)}</dd></div>
      {:else}
        {#if has(trail.area)}<div class="row kv"><dt>{pick(S.factLocation, L)}</dt><dd>{pick(trail.area, L)}</dd></div>{/if}
        {#if v.hasTrack}<div class="row kv"><dt>{pick(S.factRoute, L)}</dt><dd>{pick(ROUTE[trail.route], L)}</dd></div>{/if}
        {#if v.own?.downM !== undefined}<div class="row kv"><dt>{pick(S.factUpDown, L)}</dt><dd>{fmtM(trail.gainM)} ／ {fmtM(v.own.downM)}</dd></div>{/if}
      {/if}
    </dl>

    <p class="attrib">
      {#if v.via}{pick(v.via === 'yamap' ? P.viaYamap : P.viaAlltrails, L)}{/if}
      {#if g}
        ／ <span data-photo-credit>{pick(S.attribPhoto, L)}<a href={g.url} target="_blank" rel="noopener noreferrer">{g.title}</a> © {g.by}{pick(S.attribPhotoOpen, L)}<a href={g.licenceUrl} target="_blank" rel="noopener noreferrer">{g.licence}</a>{pick(S.attribPhotoVia, L)}</span>
      {/if}
    </p>
  </div>
</section>

{#if shown !== null}
  <PhotoPager n={v.photos.length} start={shown} bind:at label={pick(S.secPhotos, L)} onclose={() => (shown = null)} data-pub-viewer>
    {#snippet page(i)}
      {@const p = v.photos[i]}
      {#if Math.abs(i - at) <= 1}<img class="full" src={share.photo(v, i, 'full')} alt="{pick(S.photoOf, L)} {i + 1} / {v.photos.length}" decoding="async" data-full={i} style:aspect-ratio="{p.w} / {p.h}" />{/if}
    {/snippet}
  </PhotoPager>
{/if}

<style>
  .page { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; background: var(--surface); }
  .top { flex: none; background: var(--surface); }
  .body {
    flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none;
    display: flex; flex-direction: column; gap: 8px; padding: 4px calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 24px) calc(12px + var(--safe-left));
  }
  .body::-webkit-scrollbar { display: none; }
  .body > * { flex: none; }
  .body > .sec-label.head { margin: 8px 4px -2px; }
  .body > :global(.stats) { padding: 0 4px; }
  .band { display: block; width: 100%; height: 150px; object-fit: cover; border-radius: var(--r-card); background: var(--ctl-off); }
  .acc { padding: 0 4px; }
  .card.track-msg { min-height: 132px; }
  .card.txt { margin: 0; padding: 12px; line-height: 1.65; }
  .soft { color: var(--text-soft); }
  .tips { list-style: none; margin: 0; }
  .tips .row { align-items: flex-start; font-size: var(--fs-s); line-height: 1.5; }
  .tips .row :global(svg) { flex: none; margin-top: 2px; color: var(--leaf-text); }
  .facts { margin: 0; }
  .facts dd { margin: 0; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .ph { appearance: none; border: 0; padding: 0; margin: 0; aspect-ratio: 1; border-radius: 10px; overflow: hidden; background: var(--ctl-off); cursor: pointer; }
  .ph img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .attrib { margin: 4px 4px 0; font-size: var(--fs-s); color: var(--text-soft); }
  .attrib a { color: var(--leaf-text); }
  .full { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; background: var(--ctl-off); }
</style>
