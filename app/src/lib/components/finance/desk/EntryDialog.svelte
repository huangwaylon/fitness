<script lang="ts">
  // A new entry from the desk (DeskApp.svelte): an expense (＋ 追加) or a settlement (精算: prefilled with who owes whom
  // and how much, so one click brings the balance to 0). The form's order is the phone's (金額 → 内容 → カテゴリー →
  // 支払った人 → 日付 → 分担); メモ presets as chips. Saved as one batch (⌘Z undoes it).
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import { FIN_BP, FIN_DESC, isFinYen, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import { isLocalDate } from '#lib/contract/api.ts';
  import { parseYen, formatYen } from '#lib/finance/money.ts';
  import { defaultSplitFor, percentOf } from '#lib/finance/split.ts';
  import type { PersonId } from '#lib/types.ts';

  interface Props {
    /** The kind to make (null: closed); `settle` the prefill. */
    kind: 'x' | 's' | null;
    settle: { payer: PersonId; amt: number } | null;
    config: FinConfig;
    names: Record<PersonId, string>;
    me: PersonId;
    today: string;
    onsave: (e: Omit<FinEntry, 'id'>) => void;
    onclose: () => void;
  }
  let { kind, settle, config, names, me, today, onsave, onclose }: Props = $props();

  let open = $state(false);
  let amt = $state('');
  let desc = $state('');
  let cat = $state('');
  let payer = $state<PersonId>('A');
  let d = $state('');
  /** A's share, whole percent, as typed. */
  let aPct = $state('50');
  $effect(() => {
    open = kind !== null;
    if (!kind) return;
    payer = kind === 's' && settle ? settle.payer : me;
    amt = kind === 's' && settle ? String(settle.amt) : '';
    desc = kind === 's' ? '精算' : '';
    cat = '';
    d = today;
    aPct = String(aDefault(payer));
  });
  const aDefault = (p: PersonId): number => {
    const ps = defaultSplitFor(config, p);
    return percentOf(p === 'A' ? ps : FIN_BP - ps);
  };

  const yen = $derived(parseYen(amt));
  const pct = $derived(/^\d{1,3}$/.test(aPct.trim()) && Number(aPct) <= 100 ? Number(aPct) : null);
  const ok = $derived(isFinYen(yen) && isLocalDate(d) && (kind === 's' || pct !== null));

  function save(): void {
    if (!ok || !kind) return;
    const aBp = (pct ?? 0) * 100;
    onsave({ k: kind, d, amt: yen!, payer, ps: kind === 's' ? 0 : payer === 'A' ? aBp : FIN_BP - aBp, desc: desc.trim().slice(0, FIN_DESC), cat: kind === 's' ? '' : cat });
    open = false;
  }
</script>

<Sheet name="money.desk.add" bind:open title={kind === 's' ? '精算する' : '記録を追加'} onclose={onclose} focusField>
  <form class="f" onsubmit={(e) => (e.preventDefault(), save())} data-desk-form={kind}>
    <label><span>金額</span><input class="input" inputmode="numeric" bind:value={amt} placeholder="0" data-f-amt /></label>
    {#if kind === 's'}
      <p class="soft"><Phrases text={`${names[payer]}が${names[payer === 'A' ? 'B' : 'A']}に${yen ? formatYen(yen) : '…'}を渡した記録です。`} /></p>
    {/if}
    <label><span>内容</span><input class="input" bind:value={desc} maxlength={FIN_DESC} data-f-desc /></label>
    {#if kind === 'x' && config.notes.length}
      <div class="chips" role="group" aria-label="メモ">
        {#each config.notes as n (n)}<button type="button" class="chip" aria-pressed={desc === n} onclick={() => (desc = n)}>{n}</button>{/each}
      </div>
    {/if}
    {#if kind === 'x'}
      <label><span>カテゴリー</span>
        <select class="input" bind:value={cat} data-f-cat>
          <option value="">（なし）</option>
          {#each config.cats as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
    {/if}
    <div class="two">
      <label><span>{kind === 's' ? '渡した人' : '支払った人'}</span>
        <select class="input" bind:value={payer} onchange={() => (aPct = String(aDefault(payer)))} data-f-payer>
          <option value="A">{names.A}</option><option value="B">{names.B}</option>
        </select>
      </label>
      <label><span>日付</span><input class="input" type="date" bind:value={d} data-f-date /></label>
    </div>
    {#if kind === 'x'}
      <label><span>分担（{names.A}の分 %）</span>
        <input class="input" inputmode="numeric" bind:value={aPct} data-f-share />
        {#if pct !== null}<small class="soft">{names.A} {pct}% · {names.B} {100 - pct}%</small>{/if}
      </label>
    {/if}
    <button type="submit" class="btn small" disabled={!ok} data-f-save>{kind === 's' ? '精算を記録' : '保存'}</button>
  </form>
</Sheet>

<style>
  .f { display: grid; gap: 12px; padding: 0 0 12px; font: 700 var(--fs-body)/1.35 var(--font-ui); }
  label { display: grid; gap: 4px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .soft { color: var(--text-soft); font-weight: 400; margin: 0; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { font: inherit; font-size: 13px; padding: 4px 10px; border-radius: 999px; border: 2px solid var(--c-lip); background: var(--c-card); cursor: pointer; color: var(--c-ink); }
  .chip[aria-pressed='true'] { background: var(--c-yuzu); border-color: var(--c-yuzu-lip); }
  .btn { justify-self: end; }
</style>
