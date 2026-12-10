<script lang="ts">
  // Sync chip under the HUD row: shown only when sync is not ok (offline, or the last refresh
  // or send failed). A lasting system state, so it is a chip, not しずえ. Tap = retry now (flush + refresh);
  // while that runs it says 同期中…. Offline, the taps waiting to go (sync/queue.ts) are counted on it, and its label
  // says when the record last came. Online with a write waiting over 2 minutes (backed off, set aside: queue.ts
  // unsentStuck, 2026-11-08), it says so: 「おくれて いない きろく {n} · タップで おくる」, and a tap sends the set-aside
  // ones too. A failed save (data may be lost) is the store's one banner + R17 instead.
  import { week } from '#lib/store/week.svelte.ts';
  import { queued, unsentStuck } from '#lib/sync/queue.ts';
  import { t } from '#lib/i18n/index.ts';
  import { formatSyncTime } from '#lib/i18n/format.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import Icon from './Icon.svelte';

  const time = $derived(week.lastSync ? formatSyncTime(week.lastSync, dayKey()) : t('sync.never'));
  // (the view recomputes as a tap is queued and as one is acked: the count follows it; the minute tick for the wait)
  const waiting = $derived((void week.view, week.offline ? queued().length : 0));
  const stuck = $derived((void week.view, week.offline || week.demo ? 0 : unsentStuck(minuteNow().getTime())));
  const label = $derived(week.syncing ? t('sync.syncing') : t('sync.retryLabel', { time }) + (waiting ? t('sync.queuedLabel', { n: waiting }) : ''));
</script>

{#if week.offline || stuck}
  <button type="button" class="chip sync" aria-label={week.offline ? label : undefined} aria-disabled={week.syncing} data-sfx="sync"
    data-sync-waiting={week.offline ? waiting : undefined} data-sync-stuck={week.offline ? undefined : stuck} onclick={() => week.refresh({ unpark: true })}>
    <span class="ico" class:spin={week.syncing}><Icon name="refresh" size={14} stroke={2.2} /></span>
    <span aria-hidden={week.offline || undefined}>{week.syncing ? t('sync.syncing') : week.offline ? t('sync.offline') : t('sync.stuck', { n: stuck })}</span>
    {#if week.offline && waiting && !week.syncing}<span class="n" aria-hidden="true">{t('sync.queued', { n: waiting })}</span>{/if}
  </button>
{/if}

<style>
  /* the kit's .chip (theme.css: its 44 hit, its press) as a card under the HUD row */
  .sync { gap: 6px; padding: 0 12px 0 9px; border-radius: var(--r-chip); background: var(--c-card); color: var(--c-ink); box-shadow: var(--sh-obj); }
  .sync:active { transform: translateY(3px); box-shadow: var(--sh-obj-press); }
  /* (同期中 can't act, but stays put: the kit's sunk chip would drop it 2px) */
  .sync[aria-disabled='true'] { cursor: default; transform: none; }
  .ico { display: inline-flex; color: var(--c-coral); flex: none; }
  /* the waiting count: a small coral-ringed tag */
  .n { padding: 3px 7px; margin-right: -5px; border-radius: var(--r-pill); color: var(--coral-text); box-shadow: inset 0 0 0 1.5px currentColor; }
  .spin { animation: if-spin 1s linear infinite; }
</style>
