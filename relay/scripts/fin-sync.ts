// The one-way sync from the old shared-expense app's Google Sheet into the record's money (docs/finance.md "Sync from
// the Sheet"; docs/ops/runbook.md): run by hand from this Mac, never on a schedule. The Sheet stays the system of
// record during the proof of concept, so it wins, except over a row a phone edited since its last sync (a conflict:
// reported, written over only with --force).
//   set -a; . ~/.config/island-fund/keys; set +a; node scripts/fin-sync.ts [--dry | --apply] [--force] [--p1 A|B] [--months] [--test]
// --dry (the default) reads both sides and prints the plan and the parity report, writing nothing; --apply sends the plan
// through the admin's fin_import (sync: each row written only while its slot holds what was planned from; chunked;
// refused past half the day's rows written), then reads the record again for the parity. --p1: whose the Sheet's p1 is
// (A by default; p2 the other). --months: every month's spend, not only the ones that differ. --test: the test relay.
// Secrets, read at run time and never printed, logged or written: the Apps Script URL (VITE_SCRIPT_URL in
// ~/Documents/other/sharedfinances/.env, or SF_ENV_FILE), the app key (~/.config/island-fund/sf-app-key, mode 600, or
// SF_KEY_FILE), the token and the spreadsheet id it mints, the relay's keys (admin.ts). Nothing is written to disk.
// Reads: one mint, one batchGet (read only: no write call is ever made to Google), the members' money snapshot
// (`snapshot {kinds: 'fin'}`, its rows only, paged). Output: this terminal only (amounts in the parity's sums alone;
// rows by id or sheet row, never a description or a category).
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { asMember, signed, TEST } from './admin.ts';
import { getSheet, mintToken, readSheet } from './finSheet.ts';
import { heldOf, mapSheet, parity, plan, type Action, type Held, type Parity } from './finPlan.ts';

const argv = process.argv.slice(2);
const APPLY = argv.includes('--apply'), FORCE = argv.includes('--force'), ALL_MONTHS = argv.includes('--months');
const p1Arg = argv[argv.indexOf('--p1') + 1];
const P1 = argv.includes('--p1') ? p1Arg : 'A';
if ((P1 !== 'A' && P1 !== 'B') || (APPLY && argv.includes('--dry'))) {
  console.error('usage: node scripts/fin-sync.ts [--dry | --apply] [--force] [--p1 A|B] [--months] [--test]');
  process.exit(1);
}
/** Rows a sync request (the relay takes FIN_IMPORT_MAX). */
const CHUNK = 200;
/** A snapshot page's rows. */
const PAGE = 5000;

/** VITE_SCRIPT_URL from the old app's .env (never printed). */
function scriptUrl(): string {
  const f = process.env.SF_ENV_FILE ?? `${homedir()}/Documents/other/sharedfinances/.env`;
  const line = readFileSync(f, 'utf8').split('\n').find((l) => /^\s*VITE_SCRIPT_URL\s*=/.test(l));
  const v = line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2') ?? '';
  if (!/^https:\/\//.test(v)) throw new Error('fin-sync: no VITE_SCRIPT_URL in the old app’s .env');
  return v;
}
/** The app key (never printed): its file must be the owner's alone. */
function appKey(): string {
  const f = process.env.SF_KEY_FILE ?? `${homedir()}/.config/island-fund/sf-app-key`;
  if (statSync(f).mode & 0o077) throw new Error(`fin-sync: ${f} is readable by others: chmod 600 it`);
  const k = readFileSync(f, 'utf8').trim();
  if (!k) throw new Error(`fin-sync: ${f} is empty`);
  return k;
}

/** The record's money rows (a member's fin-only snapshot, paged) as slots. */
async function record(): Promise<Map<string, Held>> {
  const events: unknown[][] = [];
  let after: string | undefined;
  do {
    const r = (await asMember({ action: 'snapshot', kinds: 'fin', page: PAGE, ...(after ? { after } : {}) })) as { ok?: boolean; rows?: { events?: unknown[][] }; next?: string; error?: string };
    if (!r.ok) throw new Error(`fin-sync: the record refused the snapshot (${String(r.error)})`);
    events.push(...(r.rows?.events ?? []));
    after = r.next;
  } while (after);
  return heldOf(events);
}

const yen = (v: number) => `${v < 0 ? '-' : '+'}¥${Math.abs(v).toLocaleString('en-US')}`;
const list = (ids: string[], n = 30) => `${ids.slice(0, n).join(', ')}${ids.length > n ? `, … (${ids.length - n} more)` : ''}`;

function printParity(p: Parity, label: string): void {
  console.log(`\nPARITY (${label}): ${p.ok ? 'OK' : 'MISMATCH'}`);
  for (const t of p.tabs) {
    const same = t.sheet.live === t.record.live;
    console.log(`  ${t.tab.padEnd(12)} sheet ${t.sheet.live} live / ${t.sheet.all}   record ${t.record.live} live / ${t.record.all}${same ? '' : '   ← differs'}`);
  }
  const owes = (n: number) => (n === 0 ? 'even' : n > 0 ? 'B owes A' : 'A owes B');
  console.log(`  balance, all time (A's side): sheet ${yen(p.net.sheet)} (${owes(p.net.sheet)})   record ${yen(p.net.record)} (${owes(p.net.record)})${p.net.sheet === p.net.record ? '   to the yen' : '   ← differs'}`);
  const off = p.months.filter((m) => m.sheet !== m.record);
  console.log(`  month spend: ${p.months.length - off.length} of ${p.months.length} months match`);
  for (const m of ALL_MONTHS ? p.months : off) console.log(`    ${m.month}  sheet ¥${m.sheet.toLocaleString('en-US')}   record ¥${m.record.toLocaleString('en-US')}${m.sheet === m.record ? '' : '   ← differs'}`);
  if (p.rows.length) console.log(`  entries that differ (${p.rows.length}): ${list(p.rows)}`);
}

const t0 = Date.now();
const { token, sheetId } = await mintToken((u, i) => fetch(u, i), scriptUrl(), appKey());
const got = await getSheet((u, i) => fetch(u, i), token, sheetId);
const read = readSheet(got.valueRanges, got.configMissing);
const mapped = mapSheet(read, P1);
const held = await record();
const p = plan(mapped, held, read, { force: FORCE, now: Date.now() });

console.log(`fin-sync${TEST ? ' (test relay)' : ''}: the Sheet's p1 is ${P1}, p2 ${P1 === 'A' ? 'B' : 'A'}; ${APPLY ? 'APPLY' : 'dry run: nothing written'}${FORCE ? ', --force: conflicts written over' : ''}`);
console.log(`the Sheet: ${read.entries.length} entries (${read.entries.filter((e) => !e.deletedAt).length} live), ${read.templates.length} templates, config ${read.configMissing ? 'MISSING' : 'read'}; the record: ${held.size} money rows`);
const c = read.counts;
const shown = Object.entries(c).filter(([, n]) => n > 0);
if (shown.length) console.log(`the old app's notices: ${shown.map(([k, n]) => `${k} ${n}`).join(', ')}`);
for (const r of read.refs) if (r.why !== 'superseded') console.log(`  ${r.why}: ${r.tab} row ${r.row}`);
for (const r of mapped.refused) console.log(`  not mappable (${r.why}): ${r.tab} row ${r.row} id ${r.id}`);
if (mapped.inexact.length) console.log(`shares not a whole basis point (${mapped.inexact.length}, rounded; the parity checks each row's yen): ${mapped.inexact.map((r) => `${r.tab} row ${r.row}`).join(', ')}`);
if (mapped.stamps.length) console.log(`deleted_at not a time (${mapped.stamps.length}, del from the entry's day): ${mapped.stamps.map((r) => `${r.tab} row ${r.row}`).join(', ')}`);
for (const n of mapped.config) console.log(`config: ${n}`);

const by = (k: Action['kind']) => p.actions.filter((a) => a.kind === k);
console.log(`\nPLAN: add ${by('add').length}, change ${by('change').length}, delete (gone from the Sheet) ${by('delete').length}, conflicts ${by('conflict').length}${FORCE ? ' (written over)' : ' (left alone)'}, unchanged ${p.same}`);
for (const k of ['add', 'change', 'delete'] as const) {
  const n = { fin_e: 0, fin_t: 0, fin_c: 0 };
  for (const a of by(k)) n[a.send!.type]++;
  if (by(k).length) console.log(`  ${k}: ${n.fin_e} entries, ${n.fin_t} templates, ${n.fin_c} config`);
}
for (const a of by('conflict')) console.log(`  conflict (${a.why === 'edited' ? 'edited in fitness since its last sync' : "a phone's row, not in the Sheet"}): ${a.slot}`);
if (p.held.length) console.log(`  left alone (in the Sheet on a row it can't map): ${list(p.held)}`);
printParity(parity(read, p.after, P1), APPLY ? 'the plan, before writing' : 'the record after this plan');

if (APPLY) {
  const sends = p.actions.flatMap((a) => (a.send ? [a.send] : []));
  // (a relay without the sync answers without `sync`: stopped before a row is sent)
  const probe = await signed({ op: 'fin_import', sync: true, dry: true, rows: [] });
  if (probe.sync !== true) throw new Error(`fin-sync: the relay has no sync yet (${JSON.stringify({ ok: probe.ok, error: probe.error })}): let CI deploy it first`);
  const sum = { added: 0, changed: 0, dup: 0, stale: 0, bad: 0 };
  // (one run id for every chunk: each fin_log row's `g`, src/finance.ts syncRows)
  const run = `sync-${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`;
  let sent = 0;
  for (; sent < sends.length; sent += CHUNK) {
    const r = (await signed({ op: 'fin_import', sync: true, run, rows: sends.slice(sent, sent + CHUNK) }).catch((e: Error) => {
      if (!/^\/admin: 429 .*"budget"/.test(e.message)) throw e;
      return null;
    })) as ({ ok: boolean } & Partial<typeof sum>) | null;
    if (!r) {
      console.error(`fin-sync: stopped, the day's rows written are past half the Free plan's; ${sends.length - sent} rows left (run it again after 00:00 UTC)`);
      process.exitCode = 1;
      break;
    }
    if (!r.ok) throw new Error(`fin-sync: fin_import refused (${JSON.stringify(r)})`);
    for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += r[k] ?? 0;
  }
  console.log(`\nAPPLIED: ${Math.min(sent, sends.length)} of ${sends.length} sent: added ${sum.added}, changed ${sum.changed}, already so ${sum.dup}, stale (written since the plan: run again) ${sum.stale}, refused ${sum.bad}`);
  const now = parity(read, await record(), P1);
  printParity(now, 'the record now');
  if (!now.ok) process.exitCode = 1;
}
console.log(`\n(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
