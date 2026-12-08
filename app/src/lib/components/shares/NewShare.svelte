<script lang="ts">
  // 共有's new share (docs/sharing.md "UI"), the sheet's second level: what to share (the kinds a member can make,
  // SHARE_MAKE_KINDS: 旅行 · トレイル), what that shows, then the name (the audience: 名前（任意）) and the expiry (1週間 ·
  // 1か月 · 3か月 · 1年, 1年 first), 作成. Made, the list shows it with 共有… and コピー (`onmade`).
  import { untrack } from 'svelte';
  import { SHARE_DEFAULT_DAYS, SHARE_LABEL_MAX, SHARE_MAKE_KINDS, SHARE_PRESETS, SHARE_TRIPS_REF, type ShareKind, type SharePreset, type ShareRow } from '#lib/contract/share.ts';
  import { t } from '#lib/i18n/index.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import NavBar from '../ui/NavBar.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { makeShare } from './api.ts';

  interface Props {
    /** The kind it starts on (the opener's; null: the first). */
    kind: ShareKind | null;
    onmade: (row: ShareRow) => void;
    onback: () => void;
    onclose: () => void;
  }
  let { kind: start, onmade, onback, onclose }: Props = $props();

  const KINDS = SHARE_MAKE_KINDS;
  let kind = $state<ShareKind>(untrack(() => (start && KINDS.includes(start) ? start : KINDS[0])));
  let label = $state('');
  let days = $state<SharePreset>(SHARE_DEFAULT_DAYS);
  let busy = $state(false);

  const kinds = $derived(KINDS.map((k) => ({ id: k, label: t(`share.kind.${k === 'trip' ? 'trips' : k}`) })));
  const presets = $derived(SHARE_PRESETS.map((d) => ({ id: String(d), label: t(`share.days.${d}`) })));
  /** Whether 作成 can go (a kind with nothing picked can't). */
  const ready = $derived(!busy);

  async function create(e: SubmitEvent) {
    e.preventDefault();
    if (!ready) return;
    busy = true;
    const r = await makeShare(kind, SHARE_TRIPS_REF, days, label);
    busy = false;
    if (!r.ok) return void toasts.show(r.detail === 'cap' ? t('share.cap') : r.error === 'offline' ? t('share.offline') : t('share.saveFailed'));
    onmade(r.row);
  }
</script>

<div class="top"><NavBar pad title={t('share.new')} {onback} {onclose} /></div>
<form class="scroll sheet-scroll" data-share-form onsubmit={create}>
  <section class="sec" aria-labelledby="share-kind">
    <h3 id="share-kind" class="sec-label">{t('share.kindPick')}</h3>
    <div class="card form">
      <Segmented items={kinds} value={kind} label={t('share.kindPick')} attr="share-kind-pick" onpick={(k) => (kind = k)} />
      <p class="what" data-share-what><Phrases text={t('share.what.trips')} /></p>
    </div>
  </section>
  <div class="card form">
    <label class="fld">
      <span class="fl">{t('share.label')}</span>
      <input class="input" type="text" enterkeyhint="done" maxlength={SHARE_LABEL_MAX} placeholder={t('share.labelHint')} bind:value={label} data-share-label data-sfx="none" />
    </label>
    <div class="fld">
      <span class="fl">{t('share.expiry')}</span>
      <Segmented size="s" grow items={presets} value={String(days)} label={t('share.expiry')} attr="share-days" onpick={(d) => (days = Number(d) as SharePreset)} />
    </div>
    <button type="submit" class="btn" aria-disabled={!ready} data-share-make data-sfx="confirm">{t('share.make')}</button>
  </div>
</form>

<style>
  .top { flex: none; background-color: var(--surface); }
  .scroll { display: grid; align-content: start; gap: 14px; padding: 6px 12px 24px; }
  .sec { display: grid; gap: 8px; }
  .fld { display: grid; gap: 6px; }
  .fl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); }
  .what { margin: 0; font: 600 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .form .btn { margin-top: 2px; }
</style>
