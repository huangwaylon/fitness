<script lang="ts">
  // 共有's sheet (docs/sharing.md "UI"), its own chunk with its strings: one page for every share of every kind, opened
  // over the sheet it came from (りょこう's disc, トレイル's, 設定's row; shares/open.svelte.ts), never a menu tile. Two
  // levels: the list (a lead, 新しい共有, the live shares a card each, the ended ones under a fold) and the new share
  // (NewShare: the kind, for トレイル the trails, the name, the expiry; or a トレイル share's 内容を変更: its trails
  // picked again). A card: the kind (a v1 trip link's with its trip), its name (the audience), what it shows, who made
  // it and until when, then a live kind's views (tapped: its visits) or a static kind's 数分で反映; ⋯: 共有… ·
  // コピー · 内容を変更 (トレイル) · 期限を変更 · 名前を変更 · 無効にする (an ended one: 期限を変更,
  // and 有効にする while it hasn't expired). Made, a share's card shows 共有… (the system's share sheet, else the
  // clipboard) and コピー. 無効にする acts at once, 取り消す on the banner (the kit's delete rule). Online only (the relay's
  // actions, never queued): offline says so, with もう一度. Anyone paired, the guest too (docs/decisions.md). Read again
  // at each opening (not kept: a closed sheet holds nothing).
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import '#lib/i18n/share.ts';
  import { SHARE_LABEL_MAX, SHARE_PRESETS, shareState, type ShareKind, type SharePreset, type ShareRow, type ShareVisit } from '#lib/contract/share.ts';
  import { clockAt, localDateAt } from '#lib/contract/tokyo.ts';
  import { untilDate } from '../share/until.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { md, weekdayOf } from '#lib/i18n/format.ts';
  import { UNDO_MS, toasts } from '#lib/ui-state/toast.svelte.ts';
  import { week } from '#lib/store/week.svelte.ts';
  import { villagerNameOf } from '#lib/ui-state/viewer.ts';
  import { minuteNow } from '#lib/time/clock.ts';
  import { cue } from '#lib/sound/cues.ts';
  import Sheet from '../ui/Sheet.svelte';
  import NavBar from '../ui/NavBar.svelte';
  import NavButton from '../ui/NavButton.svelte';
  import LoadError from '../ui/LoadError.svelte';
  import ActionSheet, { type Action } from '../ui/ActionSheet.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import Icon from '../ui/Icon.svelte';
  import NewShare from './NewShare.svelte';
  import { sharesSheet } from './open.svelte.ts';
  import { copyUrl, isStatic, kindLabel, linkOf, listAll, publishNow, setShare, shareOrCopy, shareVisits, whatOf } from './api.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  const now = $derived(minuteNow().getTime());
  /** The kind a new share starts on (the opener's). */
  const startKind = $derived<ShareKind | null>(sharesSheet.ask?.arg ?? null);

  let rows = $state.raw<ShareRow[] | null>(null);
  let status = $state<'loading' | 'ok' | 'offline' | 'failed'>('loading');
  /** The new share's level up (its contents changed: `editing`, a トレイル share's 内容を変更). */
  let making = $state(false);
  let editing = $state.raw<ShareRow | null>(null);
  /** The share just made: its card offers 共有… and コピー. */
  let fresh = $state<string | null>(null);
  /** The share whose visits are shown, and the visits fetched. */
  let shown = $state<string | null>(null);
  let visits = $state.raw<Record<string, ShareVisit[]>>({});

  const live = $derived((rows ?? []).filter((r) => shareState(r, now) === 'live'));
  /** 公開する: shown while a static share is on (a change reaches the site within ~5 min anyway; this, at once). */
  const publishable = $derived(live.some((r) => isStatic(r.kind)));
  let publishing = $state(false);
  async function publish() {
    if (publishing) return;
    publishing = true;
    const r = await publishNow();
    publishing = false;
    toasts.show(t(r.ok ? 'share.published' : r.error === 'offline' ? 'share.offline' : r.error === 'unavailable' ? 'share.publishOff' : 'share.publishFailed'));
  }
  const ended = $derived((rows ?? []).filter((r) => shareState(r, now) !== 'live'));
  let endedOpen = $state(false);

  async function load() {
    status = 'loading';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return void (status = 'offline');
    const r = await listAll();
    if (r.ok) {
      rows = r.rows;
      status = 'ok';
    } else status = r.error === 'offline' ? 'offline' : 'failed';
  }
  // Each opening: the list read again, the list's level (an ask while open: the list too).
  $effect(() => {
    void sharesSheet.ask;
    if (open) untrack(() => ((making = false), (editing = null), (fresh = null), (shown = null), void load()));
  });

  /** A row as it now is (an answer's), in its place. */
  const put = (row: ShareRow) => (rows = (rows ?? []).some((x) => x.id === row.id) ? (rows ?? []).map((x) => (x.id === row.id ? row : x)) : [row, ...(rows ?? [])]);
  const failed = (e: { error: string; detail?: string }) => toasts.show(e.detail === 'cap' ? t('share.cap') : e.error === 'offline' ? t('share.offline') : t('share.saveFailed'));

  function made(row: ShareRow) {
    put(row);
    const edited = !!editing;
    if (!edited) fresh = row.id;
    making = false;
    editing = null;
    void Promise.resolve().then(() => document.querySelector<HTMLElement>(`[data-share-row="${row.id}"] ${edited ? '[data-share-more]' : '[data-share-send]'}`)?.focus({ preventScroll: true }));
  }
  function back() {
    cue('back');
    const was = editing;
    making = false;
    editing = null;
    void Promise.resolve().then(() => document.querySelector<HTMLElement>(was ? `[data-share-row="${was.id}"] [data-share-more]` : '[data-share-new]')?.focus({ preventScroll: true }));
  }

  const appPage = () => location.origin + resolve('/').replace(/\/?$/, '/s');
  const urlOf = (r: ShareRow) => linkOf(r, appPage());

  async function send(r: ShareRow) {
    const how = await shareOrCopy(urlOf(r), kindLabel(r, t, i18n.locale));
    if (how === 'copied') toasts.show(t('share.copied'));
    else if (how === 'failed') toasts.show(t('share.copyFailed'));
  }
  async function copy(r: ShareRow) {
    toasts.show(t((await copyUrl(urlOf(r))) ? 'share.copied' : 'share.copyFailed'));
  }

  async function change(r: ShareRow, o: { days?: SharePreset; label?: string; off?: boolean }): Promise<boolean> {
    const res = await setShare(r.id, o);
    if (!res.ok) {
      failed(res);
      return false;
    }
    put(res.row);
    return true;
  }
  /** 無効にする: at once, 取り消す on the banner. */
  async function turnOff(r: ShareRow) {
    if (!(await change(r, { off: true }))) return;
    if (fresh === r.id) fresh = null;
    toasts.show(t('share.offDone'), UNDO_MS, { action: { label: t('share.undo'), run: () => void change(r, { off: false }) } });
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
  const actsFor = (r: ShareRow): Action[][] => {
    const st = shareState(r, now);
    if (st !== 'live') return [[
      ...(st === 'off' ? [{ id: 'on', label: t('share.on'), icon: 'check' as const, hook: 'share-act-on' }] : []),
      { id: 'renew', label: t('share.renew'), icon: 'clock', hook: 'share-act-renew' }
    ]];
    return [[{ id: 'send', label: t('share.send'), icon: 'share', hook: 'share-act-send' }, { id: 'copy', label: t('share.copy'), icon: 'link', hook: 'share-act-copy' }],
      [
        ...(r.kind === 'trails' ? [{ id: 'edit', label: t('share.edit'), icon: 'mountain' as const, hook: 'share-act-edit' }] : []),
        { id: 'renew', label: t('share.renew'), icon: 'clock', hook: 'share-act-renew' }, { id: 'rename', label: t('share.rename'), icon: 'edit', hook: 'share-act-rename' }
      ],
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
    else if (id === 'on') void change(r, { off: false });
    else if (id === 'renew') renewOpen = true;
    else if (id === 'edit') {
      editing = r;
      making = true;
    }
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
  const dayOf = (iso: string) => {
    const d = localDateAt(Date.parse(iso));
    return i18n.locale === 'ja' ? `${md(d)}（${weekdayOf(d)}）` : `${weekdayOf(d)} ${md(d)}`;
  };
  const whenOf = (iso: string) => `${dayOf(iso)} ${clockAt(Date.parse(iso))}`;
  const nameOf = (r: ShareRow) => r.label || t('share.unnamed', { date: slash(r.at) });
  const whoOf = (by: string) => (week.view && (by === 'A' || by === 'B' || by === 'G') ? villagerNameOf(week.view, by) : by);
  const endedOf = (r: ShareRow) => (r.off ? t('share.endedOff', { date: slash(r.off) }) : t('share.endedExp', { date: slash(r.exp) }));
  const KIND_ICON = { trips: 'plane-takeoff', trip: 'plane-takeoff', trails: 'mountain' } as const;
  const close = () => (open = false);
</script>

{#snippet card(r: ShareRow, over: boolean)}
  {@const st = isStatic(r.kind)}
  <article class="card pad link" class:over data-share-row={r.id} data-share-kind={r.kind} data-share-state={shareState(r, now)}>
    <div class="hd">
      <span class="ki" aria-hidden="true"><Icon name={KIND_ICON[r.kind as keyof typeof KIND_ICON] ?? 'share'} size={18} /></span>
      <button type="button" class="main" aria-expanded={st ? undefined : shown === r.id} disabled={st} data-share-open data-sfx="tick" onclick={() => void toggle(r)}>
        <span class="kd" data-share-kind-label>{kindLabel(r, t, i18n.locale)}</span>
        <span class="nm" data-share-name>{nameOf(r)}</span>
        <span class="what" data-share-what>{whatOf(r, t, i18n.locale)}</span>
        <span class="meta">{over ? endedOf(r) : t('share.meta', { who: whoOf(r.by), date: slash(r.exp) })}</span>
        {#if st}
          <span class="views" data-share-pub>{t('share.pending')}</span>
        {:else}
          <span class="views" data-share-views={r.views}>{r.views ? `${t('share.views', { n: r.views, u: r.uniq })}${r.last ? ` · ${t('share.last', { date: dayOf(r.last) })}` : ''}` : t('share.noViews')}</span>
        {/if}
      </button>
      <NavButton kind="tool" icon="more" label={t('share.acts', { name: nameOf(r) })} popup sfx="open" data-share-more onclick={() => more(r)} />
    </div>
    {#if fresh === r.id && !over}
      <div class="ctas">
        <button type="button" class="btn" data-share-send data-sfx="open" onclick={() => void send(r)}><Icon name="share" />{t('share.send')}</button>
        <button type="button" class="btn small paper" data-share-copy data-sfx="tick" onclick={() => void copy(r)}>{t('share.copy')}</button>
      </div>
    {/if}
    {#if shown === r.id && !st}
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

<Sheet bind:open tunes label={t('share.title')} variant="full" name="shares">
  <div class="sh" data-shares data-level={editing ? 'edit' : making ? 'new' : 'list'}>
    {#key making}
      <div class="lvl">
        {#if making}
          <NewShare kind={startKind} row={editing} onmade={made} onback={back} onclose={close} />
        {:else}
          <div class="top"><NavBar pad title={t('share.title')} onclose={close} /></div>
          <div class="scroll sheet-scroll">
            <p class="lead"><Phrases text={t('share.lead')} /></p>
            {#if status === 'offline'}
              <LoadError text={t('share.offline')} onretry={() => void load()} data-share-offline />
            {:else if status === 'failed'}
              <LoadError text={t('common.loadFailed')} onretry={() => void load()} data-share-failed />
            {:else if rows}
              <button type="button" class="btn" data-share-new data-sfx="page" onclick={() => (making = true)}><Icon name="plus" />{t('share.new')}</button>
              <section class="sec" aria-labelledby="share-live">
                <h3 id="share-live" class="sec-label head">{t('share.live')}<span class="n">{live.length}</span></h3>
                {#each live as r (r.id)}{@render card(r, false)}{:else}<p class="none"><Phrases text={t('share.none')} /></p>{/each}
                {#if publishable}<button type="button" class="btn small paper pub" aria-disabled={publishing} data-share-publish data-sfx="confirm" onclick={() => void publish()}>{t('share.publish')}</button>{/if}
              </section>
              {#if ended.length}
                <section class="sec">
                  <button type="button" class="fold sec-label" aria-expanded={endedOpen} data-share-ended data-sfx="tick" onclick={() => (endedOpen = !endedOpen)}>
                    {t('share.ended')}<span class="n">{ended.length}</span><Icon name={endedOpen ? 'chevron-up' : 'chevron-down'} size={18} />
                  </button>
                  {#if endedOpen}<div class="readonly ended">{#each ended as r (r.id)}{@render card(r, true)}{/each}</div>{/if}
                </section>
              {/if}
            {:else}
              <p class="none" aria-busy="true"><Phrases text={t('share.loading')} /></p>
            {/if}
          </div>
        {/if}
      </div>
    {/key}
  </div>
</Sheet>

<ActionSheet bind:open={actsOpen} name="share.acts" title={acting ? nameOf(acting) : ''} groups={acting ? actsFor(acting) : []} onpick={act} />
<ActionSheet bind:open={renewOpen} name="share.renew" title={t('share.renew')} note={t('share.renewNote')} groups={renewActs} onpick={renew} />
<Sheet bind:open={renameOpen} title={t('share.rename')} focusField name="share.rename" confirm={{ verb: t('share.save'), onyes: () => void rename() }}>
  <label class="fld rename">
    <span class="fl">{t('share.label')}</span>
    <input class="input" type="text" enterkeyhint="done" maxlength={SHARE_LABEL_MAX} placeholder={t('share.labelHint')} bind:value={renameText} data-share-rename data-sfx="none" />
  </label>
</Sheet>

<style>
  .sh { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .lvl { flex: 1; min-height: 0; display: flex; flex-direction: column; animation: if-lvl 240ms cubic-bezier(.2, .8, .2, 1); }
  .top { flex: none; background-color: var(--surface); }
  .scroll { display: grid; align-content: start; gap: 14px; padding: 6px 12px 24px; }
  .lead { margin: 0 4px; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .scroll > .btn { margin: 0; }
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
  .main:disabled { cursor: default; opacity: 1; }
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
  .fold { appearance: none; border: 0; background: none; cursor: pointer; display: flex; align-items: center; gap: 8px; min-height: var(--hit); padding: 0 4px; margin: 0; text-align: start; }
  .fold :global(svg) { margin-left: auto; }
  .n { font-family: var(--font-num); font-weight: 600; margin-left: 6px; }
  .ended { display: grid; gap: 8px; }
  .over { opacity: .85; }
  .pub { margin: 0; justify-self: start; }
  .rename { padding: 4px 16px 12px; }
</style>
