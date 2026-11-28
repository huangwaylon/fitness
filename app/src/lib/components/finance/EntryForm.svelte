<script lang="ts">
  // お金's entry form (＋, a row's 編集, 精算, a variable recurring month), the kit's form sheet (✕ in its title bar, 保存
  // at its foot), its fields in the order they're touched (the old app's): 金額 → メモ (its presets as chips) →
  // カテゴリー (chips) → 支払った人 (the villagers' names) → 日付 → 分担 (presets, the live breakdown in yen: finSplit,
  // so the two parts add back to the amount). A settlement (精算: the payer covers none of it) asks only the amount, who
  // paid and the day. In 編集 its 削除 acts at once (取り消す on the banner). A half-filled form asks before it closes.
  import { untrack } from 'svelte';
  import Sheet from '../ui/Sheet.svelte';
  import Chip from '../ui/Chip.svelte';
  import ChipRow from '../ui/ChipRow.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import Icon from '../ui/Icon.svelte';
  import { FIN_DESC, type FinConfig, type FinEntry } from '#lib/contract/finance.ts';
  import { formatYen, parseYen } from '#lib/finance/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { t } from '#lib/i18n/index.ts';
  import { breakdown, draftErrors, draftShare, entryOf, otherOf, splitPickOf, splitPresets, type Draft, type Names, type SplitPick } from './view.ts';

  interface Props {
    open: boolean;
    /** The draft it opens on. */
    draft: Draft;
    /** The entry's id (a new UUID, a recurring month's instance, or the edited entry's). */
    id: string;
    /** The entry being edited (its 削除), else null. */
    editing: FinEntry | null;
    config: FinConfig;
    names: Names;
    onsave: (e: FinEntry) => void;
    onremove: (e: FinEntry) => void;
  }
  let { open = $bindable(), draft: start, id, editing, config, names, onsave, onremove }: Props = $props();

  let d = $state<Draft>(untrack(() => ({ ...start })));
  let tried = $state(false);
  const uid = $props.id();
  const first = untrack(() => JSON.stringify(start));
  const dirty = () => JSON.stringify(d) !== first;
  const errors = $derived(tried ? draftErrors(d) : { amt: false, cat: false });
  const settle = $derived(d.k === 's');
  const cats = $derived(d.cat && !config.cats.includes(d.cat) ? [...config.cats, d.cat] : config.cats);
  const payers = $derived((['A', 'B'] as const).map((p) => ({ id: p, label: names[p] })));
  const pick = $derived(splitPickOf(d.ps));
  const presets = $derived(splitPresets(d.ps).map((p) => ({ id: p.id, label: label(p.id, p.ps) })));
  const yen = $derived(parseYen(d.amt) ?? 0);
  const parts = $derived(breakdown(Math.min(Math.max(0, yen), 100_000_000), draftShare(d, config), d.payer));
  const title = $derived(settle ? t('fin.form.settle') : editing ? t('fin.form.edit') : t('fin.form.new'));

  function label(p: SplitPick, ps: number | null): string {
    if (p === 'def') return t('fin.split.def');
    if (p === 'half') return t('fin.split.half');
    if (p === 'payer') return t('fin.split.all', { name: names[d.payer] });
    if (p === 'other') return t('fin.split.all', { name: names[otherOf(d.payer)] });
    return `${Math.round((ps ?? 0) / 100)}%`;
  }
  function setSplit(p: SplitPick) {
    d.ps = splitPresets(d.ps).find((x) => x.id === p)!.ps;
  }
  function setPayer(p: PersonId) {
    // (the share is the payer's: a preset that names a side follows the side, not the payer)
    if (d.ps === 0 || d.ps === 10_000) d.ps = 10_000 - d.ps;
    d.payer = p;
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    tried = true;
    const out = entryOf(d, id, config);
    if (!out) return;
    onsave(out);
    open = false;
  }
  function remove() {
    if (!editing) return;
    open = false;
    onremove(editing);
  }
</script>

{#snippet footer()}
  <button type="submit" form="{uid}-f" class="btn" data-fin-save data-sfx="confirm">{t('common.save')}</button>
{/snippet}

<Sheet bind:open {title} focusField {footer} {dirty} name="money.form">
  <form class="form" id="{uid}-f" data-fin-form={settle ? 'settle' : 'expense'} onsubmit={submit} novalidate>
    <label class="f">
      <span class="fl">{t('fin.f.amt')}</span>
      <span class="amt">
        <span class="cur" aria-hidden="true">¥</span>
        <input class="input num" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" bind:value={d.amt} data-fin-field="amt" data-sfx="none"
          aria-invalid={errors.amt || undefined} aria-describedby={errors.amt ? `${uid}-a` : undefined} />
      </span>
      {#if errors.amt}<span class="err" id="{uid}-a" role="alert" data-fin-error="amt">{t('fin.err.amt')}</span>{/if}
    </label>

    <div class="f">
      <label class="fl" for="{uid}-d">{t('fin.f.desc')}</label>
      <input class="input" id="{uid}-d" type="text" enterkeyhint="done" maxlength={FIN_DESC} bind:value={d.desc} data-fin-field="desc" data-sfx="none" />
      {#if config.notes.length && !settle}
        <div class="bleed"><ChipRow label={t('fin.f.desc')}>
          {#each config.notes as n (n)}<Chip label={n} selected={d.desc === n} data-fin-note={n} onclick={() => (d.desc = d.desc === n ? '' : n)} />{/each}
        </ChipRow></div>
      {/if}
    </div>

    {#if !settle}
      <div class="f">
        <span class="fl">{t('fin.f.cat')}</span>
        <div class="bleed"><ChipRow label={t('fin.f.cat')}>
          {#each cats as c (c)}<Chip label={c} selected={d.cat === c} data-fin-cat={c} onclick={() => (d.cat = c)} />{/each}
        </ChipRow></div>
        {#if errors.cat}<span class="err" role="alert" data-fin-error="cat">{t('fin.err.cat')}</span>{/if}
      </div>
    {/if}

    <div class="f">
      <span class="fl">{t('fin.f.payer')}</span>
      <Segmented items={payers} value={d.payer} label={t('fin.f.payer')} attr="fin-payer" onpick={setPayer} />
    </div>

    <label class="f">
      <span class="fl">{t('fin.f.date')}</span>
      <input class="input" type="date" required bind:value={d.d} data-fin-field="date" data-sfx="none" />
    </label>

    {#if !settle}
      <div class="f">
        <span class="fl">{t('fin.f.split')}</span>
        <Segmented items={presets} value={pick} label={t('fin.f.split')} attr="fin-split" size="s" grow onpick={setSplit} />
        <p class="parts" data-fin-parts aria-live="polite">
          {#each ['A', 'B'] as const as p (p)}<span>{t('fin.split.part', { name: names[p], yen: formatYen(parts[p]) })}</span>{/each}
        </p>
      </div>
    {/if}

    {#if editing}
      <div class="card dense"><button type="button" class="row danger" data-fin-remove data-sfx="tick" onclick={remove}><Icon name="trash" size={20} />{t('fin.remove')}</button></div>
    {/if}
  </form>
</Sheet>

<style>
  .form { display: grid; gap: 14px; padding-bottom: 4px; }
  .f { display: grid; gap: 6px; min-width: 0; }
  .fl { font: 700 var(--fs-s)/1.2 var(--font-ui); color: var(--text-soft); letter-spacing: .03em; padding-left: 4px; }
  .amt { position: relative; display: block; }
  .amt .cur { position: absolute; left: 14px; top: 50%; translate: 0 -50%; font: 600 var(--fs-talk)/1 var(--font-num); color: var(--text-soft); pointer-events: none; }
  .amt .input { width: 100%; padding-left: 34px; font-size: max(var(--fs-input), 1.25rem); }
  input[type='date'] { display: block; text-align: start; -webkit-appearance: none; appearance: none; }
  .bleed { margin: 0 calc(-1 * var(--side)); }
  .bleed :global(.chip-row) { padding: 6px var(--side); }
  .err { font-size: var(--fs-s); color: var(--coral-text); padding-left: 4px; }
  .parts { margin: 0; display: flex; justify-content: space-between; gap: 8px; padding: 0 4px; font: 700 var(--fs-s)/1.3 var(--font-ui); color: var(--text-soft); font-variant-numeric: tabular-nums; }
  .danger { color: var(--coral-text); font: 700 var(--fs-body)/1.2 var(--font-ui); }
</style>
