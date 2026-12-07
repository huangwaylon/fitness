<script lang="ts">
  // 設定 on the desk (DeskApp.svelte): categories, each person's default split as the payer, メモ presets; forward only
  // (no past entry rewritten), only the changed fields saved, one op (⌘Z undoes it). アクセントカラー: this device's only.
  // The member's own import rules below (RulesPanel.svelte: saved apart, their fin_r).
  import { untrack } from 'svelte';
  import { FIN_CAT, FIN_DESC, type FinConfig } from '#lib/contract/finance.ts';
  import { percentBp } from '#lib/finance/money.ts';
  import { sameData } from '#lib/contract/sameData.ts';
  import { shareText } from '../entryDraft.ts';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { ACCENTS, finAccent, setAccent } from '../accent.svelte.ts';
  import type { FinRules } from '#lib/contract/finRules.ts';
  import RulesPanel from './RulesPanel.svelte';

  interface Props {
    config: FinConfig;
    names: Record<PersonId, string>;
    /** The fields changed (the rest of the config kept as the record has it). */
    onsave: (c: Partial<FinConfig>) => void;
    /** The config's 履歴 (the desk's drawer). */
    onhistory: () => void;
    /** This member's import rules (their own: RulesPanel.svelte), saved as one op. */
    me: PersonId;
    rules: FinRules | null;
    onrules: (next: FinRules) => void;
  }
  let { config, names, onsave, onhistory, me, rules, onrules }: Props = $props();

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
    split = { A: shareText(config.split.A), B: shareText(config.split.B) };
  }
  $effect(() => {
    void savedJson;
    untrack(reset);
  });
  const bp = $derived({ A: percentBp(split.A), B: percentBp(split.B) });
  const ok = $derived(cats.length > 0 && bp.A !== null && bp.B !== null);
  const changed = $derived<Partial<FinConfig>>({
    ...(sameData(cats, config.cats) ? {} : { cats }),
    ...(sameData(notes, config.notes) ? {} : { notes }),
    ...(bp.A === config.split.A && bp.B === config.split.B ? {} : { split: { A: bp.A!, B: bp.B! } })
  });
  const dirty = $derived(Object.keys(changed).length > 0);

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
    if (ok && dirty) onsave(changed);
  }
</script>

<div class="cfg" data-desk-config>
  <section>
    <h2>Categories</h2>
    <ol class="cats">
      {#each cats as c, i (c)}
        <li>
          <span>{c}</span>
          <button type="button" aria-label="Move {c} up" disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
          <button type="button" aria-label="Move {c} down" disabled={i === cats.length - 1} onclick={() => move(i, 1)}>↓</button>
          <button type="button" aria-label="Remove {c}" onclick={() => (cats = cats.filter((x) => x !== c))}>✕</button>
        </li>
      {/each}
    </ol>
    <form class="add" onsubmit={(e) => (e.preventDefault(), (cats = add(cats, newCat, FIN_CAT)), (newCat = ''))}>
      <input class="input" bind:value={newCat} maxlength={FIN_CAT} placeholder="New category" data-cfg-cat />
      <button type="submit">Add</button>
    </form>
  </section>

  <section>
    <h2>Default split <small>the payer’s share</small></h2>
    <label><span>{names.A} pays</span><span class="pct"><input class="input" inputmode="decimal" bind:value={split.A} aria-label="Default split when {names.A} pays, {names.A}’s %" data-cfg-a />%</span></label>
    <label><span>{names.B} pays</span><span class="pct"><input class="input" inputmode="decimal" bind:value={split.B} aria-label="Default split when {names.B} pays, {names.B}’s %" data-cfg-b />%</span></label>
  </section>

  <section>
    <h2>Frequent memos</h2>
    <ul class="notes">
      {#each notes as n (n)}<li><span>{n}</span><button type="button" aria-label="Remove {n}" onclick={() => (notes = notes.filter((x) => x !== n))}>✕</button></li>{/each}
    </ul>
    <form class="add" onsubmit={(e) => (e.preventDefault(), (notes = add(notes, newNote, FIN_DESC)), (newNote = ''))}>
      <input class="input" bind:value={newNote} maxlength={FIN_DESC} placeholder="New memo" />
      <button type="submit">Add</button>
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

  <RulesPanel {rules} {me} cats={config.cats} onsave={onrules} />

  <footer>
    <p class="soft">Changes apply to new entries only. Past entries keep their categories and splits.</p>
    <button type="button" onclick={onhistory} data-cfg-history>History</button>
    <button type="button" disabled={!dirty} onclick={reset}>Revert</button>
    <button type="button" class="primary" disabled={!ok || !dirty} onclick={save} data-cfg-save>Save</button>
  </footer>
</div>

<style>
  /* plain white sections with a 1px line, square; lists as rows with 1px separators */
  .cfg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-content: start; overflow-y: auto; flex: 1; min-height: 0; padding: 12px 16px 24px; }
  section { background: var(--f-surface); border: 1px solid var(--line); padding: 12px; display: grid; gap: 10px; align-content: start; }
  h2 { font-size: 15px; font-weight: 600; margin: 0; }
  h2 small { font-size: 13px; color: var(--ink-2); font-weight: 400; margin-left: 6px; }
  ol, ul { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--line); }
  ol:empty, ul:empty { display: none; }
  li { display: flex; align-items: center; gap: 4px; font-size: 14px; min-height: 32px; border-bottom: 1px solid var(--line); padding-left: 4px; }
  li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* a row's ↑ ↓ ✕: borderless, the sunken fill under a mouse */
  .cfg li button { min-width: 28px; justify-content: center; padding: 0 6px; border-color: transparent; background: none; color: var(--ink-2); }
  @media (hover: hover) { .cfg li button:hover:enabled { background: var(--sunken); color: var(--ink); } }
  .add { display: flex; gap: 6px; }
  .add input { flex: 1; min-width: 0; }
  label { display: grid; gap: 4px; font-size: 13px; font-weight: 500; color: var(--ink-2); }
  .pct { display: flex; align-items: center; gap: 4px; color: var(--ink); }
  .pct input { width: 80px; }
  footer { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; }
  footer p { flex: 1; margin: 0; font-size: 13px; }
  .soft { color: var(--ink-2); }
  /* アクセントカラー: the phone's swatches (fin.css .swatch), a 28px disc in a 36px target, the chosen one ringed */
  .swatches { display: flex; flex-wrap: wrap; gap: 6px; margin-inline-start: -4px; }
  .swatch { position: relative; display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; }
  .swatch input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .swatch-disc { width: 28px; height: 28px; border-radius: 50%; background: var(--accent); }
  .swatch:has(input:checked) .swatch-disc { box-shadow: 0 0 0 2px var(--f-surface), 0 0 0 4px var(--ink); }
  .swatch:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 0; }
</style>
