<script lang="ts">
  // 共有's sheet (docs/sharing.md "The 共有 page"), its own chunk with its strings: one page for every share of every kind,
  // the menu's 共有 tile's page of its own, or a paper sheet over the page it came from (りょこう's disc, トレイル's;
  // shares/open.svelte.ts). Two levels (ui-state/levels.svelte.ts): the list (a lead, 新しい共有, the live shares a card
  // each, the ended ones under a fold) and the new share (NewShare: the kind, the name, the expiry). At the top, small: the friends' reads today against the day's budget
  // (今日の閲覧 n / 5000). A card: the kind, its name (the audience), what it shows, who made it and until when, then its
  // views (tapped: its visits); ⋯: 共有… · コピー · 期限を変更 · 名前を変更 · 無効にする (an ended one: 期限を変更,
  // and 有効にする while it hasn't expired; 削除). Made, a share's card shows 共有… (the system's share sheet, else the
  // clipboard) and コピー. 無効にする and 削除 act at once, 取り消す on the banner (the kit's delete rule: a 削除 held
  // till the banner ends, api.ts delHeld); the ended fold's 終了した共有を全部削除 asks first (bulk). A calendar's link
  // deleted, never its calendar. Online only (the relay's
  // actions, never queued): offline says so, with もう一度. Anyone paired, the guest too (docs/decisions.md). Read again
  // at each opening (not kept: a closed sheet holds nothing).
  import { tick, untrack } from 'svelte';
  import '#lib/i18n/share.ts';
  import { SHARE_LABEL_MAX, SHARE_PRESETS, shareState, shareUrl, type ShareKind, type SharePreset, type ShareRow, type ShareToday, type ShareVisit } from '#lib/contract/share.ts';
  import { clockAt, localDateAt } from '#lib/time/dates.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { shortDay, untilDate } from '#lib/i18n/format.ts';
  import { toasts, undoBanner } from '#lib/ui-state/toast.svelte.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { villagerNameOf } from '#lib/ui-state/viewer.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { online } from '#lib/ui-state/online.svelte.ts';
  import { NavLevels, levelMotion } from '#lib/ui-state/levels.svelte.ts';
  import Sheet from '../ui/Sheet.svelte';
  import ConfirmSheet from '../ui/ConfirmSheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import ActionSheet, { type Action } from '../ui/ActionSheet.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import Icon from '../ui/Icon.svelte';
  import NewShare from './NewShare.svelte';
  import { sharesSheet } from './open.svelte.ts';
  import { clearEnded, copyLink, delHeld, deleting, failText, LOW, kindName, listAll, sendLink, setShare, shareVisits, whatOf } from './api.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  const now = $derived(minuteNow().getTime());
  /** The kind a new share starts on (the opener's). */
  const startKind = $derived<ShareKind | null>(sharesSheet.ask?.arg?.kind ?? null);
  /** Opened from a feature's share disc: a paper sheet over its page (✕ back to it), else a page of its own. */
  const over = $derived(!!sharesSheet.ask?.arg?.over);

  let rows = $state.raw<ShareRow[] | null>(null);
  /** The friends' reads today and the day's budget (share_list's). */
  let today = $state.raw<ShareToday | null>(null);
  let status = $state<'loading' | 'ok' | 'offline' | 'failed'>('loading');
  /** The levels over the list: 新しい共有 (NewShare). */
  let body: HTMLElement | undefined = $state();
  let root: HTMLElement | undefined = $state();
  let form: { dirty(): boolean } | undefined = $state();
  const levels: NavLevels<'new'> = new NavLevels<'new'>({
    scroller: () => body,
    root: () => root,
    title: (l) => t(l ? 'share.new' : 'share.title'),
    dirty: () => !!form?.dirty(),
    ask: (run) => (sheet ? sheet.guard(run) : run())
  });
  /** The share just made: its card offers 共有… and コピー. */
  let fresh = $state<string | null>(null);
  /** The share whose visits are shown, and the visits fetched. */
  let shown = $state<string | null>(null);
  let visits = $state.raw<Record<string, ShareVisit[]>>({});

  const live = $derived((rows ?? []).filter((r) => shareState(r, now) === 'live'));
  const ended = $derived((rows ?? []).filter((r) => shareState(r, now) !== 'live'));
  let endedOpen = $state(false);

  async function load() {
    status = 'loading';
    if (!online.current) return void (status = 'offline');
    // (a 削除 held as the read went out and sent before it answers: the read may still hold its row)
    const held = new Set(deleting);
    const r = await listAll();
    if (r.ok) {
      rows = r.rows.filter((x) => !deleting.has(x.id) && !held.has(x.id));
      today = r.today ?? null;
      status = 'ok';
    } else status = r.error === 'offline' ? 'offline' : 'failed';
  }
  // Each opening: the list read again, the list's level (an ask while open: the list too).
  $effect(() => {
    void sharesSheet.ask;
    if (open) untrack(() => (levels.reset(), (fresh = null), (shown = null), void load()));
  });

  /** A row as it now is (an answer's), in its place (a new one, or one put back, by the relay's order: the newest first). */
  const put = (row: ShareRow) => (rows = (rows ?? []).some((x) => x.id === row.id)
    ? (rows ?? []).map((x) => (x.id === row.id ? row : x))
    : [row, ...(rows ?? [])].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id)));

  /** Made: back on the list, its card's 共有… focused (the next thing to do). */
  function made(row: ShareRow) {
    put(row);
    fresh = row.id;
    levels.backTo(0, false);
    void tick().then(() => root?.querySelector<HTMLElement>(`[data-share-row="${row.id}"] [data-share-send]`)?.focus({ preventScroll: true }));
  }

  const send = (r: ShareRow) => sendLink(shareUrl(r.token), kindName(r.kind, t), t);
  const copy = (r: ShareRow) => copyLink(shareUrl(r.token), t);

  async function change(r: ShareRow, o: { days?: SharePreset; label?: string; off?: boolean }): Promise<boolean> {
    const res = await setShare(r.id, o);
    if (!res.ok) {
      toasts.show(failText(res, t), 2600, LOW);
      return false;
    }
    put(res.row);
    return true;
  }
  /** 無効にする: at once, 取り消す on the banner. */
  async function turnOff(r: ShareRow) {
    if (!(await change(r, { off: true }))) return;
    if (fresh === r.id) fresh = null;
    undoBanner(t('share.offDone'), () => void change(r, { off: false }));
  }

  /** A card gone (削除, 全部削除): the focus on what's left in its place (its ⋯ went with it), the ended fold or 新しい共有. */
  const refocus = () => void tick().then(() => root?.querySelector<HTMLElement>('[data-share-ended], [data-share-new]')?.focus({ preventScroll: true }));
  /** 削除 (an ended share): its card gone at once, the relay's share_del held till the banner ends (取り消す puts it
   *  back); refused offline, it comes back with why; refused otherwise (turned on elsewhere meanwhile), the list as it
   *  now is (never the old card, to be refused again). */
  function remove(r: ShareRow) {
    rows = (rows ?? []).filter((x) => x.id !== r.id);
    refocus();
    const h = delHeld(r.id, (res) => {
      if (res.ok) return;
      if (res.error === 'offline') put(r);
      else void load();
      toasts.show(failText(res, t, { other: 'share.delFailed' }), 2600, LOW);
    });
    undoBanner(t('share.delDone'), { ...h, undo: () => h.undo() && (put(r), true) });
  }
  /** 終了した共有を全部削除: asked first (bulk, for good), then every ended share (share_clear). */
  let clearOpen = $state(false);
  async function clear() {
    clearOpen = false;
    // (the ones the question counted: one ended since, its undo still open, isn't in it)
    const ids = ended.map((r) => r.id), gone = new Set(ids);
    const res = await clearEnded(ids);
    if (!res.ok) return void toasts.show(failText(res, t, { other: 'share.delFailed' }), 2600, LOW);
    rows = (rows ?? []).filter((r) => !gone.has(r.id));
    refocus();
    toasts.show(t('share.clearDone'), 2600, LOW);
  }

  /** The open card's visits couldn't be read (offline, a timeout): said in the card, a tap on the row asks again. */
  let visitsFailed = $state(false);
  async function toggle(r: ShareRow) {
    shown = shown === r.id ? null : r.id;
    if (shown !== r.id) return;
    visitsFailed = false;
    const v = await shareVisits(r.id);
    if (v.ok) {
      visits = { ...visits, [r.id]: v.visits };
      put(v.row);
    } else if (shown === r.id) visitsFailed = true;
  }

  // ---- the row's ⋯ and its 期限を変更
  let acting = $state.raw<ShareRow | null>(null);
  let actsOpen = $state(false);
  let renewOpen = $state(false);
  let renameOpen = $state(false);
  let renameText = $state('');
  /** 名前を変更: a name typed and not saved makes ✕, Esc and the backdrop ask first. */
  const renameDirty = () => renameOpen && renameText !== (acting?.label ?? '');
  const actsFor = (r: ShareRow): Action[][] => {
    const st = shareState(r, now);
    if (st !== 'live') return [[
      ...(st === 'off' ? [{ id: 'on', label: t('share.on'), icon: 'check' as const, hook: 'share-act-on' }] : []),
      { id: 'renew', label: t('share.renew'), icon: 'clock', hook: 'share-act-renew', swap: true }
    ], [{ id: 'del', label: t('share.del'), icon: 'trash', danger: true, hook: 'share-act-del' }]];
    return [[{ id: 'send', label: t('share.send'), icon: 'share', hook: 'share-act-send' }, { id: 'copy', label: t('share.copy'), icon: 'link', hook: 'share-act-copy' }],
      [{ id: 'renew', label: t('share.renew'), icon: 'clock', hook: 'share-act-renew', swap: true }, { id: 'rename', label: t('share.rename'), icon: 'edit', hook: 'share-act-rename', swap: true }],
      [{ id: 'off', label: t('share.off'), icon: 'close', danger: true, hook: 'share-act-off' }]];
  };
  function more(r: ShareRow) {
    acting = r;
    actsOpen = true;
  }
  function act(id: string) {
    const r = acting;
    if (!r) return;
    if (id === 'send') void send(r);
    else if (id === 'copy') void copy(r);
    else if (id === 'off') void turnOff(r);
    else if (id === 'del') remove(r);
    else if (id === 'on') void change(r, { off: false });
    else if (id === 'renew') renewOpen = true;
    else if (id === 'rename') {
      renameText = r.label;
      renameOpen = true;
    }
  }
  const renewActs = $derived<Action[][]>([SHARE_PRESETS.map((d) => ({ id: String(d), label: t(`share.days.${d}`), hook: `share-renew-${d}` }))]);
  function renew(id: string) {
    const r = acting;
    // (an ended share comes back: a turned-off one is turned on with it)
    if (r) void change(r, { days: Number(id) as SharePreset, ...(r.off ? { off: false } : {}) });
  }
  async function rename() {
    const r = acting;
    if (!r) return;
    if (await change(r, { label: renameText })) renameOpen = false;
  }

  // ---- the words
  const slash = (iso: string) => untilDate(iso, i18n.locale);
  const dayOf = (iso: string) => shortDay(localDateAt(Date.parse(iso)));
  const whenOf = (iso: string) => `${dayOf(iso)} ${clockAt(Date.parse(iso))}`;
  const nameOf = (r: ShareRow) => r.label || r.name || t('share.unnamed', { date: slash(r.at) });
  const whoOf = (by: string) => (week.view && (by === 'A' || by === 'B' || by === 'G') ? villagerNameOf(week.view, by) : by);
  const endedOf = (r: ShareRow) => (r.off ? t('share.endedOff', { date: slash(r.off) }) : t('share.endedExp', { date: slash(r.exp) }));
  const KIND_ICON = { trips: 'plane-takeoff', trails: 'mountain', calendar: 'calendar' } as const;
  /** ✕ from a level: Sheet's guarded close (a half-filled 新しい共有 asks first: NewShare's guardForm). */
  let sheet: Sheet | undefined = $state();
  const close = () => sheet?.close();
</script>

{#snippet card(r: ShareRow, over: boolean)}
  <article class="card pad link" class:over data-share-row={r.id} data-share-kind={r.kind} data-share-state={shareState(r, now)}>
    <div class="hd">
      <span class="ki" aria-hidden="true"><Icon name={KIND_ICON[r.kind as keyof typeof KIND_ICON] ?? 'share'} size={18} /></span>
      <button type="button" class="main" aria-expanded={shown === r.id} data-share-open data-sfx="tick" onclick={() => void toggle(r)}>
        <span class="kd" data-share-kind-label>{kindName(r.kind, t)}</span>
        <span class="nm" data-share-name>{nameOf(r)}</span>
        <span class="what" data-share-what><Phrases text={whatOf(r.kind, t, r.name)} /></span>
        <span class="meta">{over ? endedOf(r) : t('share.meta', { who: whoOf(r.by), date: slash(r.exp) })}</span>
        <span class="views" data-share-views={r.views}>{r.views ? `${t('share.views', { n: r.views, u: r.uniq })}${r.last ? ` · ${t('share.last', { date: dayOf(r.last) })}` : ''}` : t('share.noViews')}</span>
      </button>
      <NavButton kind="tool" icon="more" label={t('share.acts', { name: nameOf(r) })} popup sfx="open" data-share-more onclick={() => more(r)} />
    </div>
    {#if fresh === r.id && !over}
      <div class="ctas">
        <button type="button" class="btn" data-share-send data-sfx="open" onclick={() => void send(r)}><Icon name="share" />{t('share.send')}</button>
        <button type="button" class="btn small paper" data-share-copy data-sfx="tick" onclick={() => void copy(r)}>{t('share.copy')}</button>
      </div>
    {/if}
    {#if shown === r.id}
      <div class="visits" data-share-visits>
        {#if r.first}<p class="span"><Phrases text={`${t('share.first', { date: dayOf(r.first) })} · ${t('share.last', { date: dayOf(r.last ?? r.first) })}`} /></p>{/if}
        {#if visits[r.id]?.length}
          <ul aria-label={t('share.visits')}>
            {#each visits[r.id] as v (v.at)}<li data-share-visit>{whenOf(v.at)} · {t(`share.dev.${v.dev}`)}{v.cc ? ` · ${v.cc}` : ''}</li>{/each}
          </ul>
        {:else if visits[r.id]}<p class="span"><Phrases text={t('share.noViews')} /></p>
        {:else if visitsFailed}<p class="span" data-share-visits-failed><Phrases text={t('common.loadFailed')} /></p>{/if}
      </div>
    {/if}
  </article>
{/snippet}

<Sheet bind:this={sheet} bind:open tunes label={t('share.title')} variant={over ? 'paper' : 'full'} bare={over} name="shares">
  <div class="sh" class:over data-shares data-over={over || undefined} data-level={levels.top ?? 'list'}>
    <div class="top"><NavBar pad={!over} title={levels.title} depth={levels.depth} backTo={levels.under} onback={() => levels.back()} closes={over ? undefined : t('share.title')} onclose={close} /></div>
    <div class="scroll sheet-scroll" bind:this={body}>
      <div class="lvls" bind:this={root}>
        {#key levels.key}
          <div class="lvl" in:levelMotion={levels} out:levelMotion={levels}>
            {#if levels.top === 'new'}
              <NewShare bind:this={form} kind={startKind} onmade={made} />
            {:else}
              {#if today}<p class="today" data-share-today={today.n}><Phrases text={t('share.today', { n: today.n, max: today.max })} /></p>{/if}
              <p class="lead"><Phrases text={t('share.lead')} /></p>
              {#if status === 'offline'}
                <LoadError text={t('share.offline')} onretry={() => void load()} data-share-offline />
              {:else if status === 'failed'}
                <LoadError text={t('common.loadFailed')} onretry={() => void load()} data-share-failed />
              {:else if rows}
                <button type="button" class="btn" data-share-new data-sfx="page" onclick={() => levels.go('new', '[data-share-new]')}><Icon name="plus" />{t('share.new')}</button>
                <section class="sec" aria-labelledby="share-live">
                  <h3 id="share-live" class="sec-label head">{t('share.live')}<span class="n">{live.length}</span></h3>
                  {#each live as r (r.id)}{@render card(r, false)}{:else}<p class="none"><Phrases text={t('share.none')} /></p>{/each}
                </section>
                {#if ended.length}
                  <section class="sec">
                    <button type="button" class="sec-label fold" aria-expanded={endedOpen} data-share-ended data-sfx="tick" onclick={() => (endedOpen = !endedOpen)}>
                      {t('share.ended')}<span class="n">{ended.length}</span><span class="chev" aria-hidden="true"></span>
                    </button>
                    {#if endedOpen}
                      <button type="button" class="btn small paper clear" data-share-clear data-sfx="open" onclick={() => (clearOpen = true)}><Icon name="trash" />{t('share.clear')}</button>
                      <div class="readonly ended">{#each ended as r (r.id)}{@render card(r, true)}{/each}</div>
                    {/if}
                  </section>
                {/if}
              {:else}
                <p class="none" aria-busy="true"><Phrases text={t('share.loading')} /></p>
              {/if}
            {/if}
          </div>
        {/key}
      </div>
    </div>
  </div>
</Sheet>

<ActionSheet bind:open={actsOpen} name="share.acts" title={acting ? nameOf(acting) : ''} groups={acting ? actsFor(acting) : []} onpick={act} />
<ActionSheet bind:open={renewOpen} name="share.renew" title={t('share.renew')} note={t('share.renewNote')} groups={renewActs} onpick={renew} />
<!-- 終了した共有を全部削除: bulk and for good, so a confirm (docs/design.md "Forms and confirms"), never an undo -->
<ConfirmSheet bind:open={clearOpen} name="share.clear" title={t(ended.length === 1 ? 'share.clearAsk1' : 'share.clearAsk', { n: ended.length })} verb={t('share.del')} danger yes="share-clear-yes" onyes={() => void clear()}>
  <p class="ask" data-share-clear-ask><Phrases text={`${t('share.clearNote')}${ended.some((r) => r.kind === 'calendar') ? t('share.clearCal') : ''}`} /></p>
</ConfirmSheet>
<!-- a form: ✕ and its one verb (docs/design.md "Forms"), the draft guarded -->
<Sheet bind:open={renameOpen} title={t('share.rename')} focusField name="share.rename" dirty={renameDirty} verb={{ label: t('share.save'), onclick: () => void rename(), hook: 'share-rename-save' }}>
  <label class="fld rename">
    <span class="fl">{t('share.label')}</span>
    <input class="input" type="text" enterkeyhint="done" maxlength={SHARE_LABEL_MAX} placeholder={t('share.labelHint')} bind:value={renameText} data-share-rename data-sfx="none" />
  </label>
</Sheet>

<style>
  .sh { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* over a feature's page: a paper sheet, its own frame (Sheet bare), as tall as the page lets it */
  .sh.over { max-height: calc(var(--vh-fill) - var(--ui-top) - 24px); padding-top: 10px; }
  /* (its title bar's discs on the paper's side inset, as every paper sheet's: ui/Sheet .inner's --side) */
  .sh.over :global(.navbar) { margin-inline: calc(var(--side) - 6px + var(--safe-left)) calc(var(--side) - 6px + var(--safe-right)); }
  .top { flex: none; background-color: var(--surface); }
  .scroll { padding: 6px 12px 24px; }
  /* the levels: one at a time in the box (levelMotion: the one leaving held over the one coming) */
  .lvls { position: relative; display: flex; flex-direction: column; }
  .lvl { display: grid; align-content: start; gap: 14px; }
  .lead { margin: 0 4px; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .today { margin: 0 4px; justify-self: end; font: 600 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); font-variant-numeric: tabular-nums; }
  .lvl > .btn { margin: 0; }
  .sec { display: grid; gap: 8px; }
  .fld { display: grid; gap: 6px; }
  .fl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .none { margin: 0 4px; font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--text-soft); }
  .link { display: grid; gap: 10px; }
  .hd { display: flex; align-items: flex-start; gap: 10px; margin-right: -8px; }
  .ki {
    flex: none; width: 32px; height: 32px; margin-top: 2px; border-radius: 50%; display: grid; place-items: center;
    background: var(--c-cream); color: var(--c-ink); box-shadow: inset 0 0 0 1.5px var(--stitch);
  }
  .main { appearance: none; border: 0; background: none; padding: 0; margin: 0; cursor: pointer; flex: 1; min-width: 0; min-height: var(--hit); display: grid; gap: 3px; text-align: start; color: var(--text); font: inherit; }
  .kd { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .nm { font: 700 var(--fs-body)/1.3 var(--font-ui); overflow-wrap: anywhere; }
  .what, .meta, .views { font: 600 var(--fs-s)/1.35 var(--font-ui); color: var(--text-soft); }
  .views { color: var(--text); font-variant-numeric: tabular-nums; }
  .ctas { display: flex; gap: 8px; align-items: center; }
  .ctas .btn:not(.small) { flex: 1; margin: 0; }
  .ctas .btn.small { margin: 0; }
  .visits { display: grid; gap: 6px; padding-top: 8px; border-top: 2px dashed color-mix(in srgb, var(--lip) 60%, transparent); }
  .visits .span { margin: 0; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); }
  .visits ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 240px; overflow: auto; font: 600 var(--fs-s)/1.35 var(--font-ui); font-variant-numeric: tabular-nums; }
  .n { font-family: var(--font-num); font-weight: 600; margin-left: 6px; }
  .ended { display: grid; gap: 8px; }
  .over { opacity: .85; }
  .rename { padding: 4px 16px 12px; }
  .clear { justify-self: start; margin: 0; }
  .ask { margin: 0; padding: 4px 16px 12px; }
</style>
