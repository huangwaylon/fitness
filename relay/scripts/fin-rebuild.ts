// お金 v2's rebuild (docs/finance.md "The rebuild"): A's bank statement and the record's money made v2 in one labelled
// run, gated by a parity proof (finRebuild.ts planRebuild). Run from relay/ with the members' keys (admin.ts):
//
//   node scripts/fin-rebuild.ts dry <acct>=<FutsuRireki.csv> <confirm.json> [--test]   the plan and its parity, nothing sent
//   node scripts/fin-rebuild.ts run <acct>=<FutsuRireki.csv> <confirm.json> [--test]   the same, then sent as A when it holds
//
// (`acct` an account of contract/bankKey.ts ACCOUNTS; its format's adapter reads the file. お金 v3 replaces this tool.)
//
// RELAY_ORIGIN (with KEYS_FILE) points it at another relay (a local one). It reads the record's money as A (`snapshot`
// kinds fin and bank), prints the parity table on this terminal only (never into a file or a log), and sends ordinary
// `events` groups as A, `run-rebuild-<stamp>-<i>` each (fin_log g; the stamp to the second and a random suffix): a
// slot unchanged sends nothing, so a run again is empty. A group refused or answered `duplicate` stops it (exit 1);
// so does a plan again after sending that isn't empty. Then: `node scripts/record.ts fincheck` (no drift). The
// statement and confirm.json (schema: finRebuild.ts Confirm) stay outside the repo.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { asMember } from './admin.ts';
import { planRebuild, runStamp, sendPlan, type Plan } from './finRebuild.ts';
import { ACCOUNTS, isAcct, type AcctId } from '../../app/src/lib/contract/bankKey.ts';
import { SOURCES } from '../../app/src/lib/contract/sources/index.ts';
import { decodeBytes, parseTable } from '../../app/src/lib/contract/table.ts';

const [mode, file, confirmFile] = process.argv.slice(2).filter((a: string) => !a.startsWith('--'));
const [acct, csv] = (file ?? '').split(/=(.*)/s);
if ((mode !== 'dry' && mode !== 'run') || !isAcct(acct) || !csv || !confirmFile) {
  console.error(`usage: node scripts/fin-rebuild.ts dry|run <acct>=<statement.csv> <confirm.json> [--test]   (acct: ${Object.keys(ACCOUNTS).join(', ')})`);
  process.exit(2);
}

/** Every row of a snapshot kind as A reads it, paged. */
async function readKind(kinds: 'fin' | 'bank'): Promise<{ type: string; d: Record<string, unknown> }[]> {
  const out: { type: string; d: Record<string, unknown> }[] = [];
  let after: string | undefined;
  do {
    const r = await asMember({ action: 'snapshot', kinds, page: 1000, ...(after ? { after } : {}) });
    if (r.ok !== true) throw new Error(`snapshot ${kinds}: ${String(r.error)}`);
    for (const e of (r.rows as { events: [string, string, string, string, string][] }).events) out.push({ type: e[3], d: JSON.parse(e[4]) as Record<string, unknown> });
    after = typeof r.next === 'string' ? r.next : undefined;
  } while (after);
  return out;
}
const readRecord = async () => [...(await readKind('fin')), ...(await readKind('bank'))];

const yen = (n: number) => `¥${n.toLocaleString('en-US')}`;
const pair = ([n, y]: [number, number]) => `${n} ${yen(y)}`;

function print(p: Plan): void {
  const c = p.counts;
  console.log(`links: (1) old seed ${c.links.seed} · (2) exact date+yen ${c.links.exact} · (3) confirmed ${c.links.confirm} · held already ${c.links.held}`);
  console.log(`decisions: personal ${c.decisions.p} · not spending ${c.decisions.n} · refunds held ${c.decisions.held} · kept pending (confirm.pending) ${c.decisions.kept} · pending ${c.decisions.pending} (after the cutoff)`);
  console.log(`ops: ${c.ops} (entries rewritten without imp ${c.rewrite}, config without rules ${c.config ? 1 : 0}, lines ${c.ops - c.rewrite - (c.config ? 1 : 0)}; unchanged lines ${c.unchanged}) in ${p.groups.length} groups`);
  console.log('classification (lines, yen by rule):');
  for (const r of p.classes) console.log(`  ${(r.pat === null ? r.rule : `${r.rule} ${JSON.stringify(r.pat)}`).padEnd(32)} ${String(r.n).padStart(5)} ${yen(r.yen)}`);
  console.log(`not-spending credits by merchant key (${p.notSpendingCredits.length}):`);
  for (const r of p.notSpendingCredits) console.log(`  ${r.key.padEnd(32)} ${String(r.n).padStart(5)} ${yen(r.yen)}`);
  console.log('month    debits            = linked            + personal          + not spending    + held           | credits          = linked          + not spending    + held');
  for (const m of p.months) console.log(`${m.month}  ${pair(m.debits).padEnd(17)} ${pair(m.linked).padEnd(17)} ${pair(m.personal).padEnd(17)} ${pair(m.notSpend).padEnd(15)} ${pair(m.held).padEnd(14)} | ${pair(m.credits).padEnd(16)} ${pair(m.creditsLinked).padEnd(15)} ${pair(m.creditsNot).padEnd(15)} ${pair(m.creditsHeld)}`);
  for (const t of p.templates) console.log(`template ${t.id}: ${t.instances} A-paid months up to the cutoff, ${t.linked} linked, ${t.cash} cash`);
  console.log(p.blocks.length ? `BLOCKED (${p.blocks.length}):\n  ${p.blocks.join('\n  ')}` : 'parity: holds');
}

const decoded = decodeBytes(new Uint8Array(readFileSync(csv)));
if ('error' in decoded) throw new Error(decoded.error);
const { lines } = SOURCES[ACCOUNTS[acct as AcctId].fmt].read(parseTable(decoded.text));
const confirm: unknown = JSON.parse(readFileSync(confirmFile, 'utf8'));
const stamp = runStamp(new Date(), randomBytes(3).toString('hex'));
const rows = await readRecord();
const plan = planRebuild(acct as AcctId, lines, rows, confirm, stamp);
console.log(`fin-rebuild ${mode}: ${lines.length} statement lines, ${rows.length} record rows, run run-rebuild-${stamp}`);
print(plan);
if (mode === 'dry' || plan.blocks.length) process.exit(plan.blocks.length ? 1 : 0);

const r = await sendPlan(plan, (events) => asMember({ action: 'events', events }), async () => planRebuild(acct as AcctId, lines, await readRecord(), confirm, stamp));
for (const line of r.out) (r.ok ? console.log : console.error)(line);
process.exit(r.ok ? 0 : 1);
