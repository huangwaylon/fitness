<script lang="ts">
  // A calendar's link for friends, one row over its board: 友だちへのリンク and 共有中 · 3/14まで, then 共有… (the
  // system's share sheet, its コピー with it; else the clipboard: shares/api.ts sendLink); with no live link,
  // リンクなし and リンクを作成.
  import type { ShareRow } from '#lib/contract/share.ts';
  import { shareUrl } from '#lib/contract/share.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { untilDate } from '#lib/i18n/format.ts';
  import Icon from '../ui/Icon.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { sendLink } from '../shares/api.ts';

  let { share, title, busy = false, onmake }: { share: ShareRow | null; title: string; busy?: boolean; onmake: () => void } = $props();

  const url = $derived(share ? shareUrl(share.token) : '');
</script>

<section class="card pad link" aria-labelledby="cal-link" data-cal-link={share ? 'live' : 'none'} data-cal-url={url || undefined}>
  <Icon name="link" size={20} />
  <div class="txt">
    <h3 id="cal-link">{t('cal.link')}</h3>
    <p><Phrases text={share ? t('cal.sharedUntil', { date: untilDate(share.exp, i18n.locale) }) : t('cal.noLink')} /></p>
  </div>
  {#if share}
    <button type="button" class="btn small" data-cal-send data-sfx="open" onclick={() => void sendLink(url, title, t, { copied: 'cal.copied', failed: 'cal.copyFailed' })}><Icon name="share" />{t('cal.send')}</button>
  {:else}
    <button type="button" class="btn small" aria-disabled={busy} data-cal-make-link data-sfx="confirm" onclick={() => busy || onmake()}>{t('cal.makeLink')}</button>
  {/if}
</section>

<style>
  .link { display: flex; align-items: center; gap: 10px; padding-block: 8px; }
  .link > :global(.ic) { flex: none; color: var(--text-soft); }
  .txt { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .txt > * { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h3 { font: 700 var(--fs-body)/1.25 var(--font-ui); }
  p { font: 600 var(--fs-s)/1.25 var(--font-ui); color: var(--text-soft); }
  .btn { flex: none; margin: 0; }
</style>
