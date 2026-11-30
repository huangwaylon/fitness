<script lang="ts">
  // 定期 on the desk (DeskApp.svelte): every recurring template with all its fields (内容, カテゴリー, 支払った人, 金額 or
  // 毎回入力, 分担 or the payer's default, the months, the day, 開始 → 終了) and a grid of the last 12 months: each cell
  // recorded (its amount; a deleted instance still recorded), due, or not scheduled. A due cell of a fixed amount
  // records it with a click (its instance id: a second click, or a phone's tap, is the same entry). Retiring is 終了,
  // never a delete (the instance ids are the only link to the months it posted).
  import { FIN_DESC, finInstanceId, isFinYen, isMonthKey, type FinConfig, type FinEntry, type FinTemplate } from '#lib/contract/finance.ts';
  import { parseDay, parsePercent, parseYen, formatYen } from '#lib/finance/money.ts';
  import { percentOf } from '#lib/finance/split.ts';
  import { draftOf, recordableEntry } from '#lib/finance/recurring.ts';
  import { newTemplateId } from '../source.ts';
  import { newTemplate } from '../view.ts';
  import type { PersonId } from '#lib/types.ts';
  import { monthsEnding, recurGrid } from './deskParts.ts';
  import { fieldValue } from './labels.ts';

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

  /** The template in the form (null: a new one). */
  let editing = $state<FinTemplate | null>(null);
  /** The form of a cost (a new one: the phone's, view.ts newTemplate: me, the first category); the share the payer's %. */
  const formOf = (t: FinTemplate) => ({ desc: t.desc, cat: t.cat, payer: t.payer, amt: t.amt === null ? '' : String(t.amt), share: t.ps === null ? '' : String(percentOf(t.ps)),
    months: [...t.months], day: String(t.day), from: t.from, to: t.to ?? '' });
  const blank = () => formOf(newTemplate('', me, month, config));
  let f = $state(blank());
  function edit(t: FinTemplate | null): void {
    editing = t;
    f = t ? formOf(t) : blank();
  }
  const amtV = $derived(f.amt.trim() === '' ? null : parseYen(f.amt));
  const shareV = $derived(f.share.trim() === '' ? null : (parsePercent(f.share) ?? NaN));
  const dayV = $derived(parseDay(f.day));
  const ok = $derived(!!f.desc.trim() && (amtV === null || isFinYen(amtV)) && !Number.isNaN(shareV) && dayV !== null && isMonthKey(f.from) && (f.to === '' || isMonthKey(f.to)));

  function save(): void {
    if (!ok) return;
    const t: FinTemplate = {
      id: editing?.id ?? newTemplateId(), desc: f.desc.trim().slice(0, FIN_DESC), cat: f.cat, payer: f.payer, amt: amtV, ps: shareV === null ? null : (shareV as number) * 100,
      months: [...f.months].sort((x, y) => x - y), day: dayV!, from: f.from, to: f.to || null
    };
    if (onsave(t, editing)) editing = t;
    else edit(templates.find((x) => x.id === t.id) ?? null);
  }
  function toggleMonth(m: number): void {
    f.months = f.months.includes(m) ? f.months.filter((x) => x !== m) : [...f.months, m];
  }
  function record(t: FinTemplate, m: string): void {
    const e = recordableEntry(draftOf(t, m), config);
    if (e) onrecord(e);
  }
  const short = (m: string): string => `${Number(m.slice(5))}月`;
</script>

<div class="recur" data-desk-recur>
  <section class="list">
    <header><h2>定期の支出</h2><button type="button" onclick={() => edit(null)} data-recur-new>＋ 定期の支出を追加</button></header>
    <ul>
      {#each templates as t (t.id)}
        <li>
          <button type="button" class="item" aria-pressed={editing?.id === t.id} onclick={() => edit(t)} data-recur-item={t.id}>
            <strong>{t.desc}</strong>
            <span class="soft">{t.amt === null ? '金額は変動' : formatYen(t.amt)} · {names[t.payer]} · {fieldValue('months', t.months, names)} {t.day}日{#if t.to} · {t.to}まで{/if}</span>
          </button>
        </li>
      {:else}
        <li class="soft">まだありません</li>
      {/each}
    </ul>
  </section>

  <form class="form" onsubmit={(e) => (e.preventDefault(), save())} data-recur-form={editing?.id ?? 'new'}>
    <h2>{editing ? '定期の支出を編集' : '定期の支出を追加'}</h2>
    <label class="wide"><span>名前</span><input class="input" bind:value={f.desc} maxlength={FIN_DESC} data-r-desc /></label>
    <label><span>カテゴリー</span>
      <select class="input" bind:value={f.cat}><option value="">未分類</option>{#each [...new Set([...config.cats, f.cat].filter(Boolean))] as c (c)}<option value={c}>{c}</option>{/each}</select>
    </label>
    <label><span>支払った人</span>
      <select class="input" bind:value={f.payer}><option value="A">{names.A}</option><option value="B">{names.B}</option></select>
    </label>
    <label><span>金額（変動する場合は空欄）</span><input class="input" inputmode="numeric" bind:value={f.amt} data-r-amt /></label>
    <label><span>分担（{names[f.payer]}の分 %、空欄で既定）</span><input class="input" inputmode="numeric" bind:value={f.share} data-r-share /></label>
    <fieldset class="wide months">
      <legend>月（選ばなければ毎月）</legend>
      {#each Array.from({ length: 12 }, (_, i) => i + 1) as m (m)}
        <button type="button" class="m" aria-pressed={f.months.includes(m)} onclick={() => toggleMonth(m)}>{m}月</button>
      {/each}
    </fieldset>
    <label><span>日（月末を超えたら末日）</span><input class="input" inputmode="numeric" bind:value={f.day} data-r-day /></label>
    <label><span>開始</span><input class="input" bind:value={f.from} placeholder="2026-01" data-r-from /></label>
    <label><span>終了（空欄で続く）</span><input class="input" bind:value={f.to} placeholder="YYYY-MM" data-r-to /></label>
    <div class="acts wide">
      {#if editing}{@const t = editing}<button type="button" class="hist" onclick={() => onhistory(t)} data-r-history>履歴</button>{/if}
      {#if editing && !editing.to}<button type="button" onclick={() => (f.to = month)}>この支出を停止</button>{/if}
      <button type="submit" class="primary" disabled={!ok} data-r-save>保存</button>
    </div>
  </form>

  <section class="grid wide" aria-label="月ごとの記録">
    <h2>月ごとの記録 <small>✓ 記録ずみ · ・ 未記録（クリックで記録）</small></h2>
    <div class="gt" style:--n={months.length} role="table">
      <div class="gr gh" role="row"><span role="columnheader"></span>{#each months as m (m)}<span role="columnheader" class:now={m === month}>{short(m)}</span>{/each}</div>
      {#each grid as row (row.t.id)}
        <div class="gr" role="row" data-grid-row={row.t.id}>
          <span class="name" role="rowheader">{row.t.desc}</span>
          {#each row.cells as c (c.month)}
            <span role="cell" class="cell {c.state}" data-cell={c.month} data-state={c.state}>
              {#if c.state === 'rec'}<span class:gone={c.del} title={c.del ? '削除ずみ（記録ずみとして数える）' : undefined}>✓ {formatYen(c.amt)}</span>
              {:else if c.state === 'due'}
                {#if row.t.amt !== null && !all.has(finInstanceId(row.t.id, c.month))}
                  <button type="button" class="due" onclick={() => record(row.t, c.month)} aria-label="{row.t.desc} {c.month}を記録">・ 記録</button>
                {:else}<span class="soft" title="金額は変動">・ 未</span>{/if}
              {/if}
            </span>
          {/each}
        </div>
      {/each}
    </div>
  </section>
</div>

<style>
  .recur { display: grid; grid-template-columns: 320px 1fr; gap: 16px; overflow-y: auto; padding: 4px 2px 24px; align-content: start; flex: 1; min-height: 0; }
  .wide { grid-column: 1 / -1; }
  h2 { font-size: 15px; margin: 0; }
  h2 small { font-size: 13px; color: var(--ink-3); font-weight: 500; margin-left: 8px; }
  .soft { color: var(--ink-2); }
  .list, .form, .grid { background: var(--f-surface); border: 2px solid var(--line); border-radius: 14px; padding: 12px; }
  .list header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .list ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 360px; overflow-y: auto; }
  .recur .item { width: 100%; text-align: left; display: grid; gap: 2px; border-color: var(--edge); }
  .item span { font-size: 13px; font-weight: 500; }
  .form { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 12px; align-content: start; }
  .form h2 { grid-column: 1 / -1; }
  .form label { display: grid; gap: 4px; font-size: 13px; font-weight: 700; }
  .form .input { font-size: var(--fs-input); min-height: 34px; padding: 4px 8px; }
  .months { display: flex; flex-wrap: wrap; gap: 6px; border: 0; padding: 0; margin: 0; }
  .months legend { font-size: 13px; font-weight: 700; margin-bottom: 4px; padding: 0; }
  .recur .m { padding: 4px 10px; }
  .acts { display: flex; justify-content: flex-end; gap: 8px; }
  .acts .hist { margin-right: auto; }
  .recur .primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .gt { display: grid; gap: 2px; margin-top: 10px; overflow-x: auto; }
  .gr { display: grid; grid-template-columns: 180px repeat(var(--n), minmax(76px, 1fr)); gap: 2px; align-items: center; }
  .gh span { font-size: 13px; font-weight: 700; color: var(--ink-3); text-align: center; }
  .gh .now { color: var(--ink); background: var(--accent-wash); border-radius: 6px; }
  .name { font-size: 13px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* a month: recorded (the accent on its wash), due (sunken, its 記録 button), outside the cost's months (the ground) */
  .cell { font-size: 13px; text-align: center; height: 30px; display: flex; align-items: center; justify-content: center; border-radius: 6px; font-family: var(--font-num); }
  .cell.rec { background: var(--accent-wash); color: var(--accent); font-weight: 600; }
  .cell.due { background: var(--sunken); }
  .cell.off { background: var(--bg); }
  .gone { text-decoration: line-through; }
  .recur .due { all: unset; cursor: pointer; font-weight: 700; padding: 4px 6px; border-radius: 6px; }
  .recur .due:hover, .recur .due:focus-visible { background: var(--f-surface); box-shadow: inset 0 0 0 2px var(--accent); }
</style>
