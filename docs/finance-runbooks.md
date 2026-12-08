# お金: runbooks

Procedures for the money ([finance](finance.md) is the model). Commands run from `relay/`. They print counts on the
terminal; details go to 0600 files under `~/.config/island-fund/`, never the repo or a log. `--test` aims a tool at
the test relay; `--owner B` at B's own data where a tool takes it.

## Monthly import
1. On the desk, open **Import** and drop the account's statement (Sony Bank: `FutsuRireki*.csv`). Overlap with the
   last file is fine; decided lines send nothing.
2. Review. Lines a rule decides are ticked or left out already. Suggestions show their reason; click to accept.
3. A chain break or a `differs` line: read its reason and fix the cause (a missing statement, a deleted entry). Never
   force it in.
4. Press **Import**. If the confirm warns about today's database writes, import after 09:00 JST.
5. In **Bank**, work the pending lines: write a rule for shops that come back (next section), then **Apply rules to
   pending**, then the rest by hand.

**Undo import** puts the whole last run back.

## Import rules CLI
Amend rules together: preview, change, preview again. `scripts/fin-rules.ts` uses the desk's own module
(`contract/finRules.ts`); every write is one `fin_r` op. Settings → Import rules on the desk does the same.
1. `node scripts/fin-rules.ts preview --csv sony=<file> [--rules <proposed.json>]` (read only). Shows the new and
   pending lines by where their default comes from (link, rule, past, default), each rule's lines, what a proposed
   file would change, and the pending merchants no rule names, most first.
2. Change:
   - `add --match "A, B" (--shared <bp> | --personal | --not-spending) [--in | --out] [--acct sony] [--cat <c>] [--first]`.
     Without `--match` it is a default for every line of `--in` / `--out`; add it last.
   - `remove <n | id | pattern>`; `list` numbers them.
   - `export <f>`, edit, `import <f>` (shows the diff), `import <f> --yes` (writes). Keep the file outside the repo.
3. `preview` again and check the counts moved as intended.

## Categories
Categories come from Settings alone. On the desk: **Settings** → Edit the list → **Save**. Renaming or removing a
category in use offers to move its rows (entries, recurring costs, your bank lines, your rules) to another; the move
is counted and goes in the same save. **Revert** drops every unsaved change. A row whose category Settings lacks stays
editable and shows up as `uncat` in the nightly check until moved.

## Nightly check
`fincheck` runs at 03:00. By hand: `node scripts/record.ts fincheck` (read only).
- **Alert** (the `alert` issue; `/health/log` `finDrift`): run `fincheck`; it names the drifted slots, the digest or
  the links.
- **A slot drift** (a slot differs from its last fin_log row) clears once the slot is put right.
- **A link drift** (an entry linked twice by one owner, or sign/payer disagreeing): fix the line in the Bank tab.
- **A digest drift** means a past fin_log row changed. Restore the log from a backup (below), or, once understood,
  `node scripts/record.ts fincheck ack` to re-anchor the head.
- **`uncat`, `links.amt`** are counts, never drifts. Settings' category move or the Bank tab fixes them.

## Restore
1. **Point-in-time first** (within 30 days): `node scripts/record.ts bookmark <ms>` from before the bad change, then
   `restore <bookmark>` ([runbook §9](ops/runbook.md#9-the-record)). The whole record goes back, the money with its
   log and digest whole; other features' later changes go too.
2. **From a dump** (past PITR): check it first with `verify-dump [date]` (no never-deleted table, `metrics` or
   `fin_log`, above the live record's; fin_log matches the dump's `finHead`). Then `load <dump>` into an empty record
   and `rev`. `load` skips rows it already has, so a big load can stop when the day's free writes run low and resume
   after the 09:00 JST reset, spread over nights.
3. Either way, run `fincheck` after: clean, or a digest drift to `ack` once the restored log is the one wanted.

Never rebuild the money from statements.

## Rotate a key and re-pair
1. Rotate the member's key ([runbook §3](ops/runbook.md#3-rotate-a-key)). Every お金 app and desk on the old key stops
   at once.
2. On each device: in the island's お金, 設定 → ホームに追加 shows a pairing code (5 minutes, single use). Type it on
   the /money app or desk, or paste the new key.

## An import that fails partway
Each group is all or none, and a line is never split across groups, so the record holds whole lines only. The desk
names the group that stopped and how many went in.
- **Finish it:** fix the cause (offline, `budget` near the daily write cap, a refused op's reason), then import the
  same file again. Lines already in are decided and send nothing; the rest go.
- **Or back it out:** **Undo import** puts back every group the run got in (the run is kept on this computer before
  the first group is sent).
