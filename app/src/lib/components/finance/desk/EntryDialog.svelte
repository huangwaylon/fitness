<script lang="ts">
  // A new entry from the desk (DeskApp.svelte): an expense (＋ 追加) or a settlement (精算: prefilled with who owes whom
  // and how much, so one click brings the balance to 0). The form's order is the phone's (金額 → 内容 → カテゴリー →
  // 支払った人 → 日付 → 分担); よく使うメモ as chips. Saved as one batch (⌘Z undoes it). 保存 always answers: a refused
  // field says why at the field (the phone's form: from the value refused, cleared as it's edited), focused. A dialog
  // centred on the desk's window, not a bottom sheet.
  import { untrack } from 'svelte';
  import Sheet from '../../ui/Sheet.svelte';
  import Phrases from '../../ui/Phrases.svelte';
  import { FIN_BP, FIN_DESC, isFinYen, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import { isLocalDate } from '#lib/contract/api.ts';
  import { parsePercent, parseYen, formatYen } from '#lib/finance/money.ts';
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
  // the form filled when it opens (on `kind` alone: reading `payer` or the config here re-ran it on a payer picked or a
  // read of the record, putting every field back)
  $effect(() => {
    const k = kind;
    untrack(() => {
      open = k !== null;
      if (!k) return;
      payer = k === 's' && settle ? settle.payer : me;
      amt = k === 's' && settle ? String(settle.amt) : '';
      desc = k === 's' ? '精算' : '';
      cat = '';
      d = today;
      aPct = String(aDefault(payer));
      refused = null;
    });
  });
  const aDefault = (p: PersonId): number => {
    const ps = defaultSplitFor(config, p);
    return percentOf(p === 'A' ? ps : FIN_BP - ps);
  };

  // (full-width digits, ￥ and ，as a Japanese keyboard types them: the shared readers take them)
  const yen = $derived(parseYen(amt));
  const pct = $derived(parsePercent(aPct));
  const ok = $derived(isFinYen(yen) && isLocalDate(d) && (kind === 's' || pct !== null));
  /** The values 保存 refused (each field's error shows while it still holds that value). */
  let refused = $state<{ amt: string; d: string; aPct: string } | null>(null);
  const amtError = $derived(refused && refused.amt === amt && !isFinYen(yen) ? '1250のように金額を入力してください。' : null);
  const dateError = $derived(refused && refused.d === d && !isLocalDate(d) ? '日付を入力してください。' : null);
  const shareError = $derived(refused && kind === 'x' && refused.aPct === aPct && pct === null ? '分担は0〜100で入力してください。' : null);
  let form = $state<HTMLFormElement>();

  function save(): void {
    if (!kind) return;
    if (!ok) {
      refused = { amt, d, aPct };
      queueMicrotask(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const aBp = (pct ?? 0) * 100;
    onsave({ k: kind, d, amt: yen!, payer, ps: kind === 's' ? 0 : payer === 'A' ? aBp : FIN_BP - aBp, desc: desc.trim().slice(0, FIN_DESC), cat: kind === 's' ? '' : cat });
    open = false;
  }
</script>

<Sheet name="money.desk.add" bind:open title={kind === 's' ? '精算する' : '支出を追加'} onclose={onclose} focusField>
  <form class="f" bind:this={form} onsubmit={(e) => (e.preventDefault(), save())} novalidate data-desk-form={kind}>
    <label><span>金額</span><input class="input" inputmode="numeric" bind:value={amt} placeholder="0" aria-invalid={amtError ? 'true' : undefined}
      aria-describedby={amtError ? 'desk-f-amt-e' : undefined} data-f-amt />
      {#if amtError}<small class="err" id="desk-f-amt-e" role="status" data-f-error="amt">{amtError}</small>{/if}</label>
    {#if kind === 's'}
      <p class="soft"><Phrases text={`${names[payer]}が${names[payer === 'A' ? 'B' : 'A']}に${yen ? formatYen(yen) : '…'}を返したことを記録します。`} /></p>
    {/if}
    <label><span>メモ</span><input class="input" bind:value={desc} maxlength={FIN_DESC} data-f-desc /></label>
    {#if kind === 'x' && config.notes.length}
      <div class="chips" role="group" aria-label="よく使うメモ">
        {#each config.notes as n (n)}<button type="button" class="chip" aria-pressed={desc === n} onclick={() => (desc = n)}>{n}</button>{/each}
      </div>
    {/if}
    {#if kind === 'x'}
      <label><span>カテゴリー</span>
        <select class="input" bind:value={cat} data-f-cat>
          <option value="">未分類</option>
          {#each config.cats as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
    {/if}
    <div class="two">
      <label><span>支払った人</span>
        <select class="input" bind:value={payer} onchange={() => (aPct = String(aDefault(payer)))} data-f-payer>
          <option value="A">{names.A}</option><option value="B">{names.B}</option>
        </select>
      </label>
      <label><span>日付</span><input class="input" type="date" bind:value={d} aria-invalid={dateError ? 'true' : undefined}
        aria-describedby={dateError ? 'desk-f-date-e' : undefined} data-f-date />
        {#if dateError}<small class="err" id="desk-f-date-e" role="status" data-f-error="date">{dateError}</small>{/if}</label>
    </div>
    {#if kind === 'x'}
      <label><span>分担（{names.A}の分 %）</span>
        <input class="input" inputmode="numeric" bind:value={aPct} aria-invalid={shareError ? 'true' : undefined} data-f-share />
        {#if shareError}<small class="err" role="status" data-f-error="share">{shareError}</small>
        {:else if pct !== null}<small class="soft">{names.A} {pct}% · {names.B} {100 - pct}%</small>{/if}
      </label>
    {/if}
    <button type="submit" class="btn small" data-f-save>{kind === 's' ? '精算を記録' : '保存'}</button>
  </form>
</Sheet>

<style>
  .f { display: grid; gap: 12px; padding: 0 0 12px; font: 700 var(--fs-body)/1.35 var(--font-ui); }
  label { display: grid; gap: 4px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .soft { color: var(--ink-2); font-weight: 400; margin: 0; }
  .err { color: var(--danger); font-weight: 700; }
  /* centred in the window with a margin (a dialog on the desk, not the phone's bottom sheet) */
  :global(dialog:has(> .inner > [data-desk-form])) {
    margin: auto; max-width: 480px; width: calc(100% - 64px); max-height: calc(100dvh - 64px); border-radius: var(--r-sheet);
  }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { font: inherit; font-size: 13px; padding: 4px 10px; border-radius: 999px; border: 2px solid var(--edge); background: var(--f-surface); cursor: pointer; color: var(--ink); }
  .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .btn { justify-self: end; }
</style>
