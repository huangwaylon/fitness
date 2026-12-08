<script lang="ts">
  // 共有's new share (docs/sharing.md "UI"), the sheet's second level: what to share (the kinds a member can make,
  // SHARE_MAKE_KINDS: 旅行 · トレイル) and what that shows; for トレイル the trails (TrailPick, its own chunk: a trail
  // with all its photos; none picked by default, a trail at least); then the name (the audience: 名前（任意）) and the
  // expiry (1週間 · 1か月 · 3か月 · 1年, 1年 first), 作成. Made, the list shows it with 共有… and コピー (`onmade`).
  // With `row` (a トレイル share's 内容を変更): its trails picked again, 保存 (share_set {items}; its link unchanged).
  import { untrack } from 'svelte';
  import { SHARE_DEFAULT_DAYS, SHARE_LABEL_MAX, SHARE_MAKE_KINDS, SHARE_PRESETS, SHARE_TRAILS_REF, SHARE_TRIPS_REF, type ShareKind, type SharePreset, type ShareRow, type ShareTrailItem } from '#lib/contract/share.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import NavBar from '../ui/NavBar.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import Lazy from '../ui/Lazy.svelte';
  import { isStatic, kindName, makeShare, setShare, whatOf } from './api.ts';

  interface Props {
    /** The kind it starts on (the opener's; null: the first). */
    kind: ShareKind | null;
    /** The share whose contents are changed (内容を変更), or none: a new one. */
    row?: ShareRow | null;
    onmade: (row: ShareRow) => void;
    onback: () => void;
    onclose: () => void;
  }
  let { kind: start, row = null, onmade, onback, onclose }: Props = $props();

  const KINDS = SHARE_MAKE_KINDS;
  let kind = $state<ShareKind>(untrack(() => row?.kind ?? (start && KINDS.includes(start) ? start : KINDS[0])));
  let label = $state('');
  let days = $state<SharePreset>(SHARE_DEFAULT_DAYS);
  let busy = $state(false);
  /** A `trails` share's trails (in the order picked; each with all its photos). */
  let trails = $state.raw<ShareTrailItem[]>(untrack(() => (row?.items ?? []).map((x) => ({ slug: x.slug }))));

  const kinds = $derived(KINDS.map((k) => ({ id: k, label: kindName(k, t) })));
  const presets = $derived(SHARE_PRESETS.map((d) => ({ id: String(d), label: t(`share.days.${d}`) })));
  /** What it would show (a `trails` share's: what is picked). */
  const items = $derived(kind === 'trails' ? trails : undefined);
  /** A static kind needs something picked. */
  const empty = $derived(isStatic(kind) && !items?.length);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    if (empty) return void toasts.show(t('share.trails.need'));
    busy = true;
    const r = row ? await setShare(row.id, { items }) : await makeShare(kind, kind === 'trails' ? SHARE_TRAILS_REF : SHARE_TRIPS_REF, days, label, items);
    busy = false;
    if (!r.ok) return void toasts.show(r.detail === 'cap' ? t('share.cap') : r.detail === 'not yet' ? t('share.notYet') : r.error === 'offline' ? t('share.offline') : t('share.saveFailed'));
    if (row) toasts.show(t('share.editDone'));
    onmade(r.row);
  }
</script>

<div class="top"><NavBar pad title={row ? t('share.edit') : t('share.new')} {onback} {onclose} /></div>
<form class="scroll sheet-scroll" data-share-form data-share-make-kind={kind} data-share-editing={row ? row.id : undefined} onsubmit={submit}>
  <section class="sec" aria-labelledby="share-kind">
    <h3 id="share-kind" class="sec-label">{t('share.kindPick')}</h3>
    <div class="card form">
      {#if !row}<Segmented items={kinds} value={kind} label={t('share.kindPick')} attr="share-kind-pick" onpick={(k) => (kind = k)} />{/if}
      <p class="what" data-share-what><Phrases text={whatOf({ kind, items }, t, i18n.locale)} /></p>
      {#if isStatic(kind)}<p class="what note"><Phrases text={t('share.staticNote')} /></p>{/if}
    </div>
  </section>
  {#if kind === 'trails'}
    <section class="sec" aria-labelledby="share-trails">
      <h3 id="share-trails" class="sec-label">{t('share.trails.pick')}</h3>
      <Lazy load={() => import('./TrailPick.svelte')}>{#snippet children(TrailPick)}<TrailPick items={trails} onchange={(v) => (trails = v)} />{/snippet}</Lazy>
    </section>
  {/if}
  <div class="card form">
    {#if !row}
      <label class="fld">
        <span class="fl">{t('share.label')}</span>
        <input class="input" type="text" enterkeyhint="done" maxlength={SHARE_LABEL_MAX} placeholder={t('share.labelHint')} bind:value={label} data-share-label data-sfx="none" />
      </label>
      <div class="fld">
        <span class="fl">{t('share.expiry')}</span>
        <Segmented size="s" grow items={presets} value={String(days)} label={t('share.expiry')} attr="share-days" onpick={(d) => (days = Number(d) as SharePreset)} />
      </div>
    {/if}
    {#if empty}<p class="what" data-share-need><Phrases text={t('share.trails.need')} /></p>{/if}
    <button type="submit" class="btn" aria-disabled={busy || empty} data-share-make data-sfx="confirm">{row ? t('share.save') : t('share.make')}</button>
  </div>
</form>

<style>
  .top { flex: none; background-color: var(--surface); }
  .scroll { display: grid; align-content: start; gap: 14px; padding: 6px 12px 24px; }
  .sec { display: grid; gap: 8px; }
  .fld { display: grid; gap: 6px; }
  .fl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .what { margin: 0; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .note { font-weight: 500; }
  .form .btn { margin-top: 2px; }
</style>
