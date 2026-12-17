<script lang="ts">
  // 設定 on the desk (DeskApp.svelte): categories, each person's default split as the payer, メモ presets; only the
  // changed fields saved, one op (⌘Z undoes it). A category renamed or removed that rows use: its rows offered a move
  // to another with the save (catMove.ts, previewed with counts); else forward only. アクセントカラー: this device's only.
  // The member's own import rules below (RulesPanel.svelte: their fin_r), edited in place as the rest: ONE edit model,
  // the tab's Save sending what changed (the config's op, the rules' op), Revert dropping both.
  import { untrack } from 'svelte';
  import { FIN_CAT, FIN_DESC, splitText, type FinConfig } from '#lib/contract/finance.ts';
  import { percentBp } from '#lib/finance/money.ts';
  import { sameData } from '#lib/contract/sameData.ts';
  import { shareText } from '../entryDraft.ts';
  import { t } from '#lib/i18n/index.ts';
  import '#lib/i18n/money.ts';
  import type { PersonId } from '#lib/types.ts';
  import { ACCENTS, finAccent, setAccent } from '../accent.svelte.ts';
  import type { FinRules } from '#lib/contract/finRules.ts';
  import RulesPanel from './RulesPanel.svelte';
  import { catsGone, countOf, moveCount, type CatMove, type MoveRows } from './catMove.ts';

  interface Props {
    config: FinConfig;
    names: Record<PersonId, string>;
    /** The fields changed (the rest of the config kept as the record has it), and the rows' moves (none: forward only). */
    onsave: (c: Partial<FinConfig>, moves: CatMove[]) => void;
    /** The rows a category's move takes (catMove.ts). */
    rows: MoveRows;
    /** The config's 履歴 (the desk's drawer). */
    onhistory: () => void;
    /** This member's import rules (their own: RulesPanel.svelte), saved as one op with the tab's Save. */
    me: PersonId;
    rules: FinRules | null;
    onrules: (next: FinRules) => void;
  }
  let { config, names, onsave, rows, onhistory, me, rules, onrules }: Props = $props();

  let cats = $state<string[]>([]);
  let notes = $state<string[]>([]);
  let split = $state({ A: '50', B: '50' });
  let newCat = $state('');
  let newNote = $state('');
  // the form from the config whenever its values change (another device's save too), by value: every read of the
  // record makes a new config object, and a reset on each would drop unsaved edits on any focus return or send
  const savedJson = $derived(JSON.stringify({ cats: config.cats, notes: config.notes, split: config.split }));
  /** The saved categories renamed: the saved name → the one it has now. */
  let renamed = $state.raw(new Map<string, string>());
  /** A category's name being edited (its place in the list). */
  let renaming = $state<{ i: number; value: string } | null>(null);
  /** A removed category's rows: where to (none: ''). */
  let target = $state<Record<string, string>>({});
  /** The save's moves asked about (the preview shown). */
  let asking = $state(false);
  function reset(): void {
    ruleDraft = rules;
    renamed = new Map();
    renaming = null;
    target = {};
    asking = false;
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
  /** The rules as edited (Settings' draft: the record's till a change), reset when the record's change by value. */
  let ruleDraft = $state.raw<FinRules | null>(null);
  const rulesJson = $derived(JSON.stringify(rules?.rules ?? []));
  $effect(() => {
    void rulesJson;
    untrack(() => (ruleDraft = rules));
  });
  const rulesDirty = $derived(!sameData(ruleDraft?.rules ?? [], rules?.rules ?? []));
  const cfgDirty = $derived(Object.keys(changed).length > 0);
  const dirty = $derived(cfgDirty || rulesDirty);
  /** Changed and not saved (DeskApp asks before its tab goes). */
  export const unsaved = (): boolean => dirty;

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
  /** A category renamed in the list (to one there already: the two merged), its saved name remembered. */
  function rename(): void {
    if (!renaming) return;
    const { i, value } = renaming, was = cats[i], to = value.trim().slice(0, FIN_CAT);
    renaming = null;
    if (!to || to === was) return;
    cats = cats.includes(to) ? cats.filter((_, j) => j !== i) : cats.map((c, j) => (j === i ? to : c));
    const next = new Map(renamed);
    const from = [...next].find(([, now]) => now === was)?.[0] ?? (config.cats.includes(was) ? was : null);
    if (from !== null) next.set(from, to);
    renamed = next;
  }
  /** The saved categories gone from the list that rows use, each with its rows' counts and where they'd go. */
  const moves = $derived(catsGone(config.cats, cats, renamed)
    .map((m) => ({ from: m.from, to: m.to || (target[m.from] ?? ''), renamedTo: m.to !== '', n: moveCount(m.from, rows) }))
    .filter((m) => countOf(m.n) > 0));
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const countText = (n: ReturnType<typeof moveCount>): string =>
    [n.e && `${n.e} ${n.e === 1 ? 'entry' : 'entries'}`, n.t && `${n.t} recurring`, n.b && plural(n.b, 'bank line'), n.r && plural(n.r, 'rule')].filter(Boolean).join(', ');
  function save(): void {
    if (!ok || !dirty) return;
    if (moves.length && !asking) return void (asking = true);
    send(true);
  }
  function send(move: boolean): void {
    asking = false;
    // (the rules first: a category's move then renames over them; read before either goes, the record's rows changing
    // under the draft as the first is applied)
    const rulesNext = rulesDirty ? ruleDraft : null, cfg = cfgDirty ? changed : null;
    if (rulesNext) onrules(rulesNext);
    if (cfg) onsave(cfg, move ? moves.map(({ from, to }) => ({ from, to })) : []);
  }
</script>

<div class="cfg" data-desk-config>
  <section>
    <h2>Categories</h2>
    <ol class="cats">
      {#each cats as c, i (c)}
        <li>
          {#if renaming?.i === i}
            <!-- svelte-ignore a11y_autofocus (the name's box opened by its Rename) -->
            <input class="input" bind:value={renaming.value} maxlength={FIN_CAT} aria-label="Rename {c}" autofocus onblur={rename}
              onkeydown={(e) => (e.key === 'Enter' ? (e.preventDefault(), rename()) : e.key === 'Escape' ? (e.preventDefault(), e.stopPropagation(), (renaming = null)) : undefined)} data-cfg-rename-input />
          {:else}<span>{c}</span>
            <button type="button" aria-label="Rename {c}" title="Rename" onclick={() => (renaming = { i, value: c })} data-cfg-rename={c}>✎</button>{/if}
          <button type="button" aria-label="Move {c} up" disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
          <button type="button" aria-label="Move {c} down" disabled={i === cats.length - 1} onclick={() => move(i, 1)}>↓</button>
          <button type="button" aria-label="Remove {c}" onclick={() => (cats = cats.filter((x) => x !== c))} data-cfg-remove={c}>✕</button>
        </li>
      {/each}
    </ol>
    <form class="add" onsubmit={(e) => (e.preventDefault(), (cats = add(cats, newCat, FIN_CAT)), (newCat = ''))}>
      <input class="input" bind:value={newCat} maxlength={FIN_CAT} placeholder="New category" data-cfg-cat />
      <button type="submit">Add</button>
    </form>
  </section>

  <section>
    <h2>Default split <small>payer : other</small></h2>
    <label><span>{names.A} pays</span><span class="pct"><input class="input" inputmode="decimal" bind:value={split.A} aria-label="Default split when {names.A} pays, {names.A}’s %" data-cfg-a />%
      {#if bp.A !== null}<span class="ratio" title="payer : other" data-cfg-ratio="A">{splitText(bp.A)}</span>{/if}</span></label>
    <label><span>{names.B} pays</span><span class="pct"><input class="input" inputmode="decimal" bind:value={split.B} aria-label="Default split when {names.B} pays, {names.B}’s %" data-cfg-b />%
      {#if bp.B !== null}<span class="ratio" title="payer : other" data-cfg-ratio="B">{splitText(bp.B)}</span>{/if}</span></label>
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

  <RulesPanel rules={ruleDraft} {me} cats={config.cats} onchange={(next) => (ruleDraft = next)} />

  {#if asking && moves.length}
    <section class="moves" aria-label="Move the rows of the categories changed" data-cfg-moves>
      <h2>Move their rows?</h2>
      <ul>
        {#each moves as m (m.from)}
          <li data-cfg-move={m.from}>
            <span><strong>{m.from}</strong> ({countText(m.n)}) →
              {#if m.renamedTo}<strong>{m.to}</strong>
              {:else}<select bind:value={target[m.from]} aria-label="Move {m.from}’s rows to" data-cfg-move-to={m.from}>
                <option value="">Uncategorized</option>{#each cats as c (c)}<option value={c}>{c}</option>{/each}
              </select>{/if}</span>
          </li>
        {/each}
      </ul>
      <p class="soft">One change with Settings (⌘Z undoes it). Another member’s bank lines and rules keep theirs.</p>
      <span class="btns">
        <button type="button" onclick={() => (asking = false)} data-cfg-move-cancel>Cancel</button>
        <button type="button" onclick={() => send(false)} data-cfg-move-skip>Save, rows as they are</button>
        <button type="button" class="primary" onclick={() => send(true)} data-cfg-move-yes>Save and move {plural(moves.reduce((n, m) => n + countOf(m.n), 0), 'row')}</button>
      </span>
    </section>
  {/if}

  <footer>
    <p class="soft">Save sends every card’s changes, the import rules too (⌘Z undoes them). They apply to new entries only; a category renamed or removed offers to move its rows.</p>
    <button type="button" onclick={onhistory} data-cfg-history>History</button>
    <button type="button" disabled={!dirty} onclick={reset} data-cfg-revert>Revert</button>
    <button type="button" class="primary" disabled={!ok || !dirty} onclick={save} data-cfg-save data-dirty={dirty || null}>Save</button>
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
  .ratio { margin-left: 8px; font-variant-numeric: tabular-nums; }
  .moves { grid-column: 1 / -1; }
  .moves ul { border-top: 0; }
  .moves li { border-bottom: 0; }
  .btns { display: flex; gap: 6px; justify-content: flex-end; }
  li input { flex: 1; min-width: 0; height: 26px; }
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
