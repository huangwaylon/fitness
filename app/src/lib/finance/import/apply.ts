// The import's stage, step 2 (docs/finance.md "The desk's import"): the prepared lines (prepare.ts) under a person's
// edits: each reviewable line's default from the precedence (suggest.ts), taken in the file's order (a link candidate
// once; a line whose act a person chose takes none, nor holds one back), the edits over them, and the sums. Cheap: per
// line a few lookups. Pure.
import { FIN_CAT, FIN_DESC, finInstanceId, finNet, finSplit, type FinEntry } from '../../contract/finance.ts';
import { cleanLine } from '../../contract/text.ts';
import type { PersonId } from '../../types.ts';
import { partnerOf } from '#lib/types.ts';
import { reviewable } from './prepare.ts';
import { suggest, type StepIn } from './suggest.ts';
import type { LineEdit, LineSums, LineView, Prep, Prepared, StagedLine } from './types.ts';

export const isReviewable = (l: Pick<StagedLine, 'state'>): boolean => reviewable(l.state);
/** Whether a line goes in shared (Include on). */
export const isIncluded = (l: Pick<StagedLine, 'state' | 'included'>): boolean => reviewable(l.state) && l.included;
/** Whether a suggestion readies an include for the line (a link, a settlement, a recurring month, a new entry). */
export const isOffer = (l: Pick<StagedLine, 'suggestion'>): boolean => !!l.suggestion?.act;

/** The entry a line's act writes (null: it links one, or it's off). `newId` an entry id for a new one. @internal */
export function lineEntry(l: StagedLine, me: PersonId, newId: () => string): FinEntry | null {
  if (!isIncluded(l) || l.act.k === 'link') return null;
  if (l.act.k === 'settle') return { id: newId(), k: 's', d: l.d, amt: Math.abs(l.yen), payer: l.yen > 0 ? partnerOf(me) : me, ps: 0, desc: l.entry.desc, cat: '' };
  const id = l.act.k === 'recur' ? finInstanceId(l.act.tpl, l.act.month) : newId();
  return { id, k: 'x', d: l.d, amt: -l.yen, payer: me, ps: l.entry.ps, desc: l.entry.desc, cat: l.entry.cat };
}

/** Whether a person's line now differs from its rule's default (the line no longer the rule's). */
const ruleHolds = (l: StagedLine, p: Prepared): boolean =>
  !!p.rule && ('share' in p.rule.set ? l.included && l.act.k === 'new' && l.entry.ps === p.rule.set.share : !l.included && l.offAs === p.rule.set.v);

/** The staging under a person's edits, and the sums (`record`: the entries now, for the balance before and after). */
export function apply(prep: Prep, edits: ReadonlyMap<string, LineEdit>, record: readonly FinEntry[] = []): { lines: StagedLine[]; sums: LineSums } {
  const { ctx } = prep, { me } = ctx;
  const taken = new Set<string>();
  for (const e of edits.values()) if (e.act?.k === 'link') taken.add(e.act.id);
  else if (e.act?.k === 'recur') taken.add(finInstanceId(e.act.tpl, e.act.month));
  const byKey = new Map<string, StagedLine>();
  const step: StepIn = { ctx, taken, byKey };
  const t = () => ({ n: 0, yen: 0 });
  const r = { inc: t(), personal: t(), notSpend: t(), updated: 0, gone: 0, bad: 0, unresolved: 0, renamed: 0, writes: 0, mine: 0, theirs: 0 };
  const add: FinEntry[] = [], dropped: FinEntry[] = [];
  const lines = prep.lines.map((p) => {
    const l: StagedLine = { ...p.base };
    byKey.set(l.key, l);
    const ed = edits.get(l.key);
    if (l.rename && ed?.rename !== undefined) l.renameOn = ed.rename;
    if (reviewable(l.state)) {
      if (!ed?.act && !l.old && !(l.state === 'differs' && l.held?.v)) {
        const took = suggest(l, p, step);
        if (took) taken.add(took);
      }
      if (ed) {
        if (ed.act || ed.included !== undefined || ed.ps !== undefined || ed.cat !== undefined || ed.desc !== undefined) l.keep = false;
        if (ed.act) l.act = ed.act;
        if (ed.included !== undefined) l.included = ed.included;
        if (ed.ps !== undefined || ed.cat !== undefined || ed.desc !== undefined)
          l.entry = { ps: ed.ps ?? l.entry.ps, cat: ed.cat === undefined ? l.entry.cat : cleanLine(ed.cat, FIN_CAT), desc: ed.desc === undefined ? l.entry.desc : cleanLine(ed.desc, FIN_DESC) };
      }
      if (l.rule && !ruleHolds(l, p)) l.rule = null;
      if (l.included && l.act.k === 'link') taken.add(l.act.id);
      if (l.old && l.included && !(l.act.k === 'link' && l.act.id === l.old.id)) {
        if (ed?.old === 'del') (l.delOld = true), dropped.push(l.old);
        else (l.unresolved = true), r.unresolved++;
      }
    }
    tally(l, p);
    return l;
  });
  const netNow = finNet(record);
  return { lines, sums: { ...r, netNow, netAfter: netNow + finNet(add) - finNet(dropped) } };

  function tally(l: StagedLine, p: Prepared): void {
    if (l.state === 'bad') return void r.bad++;
    if (l.state === 'missing') return void (r.gone++, r.writes++);
    if (l.state === 'decided') {
      if (!p.same) r.updated++, r.writes++;
      if (l.rename && l.renameOn) r.renamed++;
      return;
    }
    if (l.keep) return void (!p.same && (r.updated++, r.writes++));
    const b = l.included ? r.inc : l.offAs === 'p' ? r.personal : r.notSpend;
    b.n++;
    b.yen += Math.abs(l.yen);
    // (a line as it's stored writes nothing: its entry relinked, its facts the same)
    const h = l.held;
    if (!(p.same && h && (l.included ? l.act.k === 'link' && h.x === l.act.id : h.v === l.offAs && (l.offAs !== 'p' || (h.cat ?? '') === l.entry.cat)))) r.writes++;
    const e = lineEntry(l, me, () => `s${add.length}`);
    if (e) {
      add.push(e);
      const { payerYen, otherYen } = finSplit(e.amt, e.ps);
      r.mine += e.payer === me ? payerYen : otherYen;
      r.theirs += e.payer === me ? otherYen : payerYen;
    }
  }
}

/** Whether a line is in a view: to review, included, off, decided, renamed by the bank, missing, can't go in. */
export function inLineView(l: StagedLine, v: LineView): boolean {
  switch (v) {
    case 'new': return reviewable(l.state);
    case 'in': return isIncluded(l);
    case 'off': return reviewable(l.state) && !l.included;
    case 'done': return l.state === 'decided';
    case 'renamed': return l.rename !== null;
    case 'missing': return l.state === 'missing';
    case 'bad': return l.state === 'bad';
  }
}
