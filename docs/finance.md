# お金: the shared money

お金 holds the couple's shared expenses and each member's own bank lines. It has two faces: a phone page in its own 言語
(the island's お金 sheet, and its own home-screen app at `/money/`) and a desk page in English (`/money/` on a window
900 px or wider with a mouse or trackpad; a wide touch screen gets the phone's). The record (the relay's Durable Object) is the only copy.
The old shared-expense app is retired (December 2026: repo private and archived, Pages off; its Google steps are its
owner's). How to run its tools: [finance-runbooks](finance-runbooks.md).

| Where | Module |
|---|---|
| Contract (shared, pure) | `app/src/lib/contract/`: `finance.ts`, `finSlot.ts`, `finBank.ts`, `finRules.ts`, `finCats.ts`, `bankKey.ts`, `bankMemo.ts`, `statement.ts`, `chain.ts`, `table.ts`, `sources/` |
| Phone logic, the import's core | `app/src/lib/finance/` (`import/`: the desk and the CLI share it) |
| UI | `app/src/lib/components/finance/` (phone), `components/finance/desk/` (desk) |
| Relay | `relay/src/finance.ts` (fin_log, check, finlog), `finPair.ts` (pairing), `store.ts finRefusal` (write rules) |

**Words.** Phone: 負担 (share), 支払った人 (payer), キー, ペアリングコード, この端末; the balance from the viewer's side.
Desk: Expense, Settlement (Settle up), Memo, Paid by, Split, Balance said neutrally (`desk/labels.ts balanceLine`);
**Not shared** = a bank line kept out (personal or not spending). Shared parts: `finance/lang.svelte.ts`.

## Members only
One table decides who reads each type: `contract/finSlot.ts FIN_AUDIENCE`. Every read and write rule follows it.

| Audience | Types | Who |
|---|---|---|
| `members` | `fin_e`, `fin_t`, `fin_c` | A and B |
| `owner` | `fin_b`, `fin_r` | the member in the id's `<P>:` prefix, no one else |
| (none) | every `fin_*` | the guest (`KEY_C`) never reads, writes or hears of the money |

The guest is refused twice: by the Worker's gate (`relay/src/storeRoute.ts finGate`, before the record parses the
body), then by the record (`contract/guest.ts membersOnly`). It has no お金 tile; `/money` says 「メンバー専用」.
`rowsFor` and `hiddenFrom` apply the table to snapshots, deltas, `finlog` and notices.

## The record
Five event types. Each id is one slot; the record keeps the latest op.

| Type | Fields | Slot id | Audience | Mutability |
|---|---|---|---|---|
| `fin_e` entry | `id, k ('x' expense · 's' settlement), d, amt, payer, ps, desc, cat, del?` | UUID, or `<tpl>#YYYY-MM` for a recurring month | members | editable; `k` fixed; delete = `del` |
| `fin_t` recurring cost | `id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?` | no `#` | members | editable; retired by `to` |
| `fin_c` config | `cats, split {A, B}, notes` | `cfg` | members | editable; `FIN_CFG_DEFAULT` until written |
| `fin_b` bank line | facts `acct, d, yen, bal, memo, gone?`; decision `x` or `v ('p'·'n')`, `cat?`, `r?`, `note?` | the [bank key](#bank-lines) | owner | facts `acct, d, yen` fixed |
| `fin_r` import rules | `rules: [{id, match, dir?, acct?, set, cat?}]` | `<P>:rules` | owner | editable |

- A recurring cost never schedules: a month is recorded under `finInstanceId(template, month)`, so two phones' taps
  are one entry and a month stays recorded, deleted or not.
- `fin_log` (relay) is append-only: `(seq, at, who, type, id, before, after, g)`, one row per op that changes a slot.
  `g` is a desk group's or an import run's id (`desk/batchKind.ts`), else null.

### Invariants

| Invariant | Enforced by |
|---|---|
| Shapes and texts: cleaned (`finClean`), then `finValid` / `finBankOf` / `finRulesOf` | `contract/shopCheck.ts validEvent`, shared by phone, desk and record |
| Nothing is removed: a delete sets `del`; no `fin_*` row is pruned; fin_log rows never change | `contract/tomb.ts`, `FIN_LOG_TOUCH` (relay write time) |
| An owner row's id prefix is its sender | `store.ts finRefusal` (write time) |
| A line's key matches its `acct`, `d`, `yen`; those never change | `finBankOf` + `finRefusal` (write time) |
| A link (`x`) names a live entry whose sign and payer agree (`finBank.ts linkAgrees`); one live line per owner per entry (`events_fin_x`) | `finRefusal` (write time); `fincheck` (nightly) |
| An entry's `k` never changes, nor its payer or sign while a live line links it | `finRefusal` (write time) |
| A category set is one of Settings' `cats`; a row's own unchanged one is kept (`finCats.ts unknownCat`) | `finRefusal` (write time); `uncat` count (nightly); Settings' move (desk) |
| Every slot equals its last fin_log `after`; the log's past is unchanged | [`fincheck`](#the-nightly-check) (nightly) |
| A new import line never double-counts an entry (`differs` waits for a relink or delete) | the import (desk) |

Nothing real is in the repo (it is public): demo rows are made up (`store/demo/fin.ts`), statements stay on the
owner's Mac. Logs carry counts only, never an amount, memo or category (`contract/logRelay.ts`).

## Balance math
- Money is integer yen. `ps` is the payer's own share in basis points (`FIN_BP` = 100 %); the other person owes the rest.
- `finSplit(amt, ps)` rounds the payer's part on |amt| and gives the sign back, so it is symmetric around zero: the
  two parts always add up to `amt`, and a refund cancels its expense to the yen.
- A refund is an expense with a negative `amt`. A settlement is `k: 's'` with `ps` 0 (no special case).
- The balance (`finNet`) is all time, from A's side (positive: B owes A), over every live entry, settlements included.
  Spend figures count expenses only.
- The config's `split` is each person's default share when they pay; only the payer's is read. The desk writes any
  split as `payer : other` (`splitText`: `70 : 30`).

## Bank lines
- **Key** (`contract/bankKey.ts bankKey`): `<P>:<acct>:<date>:<signed yen>:<n>`, e.g. `A:sony:2026-11-03:-1480:0`.
  `n` is the line's order among the file's readable lines of the same date and yen. Never the memo (the bank rewrites
  it). Once stored, a key is the line's for good.
- **Memo** (`contract/bankMemo.ts`): stored as printed (NFKC, the 摘要, then ` · ` and the 参考情報). Read from it,
  never stored: the shop, the Visa approval number, the `/NFC` and ラクテンペイ flags, the merchant key, and a new
  entry's default memo (`memoDesc`).
- **Decision:** `x` links an entry; what it means (shared, refund, settlement) is read from that entry
  (`bankMeaning`). `v` is personal (`'p'`, with `cat?`) or not spending (`'n'`). Neither is pending. `r` is the rule
  that decided it, cleared when a person changes the decision. `note` is the person's own. `gone` marks a line the
  bank no longer lists.
- **Accounts:** `ACCOUNTS` in `bankKey.ts` names each account, its format and whether its statements are `complete`.
  Each format is an adapter in `contract/sources/` (`SOURCES`, `detectSource`). `statement.ts` decodes (`table.ts`:
  UTF-8 or Shift_JIS), reads and keys a file.
- **Chain** (`contract/chain.ts`): each balance must follow from the one before. The file's first line follows the
  stored line before it (no day cap); its last leads into the stored line after. States: `ok`, `none`, `broken`,
  `tail`.

## The desk's import
The Import tab (`desk/ImportPanel.svelte`, `BankImport.svelte`): a statement dropped, chosen or pasted, read in the
browser only. The core is `lib/finance/import/`: `prepare` once per file, `apply` per edit, `commit` for the ops.

- **States** (`types.ts LineState`): `decided` (stands; a moved memo or balance updates the line alone), `new`,
  `pending`, `differs` (its entry deleted or of other yen, or a balance moved inside a same-day same-yen group),
  `missing` (stored, absent from the file's days: marked `gone`), `bad` (unreadable, or past a chain break). After a
  break nothing goes in, and no line is marked missing; nor for an account not `complete`.
- **Precedence** (`suggest.ts PRECEDENCE`). A new or pending line takes the first step that
  applies: `settle` → `transfer` → `recurLink` → `recurRecord` → `lookAlike` → `refund` → `rule` → `past`. The look
  windows are `WINDOWS` (`settle`, `lookAlike`, `recur`, `refund`). No step: left out, personal for money out, not
  spending for money in. The category: the step's, else the merchant's last; only ever one of Settings'.
- **Suggestions are never pre-ticked.** Only `rule` sets the default; every other step readies the line's action for
  one click. No step writes an entry's memo.
- **Review:** Include on is shared, off is personal (money in: not spending). Split presets `SPLIT_PRESETS`; the
  default `IMPORT_SPLIT`. A row's **Make a rule** prefills a rule and puts it first.
- **Commit:** one run (`batchKind` `run`), groups of at most `BATCH_MAX` ops, a line never split across groups. The
  run is kept on this computer before the first group goes (`desk/importRun.ts`). The same file again sends nothing.
- **Undo import** puts the whole run back (`finlog {run}`), even one that stopped partway. Its left-out lines open
  in Bank.
- **Bulk-write guard:** a group larger than `EVENTS_MAX` is refused `budget` once the day's rows written pass the
  relay's write guard. The confirm warns near it (`health`'s rows today, `contract/api.ts bulkOver`); then retry after
  the daily reset (09:00 JST).

## Import rules
A member's own `fin_r`, never in the repo. One module, `contract/finRules.ts`, for the desk, the CLI and the tests.
- **Shape:** each rule has a stable `id` (`RULE_ID`); `match` is folded shop patterns, any one matching (an alias is
  another pattern); `dir` (`in`·`out`) and `acct` narrow it; `match` empty with a `dir` is a default for that
  direction (put it last). `set` is `{share}` (shared at that split) or `{v}` (personal / not spending). `cat` never
  with not spending. Caps: `RULES_MAX`, `RULE_PATTERNS_MAX`, `RULE_PATTERN_MAX`.
- **First match wins** (`ruleFor`), as step `rule` of the precedence: after the specific links, before `past`.
- **Provenance:** a line a rule decided keeps its id in `r`.
- **Apply rules to pending** (Bank tab) runs them over the pending lines: previewed, one group.
- **Amended** in Settings → Import rules, or by the owner's CLI `relay/scripts/fin-rules.ts`
  ([runbooks](finance-runbooks.md#import-rules-cli)). Either is one `fin_r` op.

## The phone
One screen in two places (`MoneyView.svelte`): the island's お金 sheet (`MoneySheet.svelte`, a lazy chunk) and the
/money app. The old app's look: system fonts, 🐼 / 🐻 for A / B, no island chrome or assets.
- **The band** (`Header.svelte`, sticky): the balance from the viewer's side (or 精算ずみ), ↻, ⚙ (no ＋, no settle
  button); a recorded settlement opens as 精算を編集.
- **The page:** ‹ month ›, the summary (支出, ひとりあたり, a donut), the month's unrecorded recurring costs (one tap, or
  the form when the amount varies), a section per day, then 削除ずみ (元に戻す).
- **The add/edit form** (`EntryForm.svelte`, `entryDraft.ts`): the one title bar (`ui/NavBar` in お金's skin: title,
  ✕ on the right), 追加 / 保存 in ui/Sheet's slim footer bar above the keyboard (`FinSheet verb`). It opens on 金額 (grouped off focus: ¥7,300), then メモ, カテゴリー as chips (`CategoryField.svelte`,
  Settings' list), 支払った人, 日付, 分担. A form with typed input asks before it is dropped (✕, ‹, a swipe, Esc).
  An edit's 履歴 is a level inside it (‹ back to the form as typed).
- **Delete:** a row swiped left shows 削除 (`rowSwipe.ts`; Esc closes the open row only); a delete confirms first
  (`FinConfirm`, over the form) and comes back from 削除ずみ.
- **Sheets:** one at a time, each its own chunk (a question over it). Half-height sheets dismiss by a swipe down
  (`ui/Sheet swipe`); the expense form is full-screen. 設定 shows the config read only (the desk
  edits it), a pairing code, and its full-screen levels (NavLevels): 定期の支出 → a cost's form, and 変更履歴; ✕
  closes 設定 from any level.
- **Dynamic Type:** on an iPhone the text follows the reader's size, on お金's roots only (`fin.css`).
- **Offline:** writes go through `sync/queue.ts`; an offline add waits as 保存中… and goes when back. The /money app
  flushes only its own `fin_*` events (`flush({only})`).
- **Toasts:** plain while お金 shows (`toasts.plainScope`): no figure, no reaction, at the foot; a refused op is said in お金's language (`finRefused`).
- **アクセントカラー:** the old app's presets, per device (`accent.svelte.ts`).
- **言語:** its own per device, apart from the island's (設定's 日本語 | English; `lang.svelte.ts`,
  `DEVICE.moneyLocale`, never synced); first use keeps the app's then. Strings, dates, ui parts (`pinLocale`) and the
  sheet's `lang` follow it, English once お金's own English is in; on /money the whole page. The desk is English.

## The /money app
`/money/` (`routes/money`, `MoneyApp.svelte`) is bare: its own manifest and service worker
(`service-worker/money.ts`, never `/api`, never the island's precache). Data (`standalone.svelte.ts`): `snapshot
{kinds: 'fin'}` paged, then polled `since`, kept in IndexedDB (`moneyCache.ts`). `?demo` (test mode only): made-up
rows, `&as=G` the guest.

## The desktop
お金の管理 (`desk/DeskApp.svelte`, `deskStore.svelte.ts`, its own chunk): mouse and keyboard, online only, English.
- **Tabs:** Entries, Recurring, Import, Bank, Settings, History (the tab in the URL). Top bar: the balance, and on
  Entries Undo, Add expense, Settle up, Export (CSV, TSV, XLSX), Edit.
- **View only until Edit** (⌘E): Done, ⌘E or `IDLE_MS` idle ends it. Dialogs, Import,
  Recurring and Settings write either way. Add expense is ✕ + its verb (typed: closing asks); a bulk or grid change
  is a confirm (Cancel + the verb, no ✕).
- **Entries** (`EntryTable.svelte`): a spreadsheet grid with running balances; a refused value keeps its editor
  with the reason; categories are picked (`CatPicker.svelte`), never typed.
- **Batches** (`batches.ts`, `lib/finance/ops.ts`): any change is ONE `events` group, all or none, at most `BATCH_MAX`
  ops, previewed with its balance move. ⌘Z sends the inverse, skipping slots changed since.
- **Recurring** (`RecurPanel.svelte`): every cost and a 12-month grid; a due fixed month recorded with a click.
  Month heads: `monthLabel` (Japanese would read 2027年1月).
- **Bank** (`BankPanel.svelte`, `bankTab.ts`): the owner's lines with status (shared with its split, personal, not
  spending, pending); filtered **Not shared** by default; a month's totals by status and category. In Edit lines
  become shared, personal, not spending or pending, one group each.
- **Settings** (`ConfigPanel.svelte`, `RulesPanel.svelte`): categories, default split, frequent memos, アクセントカラー,
  import rules. ONE edit model: Save sends what changed (the rules' op before the config's), Revert drops both; another
  tab asks first while unsaved. A category renamed or removed offers to move its rows (`catMove.ts`: entries,
  costs, my lines, rules), counted, in the same save.

## History
`components/finance/history.ts`: a change per row, fields before → after; a group (`g`) is one line named by its kind
(`batchKind.ts HISTORY_KIND`). One pager (`history.svelte.ts`) for the desk's History tab (filters, CSV), the phone's
設定 → 変更履歴 and a row's own 履歴 (online only).

## Pairing and keys
Keys are per person (`KEY_A`, `KEY_B`): a pairing code returns that member's own key, never a device token.
- **Code** (`relay/src/finPair.ts`): minted on a paired device (`paircode`), 8 letters, single use, lives
  `PAIR_TTL_MS`. Stored only as a keyed hash in `fin_pair` (never dumped). Redeems are rate-limited in the Worker
  (`PAIR_IP_PER_MINUTE`) and the record (`PAIR_TRIES_PER_MINUTE`).
- **Redeem** (`MoneyPair.svelte`): type the code (`pairredeem`) or paste the key (`whoami`).
- **Storage** (`pair.ts`): the device's, or this tab's only (このセッションだけ / Key on this computer). この端末を外す
  (`letGo`) drops the money's queued ops, its copy and the key.
- A lost device means rotating that member's key ([runbooks](finance-runbooks.md#rotate-a-key-and-re-pair)).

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
`fincheck` (03:00, `relay/src/nightly.ts`; `FinCore.check`) holds:
- every `fin_*` slot equals its last fin_log `after`, and no slot or log row lacks the other;
- fin_log up to the last check's head (`fin_digest`) hashes the same, so a past row changed, deleted or rolled back
  drifts while an append does not;
- links: an entry linked twice by one owner, or a link whose sign or payer disagrees, is a drift.

Counted, never a drift: `uncat` (entries of a category Settings lacks), `links.amt` (a link's yen differs from its
entry's). A drift logs `fin.check` as an error (counts only) and sets `/health/log` `finDrift`, which opens the
`alert` issue. A digest drift stays until `fincheck ack`; a slot's clears once fixed. What to do:
[runbooks](finance-runbooks.md#nightly-check).

## Budgets
- **Load** (`app/scripts/load-budget.ts`): `MONEY_FIRST_JS`, `MONEY_FIRST_CSS` for /money's first load,
  `MONEY_FRESH` for a fresh container. The island carries none of お金 and お金 none of the island; statement readers
  stay with the desk (`lib/deps.test.ts`).
- **Benches** (`FIN_BENCH=1`): `lib/finance/fold.bench.test.ts` (the fold at 20,000 entries) and
  `lib/finance/import/stage.bench.test.ts` (years of lines, full rules); the limits in each file.
- **Rows:** a few dozen written a day; `finlog` reads within `FINLOG_SCAN_MAX` and `FINLOG_PER_MINUTE`.

## Tests
Logic: unit tests beside each module, made-up rows. Wiring: `e2e/money*.spec.ts` (desk seeded by `e2e/moneyDesk.ts`).
