// お金's import rules, from the owner's terminal (docs/finance.md "Import rules"): a member's `fin_r` read and changed
// as that member (admin.ts asMember: their own key; the other member never reads them), every write one validated
// `fin_r` op, the same the desk's Settings sends (contract/finRules.ts: the shape, making a rule, matching, the diff;
// the pure parts here in fin/rules.ts). Files stay outside the repo (the rules tell the owner's shopping; written
// 0600). Run from relay/ (--test: the test relay; --owner B: B's rules, A's by default):
//
//   node scripts/fin-rules.ts list
//   node scripts/fin-rules.ts export <rules.json>
//   node scripts/fin-rules.ts import <rules.json> [--yes]          the diff shown; written only with --yes
//   node scripts/fin-rules.ts add [--match "FRESHMART, フレッシュマート"] (--shared 8000 | --personal | --not-spending)
//                                [--in | --out] [--acct sony] [--cat 食費] [--first]
//                                (no --match: every line of --in / --out, e.g. money in's default: add it last)
//   node scripts/fin-rules.ts remove <n | id | pattern>             n as list numbers them
//   node scripts/fin-rules.ts preview --csv sony=<FutsuRireki.csv> [--rules <proposed.json>]
//
// preview is read only: the statement staged as the desk stages it (lib/finance/import/, THE precedence: suggest.ts),
// the new and pending lines counted by where their default comes from (link, rule, past, default), each rule's lines
// (pending, decided, decided otherwise), the pending lines a proposed file changes, and the pending lines NO rule names
// by merchant, most first: the next rules to add. It prints shop names (the owner's own terminal), never amounts.
import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { asMember } from './admin.ts';
import { isAcct } from '../../app/src/lib/contract/bankKey.ts';
import { finBankOf, type FinBank } from '../../app/src/lib/contract/finBank.ts';
import { describeRule, finRulesOf, rulesDiff, rulesId, rulesWith, type FinRules, type RulesChange } from '../../app/src/lib/contract/finRules.ts';
import { FIN_CFG_DEFAULT, finConfigOf, finEntryOf, finTemplateOf, type FinEntry, type FinTemplate } from '../../app/src/lib/contract/finance.ts';
import { bulkOver, type PersonId, type RowsToday } from '../../app/src/lib/contract/api.ts';
import { readStatement } from '../../app/src/lib/contract/statement.ts';
import { PEOPLE } from '../../app/src/lib/config/people.ts';
import { changeOf, preview, rulesFile, type PreviewCtx } from './fin/rules.ts';

const argv: string[] = process.argv.slice(2).filter((a: string) => a !== '--test');
const value = (name: string): string | undefined => argv.flatMap((a: string, i: number) => (a === name && argv[i + 1] !== undefined ? [argv[i + 1]] : [])).at(-1);
const has = (name: string): boolean => argv.includes(name);
const owner: PersonId = value('--owner') === 'B' ? 'B' : 'A';
const [cmd, arg] = argv;
const USAGE = 'usage: node scripts/fin-rules.ts list | export <f> | import <f> [--yes] | add [--match "a, b"] (--shared <bp> | --personal | --not-spending) [--in | --out] [--acct a] [--cat c] [--first] | remove <n|id|pattern> | preview --csv sony=<f> [--rules <f>]   [--owner B] [--test]';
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

/** The owner's rules and bank lines as the record has them (their own `bank` snapshot, every page); with `fin`, the
 *  members' money too (the preview stages against it). */
async function read(fin = false): Promise<{ rules: FinRules | null; ctx: PreviewCtx }> {
  let rules: FinRules | null = null;
  const bank = new Map<string, FinBank>(), all = new Map<string, FinEntry>(), templates: FinTemplate[] = [];
  let config: PreviewCtx['config'] = { split: FIN_CFG_DEFAULT.split };
  for (const kinds of fin ? (['bank', 'fin'] as const) : (['bank'] as const)) {
    let after: string | undefined;
    do {
      const r = await asMember({ action: 'snapshot', kinds, page: 1000, ...(after ? { after } : {}) }, owner);
      if (r.ok !== true) fail(`snapshot ${kinds} as ${owner}: ${String(r.error)}`);
      for (const e of (r.rows as { events: unknown[][] }).events) {
        const data = typeof e[4] === 'string' ? (JSON.parse(e[4]) as Record<string, unknown>) : null;
        if (!data) continue;
        if (e[3] === 'fin_r' && data.id === rulesId(owner)) rules = finRulesOf(data);
        else if (e[3] === 'fin_b') {
          const b = finBankOf(data);
          if (b) bank.set(b.id, b);
        } else if (e[3] === 'fin_e') {
          const x = finEntryOf(data);
          if (x) all.set(x.id, x);
        } else if (e[3] === 'fin_t') {
          const t = finTemplateOf(data);
          if (t) templates.push(t);
        } else if (e[3] === 'fin_c') config = finConfigOf(data) ?? config;
      }
      after = typeof r.next === 'string' ? r.next : undefined;
    } while (after);
  }
  return { rules, ctx: { bank, all, templates, config, names: { A: PEOPLE.A.villager, B: PEOPLE.B.villager } } };
}

function printRules(r: FinRules | null): void {
  if (!r?.rules.length) console.log('no rules');
  r?.rules.forEach((x, i) => console.log(`${String(i + 1).padStart(3)}. [${x.id}] ${describeRule(x)}`));
  console.log('(a line no rule names: money out personal, money in not spending)');
}

/** The change written as the owner, one fin_r op (the desk's), after its diff is shown. */
async function write(cur: FinRules | null, next: FinRules): Promise<void> {
  const diff = rulesDiff(cur, next);
  if (!diff.length) return void console.log('no change');
  for (const l of diff) console.log(l);
  // (today's rows written: one op is never refused, but a day near the write guard is worth saying; contract/api.ts)
  const h = await asMember({ action: 'health' }, owner).catch(() => null);
  const rows = h?.rows as RowsToday | undefined;
  if (bulkOver(rows, 1)) console.warn(`note: ${rows!.n} of the day's ${rows!.cap} rows written (the write guard at ${rows!.shedPct} %): bulk writes wait till 09:00 JST`);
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
      writeFileSync(path, `${JSON.stringify({ rules: rules?.rules ?? [] }, null, 1)}\n`, { mode: 0o600 });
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
      return change(changeOf(cmd, { match: value('--match'), shared: value('--shared'), personal: has('--personal'), notSpending: has('--not-spending'), in: has('--in'), out: has('--out'), acct: value('--acct'), cat: value('--cat'), first: has('--first'), which: arg }, rules), rules);
    }
    case 'preview': {
      const csv = value('--csv'), at = csv?.indexOf('=') ?? -1;
      const acct = csv?.slice(0, at), file = csv?.slice(at + 1);
      if (!csv || at < 0 || !isAcct(acct)) fail(`--csv <acct>=<file> (an account of contract/bankKey.ts ACCOUNTS)\n${USAGE}`);
      const st = readStatement(new Uint8Array(readFileSync(file!)), owner, acct);
      if ('error' in st) fail(`${file}: ${st.error}`);
      const { rules: live, ctx } = await read(true);
      const proposed = value('--rules') ? rulesFile(JSON.parse(readFileSync(outside(value('--rules')), 'utf8')) as unknown, owner) : live;
      if (proposed && 'error' in proposed) fail(`--rules: ${proposed.error}`);
      const p = preview(st, ctx, proposed, live);
      console.log(`${p.lines} lines: ${p.decided} decided (rules never change them), ${p.pending} new or pending`);
      console.log(`  their defaults from: ${Object.entries(p.from).map(([k, n]) => `${k} ${n}`).join(', ')} (by step: ${Object.entries(p.steps).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'})`);
      console.log(`${value('--rules') ? 'the proposed rules' : 'the rules'} (step 7, after the links: lib/finance/import/suggest.ts):`);
      console.log('  pending  decided  decided otherwise  rule');
      for (const r of p.rules) console.log(`  ${String(r.pending).padStart(7)}  ${String(r.decided).padStart(7)}  ${String(r.differs).padStart(17)}  [${r.id}] ${r.text}`);
      console.log(`pending lines whose default ${value('--rules') ? 'the proposed rules change' : 'a rule sets'}: ${p.changed}`);
      console.log(`pending lines no rule names (the merchant's past, or nothing), by merchant (${p.unmatched.reduce((s, u) => s + u.n, 0)}):`);
      for (const u of p.unmatched) console.log(`  ${String(u.n).padStart(5)}  ${u.out ? `${u.out} out` : ''}${u.out && u.in ? ', ' : ''}${u.in ? `${u.in} in` : ''}  ${u.shop}`);
      return;
    }
    default:
      fail(USAGE);
  }
}
await main();
