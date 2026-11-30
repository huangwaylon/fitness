<script lang="ts">
  // 設定 on the desk (DeskApp.svelte): the categories (add, remove, reorder), each person's default share as the payer,
  // the メモ presets. Forward only: a change is what new entries default to; no past entry is rewritten (its own
  // category and share stay as recorded). Saved as the config's one op (⌘Z undoes it). And アクセントカラー, the phone's
  // 設定's swatches: this device's only (accent.svelte.ts), applied at once, never part of 保存.
  import { untrack } from 'svelte';
  import { FIN_BP, FIN_CAT, FIN_DESC, type FinConfig } from '#lib/contract/finance.ts';
  import { percentOf } from '#lib/finance/split.ts';
  import { parsePercent } from '#lib/finance/money.ts';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { ACCENTS, finAccent, setAccent } from '../accent.svelte.ts';

  interface Props {
    config: FinConfig;
    names: Record<PersonId, string>;
    onsave: (c: FinConfig) => void;
    /** The config's 履歴 (the desk's drawer). */
    onhistory: () => void;
  }
  let { config, names, onsave, onhistory }: Props = $props();

  let cats = $state<string[]>([]);
  let notes = $state<string[]>([]);
  let split = $state({ A: '50', B: '50' });
  let newCat = $state('');
  let newNote = $state('');
  // the form from the config whenever its values change (another device's save too), by value: every read of the
  // record makes a new config object, and a reset on each would drop unsaved edits on any focus return or send
  const savedJson = $derived(JSON.stringify({ cats: config.cats, notes: config.notes, split: config.split }));
  function reset(): void {
    cats = [...config.cats];
    notes = [...config.notes];
    split = { A: String(percentOf(config.split.A)), B: String(percentOf(config.split.B)) };
  }
  $effect(() => {
    void savedJson;
    untrack(reset);
  });
  const pct = parsePercent;
  const ok = $derived(cats.length > 0 && pct(split.A) !== null && pct(split.B) !== null);
  const dirty = $derived(JSON.stringify(cats) !== JSON.stringify(config.cats) || JSON.stringify(notes) !== JSON.stringify(config.notes)
    || pct(split.A) !== percentOf(config.split.A) || pct(split.B) !== percentOf(config.split.B));

  function add(list: string[], v: string, max: number): string[] {
    const s = v.trim().slice(0, max);
    return s && !list.includes(s) ? [...list, s] : list;
  }
  function move(i: number, by: number): void {
    const j = i + by;
    if (j < 0 || j >= cats.length) return;
    const next = [...cats];
    [next[i], next[j]] = [next[j], next[i]];
    cats = next;
  }
  function save(): void {
    if (!ok) return;
    onsave({ cats, notes, split: { A: Math.min(FIN_BP, pct(split.A)! * 100), B: Math.min(FIN_BP, pct(split.B)! * 100) } });
  }
</script>

<div class="cfg" data-desk-config>
  <section>
    <h2>カテゴリー</h2>
    <ol class="cats">
      {#each cats as c, i (c)}
        <li>
          <span>{c}</span>
          <button type="button" aria-label="{c}を上へ" disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
          <button type="button" aria-label="{c}を下へ" disabled={i === cats.length - 1} onclick={() => move(i, 1)}>↓</button>
          <button type="button" aria-label="{c}を削除" onclick={() => (cats = cats.filter((x) => x !== c))}>✕</button>
        </li>
      {/each}
    </ol>
    <form class="add" onsubmit={(e) => (e.preventDefault(), (cats = add(cats, newCat, FIN_CAT)), (newCat = ''))}>
      <input class="input" bind:value={newCat} maxlength={FIN_CAT} placeholder="新しいカテゴリー" data-cfg-cat />
      <button type="submit">追加</button>
    </form>
  </section>

  <section>
    <h2>既定の分担 <small>払った人が持つ分</small></h2>
    <label><span>{names.A}が払ったとき、{names.A}の分</span><span class="pct"><input class="input" inputmode="numeric" bind:value={split.A} data-cfg-a />%</span></label>
    <label><span>{names.B}が払ったとき、{names.B}の分</span><span class="pct"><input class="input" inputmode="numeric" bind:value={split.B} data-cfg-b />%</span></label>
  </section>

  <section>
    <h2>よく使うメモ</h2>
    <ul class="notes">
      {#each notes as n (n)}<li><span>{n}</span><button type="button" aria-label="{n}を削除" onclick={() => (notes = notes.filter((x) => x !== n))}>✕</button></li>{/each}
    </ul>
    <form class="add" onsubmit={(e) => (e.preventDefault(), (notes = add(notes, newNote, FIN_DESC)), (newNote = ''))}>
      <input class="input" bind:value={newNote} maxlength={FIN_DESC} placeholder="新しいメモ" />
      <button type="submit">追加</button>
    </form>
  </section>

  <section>
    <h2 id="desk-accent-label">{t('fin.set.accent')} <small>{t('fin.set.accentHint')}</small></h2>
    <div class="swatches" role="radiogroup" aria-labelledby="desk-accent-label" data-desk-accents>
      {#each ACCENTS as preset (preset)}
        <label class="swatch" title={t(`fin.accent.${preset}`)}>
          <input type="radio" name="desk-accent" value={preset} checked={finAccent.current === preset} aria-label={t(`fin.accent.${preset}`)}
            onchange={() => setAccent(preset)} data-desk-accent-option={preset} />
          <!-- (the preset's own accent scoped on the disc it paints: fin-palette.css) -->
          <span class="swatch-disc" data-fin-swatch={preset} aria-hidden="true"></span>
        </label>
      {/each}
    </div>
  </section>

  <footer>
    <p class="soft">変更はこれからの記録だけに使われます。過去の記録のカテゴリーや分担は変わりません。</p>
    <button type="button" onclick={onhistory} data-cfg-history>履歴</button>
    <button type="button" disabled={!dirty} onclick={reset}>元に戻す</button>
    <button type="button" class="primary" disabled={!ok || !dirty} onclick={save} data-cfg-save>保存</button>
  </footer>
</div>

<style>
  .cfg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-content: start; overflow-y: auto; flex: 1; min-height: 0; padding: 4px 2px 24px; }
  section { background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; padding: 12px; display: grid; gap: 10px; align-content: start; }
  h2 { font-size: 15px; margin: 0; }
  h2 small { font-size: 13px; color: var(--ink-3); font-weight: 500; margin-left: 6px; }
  ol, ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  li { display: flex; align-items: center; gap: 4px; font-size: 14px; }
  li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .cfg li button { padding: 2px 8px; }
  .add { display: flex; gap: 6px; }
  .add input { flex: 1; min-width: 0; font-size: var(--fs-input); min-height: 34px; padding: 4px 8px; }
  label { display: grid; gap: 4px; font-size: 13px; font-weight: 700; }
  .pct { display: flex; align-items: center; gap: 4px; }
  .pct input { width: 80px; font-size: var(--fs-input); min-height: 34px; padding: 4px 8px; }
  footer { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; }
  footer p { flex: 1; margin: 0; font-size: 13px; }
  .soft { color: var(--ink-2); }
  .cfg .primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  /* アクセントカラー: the phone's swatches (fin.css .swatch), a 28px disc in a 36px target, the chosen one ringed */
  .swatches { display: flex; flex-wrap: wrap; gap: 6px; margin-inline-start: -4px; }
  .swatch { position: relative; display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; }
  .swatch input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .swatch-disc { width: 28px; height: 28px; border-radius: 50%; background: var(--accent); }
  .swatch:has(input:checked) .swatch-disc { box-shadow: 0 0 0 2px var(--f-surface), 0 0 0 4px var(--ink); }
  .swatch:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 0; }
</style>
