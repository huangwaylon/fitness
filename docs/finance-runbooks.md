# お金: runbooks

How to run the money's tools ([finance](finance.md) is the model). Every command from `relay/`; counts on the
terminal, details in 0600 files under `~/.config/island-fund/`, never in the repo or a log. `--test` aims a tool at
the test relay, `--owner B` at B's own data where a tool takes it.

## Went live 2026-12-07
The record is the money's only copy: what a member writes (the phone, the desk, its import, `fin-rules`) is the
truth, and nothing rebuilds it. Retired with the cutover: the sources tool (`fin-sources.ts`, `scripts/fin/`: the old
app's sheet, its token, the old seed and its ids, the parity plan, `--wipe`), the admin's `fin_reset` and its flag,
the bank lines' UUID keys, the rules' shape before ids, and fin_log's `imp` writer. The old app's sheet is no source
any more; a row added there now is typed into お金 by hand.

## Monthly import
Each month, on the desk: 取り込み, the account's statement (Sony Bank: FutsuRireki*.csv, any overlap with the last
one), review, Import ([finance](finance.md#the-desks-import)). The same file again sends nothing; a new line a rule
names is decided by it, any other waits in Bank as pending. Then Bank's pending lines: a rule for the shops that
come back (below), Apply rules to pending, the rest by hand. Undo import puts a whole run back. A chain break or a
`differs` line: read its reason; never force it in.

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
  `--yes` writes).

## Nightly check
The check runs at 03:00 (`relay/src/nightly.ts`; what it holds: [finance](finance.md#the-nightly-check)); now by hand:
`node scripts/record.ts fincheck` (read only, unless `ack`).
- **A drift** (the `alert` issue, `/health/log` `finDrift`): `fincheck` names the slots, the digest or the links
  (names only). A slot's drift clears when the slot is put right; a digest drift (a past fin_log row changed) stays
  till the log is put back from a backup (below) or, looked into and understood, `fincheck ack` re-anchors the head.
- **`uncat`, `links.amt`:** counted, never a drift; Settings' category move or the Bank tab puts them right.

## Backups and restore
- **Backups** ([runbook §6](ops/runbook.md#6-backups)): the nightly encrypted dump holds every `fin_*` row and
  fin_log; `node scripts/record.ts verify-dump [date]` checks fin_log beside the money rows, no longer than the live
  one, its SHA-256 to the dump's `finHead`.
- **Restore, point-in-time first:** within 30 days `record.ts bookmark <ms>` from before the bad change, then
  `restore <bookmark>` ([runbook §9](ops/runbook.md#9-the-record)): the whole record goes back, the money with its log
  and digest whole (other parts' later changes go too). Past PITR, `load <dump>` into an empty record, then `rev`.
  Either way `fincheck` after: clean, or a digest drift to `ack` once the restored log is the one wanted. Never put
  the money back by rebuilding it from statements.
