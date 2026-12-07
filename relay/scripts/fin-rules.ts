// お金's import rules, from the owner's terminal (docs/finance.md "Import rules"): a member's `fin_r` read and changed
// as that member (admin.ts asMember: their own key; the other member never reads them), every write one validated
// `fin_r` op, the same the desk's Settings sends (contract/finRules.ts: the shape, making a rule, matching; the pure
// parts here in fin/rules.ts). Files stay outside the repo (the rules tell the owner's shopping; written 0600). Run
// from relay/ (--test: the test relay; --owner B: B's rules, A's by default):
//
//   node scripts/fin-rules.ts list
//   node scripts/fin-rules.ts export <rules.json>
//   node scripts/fin-rules.ts import <rules.json> [--yes]          the diff shown; written only with --yes
//   node scripts/fin-rules.ts add --match "FRESHMART, フレッシュマート" (--shared 8000 | --personal | --not-spending)
//                                [--cat 食費] [--first]
//   node scripts/fin-rules.ts remove <n | pattern>                  n as list numbers them
//   node scripts/fin-rules.ts credit personal|not-spending|none     money in's default
//   node scripts/fin-rules.ts preview --csv sony=<FutsuRireki.csv> [--rules <proposed.json>]
//
// preview is read only: each rule's lines (decided, pending, decided otherwise), the pending lines whose default the
// rules (or a proposed file) set or change, and the pending lines NO rule matches by merchant, most first: the next
// rules to add. It prints shop names (the owner's own terminal), never amounts.
import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { asMember } from './admin.ts';
import { isAcct } from '../../app/src/lib/contract/bankKey.ts';
import { finBankOf, type FinBank } from '../../app/src/lib/contract/finBank.ts';
import { describeRule, finRulesOf, rulesId, rulesWith, type FinRules, type RulesChange } from '../../app/src/lib/contract/finRules.ts';
import type { PersonId } from '../../app/src/lib/contract/api.ts';
import { changeOf, preview, rulesDiff, rulesFile } from './fin/rules.ts';
import { readStatement } from './fin/sources.ts';

const argv: string[] = process.argv.slice(2).filter((a: string) => a !== '--test');
const value = (name: string): string | undefined => argv.flatMap((a: string, i: number) => (a === name && argv[i + 1] !== undefined ? [argv[i + 1]] : [])).at(-1);
const has = (name: string): boolean => argv.includes(name);
const owner: PersonId = value('--owner') === 'B' ? 'B' : 'A';
const [cmd, arg] = argv;
const USAGE = 'usage: node scripts/fin-rules.ts list | export <f> | import <f> [--yes] | add --match "a, b" (--shared <bp> | --personal | --not-spending) [--cat c] [--first] | remove <n|pattern> | credit personal|not-spending|none | preview --csv sony=<f> [--rules <f>]   [--owner B] [--test]';
function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
  throw new Error('exit');
}
const REPO = resolve(import.meta.dirname, '../..');
/** A rules file's path: never inside the repo (it is public). */
function outside(path: string | undefined): string {
  if (!path) return fail(USAGE);
  const p = resolve(path);
  if (p === REPO || p.startsWith(`${REPO}/`)) fail(`${path}: inside the repo; keep rules files outside it (e.g. ~/.config/island-fund/)`);
  return p;
}

/** The owner's rules and bank lines as the record has them (their own `bank` snapshot, every page). */
async function read(): Promise<{ rules: FinRules | null; bank: Map<string, FinBank> }> {
  let rules: FinRules | null = null, after: string | undefined;
  const bank = new Map<string, FinBank>();
  do {
    const r = await asMember({ action: 'snapshot', kinds: 'bank', page: 1000, ...(after ? { after } : {}) }, owner);
    if (r.ok !== true) fail(`snapshot as ${owner}: ${String(r.error)}`);
    for (const e of (r.rows as { events: unknown[][] }).events) {
      const data = typeof e[4] === 'string' ? (JSON.parse(e[4]) as Record<string, unknown>) : null;
      if (!data) continue;
      if (e[3] === 'fin_r' && data.id === rulesId(owner)) rules = finRulesOf(data);
      else if (e[3] === 'fin_b') {
        const b = finBankOf(data);
        if (b) bank.set(b.id, b);
      }
    }
    after = typeof r.next === 'string' ? r.next : undefined;
  } while (after);
  return { rules, bank };
}

function printRules(r: FinRules | null): void {
  if (!r?.rules.length) console.log('no rules');
  r?.rules.forEach((x, i) => console.log(`${String(i + 1).padStart(3)}. ${describeRule(x)}`));
  console.log(`money in (no rule matching): ${r?.credit === 'p' ? 'Personal' : r?.credit === 'n' ? 'Not spending' : 'no default'}`);
}

/** The change written as the owner, one fin_r op (the desk's), after its diff is shown. */
async function write(cur: FinRules | null, next: FinRules): Promise<void> {
  const diff = rulesDiff(cur, next);
  if (!diff.length) return void console.log('no change');
  for (const l of diff) console.log(l);
  const r = await asMember({ action: 'event', id: `cli-rules-${randomBytes(6).toString('hex')}`, type: 'fin_r', data: next }, owner);
  if (r.ok !== true) fail(`not written: ${String(r.error)}${r.detail ? ` (${String(r.detail)})` : ''}`);
  console.log(`written: ${next.rules.length} rules`);
}
async function change(ch: RulesChange | { error: string }, cur: FinRules | null): Promise<void> {
  if ('error' in ch) fail(ch.error);
  const next = rulesWith(cur, owner, ch);
  if (!next) fail('not a change the record takes (an index out of range, or past 200 rules)');
  await write(cur, next);
}

async function main(): Promise<void> {
  switch (cmd) {
    case 'list':
      return printRules((await read()).rules);
    case 'export': {
      const path = outside(arg);
      const { rules } = await read();
      writeFileSync(path, `${JSON.stringify({ rules: rules?.rules ?? [], ...(rules?.credit && { credit: rules.credit }) }, null, 1)}\n`, { mode: 0o600 });
      chmodSync(path, 0o600);
      return console.log(`${rules?.rules.length ?? 0} rules → ${path} (0600)`);
    }
    case 'import': {
      const next = rulesFile(JSON.parse(readFileSync(outside(arg), 'utf8')) as unknown, owner);
      if ('error' in next) fail(`${arg}: ${next.error}`);
      const { rules } = await read();
      if (!has('--yes')) {
        const diff = rulesDiff(rules, next);
        for (const l of diff.length ? diff : ['no change']) console.log(l);
        return console.log(diff.length ? 'not written: again with --yes to write it' : '');
      }
      return write(rules, next);
    }
    case 'add':
    case 'remove': {
      const { rules } = await read();
      return change(changeOf(cmd, { match: value('--match'), shared: value('--shared'), personal: has('--personal'), notSpending: has('--not-spending'), cat: value('--cat'), first: has('--first'), which: arg }, rules), rules);
    }
    case 'credit': {
      const v = arg === 'personal' ? 'p' : arg === 'not-spending' ? 'n' : arg === 'none' ? null : undefined;
      if (v === undefined) fail(USAGE);
      const { rules } = await read();
      return change({ credit: v }, rules);
    }
    case 'preview': {
      const csv = value('--csv'), at = csv?.indexOf('=') ?? -1;
      const acct = csv?.slice(0, at), file = csv?.slice(at + 1);
      if (!csv || at < 0 || !isAcct(acct)) fail(`--csv <acct>=<file> (an account of contract/bankKey.ts ACCOUNTS)\n${USAGE}`);
      const st = readStatement(acct, owner, new Uint8Array(readFileSync(file!)));
      if ('error' in st) fail(`${file}: ${st.error}`);
      const { rules: live, bank } = await read();
      const proposed = value('--rules') ? rulesFile(JSON.parse(readFileSync(outside(value('--rules')), 'utf8')) as unknown, owner) : live;
      if (proposed && 'error' in proposed) fail(`--rules: ${proposed.error}`);
      const p = preview(st.lines, bank, proposed, live);
      console.log(`${p.lines} lines: ${p.decided} decided (rules never change them), ${p.pending} new or pending`);
      console.log(`${value('--rules') ? 'the proposed rules' : 'the rules'} (after the specific links: settlements, recurring months, look-alikes, refunds):`);
      console.log('  decided  pending  decided otherwise  rule');
      for (const r of p.rules) console.log(`  ${String(r.decided).padStart(7)}  ${String(r.pending).padStart(7)}  ${String(r.differs).padStart(17)}  ${r.text}`);
      console.log(`pending lines whose default ${value('--rules') ? 'the proposed rules change' : 'a rule sets'}: ${p.changed}`);
      console.log(`pending lines no rule matches, by merchant (${p.unmatched.reduce((s, u) => s + u.n, 0)}):`);
      for (const u of p.unmatched) console.log(`  ${String(u.n).padStart(5)}  ${u.out ? `${u.out} out` : ''}${u.out && u.in ? ', ' : ''}${u.in ? `${u.in} in` : ''}  ${u.shop}`);
      return;
    }
    default:
      fail(USAGE);
  }
}
await main();
