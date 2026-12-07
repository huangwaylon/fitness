# お金: runbooks

How to run the money's tools ([finance](finance.md) is the model). Every command from `relay/`; counts on the
terminal, details in 0600 files under `~/.config/island-fund/`, never in the repo or a log. `--test` aims a tool at
the test relay, `--owner B` at B's own data where a tool takes it.

## Sources
Till the go-live, the record's money is rebuilt from its sources (the old app's sheet, each account's statements,
decisions.json) by `scripts/fin-sources.ts` (logic `scripts/fin/`):
1. `node scripts/record.ts dump > <dump.json>`; `node scripts/fin-sources.ts sheet <sheet.json>`.
2. `node scripts/fin-sources.ts export <decisions.json> --sheet-file <sheet.json>`: the decisions the record holds.
3. `node scripts/fin-sources.ts plan --csv sony=<csv> --decisions <f> --cutoff YYYY-MM-DD [--pairs <pairs.json>] --sheet-file <f> [--wipe]`
   (`scripts/fin/plan.ts`: the pinned decisions, then the shared staging core with the owner's `fin_r` rules, then
   parity with the old balance). A block exits 1: read its file, fix the input.
4. `node scripts/fin-sources.ts apply <the plan's flags> [--wipe --dump <dump.json>]`: the dump checked, `fin_reset`,
   then the target written as each row's person in groups `run-src-<stamp>-<i>` (the record's `fin_r` kept). A refusal,
   or a plan run again that isn't empty, exits 1.
5. `node scripts/record.ts fincheck`: no drift.

The plan's flags follow the tool's usage line. The migration's patterns are the owner's `fin_r` rules (below), no
file of their own.

## Import rules CLI
`scripts/fin-rules.ts`, the owner's terminal over the same module as the desk (`contract/finRules.ts`); a write is one
`fin_r` op, the desk's.
- `preview --csv sony=<f> [--rules <proposed.json>]` (read only): the file staged through the shared core
  (`lib/finance/import/`), the new and pending lines counted by where their default comes from (link, rule, past,
  default) and by step, each rule's lines, what a proposed file would change, and the pending lines no rule names, by
  merchant: what to write a rule for.
- `add --match "A, B" --personal` (or `--shared <bp>`, `--not-spending`; `--in` / `--out`, `--acct sony`, `--cat <c>`,
  `--first`); without `--match`, a default for every line of `--in` / `--out` (money in's: add it last). Then
  `preview` again.
- `list`; `remove <n|id|pattern>`; `export <f>` / `import <f> [--yes]` (0600, outside the repo; the diff shown first,
  `--yes` writes). Any write, or `export` then `import`, rewrites rules of the old shape.

## Nightly check and reset
The check runs at 03:00 (`relay/src/nightly.ts`; what it holds: [finance](finance.md#the-nightly-check)).
- **A drift** (the `alert` issue, `/health/log` `finDrift`): `node scripts/record.ts fincheck` names the slots, the
  digest or the links (names only). A slot's drift clears when the slot is put right; a digest drift (a past fin_log
  row changed) stays till the log is put back from a backup ([runbook §6](ops/runbook.md#6-backups)) or, looked into
  and understood, `node scripts/record.ts fincheck ack` re-anchors the head.
- **`fin_reset {confirm, dry?}`** (admin, before the go-live only: `FIN_PRE_LIVE`): one transaction deletes every
  `fin_*` row and fin_log and clears the check's state, a new epoch. `dry` counts first. The sources tool's `--wipe`
  calls it.
- **A backup's money:** `verify-dump` checks fin_log beside the money rows, no longer than the live one, its SHA-256
  to the dump's `finHead`.

## Cutover
1. A last [Sources](#sources) run and a clean `fincheck`.
2. The old app retired (the owner's call).
3. Delete the migration-only code: `scripts/fin/oldSheet.ts`, the old seed, legacy ids, `--wipe`; set
   `FIN_PRE_LIVE` false (no `fin_reset` from then on).
4. Deploy the relay ([runbook §8](ops/runbook.md#8-deploy-the-live-relay)), then `fincheck` again.
