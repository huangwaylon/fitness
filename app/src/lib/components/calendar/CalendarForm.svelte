<script lang="ts">
  // カレンダー's form (its sheet's last level; the sheet's verb 作成 / 保存 calls `submit`): タイトル, 月（6か月まで）, the
  // members. A new calendar's members come from the paste box (a name a line, the chips under it); 編集's are rows that
  // keep each member's id (a rename keeps its marks), with ＋ and まとめて追加. A problem (no title, no month, no member, a
  // name in coral) is said under the form on 作成, nothing sent. 保存 that drops members who have marks asks first
  // (「{names}の入力も削除されます」). Someone else's save in between (`stale`): the calendar read again and said
  // (他の人が変更しました…), this form's own changes kept where the other's didn't touch, else the form as it now is.
  import { untrack } from 'svelte';
  import { CAL_TITLE_MAX, calName, type CalDef, type CalMarks } from '#lib/contract/calendar.ts';
  import type { ShareRow } from '#lib/contract/share.ts';
  import { t } from '#lib/i18n/index.ts';
  import { toasts } from '#lib/ui-state/toast.svelte.ts';
  import ConfirmSheet from '../ui/ConfirmSheet.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import { guardForm } from '../ui/discard.svelte.ts';
  import MonthChips from './MonthChips.svelte';
  import MemberPaste from './MemberPaste.svelte';
  import MemberRows from './MemberRows.svelte';
  import { getCal, pastedNames, rowProblems, saveCal, takeBulk, type CalDraft, type MemberRow } from './api.ts';
  import { failText } from '../shares/api.ts';
  import { rowMarked } from '#lib/calendar/summary.ts';

  export interface Base { cal: CalDef; marks: CalMarks }
  interface Props {
    /** The calendar edited (null: a new one). */
    base: Base | null;
    thisMonth: string;
    onsaved: (cal: CalDef, share: ShareRow | null) => void;
    /** The calendar read again after a stale save (the page under it shows it too). */
    onfresh: (cal: CalDef, marks: CalMarks, share: ShareRow | null) => void;
    /** The calendar was deleted meanwhile. */
    ongone: (id: string) => void;
  }
  let { base: start, thisMonth, onsaved, onfresh, ongone }: Props = $props();

  const rowsOf = (cal: CalDef): MemberRow[] => cal.members.map((m) => ({ k: m.id, id: m.id, name: m.name }));
  let base = $state.raw<Base | null>(untrack(() => start));
  let title = $state(untrack(() => start?.cal.title ?? ''));
  let months = $state<string[]>(untrack(() => [...(start?.cal.months ?? [])]));
  let paste = $state('');
  let rows = $state<MemberRow[]>(untrack(() => (start ? rowsOf(start.cal) : [])));
  let bulk = $state('');
  let busy = $state(false);
  /** Drawn (‹ ✕ unmount it while a save's re-read is out: nothing is then said or written for a form not there). */
  let live = true;
  $effect(() => () => void (live = false));
  /** 作成 tapped with a problem: it's said. */
  let tried = $state(false);

  const editing = $derived(!!base);
  const membersOut = (): CalDraft['members'] =>
    editing ? rows.map((r) => (r.id ? { id: r.id, name: calName(r.name) } : { name: calName(r.name) })) : pastedNames(paste).map((c) => ({ name: c.name }));
  const sameMembers = (a: readonly { id?: string; name: string }[], b: readonly { id?: string; name: string }[]) =>
    a.length === b.length && a.every((m, i) => m.id === b[i].id && m.name === b[i].name);
  const titleChanged = (b: Base | null) => title.trim() !== (b?.cal.title ?? '');
  const monthsChanged = (b: Base | null) => months.join() !== (b?.cal.months ?? []).join();
  const membersChanged = (b: Base | null) => (b ? !sameMembers(membersOut(), b.cal.members) : paste.trim() !== '');

  export const dirty = (): boolean => titleChanged(base) || monthsChanged(base) || membersChanged(base) || bulk.trim() !== '';
  guardForm(dirty);

  /** What stops 作成 / 保存, in words (null: nothing). */
  const problem = $derived.by(() => {
    if (!title.trim()) return 'cal.need.title';
    if (!months.length) return 'cal.need.months';
    const bad = editing ? rowProblems(rows).some(Boolean) : pastedNames(paste).some((c) => c.problem);
    if (bad) return 'cal.need.fix';
    if (editing && bulk.trim()) return 'cal.need.bulk';
    if (!(editing ? rows.length : pastedNames(paste).length)) return 'cal.need.members';
    return null;
  });

  /** Members who go and have marks (保存 asks first). */
  const goneMarked = $derived.by(() => {
    if (!base) return [];
    const kept = new Set(rows.map((r) => r.id).filter(Boolean));
    return base.cal.members.filter((m) => !kept.has(m.id) && rowMarked(base!.marks[m.id]));
  });
  let asking = $state(false);

  let bulkN = 0;
  /** 編集's まとめて追加 box still holding names: the sound ones added as rows (never lost to 保存), the flagged ones
   *  left in it, said. */
  function bulkToRows() {
    if (!editing || !bulk.trim()) return;
    ({ rows, bulk } = takeBulk(rows, bulk, () => `b${++bulkN}`));
  }

  export function submit(): void {
    if (busy) return;
    bulkToRows();
    tried = true;
    if (problem) return;
    if (goneMarked.length) asking = true;
    else void send();
  }
  async function send() {
    asking = false;
    busy = true;
    const d: CalDraft = { title: title.trim(), months, members: membersOut(), ...(base ? { id: base.cal.id, upd: base.cal.upd } : {}) };
    const r = await saveCal(d);
    // (stale: busy till it's read again, else a second 保存 sends the old upd and comes back stale too)
    if (base && !r.ok && r.error === 'bad_request' && r.detail === 'stale') {
      await stale(base);
      busy = false;
      return;
    }
    busy = false;
    if (r.ok) return onsaved(r.cal, r.share);
    if (base && r.error === 'bad_request' && r.detail === 'gone') return ongone(base.cal.id);
    toasts.show(failText(r, t, { cap: 'cal.cap', offline: 'cal.offline', other: 'cal.saveFailed' }), 2600, { low: true });
  }
  /** Someone else saved first: read it again; this form's changes kept where theirs didn't change the same thing,
   *  else the form as the calendar now is. */
  async function stale(was: Base) {
    const r = await getCal(was.cal.id);
    if (!r.ok) return void (live && toasts.show(t('cal.saveFailed'), 2600, { low: true }));
    // (the form gone: the page under still shows the calendar as it now is)
    if (!live) return onfresh(r.cal, r.marks, r.share);
    const now: Base = { cal: r.cal, marks: r.marks };
    const theirs = { title: r.cal.title !== was.cal.title, months: r.cal.months.join() !== was.cal.months.join(), members: !sameMembers(r.cal.members, was.cal.members) };
    const mine = { title: titleChanged(was), months: monthsChanged(was), members: membersChanged(was) };
    const clash = (theirs.title && mine.title) || (theirs.months && mine.months) || (theirs.members && mine.members);
    if (clash || !mine.title) title = r.cal.title;
    if (clash || !mine.months) months = [...r.cal.months];
    if (clash || !mine.members) rows = rowsOf(r.cal);
    base = now;
    tried = false;
    onfresh(r.cal, r.marks, r.share);
    toasts.show(t('cal.stale'), 4000);
  }
</script>

<form class="form" data-cal-form={editing ? 'edit' : 'new'} onsubmit={(e) => (e.preventDefault(), submit())} aria-busy={busy}>
  <section class="sec">
    <label class="fld">
      <span class="sec-label">{t('cal.fTitle')}</span>
      <input class="input" type="text" required enterkeyhint="done" maxlength={CAL_TITLE_MAX} placeholder={t('cal.fTitleHint')} bind:value={title} data-cal-title data-sfx="none" />
    </label>
  </section>
  <section class="sec" aria-labelledby="cal-f-months">
    <h3 id="cal-f-months" class="sec-label">{t('cal.fMonths')}</h3>
    <MonthChips bind:value={months} {thisMonth} />
  </section>
  <section class="sec" aria-labelledby="cal-f-members">
    <h3 id="cal-f-members" class="sec-label">{t('cal.fMembers')}</h3>
    {#if editing}<MemberRows bind:rows bind:bulk />{:else}<MemberPaste bind:text={paste} label={t('cal.paste')} />{/if}
  </section>
  {#if tried && problem}<p class="pb" role="alert" data-cal-problem={problem}><Phrases text={t(problem)} /></p>{/if}
</form>

<ConfirmSheet bind:open={asking} name="cal.remove" title={t('cal.removeAsk', { names: goneMarked.map((m) => m.name).join('、') })} verb={t('cal.save')} danger focusNo yes="cal-remove-yes" onyes={() => void send()}>
  <p class="ask" data-cal-remove-ask><Phrases text={t('cal.removeNote')} /></p>
</ConfirmSheet>

<style>
  .form { display: grid; gap: 18px; }
  .sec { display: grid; gap: 8px; }
  .fld { display: grid; gap: 8px; }
  .sec-label { margin: 0; }
  .pb { margin: 0; font: 700 var(--fs-s)/1.4 var(--font-ui); color: var(--coral-text); }
  .ask { margin: 0; padding: 4px 16px 12px; }
</style>
