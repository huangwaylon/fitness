// The import's precedence (docs/finance.md "The desk's import"; THE one statement of it: finRules.ts, the desk and the
// CLI refer here). A new or pending line's default comes from the FIRST step of PRECEDENCE that has one for it:
//   1. settle       a settlement entry of its yen within WINDOWS.settle days: linked (suggested)
//   2. transfer     money to or from the other member (their name in the memo, or a merchant they were settled
//                   through): a settlement recorded (suggested)
//   3. recurLink    money out: a recurring month's entry of its yen within WINDOWS.recur days: linked (suggested)
//   4. recurRecord  money out: a recurring month not yet recorded that it fits: recorded and linked (suggested)
//   5. lookAlike    an expense of its yen within WINDOWS.lookAlike days: linked (suggested)
//   6. refund       money in after a debit of the merchant or Visa approval number (prepare.ts refundMatcher, within
//                   WINDOWS.refund days, a running total): a refund at the debit's split when the debit is shared
//                   (suggested), else personal (a refund of my own spending: Personal is net of refunds)
//   7. rule         the member's first matching rule (contract/finRules.ts ruleFor): THE default, ticked at its split or
//                   left out personal / not spending; the line keeps the rule's id (`r`)
//   8. past         the merchant's last decision of the same sign: personal / not spending, or a new entry at that
//                   entry's split (suggested)
// None: left out, personal for money out, not spending for money in. The category: the step's (a rule's first), else
// the merchant's last (Prepared.hint, a hint even when the line stays left out), only ever one of Settings' when the
// context names them (StageCtx.config.cats: a step's other category none). A suggestion only readies the line's act (one
// click or key); nothing is ever ticked but by a rule or a person. A decided line never changes; no step ever sets an
// entry's memo (the line's own, memoDesc). Each link candidate is taken once, in the file's order. Pure.
import type { RuleHit } from '../../contract/finRules.ts';
import { finInstanceId, splitText, type FinEntry } from '../../contract/finance.ts';
import { instanceOf } from '../recurring.ts';
import { partnerOf } from '#lib/types.ts';
import { defaultSplitFor } from '../split.ts';
import type { Act, From, NewEntry, Prepared, StageCtx, StagedLine, StepName, Suggestion } from './types.ts';

/** The days either side each step looks (a refund: after its debit). */
export const WINDOWS = Object.freeze({ settle: 3, lookAlike: 3, recur: 5, refund: 60 });

/** What a step decides: an include readied (`act`), the line's off defaults alone (`offAs`), or a rule's default. */
type Outcome = { act: Act; why: string; entry?: Partial<NewEntry> } | { offAs: 'p' | 'n'; why: string; cat?: string } | { rule: RuleHit };
/** What a step reads besides the line: the context, the entries taken by lines before (or by a person), the staged lines
 *  so far by key (a refund's debit). */
export interface StepIn { ctx: StageCtx; taken: ReadonlySet<string>; byKey: ReadonlyMap<string, StagedLine> }
interface Step { name: StepName; run: (p: Prepared, s: StepIn) => Outcome | null }

const freeOf = (xs: readonly FinEntry[], s: StepIn) => xs.find((e) => !s.taken.has(e.id));
const linkTo = (e: FinEntry | undefined, why: (e: FinEntry) => string): Outcome | null => (e ? { act: { k: 'link', id: e.id }, why: why(e) } : null);

/** THE precedence, first step first (the header says each). @internal (exported for the tests) */
export const PRECEDENCE: readonly Step[] = Object.freeze([
  { name: 'settle', run: (p, s) => linkTo(freeOf(p.settle, s), (e) => `Settlement ${e.d}`) },
  {
    name: 'transfer',
    run: (p, s) => {
      if (!p.transfer) return null;
      const other = s.ctx.names[partnerOf(s.ctx.me)];
      return { act: { k: 'settle' }, why: p.base.yen > 0 ? `Record settlement from ${other}` : `Record settlement to ${other}` };
    }
  },
  { name: 'recurLink', run: (p, s) => linkTo(freeOf(p.recurLink, s), (e) => `Recurring ${instanceOf(e.id)!.month}: ${e.desc}`) },
  {
    name: 'recurRecord',
    run: (p, s) => {
      const r = p.recurRecord.find((x) => !s.taken.has(x.draft.id));
      return r ? { act: { k: 'recur', tpl: r.template.id, month: r.month }, why: `${r.deleted ? 'Record again' : 'Record'} ${r.template.desc} for ${r.month}`, entry: { cat: r.template.cat, ps: r.template.ps ?? defaultSplitFor(s.ctx.config, s.ctx.me) } } : null;
    }
  },
  { name: 'lookAlike', run: (p, s) => linkTo(freeOf(p.lookAlike, s), (e) => `Looks like ${e.d} ${e.desc || '(no memo)'}`) },
  {
    name: 'refund',
    run: (p, s) => {
      if (!p.refund) return null;
      const { ctx } = s;
      let shared: FinEntry | NewEntry | null | undefined, was: string;
      if ('key' in p.refund) {
        const deb = s.byKey.get(p.refund.key)!;
        was = p.refund.d;
        shared = deb.state === 'new' || deb.state === 'pending' || deb.state === 'differs'
          ? (deb.included ? (deb.act.k === 'link' ? ctx.all.get(deb.act.id) : deb.act.k === 'settle' ? null : deb.entry) : null)
          : deb.held?.x ? ctx.all.get(deb.held.x) : null;
      } else (was = p.refund.held.d), (shared = p.refund.held.x ? ctx.all.get(p.refund.held.x) : null);
      if (shared && 'k' in shared && (shared.k !== 'x' || shared.del !== undefined)) shared = null;
      return shared ? { act: { k: 'new' }, why: `Refund of ${was}`, entry: { cat: shared.cat, ps: shared.ps } } : { offAs: 'p', why: `Refund of ${was} (personal)` };
    }
  },
  { name: 'rule', run: (p) => (p.rule ? { rule: p.rule } : null) },
  {
    name: 'past',
    run: (p, s) => {
      const pb = p.past;
      if (pb?.v) return { offAs: pb.v, why: `Like ${pb.d} · ${pb.v === 'p' ? 'personal' : 'not spending'}`, cat: pb.cat ?? '' };
      const pe = pb?.x ? s.ctx.all.get(pb.x) : undefined;
      return pe && pe.k === 'x' && pe.payer === s.ctx.me && pe.del === undefined ? { act: { k: 'new' }, why: `Like ${pb!.d} · shared ${splitText(pe.ps)}`, entry: { cat: pe.cat, ps: pe.ps } } : null;
    }
  }
] satisfies Step[]);

/** A reviewable line's default from the first step that has one (the line changed in place), its category hinted
 *  when no step set one (`hint`: the merchant's last; never past a rule's: rules > past); the entry it links or
 *  records returned, to be taken. */
export function suggest(line: StagedLine, p: Prepared, s: StepIn): string | null {
  const took = firstStep(line, p, s), cats = s.ctx.config.cats;
  if (line.act.k === 'settle') return took;
  const ok = (c: string) => !cats || cats.includes(c);
  if (line.entry.cat && !ok(line.entry.cat)) line.entry = { ...line.entry, cat: '' };
  if (!line.entry.cat && p.hint && ok(p.hint)) line.entry = { ...line.entry, cat: p.hint };
  return took;
}

function firstStep(line: StagedLine, p: Prepared, s: StepIn): string | null {
  for (const step of PRECEDENCE) {
    const o = step.run(p, s);
    if (!o) continue;
    const join = (why: string) => (line.why ? `${line.why} · ${why}` : why);
    if ('rule' in o) {
      const { rule: h } = o;
      Object.assign(line, { why: join(h.why), rule: { id: h.id } }, 'share' in h.set
        ? { act: { k: 'new' }, included: true, entry: { ...line.entry, ps: h.set.share, cat: h.cat } }
        : { offAs: h.set.v, included: false, entry: { ...line.entry, cat: h.cat } });
      return null;
    }
    const kind = step.name as Suggestion['kind'];
    if ('offAs' in o) {
      Object.assign(line, { offAs: o.offAs, why: join(o.why), suggestion: { kind, why: o.why, act: null }, entry: o.cat === undefined ? line.entry : { ...line.entry, cat: o.cat } });
      return null;
    }
    Object.assign(line, { act: o.act, why: join(o.why), suggestion: { kind, why: o.why, act: o.act }, entry: { ...line.entry, ...o.entry } });
    return o.act.k === 'link' ? o.act.id : o.act.k === 'recur' ? finInstanceId(o.act.tpl, o.act.month) : null;
  }
  return null;
}

/** Where a staged line's default came from (fin-rules preview's counts). @public (relay/scripts/fin/rules.ts) */
export const fromOf = (l: Pick<StagedLine, 'suggestion' | 'rule'>): From =>
  l.rule ? 'rule' : !l.suggestion ? 'default' : l.suggestion.kind === 'past' ? 'past' : 'link';
/** The step that set a staged line's default, or null. @public (relay/scripts/fin/rules.ts) */
export const stepOf = (l: Pick<StagedLine, 'suggestion' | 'rule'>): StepName | null => (l.rule ? 'rule' : (l.suggestion?.kind ?? null));
