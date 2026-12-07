// お金's sources tool (docs/finance.md "Sources"): the record's money rebuilt from its sources until the go-live: the
// old app's sheet, the bank statements and decisions.json (what only the record knows). Code only: every file is an
// argument and stays outside the repo. Run from relay/ with the members' keys (admin.ts; RELAY_ORIGIN + KEYS_FILE for
// a local relay, --test the test relay):
//
//   node scripts/fin-sources.ts sheet <sheet.json>                 the old sheet saved (read only, 0600)
//   node scripts/fin-sources.ts export <decisions.json> [--sheet-file <sheet.json>]
//   node scripts/fin-sources.ts plan  --csv <acct>=<file> [--csv …] --decisions <f> --cutoff <YYYY-MM-DD> [--pairs <f>]
//                                     [--sheet-file <sheet.json>] [--owner A|B] [--wipe] [--details <f>]
//   node scripts/fin-sources.ts apply …plan's flags… [--wipe --dump <island-record.json>]
//
// - The sheet: `--sheet-file` a saved copy, else fetched read-only through the old app's token minter (the key in
//   ~/.config/island-fund/sf-app-key, 0600; the URL VITE_SCRIPT_URL in ~/Documents/other/sharedfinances/.env; never
//   printed, nor the token).
// - `--csv <acct>=<file>`: an account of contract/bankKey.ts ACCOUNTS and its whole statement; its lines `--owner`'s (A).
// - export: decisions.json (fin/inputs.ts Decisions) from the record, read as each member.
// - plan: the target (decisions.json pinned, the rest staged as the desk stages it with the owner's fin_r; `--cutoff`
//   the last date decided now), its diff against the record and the parity table (fin/plan.ts); exit 1 on a block.
// - apply: the plan's ops as each row's person, groups `run-src-<stamp>-<i>`, fresh event ids; --wipe first checks the
//   dump holds the record's money as it is now, then the admin's fin_reset, then the whole target. A refusal, a
//   duplicate or a plan again not empty: exit 1. Then `node scripts/record.ts fincheck`.
// The terminal gets counts only; ids, dates and yen go to a 0600 file under ~/.config/island-fund/fin-sources/.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { asMember, signed } from './admin.ts';
import { openDump } from '../src/archive.ts';
import { isAcct, type AcctId } from '../../app/src/lib/contract/bankKey.ts';
import { isLocalDate, type PersonId } from '../../app/src/lib/contract/api.ts';
import { dumpProblems, exportDecisions, readDecisions, readPairs, recRowOf, type RecRow } from './fin/inputs.ts';
import { getSheet, mapSheet, mintToken, readSheet, sheetFileOf, type SheetFile } from './fin/oldSheet.ts';
import { plan, runStamp, sendPlan, type Plan, type PlanIn } from './fin/plan.ts';
import { readStatement, type Statement } from './fin/sources.ts';

const FIN_RESET_CONFIRM = 'reset-the-money-pre-go-live';
const argv = process.argv.slice(2).filter((a: string) => a !== '--test');
const cmd = argv[0];
const values = (name: string): string[] => argv.flatMap((a: string, i: number) => (a === name && argv[i + 1] !== undefined ? [argv[i + 1]] : []));
const value = (name: string): string | undefined => values(name).at(-1);
const has = (name: string): boolean => argv.includes(name);
const USAGE = 'usage: node scripts/fin-sources.ts sheet <out.json> | export <decisions.json> [--sheet-file f] | plan|apply --csv <acct>=<file> … --decisions f --cutoff YYYY-MM-DD [--pairs f] [--sheet-file f] [--owner A|B] [--wipe [--dump f]] [--details f]   [--test]';
function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
  throw new Error('exit');
}

const stamp = runStamp(new Date(), randomBytes(3).toString('hex'));
/** A file only its owner reads (0600), its folder 0700. */
function writePrivate(path: string, text: string): void {
  writeFileSync(path, text, { mode: 0o600 });
  chmodSync(path, 0o600);
}
/** The details file of this run: --details, else ~/.config/island-fund/fin-sources/<cmd>-<stamp>.json. */
function writeDetails(v: unknown): string {
  let path = value('--details');
  if (!path) {
    const dir = `${homedir()}/.config/island-fund/fin-sources`;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    path = `${dir}/${cmd}-${stamp}.json`;
  }
  writePrivate(path, JSON.stringify(v, null, 1));
  return path;
}
const readJson = (path: string | undefined, what: string): unknown => {
  if (!path) return fail(`${what}: no file given\n${USAGE}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return fail(`${what}: ${path} doesn't read as JSON`);
  }
};

/** The old sheet: --sheet-file, else read through the old app's token minter (read only). */
async function loadSheet(): Promise<SheetFile> {
  const file = value('--sheet-file');
  if (file) return sheetFileOf(readJson(file, '--sheet-file')) ?? fail(`--sheet-file: ${file} isn't a saved sheet ({valueRanges})`);
  const env = readFileSync(process.env.SF_ENV_FILE ?? `${homedir()}/Documents/other/sharedfinances/.env`, 'utf8').split('\n').find((l) => /^\s*VITE_SCRIPT_URL\s*=/.test(l));
  if (!env) return fail('the old app\'s .env has no VITE_SCRIPT_URL');
  const url = env.slice(env.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  const kf = process.env.SF_KEY_FILE ?? `${homedir()}/.config/island-fund/sf-app-key`;
  if (statSync(kf).mode & 0o077) fail('the old app\'s key file is readable by others: chmod 600 it');
  const { token, sheetId } = await mintToken((u, i) => fetch(u, i), url, readFileSync(kf, 'utf8').trim());
  return getSheet((u, i) => fetch(u, i), token, sheetId);
}

/** The record's money as the members read it: the members' rows (as A) and each member's own lines. */
async function readRecord(): Promise<RecRow[]> {
  const out: RecRow[] = [];
  for (const [kinds, who] of [['fin', 'A'], ['bank', 'A'], ['bank', 'B']] as const) {
    let after: string | undefined;
    do {
      const r = await asMember({ action: 'snapshot', kinds, page: 1000, ...(after ? { after } : {}) }, who);
      if (r.ok !== true) fail(`snapshot ${kinds} as ${who}: ${String(r.error)}`);
      for (const e of (r.rows as { events: unknown[][] }).events) {
        const row = recRowOf(e);
        if (row) out.push(row);
      }
      after = typeof r.next === 'string' ? r.next : undefined;
    } while (after);
  }
  return out;
}

/** Counts by key, a line each. */
const printCounts = (title: string, c: Record<string, number>) => {
  console.log(title);
  for (const [k, n] of Object.entries(c)) console.log(`  ${k.padEnd(64)} ${String(n).padStart(6)}`);
};
function print(p: Plan): void {
  printCounts('counts:', p.counts);
  console.log('parity:');
  for (const r of p.parity) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.check} (${r.n})`);
  const kinds = new Map<string, number>();
  for (const b of p.blocks) kinds.set(b.kind, (kinds.get(b.kind) ?? 0) + 1);
  if (kinds.size) printCounts(`BLOCKED (${p.blocks.length}):`, Object.fromEntries(kinds));
  else console.log('no blocks');
}

/** plan's and apply's inputs, each checked (a problem: exit 1, said in the details file). */
async function planInputs(): Promise<Omit<PlanIn, 'record' | 'wipe' | 'stamp'>> {
  const problems: string[] = [];
  const owner = (value('--owner') ?? 'A') as PersonId;
  if (owner !== 'A' && owner !== 'B') fail('--owner: A or B');
  const statements: Statement[] = [];
  const csvs = values('--csv');
  if (!csvs.length) fail(`no --csv <acct>=<file>\n${USAGE}`);
  for (const c of csvs) {
    const [acct, file] = c.split(/=(.*)/s);
    if (!isAcct(acct) || !file) fail(`--csv ${acct}=…: not an account (contract/bankKey.ts ACCOUNTS) and a file`);
    const s = readStatement(acct as AcctId, owner, new Uint8Array(readFileSync(file)));
    if ('error' in s) problems.push(`--csv ${acct}: ${s.error}`);
    else statements.push(s);
  }
  const { d: decisions, problems: dp } = readDecisions(readJson(value('--decisions'), '--decisions'));
  const cutoff = value('--cutoff') ?? '';
  const rp = isLocalDate(cutoff) ? [] : ['--cutoff: the last date decided now (YYYY-MM-DD): staged lines after it stay pending'];
  const { p: pairs, problems: pp } = value('--pairs') ? readPairs(readJson(value('--pairs'), '--pairs')) : { p: { pairs: [], cash: [] }, problems: [] };
  problems.push(...dp, ...rp, ...pp);
  if (problems.length) {
    const path = writeDetails({ problems });
    fail(`${problems.length} problems in the inputs: ${path}`);
  }
  const sheet = readSheet(await loadSheet());
  return { sheet, mapped: mapSheet(sheet, 'A'), decisions, statements, cutoff, pairs };
}

/** Sends a group as its person; `busy` (the rate limit) waited out a minute, three times at most. */
async function sendGroup(who: PersonId, events: unknown[]): Promise<Record<string, unknown>> {
  for (let i = 0; ; i++) {
    const r = await asMember({ action: 'events', events }, who);
    if (r.error !== 'busy' || i >= 3) return r;
    console.log('busy: waiting a minute');
    await new Promise((res) => setTimeout(res, 61_000));
  }
}

switch (cmd) {
  case 'sheet': {
    const out = argv[1];
    if (!out || out.startsWith('--')) fail(USAGE);
    const s = await loadSheet();
    writePrivate(out, JSON.stringify(s));
    console.log(`sheet saved (0600): rows per range ${s.valueRanges.map((v) => v.values?.length ?? 0).join('/')}${s.configMissing ? ', no config tab' : ''}`);
    break;
  }
  case 'export': {
    const out = argv[1];
    if (!out || out.startsWith('--')) fail(USAGE);
    const sheet = readSheet(await loadSheet());
    const record = await readRecord();
    const { d, problems, counts } = exportDecisions(record, sheet.ids, new Date().toISOString());
    printCounts(`export: ${record.length} record rows`, counts);
    if (problems.length) fail(`${problems.length} problems, nothing written: ${writeDetails({ problems })}`);
    writePrivate(out, JSON.stringify(d, null, 1));
    console.log('decisions.json written (0600)');
    break;
  }
  case 'plan':
  case 'apply': {
    const wipe = has('--wipe');
    const ins = await planInputs();
    const record = await readRecord();
    const p = plan({ ...ins, record, wipe, stamp });
    console.log(`${cmd}${wipe ? ' --wipe' : ''}: ${record.length} record rows, run run-src-${stamp}`);
    print(p);
    console.log(`details (0600): ${writeDetails(p.details)}`);
    if (p.blocks.length) process.exit(1);
    if (cmd === 'plan') break;
    let todo = p;
    if (wipe) {
      // the dump: of the record as it is now (every money row there, unchanged), then the reset, then an empty record
      const dumpFile = value('--dump');
      if (!dumpFile || !existsSync(dumpFile)) fail('apply --wipe: --dump <file> (node scripts/record.ts dump > island-record-….json, just now)');
      let dump: unknown;
      try {
        dump = JSON.parse(await openDump(new Uint8Array(readFileSync(dumpFile!))));
      } catch {
        fail('apply --wipe: the dump doesn\'t read (a .json or .json.gz of record.ts dump)');
      }
      const why = dumpProblems(dump, record);
      if (why.length) fail(`apply --wipe: ${why.join('; ')}`);
      const r = await signed({ op: 'fin_reset', confirm: FIN_RESET_CONFIRM });
      if (r.ok !== true) fail(`fin_reset refused: ${String(r.error)} ${String(r.detail ?? '')}`);
      const types = r.types as Record<string, number>;
      console.log(`fin_reset: deleted ${Object.entries(types).map(([t, n]) => `${t} ${n}`).join(', ')}, fin_log ${String(r.fin_log)}`);
      const left = await readRecord();
      if (left.length) fail(`after fin_reset the record still holds ${left.length} money rows`);
      todo = plan({ ...ins, record: left, wipe: false, stamp });
      if (todo.blocks.length) fail(`the plan on the empty record blocks (${todo.blocks.length}): ${writeDetails(todo.details)}`);
    }
    const r = await sendPlan(todo, sendGroup, async () => plan({ ...ins, record: await readRecord(), wipe: false, stamp }));
    for (const line of r.out) (r.ok ? console.log : console.error)(line);
    if (!r.ok) process.exit(1);
    console.log('next: run `node scripts/record.ts fincheck` (no drift)');
    break;
  }
  default:
    fail(USAGE);
}
