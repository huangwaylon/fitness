<script lang="ts">
  // お金's 記録: the month's entries by day, newest first (a day's spend at its head: settlements listed, not counted),
  // each row the edit's button (44–52 px: what, then who paid, the category and my share; the amount at the end). A row
  // still on its way says 保存中… and waits. Under them, the month's deleted entries, each with 戻す.
  import Phrases from '../ui/Phrases.svelte';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { deletedIn, groupByDate } from '#lib/finance/balance.ts';
  import type { PersonId } from '#lib/types.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import { dayLabel, myPercent, otherOf, type Names } from './view.ts';

  interface Props {
    entries: readonly FinEntry[];
    month: string;
    me: PersonId;
    names: Names;
    pending: ReadonlySet<string>;
    onedit: (e: FinEntry) => void;
    onrestore: (e: FinEntry) => void;
  }
  let { entries, month, me, names, pending, onedit, onrestore }: Props = $props();

  const groups = $derived(groupByDate(entries.filter((e) => e.d.slice(0, 7) === month)));
  const gone = $derived(deletedIn(entries, month));
  const what = (e: FinEntry) => e.desc || (e.k === 's' ? t('fin.settle') : e.cat || t('fin.noCat'));
</script>

{#if !groups.length}
  <p class="card pad none" data-fin-empty><Phrases text={t('fin.empty')} /></p>
{/if}
{#each groups as g (g.d)}
  <section class="day" data-fin-day={g.d}>
    <h4 class="sec-label head">{dayLabel(g.d, i18n.locale)}{#if g.total}<span class="n yen">{formatYen(g.total)}</span>{/if}</h4>
    <div class="card dense">
      {#each g.entries as e (e.id)}
        {@const wait = pending.has(e.id)}
        <button type="button" class="row ent" data-fin-entry={e.id} data-fin-pending={wait || undefined} aria-haspopup="dialog" aria-disabled={wait || undefined}
          data-sfx={wait ? 'none' : 'tick'} onclick={() => !wait && onedit(e)}>
          <span class="tx">
            <b class="w">{what(e)}</b>
            <small class="meta">
              {#if wait}{t('fin.pending')}
              {:else if e.k === 's'}<span class="tag">{t('fin.settle')}</span> {names[e.payer]} → {names[otherOf(e.payer)]}
              {:else}{names[e.payer]} · {e.cat || t('fin.noCat')} · {t('fin.share', { pct: myPercent(e, me) })}{/if}
            </small>
          </span>
          <span class="amt yen" class:s={e.k === 's'}>{formatYen(e.amt)}</span>
        </button>
      {/each}
    </div>
  </section>
{/each}

{#if gone.length}
  <details class="gone" data-fin-deleted>
    <summary class="sec-label">{t('fin.deleted')} <span class="yen">{gone.length}</span></summary>
    <div class="card dense">
      {#each gone as e (e.id)}
        <div class="row">
          <span class="tx"><b class="w">{what(e)}</b><small class="meta">{dayLabel(e.d, i18n.locale)} · {names[e.payer]}</small></span>
          <span class="amt yen">{formatYen(e.amt)}</span>
          <button type="button" class="chip s" data-fin-restore={e.id} aria-label={t('fin.restoreOne', { desc: what(e) })} data-sfx="undo" onclick={() => onrestore(e)}>{t('fin.restore')}</button>
        </div>
      {/each}
    </div>
  </details>
{/if}

<style>
  .none { margin: 0; text-align: center; font-weight: 700; color: var(--text-soft); }
  .day .sec-label.head { margin: 12px 4px 6px; }
  .ent { min-height: 52px; }
  .ent[aria-disabled='true'] { cursor: default; }
  .ent[aria-disabled='true'] .w, .ent[aria-disabled='true'] .amt { opacity: .6; }
  .tx { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .w { font: 700 var(--fs-body)/1.25 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { font: 700 var(--fs-s)/1.25 var(--font-ui); color: var(--text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amt { flex: none; font: 600 var(--fs-talk)/1 var(--font-num); font-variant-numeric: tabular-nums; }
  .amt.s { color: var(--text-soft); }
  .tag { display: inline-block; padding: 1px 6px; border-radius: var(--r-pill); background: color-mix(in srgb, var(--c-lip) 40%, transparent); color: var(--text); }
  .gone { margin-top: 14px; }
  .gone summary { cursor: pointer; min-height: var(--hit); display: flex; align-items: center; gap: 6px; }
  .gone .card { margin-top: 6px; }
</style>
