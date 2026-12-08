<script lang="ts">
  // A clip's lesson (docs/english.md "Lesson"): the player pinned on top, the watch card, the questions in order and
  // まとめ (its ふりかえり over the scenes to hear again, nothing recorded), never locked; ツール (StudySheet) and the
  // levels it opens (この動画のセリフと解説, セリフ) under the same player.
  // The place is kept on this phone (session.ts); `listen` rows carry the study time; failures go to english.fail.
  import { onDestroy, untrack } from 'svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';
  import NavBar from '#lib/components/ui/NavBar.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { count } from '#lib/sync/log.ts';
  import Player from './Player.svelte';
  import Controls from './Controls.svelte';
  import FlagSheet from './FlagSheet.svelte';
  import ClipPhrases from './ClipPhrases.svelte';
  import Transcript from './Transcript.svelte';
  import Scenes from './Scenes.svelte';
  import KeyedText from './KeyedText.svelte';
  import StudySheet from './StudySheet.svelte';
  import CatchRound from './CatchRound.svelte';
  import NavButton from '#lib/components/ui/NavButton.svelte';
  import { week } from '#lib/store/week.svelte.ts';
  import { videoFocus } from '#lib/sound/sound.svelte.ts';
  import { localDateAt } from '#lib/time/dates.ts';
  import { weekView, WEEK_TARGET } from '../progress.ts';
  import { TV_GM } from '#lib/contract/listen.ts';
  import type { CcMode, YtPlayer } from '../player.svelte.ts';
  import { againOf, answersOf, blank, dictate, heard, pick, reveal, review, settled, stepped, unansweredOf, type QState, type Review } from '../lesson.ts';
  import { choiceOrder, draw, historyOf, seedOf } from '../draw.ts';
  import { newActive, sent, tick, touched, type Active } from '../active.ts';
  import { loadSaved, partWay, save } from '../session.ts';
  import { bankNow, loadBank } from '../data.ts';
  import { harderOn, scenesOn, setScenes } from '../prefs.ts';
  import { reloadOnRepeat } from '#lib/ui-state/reload.ts';
  import { tapGuard } from '#lib/ui-state/tapGuard.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import { online } from '#lib/ui-state/online.svelte.ts';
  import { keyboardInset } from '#lib/components/ui/keyboardInset.svelte.ts';
  import { log } from '#lib/sync/log.ts';
  import { clock, durText, s } from '../i18n.ts';
  import type { ClipMeta } from '../catalog.ts';
  import type { Bank, Question } from '../types.ts';
  import type { LocalDate, Who } from '#lib/types.ts';

  interface Props {
    clip: ClipMeta;
    onback: () => void;
    onclose: () => void;
    /** まとめ's 聞けたセリフを見る / offline's フレーズを練習する: a level pushed over this one (its ‹ back here). */
    onphrases?: () => void;
    onshelf?: () => void;
    /** A level pushed over it: kept mounted unseen, the clip paused and the place kept (as leaving does). */
    covered?: boolean;
    /** The level below's title (‹'s name) and what ✕ closes, for VoiceOver. */
    backTo?: string;
    closes?: string;
  }
  let { clip, onback, onclose, onphrases, onshelf, covered = false, backTo, closes }: Props = $props();

  const who: Who = untrack(() => week.model?.me ?? 'A');
  /** This lesson's clip, as mounted ({#key id}: one clip per instance): what the leaving save and row are of, the
   *  parent's `clip` gone by the time onDestroy runs. */
  const id = untrack(() => clip.id);
  const v = untrack(() => clip.v);
  const saved = untrack(() => loadSaved(who, id, v));
  /** This play: its number (1 + the plays finished), its seed, its questions (draw.ts: a play left part-way keeps its
   *  own ids; a finished one, at まとめ, draws the next). A saved place is of this very bank (its version). */
  const past = untrack(() => historyOf(week.model?.state.listen ?? [], who, id));
  const resume = partWay(saved) && saved!.st.length === saved!.ids.length;
  const play = past.plays + 1;
  const seed = untrack(() => seedOf(who, id, play));
  let qs = $state.raw<Question[]>([]);
  /** The whole bank, once in (この動画のセリフと解説). */
  let full = $state.raw<Bank | null>(null);
  /** 場面のあらすじ, when the bank has them, and its strip shown (this phone's). */
  const scenes = $derived(full?.scenes?.length ? full.scenes : null);
  const beats = $derived(full?.beats?.length ? full.beats : undefined);
  let showScenes = $state(scenesOn());
  const toggleScenes = () => setScenes((showScenes = !showScenes));
  const len = $derived(qs.length);
  /** The bank: 'ready' once drawn. */
  let bank = $state<'loading' | 'failed' | 'ready'>('loading');
  let fails = 0;
  /** −1 the watch card, a question's index, len まとめ. */
  let at = $state(resume ? saved!.at : -1);
  let st = $state<QState[]>([]);
  function begin(c: Bank): void {
    qs = resume ? saved!.ids.flatMap((id) => c.questions.filter((q) => q.id === id)) : draw(c, past.seen, play, seed, { harder: harderOn() });
    st = resume && qs.length === saved!.ids.length ? saved!.st : qs.map(blank);
    if (resume && qs.length !== saved!.ids.length) at = -1;
    full = c;
    bank = 'ready';
  }
  function fetchBank(): void {
    bank = 'loading';
    loadBank(clip).then(begin, async () => {
      // a second failure: the file gone (a deploy since this page loaded) reloads into the newer build
      if (await reloadOnRepeat(fails++)) return;
      bank = 'failed';
    });
  }
  untrack(() => {
    const now = bankNow(clip);
    if (now) begin(now);
    else fetchBank();
  });
  /** The day this play's まとめ wrote its row (a resumed play is one not finished: none yet). */
  let sentDay = $state<LocalDate | null>(null);
  let act: Active = newActive(saved?.unsent ?? 0, resume ? saved!.perQ : {});
  let player = $state<YtPlayer>();
  let watched = $state(false);
  /** The clip played (▶ 全部見る, or to its end): its button says もう一度見る. 質問へ is the primary either way (the
   *  review 11-24: lessons were left on this card, before any question, a minute or two into a 3–5 min clip). */
  const played = $derived(watched || player?.state === 'ended');
  /** Nothing to play (the player's offline note or its unavailable one in the video's place): ▶ 全部見る sunk. */
  const noPlay = $derived(player ? player.state === 'error' : !online.current);
  let flagQ = $state<number | null>(null);
  let flagOpen = $state(false);
  let tools = $state(false);
  let sceneList = $state(false);
  /** 字幕 chosen (the chip or ツール), counted once a lesson (the log's act:english.cc). */
  let ccTold = false;
  function captions(m: CcMode): void {
    if (!player) return;
    player.setCaptions(m);
    if (m !== 'off' && !ccTold) (ccTold = true), count('act:english.cc');
  }
  let body: HTMLElement | undefined = $state();
  /** A level open over the lesson's place (kept): この動画のセリフと解説, or セリフ when the bank has transcript lines. */
  type Level = false | 'phrases' | 'lines';
  let study = $state<Level>(false);
  const toStudy = (on: Level) => ((study = on), body?.scrollTo({ top: 0 }));

  /** ふりかえり from まとめ (lesson.ts Review): its own state while `at` stays at まとめ, never `st`: nothing recorded,
   *  まとめ's list, the saved place and the timing as they were. `reviewed` once stepped through to its end. */
  let rv = $state.raw<Review | null>(null);
  let reviewed = $state(false);
  /** The question on the card: the play's at `at`, or ふりかえり's step. */
  const qi = $derived(rv ? rv.of[rv.at] : at >= 0 && at < len ? at : -1);
  const q = $derived<Question | null>(qi >= 0 ? (qs[qi] ?? null) : null);
  /** The card's place (its key, 訳を見る's): a question's index, or ふりかえり's step. */
  const place = $derived(rv ? `r${rv.at}` : String(at));
  /** まとめ (the bank in: till then a place past the watch card is its loading card). */
  const end = $derived(bank === 'ready' && at === len);
  /** まとめ's payoff: this week's days with the one just earned (the row its arrival sent). */
  const wk = $derived(end ? weekView(week.model?.state.listen ?? [], who, localDateAt(week.model?.now ?? Date.now()), '').days : 0);
  /** 場面のあらすじ's line: on the watch card, at まとめ and in a level, never on a question, nor with nothing to play. */
  const strip = $derived(showScenes && !noPlay && (at === -1 || (end && !rv) || !!study));
  const cur = $derived(q ? (rv ? rv.st[rv.at] : st[at]) : null);
  /** The card's state settled: the play's, or ふりかえり's own. */
  const setCur = (x: QState) => (rv ? (rv = settled(rv, x)) : (st[at] = x));
  const dayNow = () => localDateAt(week.model?.now ?? Date.now());

  function keep(): void {
    if (bank !== 'ready') return;
    save(who, id, { v, ids: qs.map((x) => x.id), at, st: $state.snapshot(st), unsent: act.unsent, perQ: act.perQ, sent: sentDay, t: Date.now() });
  }
  $effect(() => {
    void at;
    void JSON.stringify(st);
    void sentDay;
    void bank;
    untrack(keep);
  });

  // the active clock: a tick a second (and on each input), what's on screen with it
  const now = () => ({ playing: player?.state === 'playing', visible: document.visibilityState === 'visible', q: !study && at >= 0 && at < len ? at : null });
  const timer = setInterval(() => (act = tick(act, performance.now(), now())), 1000);
  function input() {
    act = touched(tick(act, performance.now(), now()), performance.now());
  }

  /** A `listen` row of this clip: finished (まとめ) or the minutes of one left part-way. */
  function writeRow(finished: boolean): void {
    act = tick(act, performance.now(), now());
    const ms = Math.round(Math.min(act.unsent, 3_600_000));
    const g = `tv${Date.now().toString(36).slice(-6)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
    // (the answers in a finished play's rows only up to its まとめ: a later one would read as the next play's, draw.ts historyOf)
    week.send('listen', { d: dayNow(), g, gm: TV_GM, u: id, ms, ...(finished && { f: 1 }), r: finished || !sentDay ? answersOf(qs, st) : [] });
    act = sent(act);
    keep();
  }
  /** Leaving (‹, ✕, the phone put away): a row for a minute or more not yet sent. */
  function leaving(): void {
    act = tick(act, performance.now(), now());
    if (act.unsent >= 60_000) writeRow(false);
    else keep();
  }
  // the clip has the floor: the island's sound paused, iOS's session 'playback' so the silent switch doesn't mute it
  videoFocus(true);
  // put away (an app switch, the lock): the clip paused, or the 'playback' session plays it on the lock screen
  const away = () => (player?.pause(), leaving());
  const onHidden = () => document.visibilityState === 'hidden' && away();
  document.addEventListener('visibilitychange', onHidden);
  addEventListener('pagehide', away);
  // covered by a level (聞けたセリフ, フレーズ): the clip paused, the place and the time so far kept, as leaving does
  $effect(() => {
    if (covered) untrack(() => (player?.pause(), leaving()));
  });
  onDestroy(() => {
    videoFocus(false);
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onHidden);
    removeEventListener('pagehide', away);
    player?.pause();
    leaving();
  });

  function go(n: number): void {
    rv = null;
    at = Math.max(-1, bank === 'ready' ? Math.min(len, n) : Math.min(0, n));
    player?.pause();
    body?.scrollTo({ top: 0 });
    // まとめ reached: the play's row (once; もう一度 the same day is a play of its own and writes its own). Only with the
    // bank in: before (loading, or failed) `len` is 0, so 質問へ's at 0 would read as まとめ
    if (bank === 'ready' && at === len && !sentDay) {
      sentDay = dayNow();
      writeRow(true);
    }
  }
  /** ふりかえる: まとめ's scenes to hear again, on the question card, with fresh picks (choices in another order). */
  function toReview(): void {
    count('act:english.review.start');
    rv = review(again);
    turned();
  }
  /** ふりかえり's 前へ / 次へ; past either end back at まとめ (its last step's まとめに戻る: reviewed). */
  function rvGo(by: -1 | 1): void {
    if (!rv) return;
    const next = stepped(rv, by);
    if (!next && by === 1) (reviewed = true), count('act:english.review.done');
    rv = next;
    turned();
  }
  const turned = () => (player?.pause(), body?.scrollTo({ top: 0 }));
  const seg = (x: Question) => player?.play(x.seg[0], x.seg[1]);
  /** What the learner just did on this card ('reveal' or 'nudge'), so only that scrolls into view, not a card come
   *  back to. On an iPhone the notes sit under the choices, below the fold: they're brought up, the ○ row on top (a
   *  dictation's: the notes'). The nudge only as far as it takes: the question and its choices stay for the retry. */
  let fresh = $state<'reveal' | 'nudge' | null>(null);
  const intoView = (el: HTMLElement, what: 'reveal' | 'nudge') => {
    if (fresh !== what) return;
    fresh = null;
    const to = what === 'reveal' ? (el.parentElement?.querySelector<HTMLElement>('[data-ans]') ?? el) : el;
    requestAnimationFrame(() => to.scrollIntoView({ behavior: 'smooth', block: what === 'nudge' ? 'nearest' : 'start' }));
  };

  function choose(i: number): void {
    if (!q || !cur) return;
    const r = pick(q, cur, i);
    fresh = r.st.r ? 'reveal' : r.replay ? 'nudge' : null;
    setCur(r.st);
    if (r.replay) seg(q);
    // a predict's continuation, heard once it's settled
    else if (r.st.r) heardThen(q);
  }
  /** 答えを見る after a miss: settled, so a predict's continuation plays too. */
  function showAnswer(): void {
    if (!q || !cur) return;
    fresh = 'reveal';
    setCur(reveal(cur));
    heardThen(q);
  }
  const heardThen = (x: Question) => x.then && player?.play(x.then[0], x.then[1]);
  /** 答える (or Return): the typed words checked, and the field let go (the keyboard down: its hidden 前へ / 次へ back). */
  function answerTyped(form: HTMLFormElement): void {
    if (!q || !cur) return;
    fresh = 'reveal';
    setCur(dictate(q, cur, typed));
    (form.querySelector('input') as HTMLInputElement | null)?.blur();
  }

  // the embed's failures and a play that doesn't start (the first a lesson: iOS asks a tap on the video once), logged
  let stuckTold = false;
  $effect(() => {
    const p = player;
    if (!p) return;
    const on = navigator.onLine;
    if (p.state === 'error') untrack(() => log('english.fail', { what: p.error === null ? 'hello' : 'embed', clip: id, ...(p.error !== null && { code: p.error }), on }, 2));
    else if (p.stuck && !stuckTold) (stuckTold = true), untrack(() => log('english.fail', { what: 'stuck', clip: id, on }, 1));
  });
  let typed = $state('');
  $effect(() => {
    typed = untrack(() => cur?.typed ?? '');
    void place;
  });
  const head = (x: QState) => {
    const r = x.r!;
    if (r.k !== 'dict') return r.k === 'first' ? s('first') : r.k === 'second' ? s('second') : s('shown');
    // never a 0 (docs/english.md "A miss"): no word heard reads as the answer shown
    const h = heard(r);
    return h.hit ? s('heardWords', h) : s('shown');
  };
  const again = $derived(end ? againOf(qs, st) : []);
  /** At まとめ, the questions left unanswered: a line of their own (not scenes to hear again; the row keeps none). */
  const unanswered = $derived(end ? unansweredOf(qs, st) : 0);
  /** At まとめ, the foot's ふりかえる: scenes to hear again, not yet stepped through (else the foot's おわる). */
  const toLook = $derived(!rv && again.length > 0 && !reviewed);
  /** おわる, leaving as the ‹ does (to what opened the lesson). */
  const leave = () => (count('act:english.end.leave'), onback());
  /** The foot's おわる comes up in まとめへ's (まとめに戻る's) slot: a tap carried over from it is turned away for 600 ms
   *  (ui-state/tapGuard.ts), that button only. `armed` once the window is past (its sound then; the e2e waits on it). */
  const doneGuard = tapGuard(600);
  let armed = $state(false);
  const arrive = () =>
    untrack(() => {
      doneGuard.arm(performance.now());
      armed = false;
      const t = setTimeout(() => (armed = true), doneGuard.ms);
      return () => clearTimeout(t);
    });
  /** 訳を見る: the question's Japanese, hidden till tapped, then shown on every card for the rest of this lesson (the
   *  review 11-24: a tap a card was friction for an A2 reader), always at the reveal; a listening item's choices' too (a
   *  form item's never before answering: it would answer it). Nothing recorded. */
  let jaAll = $state(false);
  const FORM = new Set<Question['skill']>(['marker', 'phrase', 'sound', 'dict']);
  /** A meaning item's choices in Japanese first, their English under them once answered (the owner 11-28: "the
   *  questions were vague and hard to answer correctly"; first-try gist ~50 %, pragma ~33 % with English choices: what
   *  was missed was reading three English readings of a scene, not hearing it). */
  const MEANING = new Set<Question['skill']>(['gist', 'infer', 'pragma', 'attitude', 'who', 'humor']);
  const jaOn = $derived(!!cur?.r || jaAll);
  const jaFirst = $derived(!!q?.choicesJa && MEANING.has(q.skill));
  /** The choices' Japanese 訳を見る shows (a listening item's: not a form one's, nor a meaning one's, already in it). */
  const choiceJa = $derived(!!q?.choicesJa && !FORM.has(q.skill) && !jaFirst);
  /** まとめ's 今日のフレーズ: the `use` of the first scene to hear again, else of the first phrase item (else the first
   *  item's), as its English and its Japanese (the note's「English（日本語）」). */
  const today = $derived.by(() => {
    if (!end) return null;
    const x = qs[again[0] ?? qs.findIndex((y) => y.skill === 'phrase')] ?? qs[0];
    if (!x?.use) return null;
    const [en, ja] = x.use.split('（');
    return { en: en.trim(), ja: ja?.replace(/）\s*$/, '') ?? '' };
  });
  /** An again row's words: the line heard there (the key words' stars dropped), else the phrase to use. */
  const phrase = (x: Question) => x.line?.replaceAll('*', '') ?? x.use.split('（')[0];
  /** A segment as the sheet says it, m:ss in whole seconds (57.3–63.45 → 0:57〜1:04), as the player's clock. */
  const span = (x: Question) => ({ from: clock(Math.floor(x.seg[0])), to: clock(Math.ceil(x.seg[1])) });
  const flag = (i: number | null) => ((flagQ = i), (flagOpen = true));
  /** ツール's rows. What one opens is a level below ツール: its ‹ goes back to ツール (one level, as 図鑑's to 設定). */
  let viaTools = $state(false);
  const fromTools = (to: 'scenes' | 'lines' | 'phrases' | 'flag') => ((viaTools = true), to === 'scenes' ? (sceneList = true) : to === 'flag' ? flag(null) : toStudy(to));
  const toTools = () => ((viaTools = false), (tools = true));
  // closed by ✕ (or opened from elsewhere next time): no way back to ツール
  $effect(() => {
    if (!sceneList && !flagOpen && !study) untrack(() => (viaTools = false));
  });
  /** A level's ‹: back to where it was opened, the lesson's card or ツール. */
  const studyBack = () => (toStudy(false), viaTools && toTools());
</script>

<section class="screen" role="presentation" data-en-lesson={clip.id} data-en-at={at} onpointerdown={input} onkeydown={input}>
  <div class="top">
    {#if study}<NavBar pad title={study === 'lines' ? s('transcript') : s('phrases')} onback={studyBack} backTo={viaTools ? s('tools') : clip.title} {onclose} {closes} />
    {:else}<NavBar pad title={clip.title} {onback} {backTo} {onclose} {closes} {trailing} />{/if}
  </div>
  {#snippet trailing()}
    <NavButton kind="tool" icon="list" label={s('tools')} sfx="open" popup data-en-tools onclick={() => (tools = true)} />
  {/snippet}
  <Player video={clip.video} title={clip.title} bind:player />
  {#if scenes}<Scenes {scenes} {beats} {strip} bind:open={sceneList} onback={viaTools ? toTools : null} time={player?.time ?? 0} onplay={(t) => player?.play(t, null)} />{/if}
  <Controls {player} oncc={captions} compact={!!q && !study} />
  <div class="body sheet-scroll" bind:this={body}>
    {#if study && full}
      {#if study === 'lines' && full.lines}
        <Transcript lines={full.lines} time={player?.time ?? 0} onplay={(t) => player?.play(t, null)} />
      {:else}
        <ClipPhrases clip={full} onplay={(from, to) => player?.play(from, to)} />
      {/if}
    {:else if at === -1 && !study}
      <article class="card pad" data-en-watch>
        <p class="lead"><b>{s('watchHead')}</b><span class="meta"><Phrases text={s('watchNote')} /></span></p>
        <button type="button" class="btn paper" aria-disabled={noPlay || undefined} data-sfx="tick" data-en-watch-all onclick={() => !noPlay && ((watched = true), player?.play(0, null))}>
          <Icon name="play" />{played ? s('watchAgain') : s('watchAll', { dur: durText(clip.dur) })}
        </button>
        {#if noPlay && onphrases}<p class="meta" data-en-offline-lesson><Phrases text={s('offlineLesson')} /></p>
          <button type="button" class="prow" data-sfx="page" data-en-offline-phrases onclick={onphrases}><span class="prl">{s('offlinePhrases')}</span><Icon name="chevron-right" size={18} /></button>{/if}
      </article>
    {:else if bank === 'failed'}
      <LoadError text={navigator.onLine ? s('bankFailed') : s('bankOffline')} onretry={fetchBank} data-en-bank="failed" />
    {:else if bank === 'loading'}
      <article class="card pad" data-en-bank="loading" aria-live="polite"><p class="meta">{s('loading')}</p></article>
    {:else if q && cur}
      {#key place}
        <article class="card pad q" data-en-q={rv ? undefined : at} data-en-rv={rv?.at} data-en-qid={q.id} data-result={cur.r?.k ?? 'open'}>
          {#if rv}<p class="meta">{s('rvMeta', { i: rv.at + 1, n: rv.of.length, type: s(`skill.${q.skill}`) })}</p>
            {#if !cur.r}<p class="meta" data-en-rv-note><Phrases text={s('rvNote')} /></p>{/if}
          {:else}<p class="meta">{s('qMeta', { i: at + 1, n: len, type: s(`skill.${q.skill}`) })}{#if q.level === 'C2'}{' '}<span class="tag hard" data-en-hard-tag>{s('hardTag')}</span>{/if}</p>{/if}
          <p class="stem" lang="en"><b><KeyedText text={q.stem} /></b></p>
          {#if jaOn && q.ja}<p class="meta" tabindex="-1" data-en-stem-ja {@attach (el) => untrack(() => jaAll && !cur.r && el.focus({ preventScroll: true }))}>{q.ja}</p>
          {:else if !jaOn && (q.ja || choiceJa)}
            <button type="button" class="text-link ja" aria-label={s(q.ja && choiceJa ? 'jaShowBoth' : q.ja ? 'jaShowStem' : 'jaShowChoices')} data-sfx="tick" data-en-ja-show onclick={() => (jaAll = true)}>{s('jaShow')}</button>
          {/if}
          {#if !rv && at === 0 && q.choices && !cur.r && !cur.miss}<p class="meta" data-en-howto><Phrases text={s('howTo')} /></p>{/if}
          <button type="button" class="btn small hear" class:sky={!cur.r && !noPlay} class:paper={!!cur.r || noPlay} aria-disabled={noPlay || undefined} data-sfx="tick" data-en-hear onclick={() => seg(q)}><Icon name="play" size={18} />{s('hear')}</button>
          {#if q.choices}
            <div class="choices">
              {#each choiceOrder(q, rv ? `${seed}:rv` : seed) as i (i)}{@const c = q.choices[i]}{@const ja = cur.r || (jaAll && choiceJa) ? q.choicesJa?.[i] : undefined}
                <button type="button" class="prow choice" class:ans={!!cur.r && i === q.a} class:tried={!cur.r && cur.miss > 0 && i === cur.pick} lang={jaFirst ? 'ja' : 'en'} data-sfx="tick" data-choice={i} data-ans={(!!cur.r && i === q.a) || undefined}
                  data-en-ja-first={jaFirst || undefined} aria-disabled={!!cur.r || undefined} onclick={() => !cur.r && choose(i)}>
                  {#if jaFirst}<span class="prl">{q.choicesJa?.[i]}{#if cur.r}<small lang="en" data-en-choice-en>{c}</small>{/if}</span>
                  {:else}<span class="prl">{c}{#if ja}<small lang="ja" data-en-choice-ja>{ja}</small>{/if}</span>{/if}</button>
              {/each}
            </div>
          {:else}
            <!-- (field + 答える kept above the keyboard together: ui/keyboardInset.svelte.ts) -->
            <!-- (Return answers too; answered, the field lets go: the keyboard down, 前へ / 次へ back) -->
            <form class="dict" data-kb-scroll onsubmit={(e) => (e.preventDefault(), answerTyped(e.currentTarget))}>
              <input type="text" class="input" bind:value={typed} placeholder={s('typeHere')} autocapitalize="off" autocomplete="off" spellcheck="false" enterkeyhint="done" lang="en" data-en-dict />
              <button type="submit" class="btn small" class:paper={!typed.trim()} data-sfx="tick" data-en-dict-go>{cur.r ? s('answerAgain') : s('answer')}</button>
            </form>
          {/if}
          {#if !cur.r && cur.miss === 1}
            <div class="nudge" data-en-nudge {@attach (el) => untrack(() => intoView(el, 'nudge'))}><p><Phrases text={s('nudge')} /></p><p class="meta">{q.cue}</p>
              <button type="button" class="text-link" data-sfx="tick" data-en-show onclick={showAnswer}>{s('showAnswer')}</button></div>
          {/if}
          {#if cur.r}
            <div class="reveal" data-en-reveal={cur.r.k} {@attach (el) => untrack(() => intoView(el, 'reveal'))}>
              <p class="rhead">{head(cur)}</p>
              {#if cur.r.k === 'dict'}<p class="words" lang="en">{#each cur.r.words as w, i (i)}<span class:hit={w.hit} class:gap={!w.hit}>{w.w}</span>{' '}{/each}</p>{/if}
              {#if q.line}<p class="line" lang="en"><KeyedText text={q.line} /></p>{/if}
              <dl class="why"><dt>{s('mean')}</dt><dd>{q.mean}</dd></dl>
              <p class="phrase"><b>{s('use')}</b> <span lang="en">{q.use}</span></p>
              <!-- the deeper notes (言っていること, 迷いやすい点) one tap away, a miss too: 意味 and the phrase are what a card
                   says (the owner 11-28 read too much and kept too little); the same card whatever the pick -->
              <details class="more" data-en-more>
                <summary data-sfx="tick">{s('details')}<Icon name="chevron-down" size={16} /></summary>
                <dl class="why">
                  <dt>{s('said')}</dt><dd data-en-said>{q.said}</dd>
                  <dt>{s('trap')}</dt><dd>{q.trap}</dd>
                </dl>
              </details>
            </div>
          {/if}
          <button type="button" class="quiet flag" aria-label={s('flagQRow')} data-sfx="open" data-en-flag={qi} onclick={() => flag(qi)}><Icon name="flag" size={14} />{s('flag')}</button>
        </article>
      {/key}
    {:else}
      <!-- 聞き取りチャレンジ (CatchRound: the clip's caption-checked lines, on this player) over まとめ -->
      {#if full && !rv}<CatchRound bank={full} title={clip.title} {player} drawn={new Set(qs.map((x) => x.id))} {seed} {who} today={dayNow()} {onshelf} />{/if}
      <article class="card pad" data-en-end>
        <p class="lead"><b>{s('endHead')}</b><span class="meta"><Phrases text={s('endDone')} /></span></p>
        {#if wk > 0}<p class="wk" data-en-end-week={wk}><span class="dots" aria-hidden="true">{#each { length: WEEK_TARGET } as _, i (i)}<i class:on={i < wk}></i>{/each}</span>{wk >= WEEK_TARGET ? s('endWeekMet', { k: wk }) : s('endWeek', { k: wk })}</p>{/if}
        {#if today}<p class="phrase today" data-en-phrase-today><b>{s('todayPhrase')}</b><span lang="en" data-en-phrase-today-en>{today.en}</span>{#if today.ja}<small data-en-phrase-today-ja>{today.ja}</small>{/if}</p>{/if}
        {#if again.length}
          <p class="meta" data-en-again-note><Phrases text={reviewed ? s('endAgain') : s('endReviewNote', { n: again.length })} /></p>
          <ul class="again">
            {#each again as i (i)}
              <li><button type="button" class="prow seg" data-sfx="tick" data-en-again={i} onclick={() => seg(qs[i])}>
                <span class="at"><Icon name="play" size={16} />{s('seg', span(qs[i]))}</span><span class="ph" lang="en">{phrase(qs[i])}</span></button></li>
            {/each}
          </ul>
          {#if reviewed}<button type="button" class="btn small paper" data-sfx="page" data-en-reviewed onclick={toReview}>{s('endReviewed')}</button>{/if}
        {:else if !unanswered}<p data-en-all-first><Phrases text={s('endAll')} /></p>{/if}
        {#if unanswered}<p class="meta" data-en-unanswered={unanswered}><Phrases text={s('endUnanswered', { n: unanswered })} /></p>{/if}
        <button type="button" class="btn small paper" data-sfx="tick" data-en-rewatch onclick={() => player?.play(0, null)}><Icon name="play" size={18} />{s('endWatch')}</button>
        <button type="button" class="prow" data-sfx="open" data-en-end-phrases onclick={() => toStudy('phrases')}>
          <span class="prl">{s('phrases')}</span><Icon name="chevron-right" size={18} />
        </button>
        <!-- while the foot is ふりかえる: leaving on purpose, below everything (then the foot's おわる) -->
        {#if toLook}<button type="button" class="btn paper leave" data-sfx="back" data-en-done onclick={leave}>{s('endLeave')}</button>{/if}
      </article>
    {/if}
    {#if !study && !rv && (at === -1 || end)}<p class="credit">{s('credit', { credit: clip.credit })}</p>{/if}
  </div>
  <!-- (the keyboard up: 前へ / 次へ hidden, the room above it the question's) -->
  <!-- (まとめへ's slot is ふりかえる, then おわる: that one turns a carried-over tap away, so a double tap stays here) -->
  <div class="foot" class:off={study || keyboardInset.current.open}>
    {#if at === -1}
      <button type="button" class="btn" data-sfx="page" data-en-to-q onclick={() => go(0)}>{s('toQuestions')}<Icon name="chevron-right" /></button>
    {:else if rv}
      <button type="button" class="btn paper" data-sfx="back" data-en-prev onclick={() => rvGo(-1)}><Icon name="back" />{s('prev')}</button>
      <button type="button" class="btn" class:paper={!cur?.r} data-sfx="page" data-en-rv-next onclick={() => rvGo(1)}>{rv.at === rv.of.length - 1 ? s('rvBack') : s('next')}<Icon name="chevron-right" /></button>
    {:else}
      <button type="button" class="btn paper" data-sfx="back" data-en-prev onclick={() => go(at - 1)}><Icon name="back" />{s('prev')}</button>
      {#if bank !== 'ready'}
        <span class="btn-gap"></span>
      {:else if at < len}
        <button type="button" class="btn" class:paper={!cur?.r} data-sfx="page" data-en-next onclick={() => go(at + 1)}>{at === len - 1 ? s('toEnd') : s('next')}<Icon name="chevron-right" /></button>
      {:else if toLook}
        <button type="button" class="btn wide" data-sfx="page" data-en-review onclick={toReview}>{s('endReview', { n: again.length })}</button>
      {:else}
        <button type="button" class="btn" data-sfx={armed ? 'back' : 'none'} data-en-done data-en-armed={armed ? '' : undefined} {@attach arrive}
          onpointerdown={() => doneGuard.down(performance.now())} onpointercancel={() => doneGuard.down(null)}
          onclick={() => doneGuard.ok(performance.now()) && leave()}>{s('endLeave')}</button>
      {/if}
    {/if}
  </div>
</section>
<StudySheet bind:open={tools} {player} onmode={captions} scenes={scenes ? { on: showScenes, toggle: toggleScenes } : undefined} lines={!!full?.lines?.length} ongo={fromTools} credit={clip.credit} />
<FlagSheet bind:open={flagOpen} {clip} q={flagQ === null ? null : (qs[flagQ] ?? null)} n={flagQ} time={() => (player ? player.now() : null)} onback={viaTools && flagQ === null ? toTools : null} />

<style>
  .screen { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--surface); }
  .top { flex: none; background-color: var(--surface); }
  .body { display: flex; flex-direction: column; gap: 10px; padding: 12px calc(12px + var(--safe-right)) 16px calc(12px + var(--safe-left)); scrollbar-width: none; }
  .card { position: relative; flex: none; display: grid; gap: 8px; }
  .card p { margin: 0; }
  .meta { font-size: var(--fs-s); color: var(--text-soft); }
  .tag.hard { padding: 0 7px; margin-left: 2px; }
  .lead b { display: block; }
  .wk { margin: 0; display: flex; align-items: center; gap: 8px; font-weight: 700; }
  .wk .dots { display: inline-flex; gap: 4px; }
  .wk i { width: 14px; height: 14px; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--edge); }
  .wk i.on { background: var(--c-leaf); box-shadow: inset 0 0 0 2px var(--c-leaf-edge); }
  .stem { font-size: var(--fs-body); line-height: 1.45; }
  /* a question card: as tight as it reads, so the choices and ⚑ are above the fold (393×852 all; 375×667 two at least) */
  .q, .dict { gap: 6px; }
  .dict { display: grid; }
  /* 訳を見る: the kit's text link under the stem, a line's height drawn, its hit 44 all the same */
  .text-link.ja { justify-self: start; margin: -12px 0 -12px -4px; }
  [data-en-stem-ja]:focus { outline: none; }
  .hear:not(.paper) { width: 100%; justify-self: stretch; justify-content: center; }
  /* ⚑ at the card's foot: quiet, out of the way of the stem and the choices */
  .quiet.flag { justify-self: end; display: inline-flex; align-items: center; gap: 3px; margin: -4px -4px -8px 0; padding: 0 8px; font: 700 var(--fs-s)/1 var(--font-ui); }
  .btn { margin: 0; }
  .btn.small { justify-self: start; display: inline-flex; gap: 6px; align-items: center; }
  .choices { display: grid; gap: 6px; }
  .choice[aria-disabled='true'] { cursor: default; }
  .choice.tried { opacity: 0.5; }
  .choice.ans { box-shadow: inset 0 0 0 2.5px var(--c-leaf), var(--sh-ctl); }
  .choice.ans .prl::before { content: '○ '; color: var(--leaf-text); font-weight: 700; }
  .nudge { display: grid; gap: 4px; padding: 10px 12px; border-radius: var(--r-row); background: color-mix(in srgb, var(--c-sky) 22%, var(--card)); color: var(--text); }
  .nudge .meta { color: inherit; }
  .nudge .text-link { justify-self: start; }
  .reveal, .nudge, .choice { scroll-margin-top: 8px; }
  /* the answer: the kit's ok card */
  .reveal { display: grid; gap: 6px; padding: 12px; border-radius: var(--r-row); background: var(--ok-bg); box-shadow: inset 0 0 0 2px var(--ok-edge); color: var(--text); }
  .rhead { font: 700 var(--fs-body)/1.3 var(--font-ui); color: var(--leaf-text); }
  .line { font-style: italic; }
  .words .hit { text-decoration: underline 2px var(--c-leaf); text-underline-offset: 3px; }
  .words .gap { color: var(--leaf-text); font-weight: 700; }
  .why { margin: 0; display: grid; gap: 2px; font-size: var(--fs-body); }
  .why dt { font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
  .why dd { margin: 0 0 4px; }
  .phrase { padding: 8px 10px; border-radius: var(--r-row); background: var(--card); font-size: var(--fs-body); }
  .today { display: grid; gap: 2px; }
  .today small { font-size: var(--fs-s); color: var(--text-soft); }
  .phrase b { font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); margin-right: 4px; }
  .more summary { display: flex; align-items: center; gap: 4px; min-height: var(--hit); margin: -6px 0; list-style: none; cursor: pointer;
    font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); -webkit-tap-highlight-color: transparent; }
  .more summary::-webkit-details-marker { display: none; }
  .more[open] summary :global(svg) { rotate: 180deg; }
  .more[open] .why { margin-top: 6px; }
  .again { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .seg { flex-wrap: wrap; gap: 2px 10px; min-height: 44px; padding: 8px 14px; font-weight: 700; }
  .at { display: inline-flex; align-items: center; gap: 6px; }
  .ph { color: var(--text-soft); font-size: var(--fs-s); }
  .prow :global(svg) { flex: none; color: var(--text-soft); }
  .credit { margin: 4px 4px 0; font-size: var(--fs-s); color: var(--text-soft); }
  .leave { margin-top: 6px; }
  .foot { flex: none; display: flex; gap: 10px; padding: 10px calc(12px + var(--safe-right)) calc(var(--safe-bottom) + 10px) calc(12px + var(--safe-left)); background: var(--surface); }
  .foot .btn, .foot .btn-gap { flex: 1; }
  /* まとめ's long label (ふりかえる（6場面）) on one line: their half the wider, 前へ the narrower */
  .foot .btn.wide { flex: 1.7; white-space: nowrap; padding-inline: 8px; }
  .foot.off { display: none; }
  @media (max-height: 700px) {
    .body { padding-top: 8px; }
    .choice { min-height: 46px; }
  }
</style>
