<script lang="ts">
  // トレイル's sheet (docs/hiking.md), its own chunk: a full sheet on the unified kit (docs/design.md "Unified kit") over
  // the screens (Trails.svelte) on the app's source (appSource.ts). Each level has its NavBar, ✕ closing the whole
  // sheet from either; Esc first folds a trail's sheet down to its peek (on 地図, first closes a pin's card). The island
  // is paused under it (+page's sheetOpen); its open and close tunes are the panel's. The list is kept mounted between
  // openings (Sheet's `keep`: a reopening at once, its chips and scroll as left) till 地図 is made; a trail's view never,
  // nor the list once 地図 was shown (a closed sheet holds no MapLibre map, as 旅行's: their maps and the trail's
  // location watch go with the close). The registered hikes' form (HikeForm) opens over either: ＋'s three ways in, a
  // hike's 編集; saved, its trail shows.
  import Sheet from '../ui/Sheet.svelte';
  import Trails from './Trails.svelte';
  import HikeForm from './HikeForm.svelte';
  import { hikes } from './hikes.svelte.ts';
  import { appSource } from './appSource.ts';
  import { userSlug } from '#lib/hiking/user.ts';
  import type { HikeSrc, HikeView } from '#lib/contract/hike.ts';
  import { hikingSheet } from './open.svelte.ts';
  import { i18n } from '#lib/i18n/index.ts';
  import { S } from '#lib/hiking/strings.ts';
  import { pick } from '#lib/i18n/pair.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  /** Each ask (the menu's pill, a hike card) picks the level it opens on; ‹ and a row move it. */
  let slug = $derived<string | null>(hikingSheet.ask?.arg ?? null);
  /** (a registered hike's from the record: an edit shows at once, a removal goes back to the list) */
  const sel = $derived(appSource.trail(slug));
  let screens: { escape(): boolean; mapped(): boolean } | undefined = $state();

  const close = () => (open = false);

  /** The form: a new hike's way in, or the hike edited; `n` remounts it fresh each opening. */
  let form = $state<{ open: boolean; n: number; src: HikeSrc; edit: HikeView | null }>({ open: false, n: 0, src: 'manual', edit: null });
  const add = (src: HikeSrc) => (form = { open: true, n: form.n + 1, src, edit: null });
  const editHike = (id: string) => {
    const v = hikes.view(id);
    if (v) form = { open: true, n: form.n + 1, src: v.src, edit: v };
  };
</script>

<Sheet bind:open tunes label={pick(S.title, i18n.locale)} variant="full" ondismiss={() => !screens?.escape()} timed="hiking" keep={!sel && !screens?.mapped()}>
  <Trails bind:this={screens} source={appSource} bind:slug onclose={close} onadd={add} onedit={editHike} />
  {#key form.n}
    {#if form.n}<HikeForm bind:open={form.open} src={form.src} edit={form.edit} onsaved={(id) => (slug = userSlug(id))} onswitch={add} />{/if}
  {/key}
</Sheet>
