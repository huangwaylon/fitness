<script lang="ts">
  // 定期 on the desk (DeskApp.svelte): every recurring cost with all its fields, and the last 12 months' grid (recorded,
  // due, not scheduled); a due month of a fixed amount recorded with a click (its instance id: a second click, or a
  // phone's tap, is the same entry). Retired by 終了, never deleted (the instance ids link it to its months).
  import { FIN_DESC, isMonthKey, splitText, type FinConfig, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
  import { formatYen } from '#lib/finance/money.ts';
  import { instanceDraft, recordableEntry, retiredTemplate } from '#lib/finance/recurring.ts';
  import { newTemplateId } from '../source.ts';
  import { heldOfShare, newTemplate, templateOf, templateProblem, tplDraftOf, type TplDraft } from '../template.ts';
  import { amountMessage, draftYen, shareText } from '../entryDraft.ts';
  import { defaultSplitFor } from '#lib/finance/split.ts';
  import type { PersonId } from '#lib/types.ts';
  import { monthsEnding, recurGrid } from './deskParts.ts';
  import { fieldValue, monthWord } from './labels.ts';
  import { monthLabel } from '#lib/i18n/month.ts';

  interface Props {
    templates: FinTemplate[];
    all: ReadonlyMap<string, FinEntry>;
    config: FinConfig;
    names: Record<PersonId, string>;
    month: string;
    /** Who's at the desk (a new cost's payer). */
    me: PersonId;
    /** Saved; false: the cost changed elsewhere since it was opened (nothing sent: the form shows it as it is now). */
    onsave: (t: FinTemplate, before: FinTemplate | null) => boolean;
    onrecord: (e: FinEntry) => void;
    /** A cost's 履歴 (the desk's drawer). */
    onhistory: (t: FinTemplate) => void;
  }
  let { templates, all, config, names, month, me, onsave, onrecord, onhistory }: Props = $props();

  const months = $derived(monthsEnding(month, 12));
  const grid = $derived(recurGrid(templates, all, months));
  // the By-month grid scrolled to its right end, the current month, when it opens and when the months move on
  let gridEl = $state<HTMLElement>();
  $effect(() => {
    void months;
    if (gridEl) gridEl.scrollLeft = gridEl.scrollWidth;
  });

  /** The template in the form (null: a new one). */
  let editing = $state<FinTemplate | null>(null);
  /** A new cost (view.ts newTemplate, as the phone's). */
  const blank = (id = '') => newTemplate(id, me, month, config);
  /** The form of a cost, or a new one (view.ts TplDraft, as the phone's, but for its split control), and its percent
   *  box, the split's one source: the payer's share, exact (blank: the default). */
  function draftOf(t: FinTemplate | null): Omit<TplDraft, 'held'> {
    const { held: _, ...d } = tplDraftOf(t ?? blank(), config);
    return d;
  }
  let f = $state(draftOf(null));
  let share = $state('');
  /** The amount Save refused (its message shows while the box still holds it, as every form's). */
  let refusedAmt = $state<string | null>(null);
  let amtEl = $state<HTMLInputElement>();
  function edit(t: FinTemplate | null): void {
    editing = t;
    f = draftOf(t);
    share = t?.ps == null ? '' : shareText(t.ps);
    refusedAmt = null;
  }
  const held = $derived(heldOfShare(share, defaultSplitFor(config, f.payer)));
  const amtBad = $derived(f.amt.trim() !== '' && draftYen(f.amt) === null);
  const amtError = $derived(amtBad && refusedAmt === f.amt ? amountMessage(f.amt, true) : null);
  const ok = $derived(!templateProblem(f) && held !== null && isMonthKey(f.from) && (f.to === '' || isMonthKey(f.to)));

  function save(): void {
    if (amtBad) {
      refusedAmt = f.amt;
      amtEl?.focus();
      return;
    }
    if (!ok || !held) return;
    const t = templateOf(editing ?? blank(newTemplateId()), { ...f, held });
    if (onsave(t, editing)) editing = t;
    else edit(templates.find((x) => x.id === t.id) ?? null);
  }
  function toggleMonth(m: number): void {
    f.months = f.months.includes(m) ? f.months.filter((x) => x !== m) : [...f.months, m];
  }
  function record(t: FinTemplate, m: string): void {
    const e = recordableEntry(instanceDraft(t, m), config);
    if (e) onrecord(e);
  }
  /** A month's heading: "Apr", January with its year ("Jan 2027": where the grid turns a year). */
  const short = (m: string): string => monthLabel(m, { year: m.endsWith('-01') });
  /** A day of the month as English writes it: 1st, 2nd, 3rd, 25th. */
  const nth = (d: number): string => `${d}${d % 100 >= 11 && d % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][d % 10] ?? 'th'}`;
</script>

<div class="recur" data-desk-recur>
  <section class="list">
    <header><h2>Recurring costs</h2><button type="button" onclick={() => edit(null)} data-recur-new>+ Add a recurring cost</button></header>
    <ul>
      {#each templates as t (t.id)}
        <li>
          <button type="button" class="item" aria-pressed={editing?.id === t.id} onclick={() => edit(t)} data-recur-item={t.id}>
            <strong>{t.desc}</strong>
            <span class="soft">{t.amt === null ? 'Amount varies' : formatYen(t.amt)} · {names[t.payer]} · {fieldValue('months', t.months, names)}, the {nth(t.day)}{#if t.to} · until {t.to}{/if}</span>
          </button>
        </li>
      {:else}
        <li class="soft">None yet</li>
      {/each}
    </ul>
  </section>

  <form class="form" onsubmit={(e) => (e.preventDefault(), save())} data-recur-form={editing?.id ?? 'new'}>
    <h2>{editing ? 'Edit recurring cost' : 'Add a recurring cost'}</h2>
    <label class="wide"><span>Memo</span><input class="input" bind:value={f.desc} maxlength={FIN_DESC} data-r-desc /></label>
    <label><span>Category</span>
      <select class="input" bind:value={f.cat}><option value="">Uncategorized</option>{#each [...new Set([...config.cats, f.cat].filter(Boolean))] as c (c)}<option value={c}>{c}</option>{/each}</select>
    </label>
    <label><span>Paid by</span>
      <select class="input" bind:value={f.payer}><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
    </label>
    <div class="field">
      <label title="Blank if it varies"><span>Amount (optional)</span><input class="input" inputmode="numeric" bind:value={f.amt} bind:this={amtEl}
        aria-invalid={amtError ? 'true' : undefined} data-r-amt /></label>
      {#if amtError}<small class="err" role="status" data-r-error="amt">{amtError}</small>{/if}
    </div>
    <label title="{names[f.payer]}’s share %; blank for the default split"><span>Split (optional) <span class="ratio" data-r-ratio>{splitText(held?.ps ?? defaultSplitFor(config, f.payer))}</span></span>
      <input class="input" inputmode="decimal" bind:value={share} placeholder="{shareText(defaultSplitFor(config, f.payer))} %" data-r-share /></label>
    <fieldset class="wide months">
      <legend>Months (none chosen: every month)</legend>
      {#each Array.from({ length: 12 }, (_, i) => i + 1) as m (m)}
        <button type="button" class="m" aria-pressed={f.months.includes(m)} onclick={() => toggleMonth(m)}>{monthWord(m)}</button>
      {/each}
    </fieldset>
    <label title="31 = last day"><span>Day of month</span><input class="input" inputmode="numeric" bind:value={f.day} data-r-day /></label>
    <label><span>Starts</span><input class="input" bind:value={f.from} placeholder="2026-01" data-r-from /></label>
    <label title="Blank: keeps going"><span>Ends (optional)</span><input class="input" bind:value={f.to} placeholder="YYYY-MM" data-r-to /></label>
    <div class="acts wide">
      {#if editing}{@const t = editing}<button type="button" class="left" onclick={() => onhistory(t)} data-r-history>History</button>{/if}
      {#if editing && !editing.to}{@const t = editing}<button type="button" onclick={() => (f.to = retiredTemplate(t, month).to ?? '')}>Stop this cost</button>{/if}
      <button type="submit" class="primary" disabled={!ok && !amtBad} data-r-save>Save</button>
    </div>
  </form>

  <section class="grid wide" aria-label="By month">
    <h2>By month <small>✓ recorded · • not recorded (click to record)</small></h2>
    <div class="gt" style:--n={months.length} role="table" bind:this={gridEl} data-r-grid>
      <div class="gr gh" role="row"><span role="columnheader"></span>{#each months as m (m)}<span role="columnheader" class:now={m === month}>{short(m)}</span>{/each}</div>
      {#each grid as row (row.t.id)}
        <div class="gr" role="row" data-grid-row={row.t.id}>
          <span class="name" role="rowheader">{row.t.desc}</span>
          {#each row.cells as c (c.month)}
            <span role="cell" class="cell {c.state}" data-cell={c.month} data-state={c.state}>
              {#if c.state === 'rec'}<span>✓ {formatYen(c.amt)}</span>
              {:else if c.state === 'due'}
                {#if row.t.amt === null}<span class="soft" title="Amount varies">• Due</span>
                {:else if !config.cats.includes(row.t.cat)}
                  <!-- (its category gone from Settings: the record refuses a new entry of it; the cost's form picks one) -->
                  <button type="button" class="due" onclick={() => edit(row.t)} title={row.t.cat ? `Its category “${row.t.cat}” isn't in Settings any more: pick one for this cost first` : 'No category: pick one for this cost first'}
                    aria-label="Pick a category for {row.t.desc}" data-cat-gone>• Pick a category</button>
                {:else}
                  <button type="button" class="due" onclick={() => record(row.t, c.month)} title={c.again ? 'Its entry was deleted: record it again' : undefined}
                    aria-label="Record {row.t.desc} for {c.month}" data-again={c.again || null}>• Record</button>
                {/if}
              {/if}
            </span>
          {/each}
        </div>
      {/each}
    </div>
  </section>
</div>

<style>
  /* plain white sections with a 1px line, square; the by-month grid drawn as a sheet */
  .recur { display: grid; grid-template-columns: 320px 1fr; gap: 16px; overflow-y: auto; padding: 12px 16px 24px; align-content: start; flex: 1; min-height: 0; }
  .wide { grid-column: 1 / -1; }
  h2 { font-size: 15px; font-weight: 600; margin: 0; }
  h2 small { font-size: 13px; color: var(--ink-2); font-weight: 400; margin-left: 8px; }
  .soft { color: var(--ink-2); }
  .ratio { color: var(--ink); font-weight: 400; margin-left: 4px; font-variant-numeric: tabular-nums; }
  .list, .form, .grid { background: var(--f-surface); border: 1px solid var(--line); padding: 12px; }
  .list header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .list ul { list-style: none; margin: 0; padding: 0; display: grid; max-height: 360px; overflow-y: auto; border-top: 1px solid var(--line); }
  .list li { border-bottom: 1px solid var(--line); }
  .list li.soft { padding: 8px 4px; }
  /* a cost: a plain line (not a button's frame); the one open in the form on the accent's wash */
  .recur .item { all: unset; box-sizing: border-box; width: 100%; display: grid; gap: 2px; padding: 6px 8px; cursor: pointer; font-size: 14px; }
  .recur .item strong { font-weight: 600; }
  .recur .item[aria-pressed='true'] { background: var(--accent-wash); box-shadow: inset 3px 0 0 var(--accent); color: var(--ink); }
  .recur .item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (hover: hover) { .recur .item:not([aria-pressed='true']):hover { background: var(--sunken); } }
  .item span { font-size: 13px; color: var(--ink-2); }
  .form { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 12px; align-content: start; }
  .form h2 { grid-column: 1 / -1; }
  .form label { display: grid; gap: 4px; font-size: 13px; font-weight: 500; color: var(--ink-2); }
  .field { display: grid; gap: 4px; align-content: start; }
  .months { display: flex; flex-wrap: wrap; gap: 4px; border: 0; padding: 0; margin: 0; }
  .months legend { font-size: 13px; font-weight: 500; color: var(--ink-2); margin-bottom: 4px; padding: 0; }
  .recur .m { min-width: 48px; justify-content: center; }
  .recur .m[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .err { color: var(--danger); font-size: 13px; font-weight: 600; }
  .acts { display: flex; justify-content: flex-end; gap: 8px; }
  .acts .left { margin-right: auto; }
  .gt { display: grid; margin-top: 10px; overflow-x: auto; border-top: 1px solid var(--line); border-left: 1px solid var(--line); }
  .gr { display: grid; grid-template-columns: 180px repeat(var(--n), minmax(76px, 1fr)); }
  .gr > span { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); min-height: 28px; box-sizing: border-box; }
  .gh span { font-size: 13px; font-weight: 600; color: var(--ink-2); background: var(--bg); display: flex; align-items: center; justify-content: center; }
  .gh .now { color: var(--ink); background: var(--sunken); box-shadow: inset 0 -2px 0 var(--accent); }
  .name { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; padding: 0 8px; }
  /* the cost's name stays at the left as the months scroll (opened at the current month: the right end) */
  .gr > span:first-child { position: sticky; left: 0; z-index: 1; background: var(--f-surface); }
  .gh > span:first-child { background: var(--bg); }
  /* a month: recorded (✓ in the accent on its wash), due (its Record link), outside the cost's months (the ground) */
  .cell { font-size: 13px; display: flex; align-items: center; justify-content: flex-end; padding: 0 8px; }
  .cell.rec { background: var(--accent-wash); color: var(--accent); font-weight: 600; }
  .cell.off { background: var(--bg); }
  .recur .due { all: unset; cursor: pointer; color: var(--accent); font-weight: 600; text-decoration: underline; padding: 2px 4px; }
  .recur .due:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
</style>
