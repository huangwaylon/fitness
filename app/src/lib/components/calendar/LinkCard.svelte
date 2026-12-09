<script lang="ts">
  // A calendar's link for friends (its page's first card): the link shortened (no https://) with 共有… (the system's
  // share sheet, else the clipboard: shares/api.ts shareOrCopy) and コピー; with no live link, リンクを作成.
  import { shareUrl, type ShareRow } from '#lib/contract/share.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { untilDate } from '#lib/i18n/format.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import Icon from '../ui/Icon.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { copyUrl, shareOrCopy } from '../shares/api.ts';

  let { share, title, busy = false, onmake }: { share: ShareRow | null; title: string; busy?: boolean; onmake: () => void } = $props();

  const url = $derived(share ? shareUrl(share.token) : '');
  const LOW = { low: true };
  async function send() {
    const how = await shareOrCopy(url, title);
    if (how === 'copied') toasts.show(t('cal.copied'), 2600, LOW);
    else if (how === 'failed') toasts.show(t('cal.copyFailed'), 2600, LOW);
  }
  async function copy() {
    toasts.show(t((await copyUrl(url)) ? 'cal.copied' : 'cal.copyFailed'), 2600, LOW);
  }
</script>

<section class="card pad link" aria-labelledby="cal-link" data-cal-link={share ? 'live' : 'none'}>
  <h3 id="cal-link" class="sec-label">{t('cal.link')}</h3>
  {#if share}
    <div class="url" data-cal-url>{url.replace(/^https?:\/\//, '')}</div>
    <p class="meta"><Phrases text={t('cal.sharedUntil', { date: untilDate(share.exp, i18n.locale) })} /></p>
    <div class="ctas">
      <button type="button" class="btn" data-cal-send data-sfx="open" onclick={() => void send()}><Icon name="share" />{t('cal.send')}</button>
      <button type="button" class="btn small paper" data-cal-copy data-sfx="tick" onclick={() => void copy()}>{t('cal.copy')}</button>
    </div>
  {:else}
    <p class="meta"><Phrases text={t('cal.noLink')} /></p>
    <button type="button" class="btn" aria-disabled={busy} data-cal-make-link data-sfx="confirm" onclick={() => busy || onmake()}><Icon name="link" />{t('cal.makeLink')}</button>
  {/if}
</section>

<style>
  .link { display: grid; gap: 8px; }
  .sec-label { margin: 0; }
  .url { margin: 0; font: 700 var(--fs-s)/1.35 var(--font-num); overflow-wrap: anywhere; color: var(--text); }
  .meta { margin: 0; font: 600 var(--fs-s)/1.35 var(--font-ui); color: var(--text-soft); }
  .ctas { display: flex; gap: 8px; align-items: center; }
  .ctas .btn:not(.small) { flex: 1; margin: 0; }
  .ctas .btn.small, .link > .btn { margin: 0; }
</style>
