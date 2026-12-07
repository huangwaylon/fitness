# お金: the shared money

The couple's shared expenses, A and B only: entries, recurring costs and one config on the record, a phone page (the
island's sheet and its own home-screen app at `/money/`, in the device's language: Japanese) and a desk page (`/money/`
on a wide window, in English). Ported from the old shared-expense app; the record is the money's only copy. The contract is
`app/src/lib/contract/finance.ts` (bounds, checks, split, balance) and `contract/finSlot.ts` (types, slots, ids: the
part `contract/record.ts` needs, kept out of the first load); the phones' logic `app/src/lib/finance/`; the UI
`app/src/lib/components/finance/`; the relay's half `relay/src/finance.ts` ([backend](backend.md) for the record).

**Words** (one spelling a term). The phone's Japanese: the share is **負担** (あなたの負担 n%; 分担 only names the
form's split control); the payer **支払った人** (a recurring cost's **支払う人**); **キー**, never 鍵; **ペアリングコード**
(コード after it on the same screen); a device **この端末**; the balance from the viewer's side (うめからもらう分 /
うめに払う分). The desk's English (US, sentence case): **Expense**, **Settlement** (the act **Settle up**), **Memo**, **Paid by**,
**Split** (`payer : other`), **Balance**, neutral: "うめ owes ウェイ ¥1,200" / "All settled up" (`desk/labels.ts
balanceLine`) in its header, History and previews, its Balance column signed from A's side; **Entries**, **Recurring**,
**Import**, **Bank**, **Settings**, **History** (its tabs), **Deleted**, **Undo**, **Not sent (n)** with **Retry**, **Live** /
**Offline**, **This session only**, **Forget**, **Pairing code**, **Members only**. Names (ウェイ, うめ), categories and memos
stay as they are. The phone's copy is `i18n/money.*.json`; the desk's is English in its components; the parts both
show (`desk/labels.ts` field names and values, `history.ts` lines) speak the app's language (`finance/lang.ts jaEn`).

## The record
Five event types, a slot per id, the latest op kept as any slot. Who reads each is ONE table
(`contract/finSlot.ts FIN_AUDIENCE`), every rule follows it (below):

| type | data | audience |
|---|---|---|
| `fin_e` | an entry `{id, k: 'x'·'s', d, amt, payer, ps, desc, cat, del?}`: `k` fixed; an expense ±1…1億, never 0 (negative: a refund), a settlement 1…1億; ids a UUID, `<tpl>#YYYY-MM`, or carried over (opaque) | A, B |
| `fin_t` | a recurring cost `{id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?}` | A, B |
| `fin_c` | the config `{id: 'cfg', cats, split: {A, B}, notes}` | A, B |
| `fin_b` | a bank line (`contract/finBank.ts`): facts `{id, acct, d, yen, bal, memo, gone?}`, then its owner's decision: `x` (the entry it is), or `v` `'p'` personal (`cat?`) / `'n'` not spending; neither: pending; `note?` | its owner |
| `fin_r` | a member's [import rules](#import-rules), id `<P>:rules` | its owner |

- **Relations:** a line's `x` names a live entry whose sign and payer agree (`finBank.ts linkAgrees`: out → the
  owner's expense or settlement paid; in → the owner's refund or the other's settlement); what it means (shared,
  refund, settlement) is read from that entry, never stored. An entry is linked by at most one live line of each owner.
- **A line:** id `<P>:<acct>:<date>:<signed yen>:<n>` (`A:sony:2026-11-03:-1480:0`, n: its order among the file's
  lines of that date and yen; `contract/bankKey.ts`, `ACCOUNTS`); `memo` the 摘要 as printed (NFKC; a 参考情報 after ` · `);
  derived (`bankMemo.ts`): the shop (no `Visaデビット 01 <approval>`, `/NFC`, `ラクテンペイ`; its own digits kept),
  approval number, flags, merchant key; an entry's default memo the shop. v2's UUID ids read as legacy (none new) till the wipe.
- **Audience applied:** `rowsFor` and `hiddenFrom` for everyone (a member never gets another's line); snapshots:
  none an owner row, but `kinds: 'bank'` (the caller's, read by person); `finlog` shows owner types only `<me>:…`;
  an owner-only write tells only that person's devices (`room.notify` `to`).
- **Write rules** (`store.ts finRefusal`, in keep's transaction): an owner row's id prefix is the sender; a new line keyed
  by its facts; `acct`, `d`, `yen` never change (memo, bal, gone may); `x` checked as above, and no other live line of
  the owner links it (`events_fin_x`, partial on `fin_b`); `fin_e.k` never changes, nor payer or sign under a live
  link that agrees (the amount may: `differs`). An old phone's `fin_x` is `bad_request`; `imp` and `rules`
  (retired) don't read.
- **Money:** integer yen; `ps` the payer's own share, basis points (10,000 = 100 %), the other the rest; a
  settlement is share 0, no special case. `finSplit` is
  `sign · Math.round(|amt| × ps / 10000)` on the double, the other the rest (a refund cancels its expense to the yen). The
  balance (`finNet`) is all time, from A's side, every live entry incl. settlements; spend figures are expenses only.
- **Soft delete:** `del` (ms) set by an edit, cleared by the next; never a removal, so `contract/tomb.ts` neither prunes
  a `fin_*` row nor drops a late op on one. Rows are kept for good.
- **Recurring:** a template declares, never schedules: each month's entry is recorded by someone under
  `<template id>#YYYY-MM` (`finInstanceId`; template ids have no `#`), so two phones' taps are one entry and a month
  stays recorded, deleted or not. Stopping sets `to`; 完全に削除 sets the template's `del`.
- **Config:** categories, each person's default share as the payer (independent: only the payer's is read), note
  presets; forward only: a change never rewrites a past entry. Before any write: `FIN_CFG_DEFAULT` (even; 食費 · 外食 ·
  日用品 · 家賃 · 光熱費 · 交通 · 旅行 · その他).
- Texts are cleaned (`finClean`) then checked (`finValid`, `finBankOf`, from `contract/shopCheck.ts validEvent`).
- **`fin_log`:** append-only `(seq, at, who, type, id, before, after, g)`, a row per op that changes its slot (`who`
  the sender; `imp` the retired admin import's rows); `g` a desk group's first event id or a run's group, else null.
  Never changed (`FIN_LOG_TOUCH`). Dumped; `load` by `seq` (a clash skipped: `fin_clash`). Indexes `fin_log_id`,
  partial `fin_log_g`.

## Members only
The guest (`KEY_C`) never reads, writes or hears of the money, at two layers:
1. **The gate** (`relay/src/storeRoute.ts finGate`): a guest's body naming a `fin_*` type, any `kinds`, `finlog`
   or `paircode` is refused `forbidden` (`members only`) in the Worker before the record parses it, escapes too.
2. **The record** (`contract/guest.ts membersOnly`, every type named `fin_*`): `guestMayWrite` false, `rowsFor` drops
   the rows from the guest's snapshots and deltas, a money-only write tells the room `guest: false` (no `changed`),
   no share kind reads them; the guest's op is refused before its id is looked up, and its snapshot pages skip the
   rows in the read (`storeRows.ts rowsPage` `hide`). `contract/guest.test.ts` enumerates every `fin_*` type.

The UI follows: no お金 tile for the guest; /money and the desk say 「メンバー専用」 and ask nothing of the money (the
desk offers a member's pairing code).
**Logs** are counts only, never an amount, description or category (`fin.check`, `fin.import`, `fin.pair` in
`contract/logRelay.ts`; `req` `why: 'fin'` for a gated guest). **Nothing real in the repo** (it's public): demo rows
are made up (`store/demo/fin.ts`), import files stay on the owner's Mac, figures never in a commit.
**Keys are per person:** a pairing code returns that member's own key (`KEY_A` / `KEY_B`), by the owner's choice over
per-device tokens; a lost device means rotating that member's key ([runbook §3](ops/runbook.md#3-rotate-a-key)).

## The phone
One screen in two places (`components/finance/MoneyView.svelte`): the old app's, screen for screen (layout, wording
`i18n/money.ja.json`, system fonts, glyphs `FinIcon.svelte`, 🐼 / 🐻 for A / B), with fitness's spacing and chrome
(the island's ✕, toasts). Stylesheet `components/finance/fin.css`.
- **The band** (sticky, `Header.svelte`): the balance from the viewer's side (or 精算ずみ; the heading's `aria-label`
  the sentence), ↻, ⚙ (設定), in the island its ✕ (hidden while a sheet is up). No settle button, as in the old app: a settlement is recorded on the desk (精算,
  or 取り込み's 精算 kind); a recorded one opens as 精算を編集.
- **アクセントカラー** (設定's first field, the old app's swatches: 藍 (default) · 松葉 · 青緑 · 紫根 · 焦茶): applied at
  once, kept per device (`island.money.accent`, `accent.svelte.ts`; the home-screen app its own), `data-fin-accent` on
  each `.fin` root and the desk's; お金 only.
- **The page:** 支出を追加, the offline notice, ‹ month › (› stops at this month), the summary (支出; ひとりあたり as a
  meter, 支払い toggled per device; カテゴリー別, a donut of ≤ 6 slices), 定期の支出 (the month's unrecorded costs, 未記録
  with a tick: one tap, or the form when the amount varies; then the recorded), then a section a day. A row: title, 🐼 / 🐻 · category · the viewer's share when uneven, its 🗑; a queued row says 保存中… and offers
  neither. Then 削除ずみ・N件 (closed; 元に戻す).
- **The donut** (`donutSlices`): past 6 categories the smallest fold into その他 (one so named joins it).
- **Sheets** (one at a time, each its own chunk, `FinSheet` on ui/Sheet's paper, one ✕ each): the
  entry form (金額 → メモ → カテゴリー → 支払った人 → 日付 → 分担: 半分ずつ · カスタム, a 5 % slider and the yen
  breakdown; segmented options 44 px; a refund the desk made: its size, 返金 by 金額, saved negative); a delete's confirmation; 設定 (定期の支出 N件を管理,
  変更履歴, the categories, default shares (あなた for the viewer) and presets as read-only text: edited on the desk;
  in the island ホームに追加; in the /money app ほかの端末をつなぐ (the
  code only) and この端末を外す); 定期の支出; a cost's form (名前, 金額 任意, カテゴリー, 支払う人, 毎月の日付, 分担;
  months and from / to ride along, said only on a cost that has months). A form with typed input asks
  「入力した内容を破棄しますか？」 before ✕, Esc or the backdrop drops it; a closed sheet returns focus.
- **Deletes** ask first, restored from 削除ずみ (元に戻す scrolls to the row), never a snackbar. Each write a toast
  (a refusal 保存できませんでした) over the footer. A cost's edit after another device deleted it is refused.
- **Speed:** 支出を追加 focuses a hidden field in the tap, then 金額 (iOS's keyboard needs a focus in a tap); rows
  keep their objects across folds (`entryKeeper`).
- Logic: `view.ts`, `entryDraft.ts` (one entry as typed, phone and desk alike), `source.ts` (the one way money is
  written, from the row as it is); state `lib/finance/fold.ts` (rows, then this phone's queue).

Tokens: the old app's palette in `fin-palette.css` (`.fin`, the desk's `.fin-palette`; `--accent` a preset's); fitness's
spacing (`--side`, 48px title bar, rows 44–52 with the dashed stitch).
Text holds 4.5:1, control edges and accent glyphs 3:1, each preset, phone and desk (`components/finance/fin.test.ts`).

### In the island
A member's menu tile お金 (ほか: 結婚式 · ボット · お金, a がま口 line icon; `ui-state/menuGrid.ts`) opens
`MoneySheet.svelte` full height, a lazy chunk (`fin.*`: carried by the island's worker once used, never precached;
`open.svelte.ts`). It reads the week store's snapshot (a member's carries the `fin_*` rows) and writes through the
island's queue (`island.svelte.ts`). ホームに追加 explains the three Safari steps and mints a `paircode`.

## The /money app
`/money/` (`routes/money`, `components/finance/MoneyApp.svelte`): bare like /gym (no app shell, island or three.js),
its own shell (build-pages/money/index.html, `scripts/headers.ts`), manifest (`static/money/manifest.webmanifest`:
scope `/money/`, name お金, the old app's ¥ icon, theme `#f7f5f2`) and service worker.
System fonts only. Wider than 900 px it is [the desktop](#the-desktop). Its shell paints a static band and 支出を追加
(`skeleton.ts`, no layout shift) first; a first launch says it's loading till its first read.
- **Worker** (`service-worker/money.ts`, `service-worker.js?entry=money`, scope `/money/`, cache `island-money-<version>`):
  precaches money/precache.json alone, never `/api`. A launch is this version's cached shell at once; its update
  check installs a deploy in the background; activate keeps the old cache while a page open then is (`HELD_KEY`). The desk online (`island-money-desk`) gets the network's page: a reload is the
  deployed build (`moneyNav`).
- **Pairing** (`MoneyPair.svelte`): the 8-letter ペアリングコード from a paired phone's お金 → 設定 (`pairredeem`), or
  the key pasted (`whoami`); the guest's: メンバー専用. A paired app mints codes for another device.
- **Data** (`standalone.svelte.ts`): `snapshot {kinds: 'fin'}` paged, then polled `since` (≥ 30 s apart on return),
  kept in IndexedDB `island-money` (`moneyCache.ts`; a poll with nothing new writes only its cursor); writes through
  `sync/queue.ts`, so an offline add waits (保存中…) and goes when back; a refused one is said.
- **The key** (`pair.ts`, one model for the phone and desk views): `moneyKey()` is this tab's (sessionStorage, the
  desk's このセッションだけ), else the device's unless /money let go of it (`island.moneyOff`). `keepKey` stores a
  redeemed key through `sync/storeKey.ts`; another person's island key in a browser tab is replaced only on a
  confirm (`fin.pair.replaceAsk`), refused: nothing kept.
- **この端末を外す** / the desk's 忘れる (`letGo`): drops the queued and acked `fin_*` ops, the copy and the tab's key.
  In the home-screen app (its own storage) the key, `me`, live outbox and any island snapshot go too; in a browser tab
  those stay (the island stays signed in) and /money lets go (`moneyOff`). The worker's cache stays (public files only).
- `?demo` (test mode only): made-up rows (`store/demo/fin.ts`), `&as=G` the guest.

## The desktop
お金の管理, titled Money (`components/finance/desk/`, its own chunk; `DeskApp.svelte`, `deskStore.svelte.ts`): members,
mouse and keyboard, online only (Not sent with Retry: the same event ids).
- **English** while wide (`routes/money`), the device's language when narrow.
- **Layout (Sheets'):** one top bar (Money and the balance, the biggest words; on Entries Undo, Add expense,
  Settle up, Export, Edit; This computer at the right), on Entries a line of filters (ticked rows' bulk controls in
  their place: Category, Paid by, Split %); the formula bar; the grid; the views as sheet tabs.
- **Entries** (`EntriesTab`, `EntryTable`, keys `gridNav.ts`): windowed (`GRID_ROW_H`), sortable, running
  balances (A's side: the Balance title says the sign), totals; filters in the URL (`filters.ts`). No Type or History
  column (a settlement tagged in Memo; Status only with Show deleted); fits 1024. A frozen head (edges resize), a
  gutter (tick, row number, ⏲ History). The cursor cell focused on mount; ticked rows hide it.
- **View only** (the default, per tab, never saved): Edit / ⌘E (an accent line, Editing) opens cells to changes;
  Done editing, ⌘E or 10 min idle ends it (an open cell saved). In view a key, double-click, paste, Delete or ⌘D only
  hints; no new-row line, ticks or fill handle. Import, dialogs, 定期, 設定 write either way; ⌘Z undoes all but a
  grid's batch (`gridBatch`).
- **Formula bar:** the name box and the cell's `cellText`, edited through the same `cellWrite` /
  commit (a refused value keeps it); a toolbar, tab or top-row press drops the draft (WebKit: `pressed`).
  **Fill handle:** dragged down, the block repeated below, previewed. `Sum ¥n` skips deleted rows.
- **Spreadsheet** (`grid*.ts`, `GridPreview.svelte`): a value reads as typed (full-width, `2026/1/3`); refused, the
  editor stays with why. Many cells: ONE batch, previewed (rows, balance, each bad cell with a box to fix). Read
  only: 状態, 残高, a settlement's split. Copies as shown: YYYY-MM-DD, plain yen (a refund −), the exact split
  `33.33 : 66.67`. A paste adds no rows (the export's block refused: Import it); the new-row
  line is sent with an amount, on Enter or leaving.
- **Batches** (`batches.ts`): slot ops as ONE `events` group, all or none; a bulk change previews count and balance;
  a delete needs "delete" typed; a row changed since is planned again. ⌘Z (50 deep): the inverse, changed slots
  skipped.
- **履歴:** a row's (the cursor on its memo first), cost's or the config's `finlog` in a drawer, ISO times.
  **Add / Settle up** (`EntryDialog`): Amount ¥ | Memo, Date | Paid by (From → To), Category | Split, Cancel | Save.
  **定期:** every field, a 12-month grid (a due amount records in a click); **設定:** categories, default split,
  frequent memos (forward only), アクセントカラー; Import rules (`RulesPanel.svelte`). Export: CSV, TSV, XLSX.
- **The key:** [the /money app's](#the-money-app). The badge: Live only while the record is reached.
- **Bank** (`BankPanel.svelte`, `bankTab.ts`; the owner's lines): each with its status (shared and its split,
  personal, not spending, pending); Status (Excluded by default), months, search; a month's totals by status and
  category, my share of shared. Edit: a line or the ticked made shared (a deleted entry relinked, or new), personal,
  not spending or pending; one group. **IDs:** History shows an entry's id and bank line; Show IDs a column; export Bank line.
- **Look:** the phone's plain look: 13–14px, tabular figures, 1px lines, flat 28px controls, 4px corners, one filled
  button; money's direction never a hue.

Keys: Sheets', ⌥Enter the row's History, ⌘⇧S sort by it, ⌘E Edit; `?` lists them (✎: Edit only).

## The desk's import
取り込み (`desk/ImportPanel.svelte`, lazy): a statement dropped, chosen or pasted, read in the browser only (UTF-8 or
Shift_JIS), its format told (`contract/sources/`; none: "Can't read this file" names the formats), its account
picked from the format's (`acctsOf`).
- **Staging** (`BankImport.svelte`, `bankStage.ts`): `prepare` once per file and record read, `apply` per edit. Keys
  `bankKey(owner, acct, …)`, memos shown as `memoDesc`. States:
  **decided** (a moved memo or balance: the line alone; an entry's memo still the old shop's: renamed, ticked), **new**, **pending**, **differs** (entry deleted or of
  other yen; a balance moved in a same day-and-yen group), **missing**, **can't import**.
- **Chain:** onto the stored line before (no day cap), into the one after. A break: nothing from it on; any break
  (`tail` too): none missing. **Missing:** stored lines of the file's days (both ends for whole-day formats); never
  for an account not `complete`.
- **Differs** keeps its entry linked; a new entry waits on **Relink** or **Delete it**: never counted twice.
- **Review:** Include on is shared, off personal (money in: not spending); click / Space, ↑/↓, Shift-click, presets
  80 : 20 · 100 : 0 · 50 : 50 (keys 1-3); default split per device (`island.money.importSplit`). The bar: counts by
  state, the account's months.
- **Defaults** ([Import rules](#import-rules)): suggestions, never ticked (a settlement ±3 days; a transfer naming the
  other: Record settlement from / to うめ; a recurring month ±5 days, `recurringNear`; a look-alike ±3 days; a refund,
  ref or merchant, ≤ 60 days, a running total per debit), then the rule, then the merchant's last decision.
- **Commit:** one run (`batchKind` `run`), groups of ≤ 256 ops, a line never split. **Undo import**: `finlog {run}`
  through `inverseOps(logOps(…))`. Its lines left out open in Bank.

## Import rules
A member's own `fin_r`, data on the record, never in the repo: ONE module, `contract/finRules.ts` (shape `finRulesOf`,
`ruleOf`, matching `ruleFor`, `describeRule`, `rulesWith`), for the desk, the CLI and the tests.
- **Shape:** `{id, rules: [{match: string[], set: {share: bp} | {v: 'p'·'n'}, cat?}], credit?: 'p'·'n'}`, ≤ 200 rules
  of ≤ 10 patterns of ≤ 40 chars. A pattern: a folded substring of the shop (an alias, another pattern).
- **Precedence** (new or pending lines; a decided one never changes): the specific links (suggested) → the first rule
  matching, else `credit` for money in (a default: ticked at its split, or left out; Note and `note` "Rule:
  <pattern>") → the merchant's last decision (suggested). Nothing sets an entry's memo (`memoDesc`).
- **Amend:** desk Settings → Import rules (view only till Edit), or a row's **Make a rule** (prefilled, put first);
  or from `relay/`: `node scripts/fin-rules.ts preview --csv sony=<f>` (the pending lines no rule matches, by
  merchant) → `add --match "A, B" --personal` (`--shared 8000`, `--not-spending`; `--cat`) → `preview` again.
  Also `list`, `remove <n|pattern>`, `credit personal|not-spending|none`, `export` / `import <f> [--yes]` (0600,
  outside the repo; the diff first); `--owner B`, `--test`. A write: one `fin_r` op, the desk's.

## History
`components/finance/history.ts` (pure): a change a row, fields before → after, no-ops hidden; a batch (`g`) one line
(一括変更 n件, 消去 n件, 取り消し `dku…` (⌘Z), 移行 n件 (who `imp`), 取り込み n件・明細 m件); 30 lines a page, a batch never cut.
- One pager (`history.svelte.ts FeedPager`) for the three views; a batch opens (▸ / ▾).
- **Desk** 変更履歴 (`desk/HistoryPanel.svelte`, lazy): the balance moved, ISO times; filters `who`, `type`, month; CSV.
- **Phone** 設定 → 変更履歴, an entry's 履歴 (`HistorySheet.svelte`): online only.
- `budget`: a calm note; a row's own 履歴 still reads.

## API
On `/api` (members; the guest `forbidden`):

| `action` | Request | Reply |
|---|---|---|
| `event` / `events` | `fin_e` · `fin_t` · `fin_c` · `fin_b` · `fin_r` ops | as any op |
| `snapshot` | `kinds: 'fin'` · `'bank'`, `since?`, `page?`, `after?` | `{ok, me, now, rev, rows: {metrics: [], events}, next?}`: that kind's rows only |
| `finlog` | `id?`, `type?`, `who?` (`'A'`·`'B'`·`'imp'`), `g?` or `run?` (a run's groups), `after?` (a `seq`), `desc?`, `limit?` (≤ 100, 100) | `{ok, rows: [[seq, at, who, type, id, before, after, g]], next?}` |
| `paircode` | | `{ok, code: 'ABCD-EFGH', exp}`; `busy` with 3 live |
| `pairredeem` | `code` (no key) | `{ok, me, key}`, or `forbidden` `code` (wrong, used, expired), `busy` |

A full money snapshot reads by `events_type_person`, a poll by `events_at`. **`finlog`** (`finance.ts history`): by
`seq` past `after`; read on while `next`. `id` always served; else `budget` past the read budget;
30 a minute a key. `who` / `type` (no index) look through 2,000 `seq`s a request: a page may be short, with `next`.
**Pairing:** 8 letters of 32 (no 0 O 1 I),
5 minutes, once, bound to its member, ≤ 3 live each; kept only as a SHA-256 keyed with the members' keys (`fin_pair`,
never dumped). Redeems: 5 a minute per address in the Worker (`storeRoute.ts pairLimiter`, every redeem ≤ 512 bytes,
key or none), then 30 code-shaped tries a minute in all in the record (a redeem with a key or over 512 bytes is
`bad_request` first, so no key-holder can make pairing `busy`); each layer logs its minute's first refusal.

## The nightly check
`fincheck` (03:00, `relay/src/nightly.ts`), two reads: every `fin_*` slot exactly its last fin_log `after` (keys in any
order), and a SHA-256 of fin_log in `seq` order (each row's JSON + `\n`) up to the last check's stored head (meta
`fin_digest`): a past row changed, deleted or rolled back drifts, an append doesn't; while it holds, the new head is
stored, its 8 hex in `fin.check` and the dump's `finHead`. A drift logs `fin.check` as an error (counts only) and sets
`/health/log`'s `finDrift` (slots drifted; else 1: the digest, or links: an entry linked twice by an owner, sign /
payer disagreeing; `amt` |yen|≠|amt| and `legacy` keys counted, never drift): the `alert` issue (health.yml); their names only in
`record.ts fincheck`. A digest drift is sticky (the head kept) till the log is put back or, looked into, the admin's
`record.ts fincheck ack` takes it (a slot's drift is never acked: it clears when fixed). `verify-dump` checks a
backup's money offline: fin_log beside money rows, no longer than the live one, its SHA-256 to `finHead.seq` that head's.

**`fin_reset {confirm, dry?}`** (admin; pre-go-live, `FIN_PRE_LIVE`): one transaction deletes every `fin_*` row and
fin_log, clears `fin_digest`/`fin_check`, a new epoch (the sources tool's `--wipe`; ids stay known).

## Sources
Till the go-live `relay/scripts/fin-sources.ts` (logic `scripts/fin/`) rebuilds the money from the old sheet, each
account's statement and decisions.json. Counts on the terminal, details 0600 under `~/.config/island-fund/`. From `relay/`:
1. `node scripts/record.ts dump > <dump.json>`; `node scripts/fin-sources.ts sheet <sheet.json>`.
2. `… export <decisions.json> --sheet-file <sheet.json>`.
3. `… plan --csv sony=<csv> --decisions <f> --rules <rules.json> [--pairs <pairs.json>] --sheet-file <f> [--wipe]`
   (`relay/scripts/fin/plan.ts`: links, classes, parity); a block: exit 1.
4. `… apply <plan's flags> [--wipe --dump <dump.json>]`: the dump checked, `fin_reset`, the target (the record's
   `fin_r` kept) as each row's person in groups `run-src-<stamp>-<i>`; a refusal or a plan again not empty: exit 1.
5. `node scripts/record.ts fincheck`: no drift.

**Cutover:** a last run; the old app retired; `oldSheet.ts`, the old seed, legacy ids, `--wipe` deleted; `FIN_PRE_LIVE` false.

## Budgets
- **Rows:** steady use ~30 written a day; an op ~8 rows.
  `finlog` reads ≤ 101 rows (a `who` / `type` look ≤ 2,000); the nightly check reads them twice.
- **Load** (`app/scripts/load-budget.ts`): /money's first-load JS ≤ 107 KB gz (104.3 on 12-07), CSS ≤ 21, a fresh container ≤ 300 KB;
  the island's first load carries none of お金 (`deps.test.ts`); bank lines' code is the desk's chunk. CI's
  Node 24 gzips ~0.4 % larger: check with `npx node@24 scripts/load-budget.ts`.

## Tests
- Contract and logic: `contract/fin*.test.ts`, `bank*.test.ts` (every memo shape), `table.test.ts`, `sources/*.test.ts` (made-up rows), `guest.test.ts`,
  `cleanOrder.test.ts`, `lib/finance/*.test.ts`, `store/demo/fin.test.ts`.
- UI logic: `components/finance/*.test.ts`, `desk/*.test.ts` (filters, batches, the grid, export, the store, the
  import's staging, the Bank tab), `service-worker/money.test.ts`.
- Relay: `relay/test/finance.test.ts` (gate, audience, write rules, fin_log, pairing, check, reset),
  `finlog.test.ts` (each write path, `g`, paging, read guards, drifts), `finSources.test.ts`, `metrics-kept.test.ts`.
- e2e: `e2e/money.spec.ts` (the island sheet), `money-app.spec.ts`, `money-sw.spec.ts`; the desk at 1440×900 on a
  seeded record of made-up money (`e2e/moneyDesk.ts`): `money-desk*.spec.ts`, `money-history.spec.ts`; WebKit for
  the sheets.
- Real iPhone only: Add to Home Screen takes お金's manifest and icon; the app stays in scope.

## Limits and follow-ups
- Till the go-live the record is rebuilt from the old app ([Sources](#sources)).
- The balance's two wordings (Words, above) share one arithmetic (`lib/finance/balance.ts`).
