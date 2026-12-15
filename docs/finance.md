# お金: the shared money

お金 holds the couple's shared expenses and each member's own bank lines. Two faces:
- the phone page, in its own 言語: the island's お金 sheet and the home-screen app `/money/`;
- the English desk: `/money/` on a window ≥ 900 px with a mouse or trackpad (a wide touch screen gets the phone's).

The record (the relay's Durable Object) is the only copy; the old shared-expense app is retired. Tools:
[finance-runbooks](finance-runbooks.md).

| Where | Module |
|---|---|
| Contract (shared, pure) | `app/src/lib/contract/`: `finance.ts`, `finSlot.ts`, `finBank.ts`, `finRules.ts`, `finCats.ts`, `bankKey.ts`, `bankMemo.ts`, `statement.ts`, `chain.ts`, `table.ts`, `sources/` |
| Phone logic, the import's core | `app/src/lib/finance/` (`import/`: the desk's and the CLI's) |
| UI | `app/src/lib/components/finance/` (phone), `components/finance/desk/` (desk) |
| Relay | `relay/src/finance.ts` (fin_log, check, finlog), `finPair.ts` (pairing), `store.ts finRefusal` (write rules) |

**Words.** Phone: 負担 (share), 支払った人 (payer), キー, ペアリングコード, この端末; the balance from the viewer's side.
Desk: Expense, Settlement (Settle up), Memo, Paid by, Split, Balance said neutrally (`desk/labels.ts balanceLine`);
**Not shared** = a bank line kept out (personal or not spending). Shared parts: `finance/lang.svelte.ts`.

## Members only
Who reads each type, followed by every read and write rule: `contract/finSlot.ts FIN_AUDIENCE`.

| Audience | Types | Who |
|---|---|---|
| `members` | `fin_e`, `fin_t`, `fin_c` | A and B |
| `owner` | `fin_b`, `fin_r` | the member in the id's `<P>:` prefix, no one else |
| (none) | every `fin_*` | the guest (`KEY_C`) never reads, writes or hears of the money |

The guest is refused twice: by the Worker's gate (`relay/src/storeRoute.ts finGate`, before the record parses the
body), then by the record (`contract/guest.ts membersOnly`); no お金 tile; `/money` says 「メンバー専用」. `rowsFor`
and `hiddenFrom` apply the table to snapshots, deltas, `finlog` and notices.

## The record
Five event types (audience: [above](#members-only)). Each id is one slot; the record keeps the latest op.

| Type | Fields | Slot id | Mutability |
|---|---|---|---|
| `fin_e` entry | `id, k ('x' expense · 's' settlement), d, amt, payer, ps, desc, cat, del?` | UUID, or `<tpl>#YYYY-MM` for a recurring month | editable; `k` fixed; delete = `del` |
| `fin_t` recurring cost | `id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?` | no `#` | editable; retired by `to` (停止 / Stop: last month) |
| `fin_c` config | `cats, split {A, B}, notes` | `cfg` | editable; `FIN_CFG_DEFAULT` until written |
| `fin_b` bank line | facts `acct, d, yen, bal, memo, gone?`; decision `x` or `v ('p'·'n')`, `cat?`, `r?`, `note?` | the [bank key](#bank-lines) | facts `acct, d, yen` fixed |
| `fin_r` import rules | `rules: [{id, match, dir?, acct?, set, cat?}]` | `<P>:rules` | editable |

- A recurring cost never schedules: a month is recorded under `finInstanceId(template, month)`, so two phones' taps
  are one entry, and a month stays recorded, deleted or not.
- `fin_log` (relay) is append-only: `(seq, at, who, type, id, before, after, g)`, a row per op that changes a slot;
  `g` is a desk group's or an import run's id (`desk/batchKind.ts`), else null.

### Invariants

| Invariant | Enforced by (write time unless said) |
|---|---|
| Shapes and texts: cleaned (`finClean`), then `finValid` / `finBankOf` / `finRulesOf` | `contract/shopCheck.ts validEvent`, shared by phone, desk and record |
| Nothing is removed: a delete sets `del`; no `fin_*` row is pruned; fin_log rows never change | `contract/tomb.ts`, `FIN_LOG_TOUCH` (relay) |
| An owner row's id prefix is its sender | `store.ts finRefusal` |
| A line's key matches its `acct`, `d`, `yen`; those never change | `finBankOf` + `finRefusal` |
| A link (`x`) names a live entry whose sign and payer agree (`finBank.ts linkAgrees`); one live line per owner per entry (`events_fin_x`) | `finRefusal`; `fincheck` (nightly) |
| An entry's `k` never changes, nor its payer or sign while a live line links it | `finRefusal` |
| A category set is one of Settings' `cats`; a row's own unchanged one is kept (`finCats.ts unknownCat`) | `finRefusal`; `uncat` count (nightly); Settings' move (desk) |
| Every slot equals its last fin_log `after`; the log's past is unchanged | [`fincheck`](#the-nightly-check) (nightly) |
| An entry's or a recurring cost's edit made over a copy the other phone changed since is refused `stale`, never a silent revert: the phone, the desk and the island's sheet send `base` (the data the edit was made over, `FIN_BASE_KEY`); the phone says お金's `fin.stale` and reads the entry again | `contract/finance.ts finBaseStale` (the one rule: the relay's fin prior, the desk's stalePlan; an empty slot or no base never stale), `contract/api.ts FIN_STALE`; `components/finance/source.ts`, `desk/batches.ts` |
| A new import line never double-counts an entry (`differs` waits for a relink or delete) | the import (desk) |

Nothing real is in the (public) repo: demo rows are made up (`store/demo/fin.ts`), statements stay on the owner's
Mac. Logs carry counts only, never an amount, memo or category (`contract/logRelay.ts`).

## Balance math
- Money is integer yen. `ps` is the payer's own share in basis points (`FIN_BP` = 100 %); the other person owes the rest.
- `finSplit(amt, ps)` rounds the payer's part on |amt| and restores the sign: symmetric around zero, the two parts
  always sum to `amt`, and a refund cancels its expense to the yen.
- A refund is an expense with a negative `amt`; a settlement is `k: 's'` with `ps` 0 (no special case).
- The balance (`finNet`): all time, from A's side (positive: B owes A), over every live entry, settlements included.
  Spend figures count expenses only.
- The config's `split` is each person's default share when they pay; only the payer's is read. The desk writes a split
  as `payer : other` (`splitText`: `70 : 30`).

## Bank lines
- **Key** (`contract/bankKey.ts bankKey`): `<P>:<acct>:<date>:<signed yen>:<n>`, e.g. `A:sony:2026-11-03:-1480:0`;
  `n` the line's order among the file's readable lines of that date and yen; never the memo (the bank rewrites it). A
  stored key is the line's for good.
- **Memo** (`contract/bankMemo.ts`): stored as printed (NFKC, the 摘要, then ` · ` and the 参考情報). Read from it,
  never stored: the shop, the Visa approval number, the `/NFC` and ラクテンペイ flags, the merchant key, a new entry's
  default memo (`memoDesc`).
- **Decision:** `x` links an entry, whose meaning (shared, refund, settlement) the line takes (`bankMeaning`); `v`:
  personal (`'p'`, with `cat?`) or not spending (`'n'`); neither: pending. `r`: the rule that decided it, cleared when
  a person changes the decision. `note`: the person's own. `gone`: a line the bank no longer lists.
- **Accounts:** `ACCOUNTS` in `bankKey.ts` names each account, its format and whether its statements are `complete`;
  a format is an adapter in `contract/sources/` (`SOURCES`, `detectSource`). `statement.ts` decodes (`table.ts`: UTF-8
  or Shift_JIS), reads and keys a file.
- **Chain** (`contract/chain.ts`): each balance follows from the one before; the file's first line from the stored
  line before it (no day cap), its last into the stored line after. States: `ok`, `none`, `broken`, `tail`.

## The desk's import
The Import tab (`desk/ImportPanel.svelte`, `BankImport.svelte`): a statement dropped, chosen or pasted, read in the
browser only. Core `lib/finance/import/`: `prepare` once per file, `apply` per edit, `commit` for the ops.

- **States** (`types.ts LineState`): `decided` (stands; a moved memo or balance updates the line alone), `new`,
  `pending`, `differs` (its entry deleted or of other yen, or a balance moved inside a same-day same-yen group),
  `missing` (stored, absent from the file's days: marked `gone`), `bad` (unreadable, or past a chain break). After a
  break nothing goes in and no line is marked missing; nor for an account not `complete`.
- **Precedence** (`suggest.ts PRECEDENCE`): a new or pending line takes the first that applies: `settle` →
  `transfer` → `recurLink` → `recurRecord` → `lookAlike` → `refund` → `rule` → `past` (windows `WINDOWS`). No step:
  left out, personal for money out, not spending for money in. Category: the step's, else the merchant's last; only
  ever one of Settings'.
- **Suggestions are never pre-ticked.** Only `rule` sets the default; other steps ready the line's action for one
  click. No step writes an entry's memo.
- **Review:** Include on is shared, off personal (money in: not spending). Split presets `SPLIT_PRESETS`, default
  `IMPORT_SPLIT`. A row's **Make a rule** prefills one and puts it first.
- **Commit:** one run (`batchKind` `run`), groups of ≤ `BATCH_MAX` ops, a line never split across groups, the run kept
  on this computer before the first group goes (`desk/importRun.ts`). The same file again sends nothing.
- **Undo import** puts the whole run back (`finlog {run}`), even one stopped partway; its left-out lines open in Bank.
- **Bulk-write guard:** a group over `EVENTS_MAX` is refused `budget` past the relay's write guard; the confirm warns
  near it (`health`'s rows today, `contract/api.ts bulkOver`); retry after the daily reset (09:00 JST).

## Import rules
A member's own `fin_r`, never in the repo; one module, `contract/finRules.ts`, for the desk, the CLI and the tests.
- **Shape:** each rule has a stable `id` (`RULE_ID`); `match` is folded shop patterns, any one matching (an alias is
  another pattern); `dir` (`in`·`out`) and `acct` narrow it; an empty `match` with a `dir` is that direction's default
  (put it last). `set` is `{share}` (shared at that split) or `{v}` (personal / not spending); `cat` never with not
  spending. Caps: `RULES_MAX`, `RULE_PATTERNS_MAX`, `RULE_PATTERN_MAX`.
- **First match wins** (`ruleFor`), as the precedence's step `rule`; a line a rule decided keeps its id in `r`.
- **Apply rules to pending** (Bank tab): over the pending lines, previewed, one group.
- **Amended** in Settings → Import rules, or by the owner's CLI `relay/scripts/fin-rules.ts`
  ([runbooks](finance-runbooks.md#import-rules-cli)); either is one `fin_r` op.

## The phone
One screen (`MoneyView.svelte`) in the island's お金 sheet (`MoneySheet.svelte`, lazy) and the /money app, in the old
app's look: system fonts, 🐼 / 🐻 for A / B, no island chrome or assets.
- **The band** (sticky): the viewer's balance (or 精算ずみ), ↻, ⚙; no ＋, no settle button.
- **The page:** ‹ month ›, the summary (支出, ひとりあたり, a donut), the month's unrecorded recurring costs (one tap),
  a section per day, then 削除ずみ (元に戻す).
- **The form** (`EntryForm.svelte`): 金額, メモ, カテゴリー (Settings' list), 支払った人, 日付, 分担; 追加 / 保存 in the
  footer bar; an edit's 履歴 is a level inside it.
- **Delete:** swipe a row left → 削除, confirmed first (`FinConfirm`); it comes back from 削除ずみ.
- **Sheets:** one at a time, each its own chunk; 設定 shows the config read-only (the desk edits it), a pairing code,
  定期の支出 and 変更履歴.
- **Text size** follows the iPhone's Dynamic Type on お金's roots only (`fin.css`). **Offline:** writes queue
  (`sync/queue.ts`), shown as 保存中…. **Toasts:** plain, no figure, a refusal said in お金's language (`finRefused`).
- **アクセントカラー** and **言語** are per device (`accent.svelte.ts`, `lang.svelte.ts` `DEVICE.moneyLocale`, never
  synced); 言語 is apart from the island's and pins strings, dates and ui parts (`pinLocale`).

## The /money app
`/money/` (`routes/money`, `MoneyApp.svelte`) is bare: its own manifest and service worker (`service-worker/money.ts`,
never `/api` or the island's precache). Data (`standalone.svelte.ts`): `snapshot {kinds: 'fin'}` paged, then polled
`since`, kept in IndexedDB (`moneyCache.ts`). `?demo` (test mode only): made-up rows, `&as=G` the guest.

## The desktop
お金の管理 (`desk/DeskApp.svelte`, its own chunk): mouse and keyboard, online only, English. Tabs: Entries, Recurring,
Import, Bank, Settings, History (in the URL); the top bar holds the balance and, on Entries, Undo, Add expense,
Settle up, Export (CSV, TSV, XLSX), Edit.
- **View only until Edit** (⌘E; Done, ⌘E or `IDLE_MS` idle ends it). Dialogs, Import, Recurring and Settings write
  either way. A bulk or grid change asks first.
- **Entries:** a spreadsheet grid with running balances; categories are picked, never typed; refusals stay in the
  cell or on the status line.
- **Batches** (`batches.ts`, `lib/finance/ops.ts`): any change is ONE `events` group, all or none, ≤ `BATCH_MAX` ops,
  previewed with its balance move. ⌘Z sends the inverse, skipping slots changed since.
- **Recurring:** every cost and a 12-month grid; a due fixed month recorded with a click.
- **Bank:** the owner's lines by status, **Not shared** by default, a month's totals; in Edit any line's status can be
  set (one group each).
- **Settings:** categories, default split, frequent memos, アクセントカラー, import rules. Save sends what changed (the
  rules' op first), Revert drops it; a renamed or removed category offers to move its rows (`catMove.ts`) in the same
  save.

## History
`components/finance/history.ts`: a change per row, fields before → after; a group (`g`) is one line named by its kind
(`batchKind.ts HISTORY_KIND`). One pager (`history.svelte.ts`) for the desk's History tab (filters, CSV), the phone's
設定 → 変更履歴 and a row's own 履歴 (online only).

## Pairing and keys
Per-person keys (`KEY_A`, `KEY_B`): a pairing code returns that member's own key, never a device token.
- **Code** (`relay/src/finPair.ts`): minted on a paired device (`paircode`), 8 letters, single use, lives
  `PAIR_TTL_MS`; stored only as a keyed hash in `fin_pair` (never dumped). Redeems are rate-limited in the Worker
  (`PAIR_IP_PER_MINUTE`) and the record (`PAIR_TRIES_PER_MINUTE`).
- **Redeem** (`MoneyPair.svelte`): type the code (`pairredeem`) or paste the key (`whoami`).
- **Storage** (`pair.ts`): the device's or this tab's only (このセッションだけ / Key on this computer). この端末を外す
  (`letGo`) drops the money's queued ops, its copy and the key.
- A lost device: rotate that member's key ([runbooks](finance-runbooks.md#rotate-a-key-and-re-pair)).

## API
On `/api`, members only:

| `action` | Request | Reply |
|---|---|---|
| `event` / `events` | `fin_*` ops | as any op |
| `snapshot` | `kinds: 'fin'` (members' rows) · `'bank'` (the caller's own), `since?`, `page?` | those rows, `next?` |
| `finlog` | `id?`, `type?`, `who?`, `g?` or `run?`, `after?`, `desc?`, `limit?` | `{rows: FinLogRow[], next?}` |
| `paircode` | | `{code, exp}`; `busy` with too many live |
| `pairredeem` | `code` (no key) | `{me, key}`, or `forbidden` / `busy` |

`finlog` (`finance.ts history`) pages by `seq`; `who` / `type` have no index, so a page may be short, with `next`.

## The nightly check
`fincheck` (03:00, `relay/src/nightly.ts`; `FinCore.check`) reports a drift when:
- a `fin_*` slot differs from its last fin_log `after`, or a slot or log row lacks the other;
- fin_log up to the last check's head (`fin_digest`) hashes otherwise (a past row changed, deleted or rolled back; an
  append does not);
- an entry is linked twice by one owner, or a link's sign or payer disagrees;
- a fin_log row can't be read (`bad`).

 Counted, never a drift: `uncat` (entries of a category Settings lacks), `links.amt` (a
link's yen differs from its entry's). A drift logs `fin.check` as an error (counts only) and sets `/health/log`
`finDrift` (the `alert` issue). A digest drift stays until `fincheck ack`; a slot's clears once fixed. What to do:
[runbooks](finance-runbooks.md#nightly-check).

## Budgets
- **Load** (`app/scripts/load-budget.ts`): `MONEY_FIRST_JS`, `MONEY_FIRST_CSS` for /money's first load,
  `MONEY_FRESH` for a fresh container. The island carries none of お金 and お金 none of the island; statement readers
  stay with the desk (`lib/deps.test.ts`).
- **Benches** (`FIN_BENCH=1`): `lib/finance/fold.bench.test.ts` (the fold at 20,000 entries),
  `lib/finance/import/stage.bench.test.ts` (years of lines, full rules); limits in each file.
- **Rows:** a few dozen written a day; `finlog` reads within `FINLOG_SCAN_MAX` and `FINLOG_PER_MINUTE`.

## Tests
Unit tests beside each module, made-up rows; wiring `e2e/money*.spec.ts` (desk seeded by `e2e/moneyDesk.ts`).
