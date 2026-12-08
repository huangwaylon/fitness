# お金: the shared money

The couple's shared expenses, A and B only: entries, recurring costs and one config on the record, a phone page (the
island's sheet and its own home-screen app at `/money/`, in Japanese) and a desk page (`/money/` on a wide window, in
English). The record is the money's only copy. The contract is `app/src/lib/contract/` (`finance.ts`, `finSlot.ts`,
`finBank.ts`, `finRules.ts`); the phones' logic `app/src/lib/finance/`; the UI `app/src/lib/components/finance/`; the
relay's half `relay/src/finance.ts` ([backend](backend.md)). How to run its tools: [finance-runbooks](finance-runbooks.md).

**Words** (one spelling a term). The phone's Japanese: the share **負担** (分担 only names the form's split control); the
payer **支払った人** (a recurring cost's **支払う人**); **キー**, never 鍵; **ペアリングコード**; a device **この端末**; the
balance from the viewer's side (うめからもらう分 / うめに払う分). The desk's English (US, sentence case): **Expense**,
**Settlement** (the act **Settle up**), **Memo**, **Paid by**, **Split** (`payer : other`), **Balance**, said neutrally
("うめ owes ウェイ ¥1,200" / "All settled up", `desk/labels.ts balanceLine`), signed from A's side in its column. Names,
categories and memos stay as typed. The parts both views show speak the app's language (`finance/lang.ts jaEn`).

## The record
Five event types, a slot per id, the latest op kept as any slot. Who reads each is ONE table
(`contract/finSlot.ts FIN_AUDIENCE`); every rule below follows it.

| type | data | audience |
|---|---|---|
| `fin_e` | an entry `{id, k: 'x'·'s', d, amt, payer, ps, desc, cat, del?}`: an expense (negative: a refund) or a settlement | A, B |
| `fin_t` | a recurring cost `{id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?}` | A, B |
| `fin_c` | the config `{id: 'cfg', cats, split: {A, B}, notes}` | A, B |
| `fin_b` | a bank line: facts `{id, acct, d, yen, bal, memo, gone?}`, then its owner's decision: `x` (the entry it is) or `v` `'p'` personal (`cat?`) / `'n'` not spending; neither: pending; `r?` the rule that decided it (cleared when a person changes the decision); `note?` the person's own | its owner |
| `fin_r` | a member's [import rules](#import-rules), id `<P>:rules` | its owner |

- **Money:** integer yen; `ps` the payer's own share in basis points, the other the rest (a settlement is share 0, no
  special case). `finSplit` rounds the payer's part, so a refund cancels its expense to the yen. The balance (`finNet`)
  is all time, from A's side, every live entry; spend figures are expenses only.
- **A line's key** (`contract/bankKey.ts bankKey`): owner, account (`ACCOUNTS`), date, signed yen and its order among
  the file's lines of that date and yen. Never the memo (the bank rewrites it); once stored, the line's for good.
  `memo` is the 摘要 as printed; the shop, approval number, flags and merchant key are read from it (`bankMemo.ts`),
  never stored.
- **A link:** a line's `x` names a live entry whose sign and payer agree (`finBank.ts linkAgrees`); what it means
  (shared, refund, settlement) is read from that entry, never stored.
- **Recurring:** a template declares, never schedules. A month's entry is recorded by someone under
  `finInstanceId(template, month)`, so two phones' taps are one entry and a month stays recorded, deleted or not.
- **Config:** categories, each person's default share as the payer (only the payer's is read), note presets. Before
  any write: `FIN_CFG_DEFAULT`.
- **`fin_log`:** append-only `(seq, at, who, type, id, before, after, g)`, a row per op that changes its slot; `g` a
  desk group's or an import run's id (`desk/batchKind.ts`), else null.

### Invariants
- **Never removed:** a delete sets `del` (cleared by the next edit); `contract/tomb.ts` never prunes a `fin_*` row nor
  drops a late op on one. fin_log rows are never changed (`FIN_LOG_TOUCH`).
- **Audience:** `rowsFor` and `hiddenFrom` apply `FIN_AUDIENCE` everywhere: snapshots (`kinds: 'bank'` is the caller's
  own lines), deltas, `finlog`, and an owner-only write's notice (`room.notify` `to`). A member never gets another's line.
- **Write rules** (`store.ts finRefusal`, in the write's transaction): an owner row's id prefix is its sender; a new
  line is keyed by its facts; `acct`, `d`, `yen` never change; a link agrees and is the only live line of its owner
  naming that entry (`events_fin_x`); `fin_e.k` never changes, nor payer or sign under a live link; a category set is
  one of `cats` (`not a category`, `finCats.ts`), a row's own unchanged kept.
- **Texts** are cleaned (`finClean`) then checked (`finValid`, `finBankOf`, `finRulesOf`) by `contract/shopCheck.ts
  validEvent`, the one check the phone, the desk and the record share.
- **Nothing real in the repo** (it's public): demo rows are made up (`store/demo/fin.ts`), statements stay on the
  owner's Mac. **Logs** are counts only, never an amount, memo or category (`contract/logRelay.ts`).

## Members only
The guest (`KEY_C`) never reads, writes or hears of the money, at two layers:
1. **The gate** (`relay/src/storeRoute.ts finGate`): a guest's body naming a `fin_*` type, any `kinds`, `finlog` or
   `paircode` is refused `forbidden` in the Worker before the record parses it.
2. **The record** (`contract/guest.ts membersOnly`, every `fin_*` type): the guest's op is refused, its snapshots and
   deltas drop the rows, a money-only write tells the room `guest: false`.

The UI follows: no お金 tile for the guest; /money and the desk say 「メンバー専用」. **Keys are per person:** a pairing
code returns that member's own key; a lost device means rotating that key ([runbook §3](ops/runbook.md#3-rotate-a-key)).

## The phone
One screen in two places (`MoneyView.svelte`): the old shared-expense app's, screen for screen (layout, wording
`i18n/money.ja.json`, system fonts, 🐼 / 🐻 for A / B), no island chrome.
- **The band:** the balance from the viewer's side (or 精算ずみ), ↻, ⚙. No settle button: settlements are the desk's
  (or its import's); a recorded one opens as 精算を編集.
- **The page:** 支出を追加, ‹ month ›, the summary (支出, ひとりあたり, a donut of the top categories: `donutSlices`),
  the month's unrecorded recurring costs (one tap, or the form when the amount varies), then a section a day; a queued
  row says 保存中…; then 削除ずみ (元に戻す).
- **Sheets** (one at a time, each its own chunk): the entry form (`entryDraft.ts`, phone and desk alike), a delete's
  confirmation, 設定 (the desk edits categories, shares and presets; here read only), 定期の支出 and a cost's form. A
  form with typed input asks before it's dropped; a closed sheet returns focus.
- **The forms** (an entry's, a cost's): iOS's modal bar, ✕ · the title · 追加 / 保存 (FinSheet `action`), no footer;
  the verb sunk while 金額 (a cost: 名前) is blank, anything typed tried and refused at its field. They open at their
  top, 金額 focused (the keyboard primed in 支出を追加's tap), Return on to メモ; an edit's 履歴 and trash (a cost's
  停止 / 再開 and 削除) sit last. With the keyboard up the sheet fills only the visible part above it (ui/Sheet,
  `--kb-top` / `--kb-h`), so nothing sits under Safari's accessory bar. On the island the page's ground and
  theme-color are お金's while it's up (`holdTint`): Safari tints its bars from them.
- **Writes** go one way (`source.ts`, from the row as it is); state is `lib/finance/fold.ts` (rows, then this phone's
  queue). Deletes ask first and come back from 削除ずみ, never a snackbar.
- **アクセントカラー:** the old app's swatches, kept per device (`accent.svelte.ts`); お金 only. Palette `fin-palette.css`;
  contrast held for each preset (`components/finance/fin.test.ts`).
- **In the island:** a member's tile お金 opens `MoneySheet.svelte` (a lazy chunk), reading the week store's snapshot and
  writing through the island's queue; ホームに追加 mints a `paircode`.
- **Toasts:** plain while お金 shows (`toasts.plainScope`): no figure, at the foot, 12px 16px, 16px past the safe
  areas, ≤ 480px. A solid `--bg` band covers the status bar (iOS 27's blur).

## The /money app
`/money/` (`routes/money`, `MoneyApp.svelte`): bare like /gym, its own shell, manifest and service worker. Wider than
900 px it is [the desktop](#the-desktop).
- **Worker** (`service-worker/money.ts`): precaches its own list, never `/api`. A launch is the cached shell, a deploy
  installed in the background; the desk online gets the network's page (`moneyNav`).
- **Pairing** (`MoneyPair.svelte`): a paired phone's ペアリングコード (`pairredeem`) or the key pasted (`whoami`).
- **Data** (`standalone.svelte.ts`): `snapshot {kinds: 'fin'}` paged, then polled `since`; kept in IndexedDB
  (`moneyCache.ts`); writes through `sync/queue.ts`, so an offline add waits and goes when back.
- **The key** (`pair.ts`, phone and desk alike): this tab's (このセッションだけ), else the device's unless /money let go
  of it; another person's island key is replaced only on a confirm. この端末を外す / 忘れる (`letGo`) drops the money's
  ops, copy and the tab's key; in a browser tab the island stays signed in.
- `?demo` (test mode): made-up rows, `&as=G` the guest.

## The desktop
お金の管理 (`components/finance/desk/`, its own chunk; `DeskApp.svelte`, `deskStore.svelte.ts`): members, mouse and
keyboard, online only (Not sent with Retry re-sends the same event ids). English while wide.
- **Layout (Sheets'):** a top bar (the balance the biggest words; Undo, Add expense, Settle up, Export, Edit), filters
  in the URL (`filters.ts`), the formula bar, the grid, the views as sheet tabs.
- **Entries** (`EntryTable.svelte`; `grid.ts`, `gridNav.ts`, `gridPlan.ts`, `gridClip.ts`, `fillDrag.ts`,
  `FormulaBar.svelte`): rows drawn a window at a time (`window.ts`), sortable, running balances; a settlement is tagged
  in Memo, a bank-linked entry Bank. Cells read what a spreadsheet or a Japanese keyboard writes (`cellWrite`); a
  refused value keeps its editor with why. A category is Settings' alone, picked (`CatPicker.svelte`, as in the
  import, Bank and rules); any other refused (`catPick.ts`). Copy writes what's shown; paste and fill add no rows. The formula bar edits
  through the same commit; Sum skips deleted rows (`rangeSum`).
- **View only** is the default (per tab, never saved): Edit / ⌘E opens cells; Done, ⌘E or `IDLE_MS` idle ends it, an
  open cell saved. Import, dialogs, 定期 and 設定 write either way; ⌘Z in view never undoes a grid batch (`gridBatch`).
- **Batches** (`batches.ts`): many cells, a bulk change or a line's change are ONE `events` group, all or none, at most
  `BATCH_MAX` ops, previewed with the balance; a row changed since is planned again, never written over. ⌘Z sends the
  inverse, changed slots skipped. Each producer's id says its kind (`batchKind.ts`; the prefixes are stored).
- **履歴** (a row's, a cost's, the config's) in a drawer; **Add / Settle up** (`EntryDialog`); **定期** with a 12-month
  grid; **設定:** categories, default split, memos, アクセントカラー, import rules (`RulesPanel.svelte`). A category
  renamed or removed offers to move its rows (`catMove.ts`: entries, costs, my lines and rules), counted, one group
  with the config first. Export: CSV, TSV, XLSX.
- **Bank** (`BankPanel.svelte`, `bankTab.ts`; the owner's lines): each line's status (shared with its split, personal,
  not spending, pending), filtered (Excluded by default), a month's totals by status and category beside my share of
  the shared. In Edit lines are made shared, personal, not spending or pending: one group each.
- **Look:** the phone's plain one at 13–14 px: tabular figures, 1 px lines, flat controls, one filled button; money's
  direction never a hue. Keys: Sheets'; `?` lists them.

## The desk's import
取り込み (`desk/ImportPanel.svelte`, lazy): a statement dropped, chosen or pasted, read in the browser only (UTF-8 or
Shift_JIS), its format told (`contract/sources/`), its account picked from the format's (`acctsOf`).
- **Staging** (`lib/finance/import/`: `types`, `prepare`, `suggest`, `apply`, `commit`; the desk's and the CLI's one
  core): `prepare` once per file and record read, `apply` per edit. A line's state: **decided**
  (stored, unchanged in meaning; a moved memo or balance updates the line alone), **new**, **pending**, **differs**
  (its entry deleted or of other yen; a balance moved in a group of the same day and yen), **missing** (stored, absent
  from the file's days), **can't import**.
- **Chain:** each balance follows on from the stored line before (no day cap) and leads into the one after. From a
  break on nothing goes in; after any break, or for an account whose statements aren't `complete`, none is missing.
- **Differs** keeps its decision; a new entry instead waits till the old one is relinked or deleted: never counted twice.
- **Review:** Include on is shared, off personal (money in: not spending); presets `SPLIT_PRESETS`, the default split
  per device (`IMPORT_SPLIT` first). A suggestion is never ticked: a click accepts it.
- **Precedence** (`suggest.ts PRECEDENCE`, its windows `WINDOWS`) for a new or pending line, the first step that
  applies:
  1. **settle**: a settlement of that yen within `WINDOWS.settle`: linked;
  2. **transfer**: money to or from the other member: Record settlement;
  3. **recurLink**: money out: a recorded recurring month of that yen within `WINDOWS.recur`: linked;
  4. **recurRecord**: money out: a recurring month not yet recorded that it fits: Record it;
  5. **lookAlike**: an expense of that yen within `WINDOWS.lookAlike`: linked;
  6. **refund**: money in after a debit of the same approval number or shop, the latest with yen left to refund
     (a running total), within `WINDOWS.refund`: at that debit's split when the debit is shared, else personal;
  7. **rule**: the member's first matching [rule](#import-rules): applied (ticked at its split, or left out), the
     line keeping its id (`r`);
  8. **past**: the shop's last decision of the same sign: suggested.
  None: left out, personal for money out, not spending for money in. Steps other than **rule** only suggest. No step
  sets an entry's memo: it is the line's shop (`memoDesc`), and `note` stays the person's own. With no step's
  category, the merchant's last (same sign, `hint`) pre-fills it; only Settings' (`config.cats`).
- **Commit:** one run (`batchKind` `run`), groups of at most `BATCH_MAX` ops, a line never split; the same file again
  sends nothing. **Undo import** puts the whole run back (`finlog {run}`; a line never split from its entries); its left-out lines open in Bank.

## Import rules
A member's own `fin_r`, on the record, never in the repo: ONE module, `contract/finRules.ts` (`finRulesOf`, `ruleFor`,
`describeRule`), for the desk, the CLI and the tests.
- **Shape:** `{id, rules: [{id, match, dir?, acct?, set, cat?}]}`: a stable `id` each (`RULE_ID`); `match` folded shop
  patterns (an alias is another pattern), empty only with `dir` (`'in'`·`'out'`: a default for that direction, e.g.
  money in); `acct` narrows it to an account; `set` a share (`{share}`) or personal / not spending (`{v}`); `cat`
  never on a not-spending rule. At most `RULES_MAX` rules of `RULE_PATTERNS_MAX` patterns of `RULE_PATTERN_MAX`
  chars; `finRulesOf` is the one reader and check (no other shape reads).
- **Where in the precedence:** step **rule**, after every specific link and before the past decision. The Bank tab's
  **Apply rules to pending** applies them to the pending lines, previewed, one group.
- **Amended** on the desk (Settings → Import rules, view only till Edit; an import row's **Make a rule**, prefilled,
  put first) or by the owner's CLI ([runbooks](finance-runbooks.md#import-rules-cli)). Either is one `fin_r` op.

## History
`components/finance/history.ts`: a change a row, fields before → after, no-ops hidden; a group (`g`) one line,
named by its kind (`batchKind.ts HISTORY_KIND`), never cut across pages. One pager (`history.svelte.ts`) for the desk's
変更履歴 (filters, CSV), the phone's 設定 → 変更履歴 and a row's own 履歴 (online only).

## API
On `/api` (members; the guest `forbidden`):

| `action` | Request | Reply |
|---|---|---|
| `event` / `events` | `fin_e` · `fin_t` · `fin_c` · `fin_b` · `fin_r` ops | as any op |
| `snapshot` | `kinds: 'fin'` · `'bank'`, `since?`, `page?`, `after?` | that kind's rows only, `next?` |
| `finlog` | `id?`, `type?`, `who?`, `g?` or `run?`, `after?` (a `seq`), `desc?`, `limit?` | `{ok, rows: [[seq, at, who, type, id, before, after, g]], next?}` |
| `paircode` | | `{ok, code, exp}`; `busy` with too many live |
| `pairredeem` | `code` (no key) | `{ok, me, key}`, or `forbidden` `code`, `busy` |

**`finlog`** (`finance.ts history`) reads by `seq`; `who` / `type` have no index, so a page may be short, with `next`;
past the read budget `budget`. **Pairing:** a short one-time code bound to its member, kept only as a keyed SHA-256
(`fin_pair`, never dumped); redeems are rate-limited in the Worker and in the record, each layer logging its first
refusal a minute.

## The nightly check
`fincheck` (`relay/src/nightly.ts`) holds two invariants: every `fin_*` slot is exactly its last fin_log `after`, and
fin_log up to the last check's head (`fin_digest`) hashes the same, so a past row changed, deleted or rolled back
drifts while an append doesn't; links are checked too (an entry linked twice, sign or payer disagreeing); `uncat`
counts entries of a category Settings lacks. A drift logs `fin.check` as an error (counts only) and sets
`/health/log`'s `finDrift` (the `alert` issue). A digest drift is sticky till it's looked into; a slot's clears when
fixed. Nothing deletes the money (no reset). What to do: [runbooks](finance-runbooks.md#nightly-check).

## Went live 2026-12-07
The record is the money's only copy, never rebuilt (the sources tool, the old sheet and the reset retired). Bank
data comes in by the desk's import alone; rules, the check, backups and restore: [runbooks](finance-runbooks.md).

## Budgets
- **Rows:** a few dozen written a day; `finlog` and the nightly check read within the record's budget
  ([DO rows](ops/runbook.md#9-the-record)).
- **Load** (`app/scripts/load-budget.ts` `MONEY_FIRST_JS`, `MONEY_FIRST_CSS`): /money's first load; the island's first
  load carries none of お金 nor お金 any island, the statement readers stay with the desk (`deps.test.ts`).

## Tests
Logic is unit-tested beside its module (the contract, `lib/finance/`, `desk/*.test.ts`, the relay's `test/`), with
made-up rows only. The e2e (`e2e/money*.spec.ts`, the desk on a seeded record: `e2e/moneyDesk.ts`) checks the wiring:
one path a feature, never the logic again. A real iPhone checks Add to Home Screen.
