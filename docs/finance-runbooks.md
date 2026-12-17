# お金: runbooks

Procedures for the money ([finance](finance.md) is the model). Commands run from `relay/` and print counts; details go
to 0600 files under `~/.config/island-fund/`, never the repo or a log. `--test` aims a tool at the test relay, `--owner
B` at B's own data where a tool takes it.

## Monthly import
1. On the desk, **Import**, drop the statement (Sony Bank: `FutsuRireki*.csv`). Overlap with the last file is fine;
   decided lines send nothing.
2. Review: lines a rule decides are ticked or left out already; a suggestion shows its reason, a click accepts it.
3. A chain break or a `differs` line: fix its cause (a missing statement, a deleted entry). Never force it in.
4. Press **Import**. If the confirm warns about today's database writes, import after 09:00 JST.
5. In **Bank**, work the pending lines: a rule for shops that come back (next section), **Apply rules to pending**,
   then the rest by hand.

**Undo import** puts the whole last run back.

## Import rules CLI
Preview, change, preview again. `scripts/fin-rules.ts` uses the desk's module (`contract/finRules.ts`); every write is
one `fin_r` op, as Settings → Import rules sends.
1. `node scripts/fin-rules.ts preview --csv sony=<file> [--rules <proposed.json>]` (read only): the new and pending
   lines by where their default comes from (link, rule, past, default), each rule's lines, what a proposed file would
   change, and the pending merchants no rule names, most first.
2. Change:
   - `add --match "A, B" (--shared <bp> | --personal | --not-spending) [--in | --out] [--acct sony] [--cat <c>] [--first]`.
     Without `--match`: a default for every line of `--in` / `--out`; add it last.
   - `remove <n | id | pattern>`; `list` numbers them.
   - `export <f>`, edit, `import <f>` (shows the diff), `import <f> --yes` (writes). Keep the file outside the repo.
3. `preview` again; check the counts moved as intended.

## Categories
On the desk's **Settings** only: edit the list → **Save** (renaming or removing one in use offers to move its rows);
**Revert** drops every unsaved change. A row whose category Settings lacks stays editable, counted `uncat` by the
nightly check until moved.

## Nightly check
`fincheck` runs at 03:00. By hand: `node scripts/record.ts fincheck` (read only); it names the drifted slots, the
digest or the links. An alert is the `alert` issue (`/health/log` `finDrift`).
- **Slot drift** (a slot differs from its last fin_log row): clears once the slot is put right.
- **Link drift** (an entry linked twice by one owner, or sign/payer disagreeing): fix the line in the Bank tab.
- **Digest drift** (a past fin_log row changed): restore the log from a backup (below), or, once understood,
  `node scripts/record.ts fincheck ack` to re-anchor the head.
- **`uncat`, `links.amt`** are counts, never drifts: Settings' category move or the Bank tab fixes them.

## Restore
As [runbook §6](ops/runbook.md#6-backups):
1. **Point-in-time first** (30 days): `bookmark <ms>` from before the bad change, `restore <bookmark>`. The whole
   record goes back, the money with its log and digest; other features' later changes go too.
2. **From a dump** (past PITR): `verify-dump [date]` first (no never-deleted table, `metrics` or `fin_log`, above the
   live record's; fin_log matches the dump's `finHead`), then `load <dump>` into an empty record and `rev`. `load`
   skips rows it has: a load stopped by the day's free writes resumes after the 09:00 JST reset.
3. Then `fincheck`: clean, or a digest drift to `ack` once the restored log is the one wanted.

Never rebuild the money from statements.

## Rotate a key and re-pair
1. Rotate the member's key ([runbook §3](ops/runbook.md#3-rotate-a-key)); every お金 app and desk on the old key stops
   at once.
2. On each device: in the island's お金, 設定 → ホームに追加 → コードを発行 (5 minutes, single use). Type it in the
   /money app or desk, or paste the new key. The /money app goes to its code screen by itself (「この端末のキーが使えな
   くなりました」), what was still 保存中 kept and sent once paired again as the same member: never この端末を外す first
   (it drops them).

## An import that fails partway
Each group is all or none and a line never spans groups, so the record holds whole lines only; the desk names the
group that stopped and how many went in.
- **Finish it:** fix the cause (offline, `budget` near the daily write cap, a refused op's reason), then import the
  same file again: lines already in are decided and send nothing.
- **Or back it out:** **Undo import** puts back every group the run got in (the run is kept on this computer before
  the first group goes).
