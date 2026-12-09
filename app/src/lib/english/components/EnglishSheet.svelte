<script lang="ts">
  // English Study's sheet (docs/english.md "The page"), its own chunk: a full sheet on the unified kit, three tabs (ホーム,
  // フレーズ, すごろく: the kit's TabBar, shown on them only; the one left on remembered for the session: ui-state/tabs;
  // the same bar tools on each: ⚙ → 設定)
  // and the levels pushed over them (ui-state/levels NavLevels: ‹ one back, named after the level below, ✕ the sheet):
  // the library, 聞けたセリフ (home's row, a return's, or まとめ's link: then over the lesson), これまでの記録 (home's row,
  // 今週's link) and a play's page, a clip's lesson, ⚙, and フレーズ over a lesson with nothing to play. A lesson under
  // 聞けたセリフ or フレーズ stays mounted, unseen and paused (its まとめ and its player kept for ‹). Each opening starts
  // on its remembered tab with no level, or what show(arg) asked for, taken once (lazySheet take(): never a stale one).
  // The island is paused under it (+page's sheetOpen).
  import Sheet from '#lib/components/ui/Sheet.svelte';
  import TabBar from '#lib/components/ui/TabBar.svelte';
  import Lazy from '#lib/components/ui/Lazy.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import NavButton from '#lib/components/ui/NavButton.svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { english } from '../open.svelte.ts';
  import Home from './Home.svelte';
  import Phrases from './Phrases.svelte';
  import Library from './Library.svelte';
  import Lesson from './Lesson.svelte';
  import Settings from './Settings.svelte';
  import History from './History.svelte';
  import Shelf from './Shelf.svelte';
  import HistoryPlay from './HistoryPlay.svelte';
  import { metaById } from '../data.ts';
  import type { Collection } from '../collections.ts';
  import { playsOf } from '../progress.ts';
  import { s } from '../i18n.ts';
  import { count as tally } from '#lib/sync/log.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { formatDate } from '#lib/i18n/format.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import { rememberTab } from '#lib/ui-state/tabs.svelte.ts';

  let { open = $bindable() }: { open: boolean } = $props();
  type Tab = 'home' | 'phrases' | 'game';
  type Level = { k: 'library' } | { k: 'history' } | { k: 'play'; key: string } | { k: 'lesson'; id: string } | { k: 'settings' } | { k: 'shelf' } | { k: 'phrases' };
  const tab = rememberTab<Tab>('english', 'home', ['home', 'phrases', 'game']);
  let el = $state<HTMLElement>();
  /** The shown level's box (its depth: the lesson kept under 聞けたセリフ has its own). */
  const box = (d: number) => el?.querySelector<HTMLElement>(`[data-en-depth="${d}"]`);
  const titleOf = (l: Level | null): string => {
    if (!l) return s('title');
    if (l.k === 'lesson') return metaById(l.id)?.title ?? s('title');
    if (l.k === 'play') {
      const p = playsOf(week.model?.state.listen ?? [], week.model?.me ?? 'A').find((x) => x.key === l.key);
      return p ? formatDate(p.d) : s('history');
    }
    // (the library with a collection open: its name, so a lesson's ‹ says where it goes: 「職場に戻る」)
    if (l.k === 'library') return col ? s(`col.${col as Collection['id']}`) : s('library');
    return l.k === 'history' ? s('history') : l.k === 'settings' ? s('settings') : l.k === 'shelf' ? s('shelfTitle') : s('tabPhrases');
  };
  const levels: NavLevels<Level> = new NavLevels<Level>({ scroller: (): Element | null | undefined => box(levels.depth)?.querySelector('.sheet-scroll'), root: () => el, title: titleOf });
  /** The library's chip, collection and rows shown, kept while one of its lessons is open. */
  let filter = $state('');
  let col = $state('');
  let count = $state(20);
  /** これまでの記録's rows shown, kept while a play's page is open. */
  let histCount = $state(20);
  /** すごろく's tab: its menu shown (the tab bar with it). */
  let gameTop = $state(true);
  // every opening at its tab's top: put back as the sheet closes (a reopen never mounts the level it was left on: a
  // lesson mounted only to be let go, its player made, then torn down); an ask (show('game'), show('settings')) once
  $effect(() => {
    if (!open) return void (levels.reset(), (filter = ''), (col = ''), (count = 20), (histCount = 20), (gameTop = true));
    void english.ask;
    const ask = english.take();
    if (!ask) return;
    levels.reset();
    if (ask.arg === 'game') tab.current = 'game';
    // (back from /speech: ⚙'s level over the tab it was opened on, as remembered)
    else levels.stack = [{ k: 'settings' }];
  });
  const top = $derived(levels.top);
  /** The lesson on top, or under 聞けたセリフ / フレーズ pushed from it (kept, unseen). */
  const lessonAt = $derived.by(() => {
    const st = levels.stack, i = st.findLastIndex((l) => l.k === 'lesson');
    return i >= 0 && i >= st.length - 2 ? i : -1;
  });
  const lessonLvl = $derived(lessonAt >= 0 ? (levels.stack[lessonAt] as { k: 'lesson'; id: string }) : null);
  const clip = $derived(lessonLvl ? (metaById(lessonLvl.id) ?? null) : null);
  const covered = $derived(lessonAt >= 0 && lessonAt < levels.depth - 1);
  const shownTab = $derived<Tab | null>(!top && (tab.current !== 'game' || gameTop) ? tab.current : null);
  const TABS = [{ id: 'home', label: s('tabHome'), icon: 'play' }, { id: 'phrases', label: s('tabPhrases'), icon: 'quote' }, { id: 'game', label: s('tabGame'), icon: 'dice' }] as const;
  const close = () => (open = false);
  /** What ✕ closes, for VoiceOver (「英語を閉じる」). */
  const closes = t('panel.english');
  /** すごろく's game on its own screen (the 3D board: /sugoroku), the sheet closed; its 「‹ 英語」 back on this tab. */
  const toBoard = (m: 'local' | 'online') => {
    open = false;
    // (the page's own query kept: ?demo and the e2e's hooks, as the rooms' doors do)
    const q = new URLSearchParams(location.search);
    q.set('m', m);
    void goto(`${resolve('/sugoroku')}?${q}`);
  };
  /** `focus`: what opened the level (‹ puts the focus back on it: Safari never focuses a tapped button). */
  const go = (l: Level, focus: string | null = null) => levels.go(l, focus);
  /** A clip's row (home's library card, the library's list). */
  const clipRow = (id: string) => `[data-en-clip="${CSS.escape(id)}"]`;
  const back = () => levels.back();
  /** フレーズ's ホームへ: the home tab, no level. */
  const home = () => (levels.reset(), (tab.current = 'home'));
  const nav = $derived({ onback: back, onclose: close, backTo: levels.under, closes });
</script>

<!-- the tabs' bar tool (each tab's own bar: ホーム, フレーズ, すごろく's menu and its loading bar) -->
{#snippet gear()}<NavButton kind="tool" icon="gear" label={s('settings')} sfx="open" data-en-gear onclick={() => go({ k: 'settings' }, '[data-en-gear]')} />{/snippet}

<Sheet bind:open tunes label={s('title')} variant="full" timed="english" name="english">
  <div class="en" lang={i18n.locale} data-english data-level={top?.k ?? tab.current} bind:this={el}>
    <div class="panel" id="en-panel" role={shownTab ? 'tabpanel' : undefined} aria-labelledby={shownTab ? `en-tab-${shownTab}` : undefined}>
      <!-- (keyed on its level: one pushed again while the last one still slides out is a new lesson, never that one back) -->
      <!-- (each box the key block's own child: a local transition plays only as its own block comes and goes, never
           from an {#if} nested under the key; nothing to show, the box is an empty hidden one) -->
      {#key lessonLvl}
        <div class="lvl" data-en-depth={clip ? lessonAt + 1 : undefined} hidden={!clip || covered} inert={!clip || covered} in:levelMotion={levels} out:levelMotion={levels}>
          {#if clip && lessonLvl}
            {#key clip.id}<Lesson {clip} {covered} {...nav} backTo={titleOf(levels.stack[lessonAt - 1] ?? null)} onphrases={() => go({ k: 'phrases' })} onshelf={() => go({ k: 'shelf' })} />{/key}
          {/if}
        </div>
      {/key}
      {#key top}
        <div class="lvl" data-en-depth={top?.k === 'lesson' ? undefined : levels.depth} hidden={top?.k === 'lesson'} in:levelMotion={levels} out:levelMotion={levels}>
          {#if top?.k !== 'lesson'}
            {#if top?.k === 'settings'}
              <Settings {...nav} />
            {:else if top?.k === 'shelf'}
              <Shelf {...nav} />
            {:else if top?.k === 'history'}
              <History bind:count={histCount} onopen={(key) => go({ k: 'play', key }, `[data-en-play="${key}"]`)} {...nav} />
            {:else if top?.k === 'play'}
              {@const key = top.key}
              <HistoryPlay {key} onagain={(id) => go({ k: 'lesson', id })} {...nav} />
            {:else if top?.k === 'library'}
              <Library bind:filter bind:col bind:count onopen={(id) => go({ k: 'lesson', id }, clipRow(id))} {...nav} />
            {:else if top?.k === 'phrases'}
              <Phrases title={s('tabPhrases')} onhome={home} {...nav} />
            {:else if tab.current === 'game'}
              <!-- 英語すごろく (lib/sugoroku): its own chunk; its title bar while it loads or failed -->
              <Lazy load={() => import('#lib/sugoroku/components/SugorokuMenu.svelte')}>
                {#snippet children(Game)}<Game active={open} title={s('title')} {closes} onclose={close} ontop={(v) => (gameTop = v)} onscreen={toBoard} tools={gear} />{/snippet}
                {#snippet bar()}<NavBar pad title={s('title')} {closes} onclose={close} trailing={gear} />{/snippet}
              </Lazy>
            {:else if tab.current === 'phrases'}
              <Phrases onhome={home} onclose={close} {closes} tools={gear} />
            {:else}
              <Home {closes} onopen={(id) => go({ k: 'lesson', id }, `[data-en-today="${CSS.escape(id)}"] [data-en-start], ${clipRow(id)}`)} onlibrary={() => go({ k: 'library' }, '[data-en-all]')} onhistory={(opener) => (tally('act:english.history.open'), go({ k: 'history' }, opener))} onshelf={() => (tally('act:english.shelf.open'), go({ k: 'shelf' }, '[data-en-shelf-entry]'))} onclose={close} tools={gear} />
            {/if}
          {/if}
        </div>
      {/key}
    </div>
    {#if shownTab}<TabBar items={TABS} value={shownTab} label={s('tabs')} attr="en-tab" panel="en-panel" scroller={() => box(0)?.querySelector('.sheet-scroll')} onpick={(k) => (tab.current = k)} />{/if}
  </div>
</Sheet>

<style>
  .en { position: relative; flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
  .panel { position: relative; flex: 1; min-height: 0; }
  .lvl { position: absolute; inset: 0; }
  .lvl[hidden] { display: none; }
</style>
