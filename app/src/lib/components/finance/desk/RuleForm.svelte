<script lang="ts">
  // One import rule's form (RulesPanel.svelte's add and edit, BankImport.svelte's Make a rule): the shop's patterns
  // (comma-separated: its romanized and Japanese names alike; none: every line of the direction), the lines it names
  // (either way, money in, money out), what it does (Shared at a split, Personal, Not spending) and the category. Saved as rules.ts ruleOfDraft reads it (a refusal said beside it).
  import type { RuleBody } from '#lib/contract/finRules.ts';
  import { untrack } from 'svelte';
  import { ruleOfDraft, type RuleDraft } from './rules.ts';
  import CatPicker from './CatPicker.svelte';
  import { catOf, notACat } from './catPick.ts';

  interface Props {
    draft: RuleDraft;
    cats: readonly string[];
    verb: string;
    onsave: (r: RuleBody) => void;
    oncancel?: () => void;
  }
  let { draft = $bindable(), cats, verb, onsave, oncancel }: Props = $props();
  let error = $state('');

  /** The rule's category as it opened (kept even when Settings has dropped it). */
  const keep = untrack(() => draft.cat);
  function save(ev: SubmitEvent): void {
    ev.preventDefault();
    const cat = draft.act === 'n' ? '' : catOf(draft.cat, cats, keep);
    if (cat === null) return void (error = notACat(draft.cat.trim()));
    const r = ruleOfDraft({ ...draft, cat });
    if ('error' in r) return void (error = r.error);
    error = '';
    onsave(r);
  }
</script>

<form class="rule" onsubmit={save} data-rule-form>
  <label class="pats">Shop contains<input class="input" bind:value={draft.pats} placeholder="e.g. FRESHMART, フレッシュマート" aria-label="Shop contains (comma-separated)" data-rule-pats /></label>
  <label>Lines<select bind:value={draft.dir} data-rule-dir>
    <option value="">In or out</option><option value="out">Money out</option><option value="in">Money in</option>
  </select></label>
  <label>Then<select bind:value={draft.act} data-rule-act>
    <option value="share">Shared at a split</option><option value="p">Personal</option><option value="n">Not spending</option>
  </select></label>
  {#if draft.act === 'share'}<label>Payer’s %<input class="input pct" inputmode="decimal" bind:value={draft.pct} aria-label="Split (the payer’s %)" data-rule-pct /></label>{/if}
  <!-- (Settings' categories only, or the rule's own unchanged: catPick.ts; Enter takes the marked one, then saves) -->
  {#if draft.act !== 'n'}<label>Category<CatPicker class="input" {cats} bind:value={draft.cat} {keep} none="None" label="Category" placeholder="None" onkeys={() => {}} data-rule-cat /></label>{/if}
  <span class="btns">
    {#if oncancel}<button type="button" onclick={oncancel} data-rule-cancel>Cancel</button>{/if}
    <button type="submit" class="primary" data-rule-save>{verb}</button>
  </span>
  {#if error}<p class="err" role="alert" data-rule-error>{error}</p>{/if}
</form>

<style>
  .rule { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
  label { display: grid; gap: 4px; font-size: 13px; font-weight: 500; color: var(--ink-2); }
  .pats { flex: 1 1 240px; }
  .pct { width: 72px; }
  .btns { display: flex; gap: 6px; margin-left: auto; }
  .err { flex-basis: 100%; margin: 0; color: var(--danger); font-size: 13px; }
</style>
