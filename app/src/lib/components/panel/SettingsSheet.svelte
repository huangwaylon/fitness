<script lang="ts">
  // 設定 (docs/design.md "Settings"): the HUD's menu's ⚙ (the card's header) opens it, full height like the island panel,
  // at once (Sheet's `pop`). One scroller: プロフィール (read-only, a row a person: ProfileSection), 姿 (the look's
  // portrait, the よびな; 変更 → the 姿 level: the closet and the villagers, one dresser), サウンド, 言語 (one dropdown), 季節 (the whole island's look: SeasonSection),
  // and 図鑑 (one row: ずかん's kinds, a level, and a kind's page one more: kiroku/ZukanLevel, its own chunk). ボット and 共有
  // are the menu's own tiles (components/bots, components/shares). The island is arranged in /editor, not here. 姿 and
  // 図鑑 push levels with ‹ (ui-state/levels.svelte.ts: back to where the one under was, the row that opened it focused;
  // Esc is ‹ there); 姿's edits are sent as it's left, with a 取り消す banner. ✕ and the backdrop close it, and the next
  // opening starts at its top.
  import Sheet from '../ui/Sheet.svelte';
  import { cue } from '#lib/sound/cues.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import type { ZukanKind } from '../kiroku/zukan.ts';
  import NavBar from '../ui/NavBar.svelte';
  import LookPortrait from '../look/LookPortrait.svelte';
  import OfficialArt from '../characters/OfficialArt.svelte';
  import { prefetchSheet } from '../island/sheetChunks.ts';
  import SoundSection from './SoundSection.svelte';
  import LangSection from './LangSection.svelte';
  import SeasonSection from './SeasonSection.svelte';
  import ProfileSection from './ProfileSection.svelte';
  import { week } from '#lib/store/week.svelte.ts';
  import { resolveLook } from '#lib/villagers/look.ts';
  import { lookOf, mySavedLooks } from '#lib/store/look.ts';
  import { DEFAULT_LOOKS, playerOf, sameLook } from '#lib/contract/look.ts';
  import { ROSTER } from '#lib/villagers/roster.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import '#lib/i18n/rooms.ts'; // its strings, loaded with it
  import { mine } from '#lib/ui-state/viewer.ts';
  import { lastSentAt, unsentStuck } from '#lib/sync/queue.ts';
  import { formatSyncTime } from '#lib/i18n/format.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  /** The levels over the list: 姿; 図鑑 (ずかん's kinds) and a kind's page (`z:` and its kind). */
  type Level = 'look' | 'zukan' | `z:${ZukanKind | 'cast'}`;
  let body: HTMLElement | undefined = $state();
  let root: HTMLElement | undefined = $state();
  const levels = new NavLevels<Level>({
    scroller: () => body,
    root: () => root,
    title: (l) => (l === null ? t('title.settings') : l === 'look' ? t('panel.look') : l === 'zukan' ? t('title.zukan') : t(`zukan.kind.${l.slice(2)}`))
  });
  const push = $derived(levels.top);
  const zukanKind = (l: Level | null): ZukanKind | 'cast' | null => (l?.startsWith('z:') ? (l.slice(2) as ZukanKind | 'cast') : null);
  /** ずかん's levels (their own chunk, loaded as 図鑑's row is touched; in before the level is pushed, so a pop finds
   *  the row it came from at once). */
  let ZukanLevel = $state.raw<typeof import('../kiroku/ZukanLevel.svelte').default | null>(null);
  /** すがた's page (its own chunk with the closet: loaded as its row is touched, not with the sheet at idle). */
  let LookPage = $state.raw<typeof import('../look/LookPage.svelte').default | null>(null);
  const lookPage = () => import('../look/LookPage.svelte');
  async function toLook() {
    LookPage ??= (await lookPage()).default;
    levels.go('look', '[data-push="look"]');
  }
  async function toZukan() {
    ZukanLevel ??= (await import('../kiroku/ZukanLevel.svelte')).default;
    levels.go('zukan', '[data-settings-zukan]');
  }

  const view = $derived(week.view);
  /** This phone's villager (the guest's own on the guest's phone). */
  const me = $derived(view ? mine(view) : null);
  const myVillager = $derived(me ? resolveLook({ villager: me.villager, person: me.who }).id : null);
  /** The look worn (the row's portrait) and what it's called: the roster villager's name, いつもの, or the コーデ's. */
  const worn = $derived(me ? lookOf(me.who) : null);
  const wornName = $derived.by(() => {
    if (!me || !worn) return null;
    if (worn.kind === 'villager') return myVillager ? (i18n.locale === 'ja' ? ROSTER[myVillager].nameJa : ROSTER[myVillager].nameEn) : null;
    const p = playerOf(worn, me.who);
    if (me.who !== 'G' && sameLook(p, DEFAULT_LOOKS[me.who])) return t('look.usual');
    return mySavedLooks().find((s) => sameLook(s.look, p))?.name ?? null;
  });
  /** The writes not sent yet (so a stuck queue is visible): 「未送信 {n}件（最終送信 {time}）」, 送信 sends
   *  them now, the set-aside ones too. As the sync chip counts them (unsentStuck): none while every write is in its
   *  hold or fresh. (The view recomputes as one is queued or acked, the minute as one waits: the count follows it.) */
  const unsent = $derived((void week.view, week.demo ? 0 : unsentStuck(minuteNow().getTime())));
  const sentAt = $derived((void week.view, lastSentAt()));

  /** The next open starts at the top. */
  function closed() {
    levels.reset();
  }
</script>

<Sheet bind:open tunes label={t('title.settings')} variant="pop" onclose={closed} timed="settings">
  <div class="titlebar"><NavBar title={levels.title} depth={levels.depth} backTo={levels.under} onback={() => (cue('back'), levels.back())} closes={t('title.settings')} onclose={() => (open = false)} sfx="self" /></div>
  <div class="panel-body" class:fill={push === 'look' || (!!zukanKind(push) && push !== 'z:cast')} data-settings data-level={push ?? 'list'} bind:this={body}>
    <div class="lvls" bind:this={root}>
    {#key push}
    <div class="lvl" in:levelMotion={levels} out:levelMotion={levels}>
    {#if push === 'look' && view}
      {#if LookPage}<div class="page"><LookPage {view} /></div>{/if}
    {:else if push === 'zukan' || zukanKind(push)}
      {#if ZukanLevel}<ZukanLevel kind={zukanKind(push)} onopen={(k) => levels.go(`z:${k}`, `[data-zukan="${k}"]`)} />{/if}
    {:else if !push && view && me && worn}
      {#if unsent}
        <div class="card dense"><div class="row" data-unsent={unsent}>
          <span class="prl">{t('panel.unsent', { n: unsent, time: formatSyncTime(sentAt === null ? null : new Date(sentAt), dayKey()) })}</span>
          <button type="button" class="btn small paper" data-sfx="sync" aria-disabled={week.syncing} onclick={() => week.refresh({ unpark: true })}>{t('panel.unsentSend')}</button>
        </div></div>
      {/if}
      <section class="sec" aria-labelledby="sec-profile" data-profile-section><h3 id="sec-profile" class="sec-label">{t('panel.profile')}</h3><ProfileSection {view} /></section>
      <section class="sec" aria-labelledby="sec-look">
        <h3 id="sec-look" class="sec-label">{t('panel.look')}</h3>
        <div class="card dense"><div class="row me" data-look-row={worn.kind}>
          <LookPortrait who={me.who} look={worn} size={48} />
          <span class="prl">{me.villagerName}{#if wornName}<small data-look-worn>{wornName}</small>{/if}</span>
          <button type="button" class="btn small paper" data-push="look" data-sfx="page" onpointerdown={() => void lookPage()} onclick={toLook}>{t('panel.change')}</button>
        </div></div>
      </section>
      <section class="sec" aria-labelledby="sec-sound"><h3 id="sec-sound" class="sec-label">{t('panel.sound')}</h3><SoundSection /></section>
      <section class="sec" aria-labelledby="sec-lang"><h3 id="sec-lang" class="sec-label">{t('panel.lang')}</h3><LangSection /></section>
      <section class="sec" aria-labelledby="sec-season"><h3 id="sec-season" class="sec-label">{t('panel.season')}</h3><SeasonSection {view} /></section>
      <section class="sec" aria-labelledby="sec-zukan">
        <h3 id="sec-zukan" class="sec-label">{t('title.zukan')}</h3>
        <button type="button" class="prow go" data-settings-zukan data-sfx="page" onpointerdown={() => void prefetchSheet('zukan')}
          onclick={() => void toZukan()}>
          <span class="ic"><OfficialArt key="critters/agrias-butterfly" size={36} /></span>
          <span class="prl">{t('zukan.open')}</span>
          <span class="chev" aria-hidden="true"></span>
        </button>
      </section>
    {/if}
    </div>
    {/key}
    </div>
  </div>
</Sheet>

<style>
  /* The one scroller. It bleeds 8px past the side padding so focus rings and lips are not clipped by its overflow. */
  .panel-body {
    flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain;
    margin: 0 -8px; padding: 6px 8px var(--body-pad); display: flex; flex-direction: column; gap: 14px;
  }
  .panel-body > :global(*) { flex: none; }
  /* すがた pins its stage and tabs and scrolls its own panel (to the bottom edge): the body holds still */
  .panel-body.fill { overflow: hidden; padding-bottom: 0; }
  /* the levels: one at a time in the box (levelMotion: the one leaving absolute over the one coming) */
  .lvls { position: relative; display: flex; flex-direction: column; }
  .lvl { display: flex; flex-direction: column; gap: 14px; }
  .panel-body.fill > .lvls, .fill .lvl, .fill .page { flex: 1; min-height: 0; }
  .page { display: flex; flex-direction: column; gap: 14px; }

  /* one section per topic: a small heading over its rows */
  .sec { display: grid; gap: 8px; }
  /* (rows: theme.css, the information row .card.dense .row and the control row .prow) */
  .row .btn { flex: none; }
  /* a row that goes somewhere (図鑑): an icon, the label, a chevron */
  .go .ic { flex: none; display: flex; width: 40px; justify-content: center; }
</style>
