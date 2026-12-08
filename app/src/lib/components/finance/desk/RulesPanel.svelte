<script lang="ts">
  // Settings' Import rules (ConfigPanel.svelte; docs/finance.md "The desk's import"): the member's own (contract/
  // finRules.ts, their `fin_r` alone: the other member never reads them), first match first (a rule with no shop names
  // every line of its direction: money in's default). Edited in place as Settings' other cards are: a rule added,
  // edited, moved or deleted changes the tab's draft, sent with its Save (one op; Revert drops it). Where rules sit among
  // the import's steps: lib/finance/import/suggest.ts.
  import { actionText, matchText, rulesWith, type FinRules, type RuleBody, type RulesChange } from '#lib/contract/finRules.ts';
  import type { PersonId } from '#lib/types.ts';
  import RuleForm from './RuleForm.svelte';
  import { draftOf, type RuleDraft } from './rules.ts';

  interface Props {
    rules: FinRules | null;
    me: PersonId;
    cats: readonly string[];
    /** The rules as they'd be (Settings' draft: sent with its Save). */
    onchange: (next: FinRules) => void;
  }
  let { rules, me, cats, onchange }: Props = $props();

  const list = $derived(rules?.rules ?? []);
  /** The last change refused: past the limits (200 rules). */
  let full = $state(false);
  /** The rule being edited (its index), or the new one's form. */
  let open = $state<number | 'new' | null>(null);
  const blank = (): RuleDraft => ({ pats: '', dir: '', act: 'share', pct: '80', cat: '' });
  let draft = $state<RuleDraft>(blank());

  function change(ch: RulesChange): void {
    const next = rulesWith(rules, me, ch);
    full = !next;
    if (next) onchange(next);
  }
  function edit(i: number | 'new'): void {
    open = i;
    draft = i === 'new' ? blank() : draftOf(list[i]);
  }
  function saved(r: RuleBody): void {
    change(open === 'new' ? { rule: r } : { at: open as number, rule: r });
    open = null;
  }
</script>

<section class="rules" data-cfg-rules data-rules={list.length}>
  <h2>Import rules <small>yours alone: how a new bank line starts out, first match first</small></h2>
  <table>
    <thead><tr><th>Lines (shop contains)</th><th>Then</th><th>Category</th><th></th></tr></thead>
    <tbody>
      {#each list as r, i (r.id)}
        {#if open === i}
          <tr><td colspan="4"><RuleForm bind:draft {cats} verb="Save" onsave={saved} oncancel={() => (open = null)} /></td></tr>
        {:else}
          <tr data-rule={i} data-rule-id={r.id}>
            <td data-rule-match>{matchText(r)}</td><td data-rule-does>{actionText(r.set)}</td><td class:soft={!r.cat}>{r.cat || '—'}</td>
            <td class="acts">
              <button type="button" aria-label="Move up" disabled={i === 0} onclick={() => change({ move: [i, i - 1] })}>↑</button>
              <button type="button" aria-label="Move down" disabled={i === list.length - 1} onclick={() => change({ move: [i, i + 1] })}>↓</button>
              <button type="button" onclick={() => edit(i)} data-rule-edit>Edit</button>
              <button type="button" aria-label="Delete the rule for {matchText(r)}" onclick={() => change({ at: i, rule: null })} data-rule-del>✕</button>
            </td>
          </tr>
        {/if}
      {:else}<tr><td colspan="4" class="soft" data-rules-empty>No rules yet: add one, or Make a rule from an imported line</td></tr>{/each}
    </tbody>
  </table>
  {#if open === 'new'}<RuleForm bind:draft {cats} verb="Add" onsave={saved} oncancel={() => (open = null)} />
  {:else}<div><button type="button" onclick={() => edit('new')} data-rules-add>Add a rule</button></div>{/if}
  {#if full}<p class="err" role="alert">Rules are 200 at most</p>{/if}
</section>

<style>
  .rules { grid-column: 1 / -1; background: var(--f-surface); border: 1px solid var(--line); padding: 12px; display: grid; gap: 10px; align-content: start; }
  h2 { font-size: 15px; font-weight: 600; margin: 0; display: flex; align-items: center; gap: 6px; }
  h2 small { font-size: 13px; color: var(--ink-2); font-weight: 400; flex: 1; }
  table { border-collapse: collapse; font-size: 14px; width: 100%; }
  th { text-align: left; font-size: 13px; font-weight: 600; color: var(--ink-2); }
  th, td { border-bottom: 1px solid var(--line); padding: 4px 6px; height: 32px; }
  .acts { display: flex; gap: 4px; justify-content: flex-end; }
  /* a row's ↑ ↓ Edit ✕: borderless, as the categories' (ConfigPanel) */
  .acts button { min-width: 28px; justify-content: center; padding: 0 6px; border-color: transparent; background: none; color: var(--ink-2); }
  @media (hover: hover) { .acts button:hover:enabled { background: var(--sunken); color: var(--ink); } }
  .soft { color: var(--ink-2); }
  .err { margin: 0; color: var(--danger); font-size: 13px; }
</style>
