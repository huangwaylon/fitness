<script lang="ts">
  // The viewer's リスト (docs/sharing.md "The viewer"): the share's trails as トレイル's list draws its compact rows
  // (components/hiking/TrailList.svelte: a thumb, the name and area, the figures in one line, how it's reached from
  // Tokyo, the level's sticker), in the owner's order. A row's thumb: the card's photo, else the first, else a guide
  // trail's Wikimedia square, else the paper mountain. A row opens the trail's page.
  import Icon from '#lib/components/ui/Icon.svelte';
  import AccessBadges from '#lib/components/hiking/AccessBadges.svelte';
  import { DIFF, DIFF_TONE, fmtTime } from '#lib/hiking/strings.ts';
  import { fmtM, pick } from '#lib/components/travel/text.ts';
  import { fmtKm } from '#lib/components/travel/units.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import type { Share, ViewTrail } from './share.ts';
  import { P } from './strings.ts';

  let { share, onopen }: { share: Share; onopen: (t: ViewTrail) => void } = $props();
  const L = $derived(i18n.locale);
  const thumbOf = (v: ViewTrail): string | null => (v.photos.length ? share.photo(v, v.cover ?? 0, 'th') : (v.guidePhoto?.thumb ?? null));
  const line = (t: ViewTrail['trail']) => [t.lengthKm ? fmtKm(t.lengthKm) : '', t.gainM ? fmtM(t.gainM) : '', t.time ? fmtTime(t.time, L) : ''].filter(Boolean).join(' · ');
</script>

<section class="screen" data-pub-list>
  <div class="list sheet-scroll">
    {#if share.trails.length}
      <div class="card dense rows">
        {#each share.trails as v (v.key)}
          {@const t = v.trail}
          {@const th = thumbOf(v)}
          <button type="button" class="row trail" data-trail={v.key} onclick={() => onopen(v)}>
            {#if th}
              <img class="thumb" src={th} alt="" loading="lazy" decoding="async" />
            {:else}
              <span class="thumb ph" data-missing><Icon name="mountain" size={24} /></span>
            {/if}
            <span class="txt">
              <span class="name">{pick(t.name, L)}</span>
              {#if t.area.ja || t.area.en}<span class="sub">{pick(t.area, L)}</span>{/if}
              <span class="fig">{line(t)}</span>
              <AccessBadges slug={t.slug} />
            </span>
            <span class="sticker {DIFF_TONE[t.diff]}">{pick(DIFF[t.diff], L)}</span>
          </button>
        {/each}
      </div>
    {:else}
      <p class="none" data-none>{pick(P.none, L)}</p>
    {/if}
  </div>
</section>

<style>
  .screen { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .list {
    flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none;
    display: flex; flex-direction: column; gap: 8px; padding: 4px calc(12px + var(--safe-right)) 24px calc(12px + var(--safe-left));
  }
  .card { flex: none; }
  .row.trail { width: 100%; padding: 8px 12px 8px 8px; text-align: start; }
  .thumb { flex: none; width: 56px; height: 56px; border-radius: 10px; object-fit: cover; background: var(--ctl-off); }
  .txt { flex: 1; min-width: 0; display: grid; gap: 1px; }
  .txt > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .txt > :global(.acc) { margin-top: 3px; }
  .row .name { font: 700 var(--fs-body)/1.25 var(--font-ui); color: var(--text); }
  .sub { font-size: var(--fs-s); color: var(--text-soft); }
  .fig { font: 600 var(--fs-s)/1.3 var(--font-num); color: var(--text); font-variant-numeric: tabular-nums; }
  .row .sticker { flex: none; align-self: center; }
  .ph { display: grid; place-items: center; background: var(--c-paper); color: #A88B68; }
  .none { margin: 32px 16px; text-align: center; color: var(--text-soft); font-size: var(--fs-s); }
</style>
