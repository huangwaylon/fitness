// The import's stage, its shapes (docs/finance.md "The desk's import"): a statement's lines staged against the member's
// stored lines (prepare.ts), each new or pending line's defaults set by the precedence (suggest.ts PRECEDENCE), a
// person's edits over them (apply.ts), and the commit's ops (commit.ts). Shared by the desk (BankImport.svelte) and the
// relay's tools (scripts/fin-rules.ts preview): relative imports only. Types and constants only.
import type { AcctId } from '../../contract/bankKey.ts';
import type { Chain } from '../../contract/chain.ts';
import type { FinBank } from '../../contract/finBank.ts';
import type { FinRules, RuleHit } from '../../contract/finRules.ts';
import type { FinConfig, FinEntry, FinTemplate } from '../../contract/finance.ts';
import type { Source } from '../../contract/sources/source.ts';
import type { PersonId } from '../../types.ts';
import type { RecurringDue } from '../recurringNear.ts';

/** The import's default split (the payer's share; the desk's presets labels.ts SPLIT_PRESETS, keys 1-3). */
export const IMPORT_SPLIT = 8000;

/** A line's state against the record: `decided` (its decision stands), `new` (not stored), `pending` (stored, no
 *  decision), `differs` (its entry deleted or of other yen, or its balance moved inside a group of the same day and
 *  yen), `missing` (stored inside the file's days, not in the file: gone on commit), `bad` (unreadable, or past a break
 *  in the balance chain: never committed). */
export type LineState = 'decided' | 'new' | 'pending' | 'differs' | 'missing' | 'bad';
/** What Include does for a line: a new entry (a refund when money in), an entry linked, a settlement recorded (from
 *  the other member for money in, to them for money out), a recurring cost's month recorded (each with the link). */
export type Act = { k: 'new' } | { k: 'link'; id: string } | { k: 'settle' } | { k: 'recur'; tpl: string; month: string };
/** The precedence's steps, in order (suggest.ts PRECEDENCE). */
export type StepName = 'settle' | 'transfer' | 'recurLink' | 'recurRecord' | 'lookAlike' | 'refund' | 'rule' | 'past';
/** Where a line's default came from: a specific link (settle … refund), a rule, the merchant's past, or none. */
export type From = 'link' | 'rule' | 'past' | 'default';
/** A step's suggestion (never a rule's: StagedLine.rule): its words, and the include it readies (null: it only set the
 *  line's defaults, e.g. a refund of a personal debit, a past "personal"). Never ticked: a person includes it. */
export interface Suggestion { kind: Exclude<StepName, 'rule'>; why: string; act: Act | null }

/** A person's changes to a line (`old: 'del'`: a differs line's old entry deleted, its new act writing another). */
export interface LineEdit { included?: boolean; act?: Act; ps?: number; cat?: string; desc?: string; old?: 'del'; rename?: boolean }

/** The entry a new / settle / recur act writes: its memo (the line's shop: memoDesc), category, the payer's share. */
export interface NewEntry { desc: string; cat: string; ps: number }

export interface StagedLine {
  /** Its key (the record's id; `bad-<row>` for an unreadable line): edits are kept under it. */
  key: string;
  /** The file's row (null: a missing line). */
  row: number | null;
  d: string;
  yen: number;
  bal: number | null;
  /** As stored (contract/bankMemo.ts bankMemo), and as shown (memoDesc: the shop, its 参考情報). */
  memo: string;
  label: string;
  /** The Visa approval number (memoParts; never stored). */
  approval: string | null;
  held: FinBank | null;
  state: LineState;
  /** Include (a reviewable line's: new, pending, differs): shared, or linked. */
  included: boolean;
  act: Act;
  entry: NewEntry;
  /** Left out: personal (`p`) or not spending (`n`). */
  offAs: 'p' | 'n';
  /** What to say: the state's words, then the default's. */
  why: string;
  /** The step that suggested this line's default (null: none, or a rule's). */
  suggestion: Suggestion | null;
  /** The rule that set its default (kept as the line's `r`), till a person changes its decision. */
  rule: { id: string } | null;
  /** A decided line's entry still named by the bank's old wording (its desc the shop of the memo stored): the new
   *  wording, and whether it's taken (on unless a person keeps the old). */
  rename: { e: FinEntry; desc: string } | null;
  renameOn: boolean;
  /** A differs line's entry, still live: an act writing another has it relinked or deleted (never both counted). */
  old: FinEntry | null;
  /** Its old entry deleted on commit. */
  delOld: boolean;
  /** Included as another entry while its old one stays: Import waits till it's relinked or deleted. */
  unresolved: boolean;
  /** A differs line linked to an entry since deleted, untouched: its decision kept as it is (only its facts updated)
   *  till a person includes it, leaves it out or edits it. */
  keep: boolean;
}

export interface StageCtx {
  me: PersonId;
  acct: AcctId;
  names: Record<PersonId, string>;
  /** The import's default split: the payer's share (basis points). */
  share: number;
  /** This member's stored lines, by key. */
  bank: ReadonlyMap<string, FinBank>;
  /** Every entry by id, deleted too. */
  all: ReadonlyMap<string, FinEntry>;
  templates: readonly FinTemplate[];
  /** The config's default shares (a recurring month's when its cost has none) and, when given, Settings' categories
   *  (the only ones a staged entry or line takes: suggest.ts). */
  config: Pick<FinConfig, 'split'> & Partial<Pick<FinConfig, 'cats'>>;
  /** The file's format's traits (contract/sources/). */
  src: Pick<Source, 'balance' | 'wholeDays'>;
  /** Whether the account's statements list every line (bankKey.ts ACCOUNTS `complete`): else nothing is missing. */
  complete: boolean;
  /** This member's import rules (none: null). */
  rules: FinRules | null;
}

/** A month of the account: the file's lines in it, those new, and the lines stored. */
export interface MonthCover { m: string; file: number; fresh: number; stored: number }

/** A line as prepared: its defaults (no edit, no step) and its steps' candidates, each nearest first. */
export interface Prepared {
  base: StagedLine;
  settle: FinEntry[];
  recurLink: FinEntry[];
  recurRecord: RecurringDue[];
  lookAlike: FinEntry[];
  /** Money to or from the other member (their name in the memo, or a merchant they were settled through). */
  transfer: boolean;
  /** Money in: the debit it refunds (refunds.ts: this file's line by key, or a stored one). */
  refund: { key: string; d: string } | { held: FinBank } | null;
  /** The merchant's last decision (of the same sign). */
  past: FinBank | null;
  /** The merchant's last category (of the same sign; '' none): a line's hint when no step sets one (suggest.ts). */
  hint: string;
  /** The member's rule for it (a new or pending line's alone). */
  rule: RuleHit | null;
  /** A stored line's facts as the file has them (memo, balance, not gone). */
  same: boolean;
}

export interface Prep {
  ctx: StageCtx;
  lines: Prepared[];
  chain: Chain;
  /** The break's words ('' none). */
  chainWhy: string;
  /** The file's lines read, its first and last days. */
  count: number;
  lo: string;
  hi: string;
  months: MonthCover[];
}

export interface LineSums {
  /** Included (shared or linked), off as personal, off as not spending, decided lines updated, missing lines gone,
   *  lines that can't go in (bad), included lines waiting on their old entry (relink or delete). */
  inc: { n: number; yen: number }; personal: { n: number; yen: number }; notSpend: { n: number; yen: number };
  updated: number; gone: number; bad: number; unresolved: number;
  /** Decided lines whose entry takes the bank's new name of the shop. */
  renamed: number;
  /** The lines the commit writes (0: nothing to import). */
  writes: number;
  /** The new entries' split: `me`'s part and the other's. */
  mine: number; theirs: number;
  netNow: number; netAfter: number;
}

/** The lines' views: to review, included, off, decided, renamed by the bank, missing, can't go in. */
export type LineView = 'new' | 'in' | 'off' | 'done' | 'renamed' | 'missing' | 'bad';
