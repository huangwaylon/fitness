<script lang="ts">
  // お金's 定期: each recurring cost in the month on screen, its state (記録ずみ, 今月はなし, 停止中) or, still to
  // record, its one-tap 記録: the month's instance (its id the cost's and the month's, so the other phone's tap is the
  // same entry); a variable amount (or one missing its category) opens the form on it instead.
  import Phrases from '../ui/Phrases.svelte';
  import type { FinEntry } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { RecurRow, Names } from './view.ts';

  interface Props {
    rows: readonly RecurRow[];
    names: Names;
    onrecord: (e: FinEntry) => void;
    onopen: (r: RecurRow) => void;
  }
  let { rows, names, onrecord, onopen }: Props = $props();
  const STATE = { recorded: 'fin.recorded', off: 'fin.notThis', stopped: 'fin.stopped' } as const;
</script>

{#if !rows.length}
  <p class="card pad none"><Phrases text={t('fin.noRecur')} /></p>
{:else}
  <div class="card dense" data-fin-recur>
    {#each rows as r (r.t.id)}
      <div class="row" data-fin-tpl={r.t.id} data-state={r.state}>
        <span class="tx">
          <b class="w">{r.t.desc}</b>
          <small class="meta">{names[r.t.payer]} · {r.t.amt === null ? t('fin.variable') : formatYen(r.t.amt)}</small>
        </span>
        {#if r.state === 'due'}
          {@const entry = r.entry}
          <button type="button" class="chip s rec" data-fin-record={r.t.id} aria-label={t('fin.recordOne', { desc: r.t.desc })} aria-haspopup={entry ? undefined : 'dialog'}
            data-sfx="confirm" onclick={() => (entry ? onrecord(entry) : onopen(r))}>{t('fin.record')}</button>
        {:else}
          <span class="st" class:ok={r.state === 'recorded'}>{t(STATE[r.state])}</span>
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .none { margin: 0; text-align: center; font-weight: 700; color: var(--text-soft); }
  .row { min-height: 52px; }
  .tx { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .w { font: 700 var(--fs-body)/1.25 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { font: 700 var(--fs-s)/1.25 var(--font-ui); color: var(--text-soft); }
  .st { flex: none; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--text-soft); }
  .st.ok { color: var(--leaf-text); }
  .rec { --ctl: var(--c-leaf); color: var(--c-ink); }
</style>
