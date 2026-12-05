# お金: the shared money

The couple's shared expenses, A and B only: entries, recurring costs and one config on the record, a phone page (the
island's sheet and its own home-screen app at `/money/`, in the device's language: Japanese) and a desk page (`/money/`
on a wide window, in English). Ported from the old shared-expense app; the record is the money's only copy (the old
app's state carried over once, then never touched). The contract is
`app/src/lib/contract/finance.ts` (bounds, checks, split, balance) and `contract/finSlot.ts` (types, slots, ids: the
part `contract/record.ts` needs, kept out of the first load); the phones' logic `app/src/lib/finance/`; the UI
`app/src/lib/components/finance/`; the relay's half `relay/src/finance.ts` ([backend](backend.md) for the record).

**Words** (one spelling a term). The phone's Japanese: the share is **負担** (あなたの負担 n%; 分担 only names the
form's split control); the payer **支払った人** (a recurring cost's **支払う人**); **キー**, never 鍵; **ペアリングコード**
(コード after it on the same screen); a device **この端末**; the balance from the viewer's side (うめからもらう分 /
うめに払う分). The desk's English (US, sentence case): **Expense**, **Settlement** (the act **Settle up**), **Memo**, **Paid by**,
**Split** (`payer : other`), **Balance**, neutral: "うめ owes ウェイ ¥1,200" / "All settled up" (`desk/labels.ts
balanceLine`) in its header, History and previews, its Balance column signed from A's side; **Entries**, **Recurring**,
**Import**, **Personal**, **Settings**, **History** (its tabs), **Deleted**, **Undo**, **Not sent (n)** with **Retry**, **Live** /
**Offline**, **This session only**, **Forget**, **Pairing code**, **Members only**. Names (ウェイ, うめ), categories and memos
stay as they are. The phone's copy is `i18n/money.*.json`; the desk's is English in its components; the parts both
show (`desk/labels.ts` field names and values, `history.ts` lines) speak the app's language (`finance/lang.ts jaEn`).

## The record
Four event types, a slot per id, the latest op kept as any slot. Who reads each is ONE table
(`contract/finSlot.ts FIN_AUDIENCE`), every rule follows it (below):

| type | data | audience |
|---|---|---|
| `fin_e` | an entry `{id, k: 'x'·'s', d, amt, payer, ps, desc, cat, del?}`: `k` fixed; an expense ±1…1億, never 0 (negative: a refund), a settlement 1…1億; ids a UUID, `<tpl>#YYYY-MM`, or carried over (opaque) | A, B |
| `fin_t` | a recurring cost `{id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?}` | A, B |
| `fin_c` | the config `{id: 'cfg', cats, split: {A, B}, notes}` | A, B |
| `fin_b` | a bank line (`contract/finBank.ts`): facts `{id: '<P>:'+key, acct, d, yen, bal, memo, gone?}`, then its owner's decision: `x` (the entry it is), or `v` `'p'` personal (`cat?`) / `'n'` not spending; neither: pending; `note?` | its owner |

- **Relations:** a line's `x` names a live entry whose sign and payer agree (`finBank.ts linkAgrees`: out → the
  owner's expense or settlement paid; in → the owner's refund or the other's settlement); what it means (shared,
  refund, settlement) is read from that entry, never stored. An entry is linked by at most one live line (the desk
  before a commit; drift: nightly fincheck). Keys and statement rules: `contract/bankKey.ts` ([import](#the-desks-import)).
- **Audience applied:** `rowsFor` and `hiddenFrom` for everyone (a member never gets another's line); snapshots:
  none an owner row, but `kinds: 'bank'` (the caller's, read by person); `finlog` shows owner types only `<me>:…`;
  an owner-only write tells only that person's devices (`room.notify` `to`).
- **Write rules** (`store.ts finRefusal`, in keep's transaction): a line's id prefix is the sender; `acct`, `d`, `yen`
  never change (memo, bal, gone may); `x` checked as above; `fin_e.k` never changes. An old phone's `fin_x` is
  `bad_request` (dropped from its queue). Rows of an older import may still carry `imp` (read, never taken).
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
  the sender or `imp`); `g` a desk group's first event id or an import's run (`fin_import {run}`), else null.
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
One screen in two places (`components/finance/MoneyView.svelte`): the old app's (`LedgerScreen` and its sheets),
screen for screen: its layout, wording (`i18n/money.ja.json`), system font stack, sizes and glyphs (`FinIcon.svelte`)
and its 🐼 / 🐻 marks for A / B, in its own colours, with fitness's spacing and chrome (the
island's ✕, toasts). Stylesheet `components/finance/fin.css`.
- **The band** (sticky, `Header.svelte`): the balance from the viewer's side (「うめに払う分」 / 「うめからもらう分」,
  or 精算ずみ; the heading's `aria-label` the sentence), ↻, ⚙ (お金's 設定), in the island its ✕ (hidden while a
  sheet is up: one ✕ on screen). No settle button, as in the old app: a settlement is recorded on the desk (精算,
  or 取り込み's 精算 kind); a recorded one opens as 精算を編集.
- **アクセントカラー** (設定's first field, the old app's swatches, order and names: 藍 (default) · 松葉 · 青緑 · 紫根 ·
  焦茶; hint 「この端末だけの設定です。」): applied at once, kept per device
  in localStorage `island.money.accent` (`accent.svelte.ts`; the island's sheet and a /money tab share it, the home-screen
  app has its own), set as `data-fin-accent` on each `.fin` root and the desk's. It restyles お金 only (phone and desk).
- **The page:** 支出を追加, the offline notice, ‹ month › (› stops at this month), the summary (支出; ひとりあたり as a
  meter, 支払い toggled per device; カテゴリー別, a donut of ≤ 6 slices), 定期の支出 (the month's unrecorded costs, 未記録
  with a tick: one tap, or the form when the amount varies; then the recorded), then a section a day. A row: title, 🐼 / 🐻 · category · the viewer's share when uneven, its 🗑; a queued row says 保存中… and offers
  neither. Then 削除ずみ・N件 (closed; 元に戻す).
- **The donut** (`donutSlices`): past 6 categories the smallest fold into その他 (one so named joins it, never twice).
- **Sheets** (one at a time, each its own chunk, the old app's frame `FinSheet` on ui/Sheet's paper, one ✕ each): the
  entry form (金額 → メモ → カテゴリー → 支払った人 → 日付 → 分担: 半分ずつ · カスタム, a 5 % slider and the yen
  breakdown; segmented options 44 px); a delete's confirmation; 設定 (定期の支出 N件を管理,
  変更履歴, the categories, default shares (あなた for the viewer) and presets as read-only text: edited on the desk;
  in the island ホームに追加; in the /money app ほかの端末をつなぐ (the
  code only) and この端末を外す); 定期の支出; a cost's form (名前, 金額 任意, カテゴリー, 支払う人, 毎月の日付, 分担;
  months and from / to ride along, said only on a cost that has months). A form with typed input asks
  「入力した内容を破棄しますか？」 before ✕, Esc or the backdrop drops it; a closed sheet returns focus.
- **Deletes** ask first and are restored from 削除ずみ (元に戻す scrolls to the row), never a snackbar. Each write is
  a toast (a refusal 保存できませんでした) over the footer. A cost's edit over one another device deleted is refused, said.
- **Speed:** 支出を追加 focuses a hidden field in the tap, then 金額 (iOS raises the keyboard only for a focus in a
  tap). Rows keep their objects across folds (`entryKeeper`): one row redrawn a save.
- Logic: `view.ts`, `entryDraft.ts` (one entry as typed, phone form and desk dialog alike), `source.ts` (the one way
  money is written, from the row as it is at the write); state `lib/finance/fold.ts` (rows, then this phone's queue).

Tokens: the old app's palette, values in `fin-palette.css` (`.fin`, fin.css, the desk's `.fin-palette`): `--bg` ·
`--surface` · `--sunken`, `--line` · `--line-input`, `--ink`…`--ink-4`, `--accent` (a preset's) · `--danger`,
`--series-1…6` in its order; fitness's spacing (`--side`, 48px title bar, rows 44–52 with the dashed stitch).
Every text on its ground holds 4.5:1 and every control edge or accent glyph 3:1, for each preset
(`components/finance/fin.test.ts`), on the phone and on the desk.

### In the island
A member's menu tile お金 (ほか: 結婚式 · ボット · お金, a がま口 line icon; `ui-state/menuGrid.ts`) opens
`MoneySheet.svelte` full height, a lazy chunk (`fin.*`: carried by the island's worker once used, never precached;
`open.svelte.ts`). It reads the week store's snapshot (a member's carries the `fin_*` rows) and writes through the
island's queue (`island.svelte.ts`). ホームに追加 explains the three Safari steps and mints a `paircode`.

## The /money app
`/money/` (`routes/money`, `components/finance/MoneyApp.svelte`): bare like /gym (no app shell, island or three.js),
its own shell (build-pages/money/index.html, `scripts/headers.ts`), manifest (`static/money/manifest.webmanifest`:
scope and start_url `/money/`, name お金; the old app's white ¥ on blue, 180 as apple-touch-icon, 192 · 512 any and
maskable; theme and background `#f7f5f2`, the old app's ground, as is the page's theme-color) and service worker.
System fonts only. Wider than 900 px it is [the desktop](#the-desktop). Its shell paints a static band and 支出を追加
(`skeleton.ts`, no layout shift) first; a first launch says it's loading till its first read.
- **Worker** (`service-worker/money.ts`, `service-worker.js?entry=money`, scope `/money/`, cache `island-money-<version>`):
  precaches money/precache.json alone, never `/api`. A launch is this version's cached shell at once; its update
  check installs a deploy in the background (unchanged hashed files copied); activate keeps the old cache while a
  page open then is (`HELD_KEY`). The desk online (`island-money-desk`) gets the network's page: a reload is the
  deployed build (`moneyNav`).
- **Pairing** (`MoneyPair.svelte`): the 8-letter ペアリングコード from a paired phone's お金 → 設定 (`pairredeem`), or
  the key pasted (`whoami`); the guest's: メンバー専用 (who may use it, 島に戻る). A paired app mints codes for another device (ほかの端末をつなぐ).
- **Data** (`standalone.svelte.ts`): `snapshot {kinds: 'fin'}` paged, then polled `since` (≥ 30 s apart on return),
  kept in IndexedDB `island-money` (`moneyCache.ts`; a poll with nothing new writes only its cursor); writes through
  `sync/queue.ts`, so an offline add waits (保存中…) and goes when back; a refused one is said.
- **The key** (`pair.ts`, one model for the phone and desk views): `moneyKey()` is this tab's (sessionStorage, the
  desk's このセッションだけ), else the device's unless /money let go of it (`island.moneyOff`). `keepKey` stores a
  redeemed key through `sync/storeKey.ts` (setKey's drop set); another person's island key in a browser tab is
  replaced only on a confirm (`fin.pair.replaceAsk`), refused: nothing kept (`kept`), on both views.
- **この端末を外す** / the desk's 忘れる (`letGo`): drops the queued and acked `fin_*` ops, the copy and the tab's key.
  In the home-screen app (its own storage) the key, `me`, live outbox and any island snapshot go too; in a browser tab
  those stay (the island stays signed in) and /money lets go (`moneyOff`). The worker's cache stays (public files only).
- `?demo` (test mode only): made-up rows (`store/demo/fin.ts`), `&as=G` the refusal.

## The desktop
お金の管理, titled Money (`components/finance/desk/`, its own chunk; `DeskApp.svelte`, `deskStore.svelte.ts`): members,
mouse and keyboard, online only (Not sent with Retry: the same event ids).
- **English** while wide (`routes/money`), the device's language when narrow.
- **Layout (Sheets'):** one top bar (Money and the balance, the biggest words; on Entries Undo, Add expense,
  Settle up, Export, Edit; This computer at the right), on Entries a second line of filters (ticked rows' bulk controls in
  their place: Category, Paid by, Split % (never the type: `k` is fixed); a select previews on a click, by
  keys on Enter); the formula bar; the grid; the views as sheet tabs.
- **記録** (`EntryTable.svelte`): windowed (`GRID_ROW_H` 28, the import's too), sortable, running
  balances (A's side: the Balance title says the sign), totals; filters in the URL (`filters.ts`). No Type or History
  column (a settlement tagged in Memo; Status only with Show deleted: `gridCols`); fits 1024. A frozen head (letters
  over titles; edges resize), a gutter (tick, row number, ⏲ History on hover / the cursor's row). The cursor cell
  focused on mount; ticked rows hide it.
- **View only** (the default, per tab, never saved): Edit / ⌘E (an accent line, Editing) opens cells to changes;
  Done editing, ⌘E or 10 min idle ends it (an open cell saved). In view a key, double-click, paste, Delete or ⌘D only
  hints; no new-row line, ticks or fill handle. Import, dialogs, 定期, 設定 write either way; ⌘Z undoes all but a
  grid's batch (`gridBatch`).
- **Formula bar:** the name box (`F12`, `B3:F12`) and the cell's `cellText`, edited through the same `cellWrite` /
  commit (a refused value keeps it); a toolbar, tab or top-row press drops the draft (WebKit: `pressed`).
  **Fill handle:** dragged down, the block repeated below, previewed. `Sum ¥n` skips deleted rows.
- **Spreadsheet** (`grid*.ts`, `GridPreview.svelte`): a value reads as typed (full-width, `2026/1/3`); refused, the
  editor stays with why. Many cells: ONE batch, previewed (rows, balance, each bad cell with a box to fix). Read
  only: 状態, 残高, a settlement's split. Copies: YYYY-MM-DD, plain yen, the payer's exact `33.33%` (shown
  `payer : other`; sorted so). A paste adds no rows (the export's block refused: Import it); the new-row
  line is sent with an amount, on Enter or leaving.
- **Batches** (`batches.ts`): slot ops as ONE `events` group, all or none; a bulk change previews count and balance;
  a delete needs "delete" typed; a row changed since is planned again. ⌘Z (50 deep): the inverse, changed slots
  skipped.
- **履歴:** a row's (the cursor on its memo first), cost's or the config's `finlog` in a drawer, ISO times.
  **Add / Settle up** (`EntryDialog`): Amount ¥ | Memo, Date | Paid by (From → To), Category | Split, Cancel | Save.
  **定期:** every field, a 12-month grid (a due amount records in a click); **設定:** categories, default split,
  frequent memos (forward only), アクセントカラー. Export: CSV, TSV, XLSX.
- **The key:** [the /money app's](#the-money-app). The badge: Live only while the record is reached.
- **Personal** (`PersonalPanel.svelte`, `personal.ts`; the member's own lines): personal lines (All lines: each
  with what it is), a month's personal by category beside my share of shared, a category in its Edit, Make shared /
  Make personal (one group). **IDs:** History shows an entry's id and bank line; Show IDs a column; export Bank line.
- **Look:** the phone's plain look: `--f-sans` 13–14px, tabular figures, 1px
  lines, flat 28px controls (fields `--input-h` 32), 4px corners, one filled button; the kit via tokens on `.desk`. Colours `fin-palette.css`, tokens only
  (`fin.test.ts`): text 4.5:1, edges `--ink-4` 3:1; money's direction never a hue.

Keys: Sheets', ⌥Enter the row's History, ⌘⇧S sort by it, ⌘E Edit; `?` lists them (✎: Edit only).

## The desk's import
取り込み (`desk/ImportPanel.svelte`, lazy; reading `contract/statement.ts`): a CSV / TSV dropped or pasted, read in the
browser only, UTF-8 or Shift_JIS. Formats (guessed): the bank's statement (Sony's `FutsuRireki.csv`), お金's export,
or a table mapped by hand (kept per header on this device); the last two stage rows as entries (`importStage.ts`).
- **A statement** (`BankImport.svelte`, `bankStage.ts`): each line keyed (`contract/bankKey.ts`: `<P>:` + UUID v5 of
  `acct|d|yen|n`, never the 摘要), the balances chained (a break: nothing from that line on; no balance column: a
  note), then a state: **decided** (sends nothing; a memo or balance the bank changed: the line alone), **new**,
  **pending**, **differs** (its entry deleted or of other yen), **missing** (stored inside the file's dates, not in it:
  gone on commit), **can't import**.
- **Review** (to review = new, pending, differs): **Include** on is shared, off personal (money in: not spending); a
  click or Space toggles, ↑/↓, Shift-click a range, presets 80 : 20 · 100 : 0 · 50 : 50 (keys 1-3, the line included),
  the default split kept per device (`island.money.importSplit`).
- **Suggestions**, never sent till Import: a settlement of the same yen ±3 days (B's transfer with none: Record
  settlement from うめ); a recurring month ±5 days (unrecorded: Record <cost> for <month>, its instance id); a look-alike
  (an entry of mine, no line, same yen ±3 days); a refund (approval number or merchant, ≤ the debit, ≤ 60 days: a
  negative entry at its split); else the merchant's last decision (`merchantKey`). New entry overrides a link.
- **Commit:** one run, groups `run-<ts>-<i>` of ≤ 256 ops, a line's entry and line never split; the confirm counts
  shared, personal, not spending, updated, gone. **Undo import** reads `finlog {run}` and puts every slot back that
  still holds the run's (entries deleted, lines pending).

## History
`components/finance/history.ts` (pure): a change a row, fields before → after, no-ops hidden; a batch (`g`) one line
(一括変更 n件, 消去 n件 (a range's Delete), 取り消し `dku…` (⌘Z; 元に戻す: a delete undone, the old app's word), 移行 n件 (who `imp`: the admin's import and the carried-over rows, `sync-…`), 取り込み n件・除外 m件); 30 lines a page, a batch never cut.
- One pager (`history.svelte.ts FeedPager`, `finlogPage`) for the three views; a batch opens (▸ / ▾).
- **Desk** 変更履歴 (`desk/HistoryPanel.svelte`, lazy): the balance moved (Balance: うめ owes ウェイ ¥200), ISO times; filters `who`, `type`, month;
  CSV (toCsv), waiting out `busy`.
- **Phone** 設定 → 変更履歴, an entry's 履歴 (`HistorySheet.svelte`): online only, no badges.
- `budget`: a calm note; a row's own 履歴 still reads. Never the guest's.

## API
On `/api` (members; the guest `forbidden`):

| `action` | Request | Reply |
|---|---|---|
| `event` / `events` | `fin_e` · `fin_t` · `fin_c` · `fin_b` ops | as any op |
| `snapshot` | `kinds: 'fin'` · `'bank'`, `since?`, `page?`, `after?` | `{ok, me, now, rev, rows: {metrics: [], events}, next?}`: that kind's rows only |
| `finlog` | `id?`, `type?`, `who?` (`'A'`·`'B'`·`'imp'`), `g?`, `after?` (a `seq`), `desc?`, `limit?` (≤ 100, 100) | `{ok, rows: [[seq, at, who, type, id, before, after, g]], next?}` |
| `paircode` | | `{ok, code: 'ABCD-EFGH', exp}`; `busy` with 3 live |
| `pairredeem` | `code` (no key) | `{ok, me, key}`, or `forbidden` `code` (wrong, used, expired), `busy` |
| `/admin` `fin_import` | `rows`, `dry?`, `run?` ([Import](#import); a `sync` is `bad_request`) | counts |

A full money snapshot reads by `events_type_person`, a poll by `events_at`. **`finlog`** (`finance.ts history`): by
`seq` past `after`, `g` the 8th element; read on while `next`. `id` always served; else `budget` past the read budget;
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
`/health/log`'s `finDrift` (slots drifted; 1 for the digest alone): the `alert` issue (health.yml); their names only in
`record.ts fincheck`. A digest drift is sticky: the head stays where it was, so every night drifts (the alert stays
open) until the log is put back or, once looked into (`npm run logs`, a dump's `verify-dump`), the admin's
`record.ts fincheck ack` takes the log as it is (the new head stored; a slot's drift is never acked, it clears when
the slot or the log is fixed). `verify-dump` checks a backup's money offline: fin_log present beside money rows, no
longer than the live one, and its SHA-256 up to the dump's `finHead.seq` that head's.

## Import
`node scripts/record.ts fin-import [dry] <file.json>` (from `relay/`, the admin's keys; the old app's rows): a JSON
array of `{type, data}`, each a members' contract payload (`fin_e` · `fin_t` · `fin_c`; never `imp` or `fin_b`).
- Checked locally first: one bad row and nothing is sent. Sent 200 rows a signed `fin_import` (refused `budget` past
  50 % of the day's rows written: run it early in the UTC day).
- Idempotent by id (event id `fin-imp-<slot>`, which no phone may send): a re-run is all duplicates, a slot a phone
  wrote never written over. Prints counts and the file's balance per person; the log keeps counts.

## The rebuild
`node scripts/fin-rebuild.ts dry|run <statement.csv> <confirm.json>` (from `relay/`, A's key; plan:
`scripts/finRebuild.ts`): reads the money as A, plans entries without `imp`, the config without `rules`, a `fin_b`
each line linked by (1) the old desk import's seed id, (2) the one entry of that date and yen, (3) confirm.json's
`pairs`; its `cash` entries unlinked; up to `cutoff` an unlinked debit personal, a Visa refund of a shared debit held,
a credit from B (`fromB`) blocking, other credits not spending; later pending. Parity blocks the run (balance, months
to the yen, every A-paid entry linked once or cash, links' yen / sign / payer, templates). Sent as ordinary groups
`run-rebuild-<stamp>-<i>`; unchanged slots send nothing (a run again is empty); then `record.ts fincheck`.

## Budgets
- **Rows:** steady use ~30 written a day; an op ~8 rows (the rebuild ~1,400 ops ≈ 11k of the account's 100k).
  `finlog` reads ≤ 101 rows (a `who` / `type` look ≤ 2,000); the nightly check reads them twice.
- **Load** (`app/scripts/load-budget.ts`): /money's first-load JS ≤ 107 KB gz (104.5 on 12-05; 146 with the island's
  figures, log, copy), CSS ≤ 21, a fresh container ≤ 300 KB;
  the island's first load carries none of お金 (`deps.test.ts`); bank lines' code stays in the desk's chunk. CI's
  Node 24 gzips ~0.4 % larger: check with `npx node@24 scripts/load-budget.ts`.

## Tests
- Contract and logic: `contract/finance.test.ts`, `finBank.test.ts`, `bankKey.test.ts`, `guest.test.ts`,
  `cleanOrder.test.ts`, `lib/finance/*.test.ts`, `store/demo/fin.test.ts`.
- UI logic: `components/finance/*.test.ts`, `desk/*.test.ts` (filters, batches, the grid, export, the store, the
  import's parsing and staging), `service-worker/money.test.ts`.
- Relay: `relay/test/finance.test.ts` (gate, audience, write rules, fin_log, pairing, check, import),
  `finlog.test.ts` (each write path, `g`, paging, read guards, drifts), `finRebuild.test.ts`, `metrics-kept.test.ts`,
  `relay/scripts/smoke.ts`.
- e2e: `e2e/money.spec.ts` (the island sheet), `money-app.spec.ts`, `money-sw.spec.ts`; the desk at 1440×900 on a
  seeded record of made-up money (`e2e/moneyDesk.ts`): `money-desk*.spec.ts`, `money-history.spec.ts`; WebKit for
  the sheets.
- Needs the real iPhone: Add to Home Screen taking お金's manifest and icon, the app staying in its scope.

## Limits and follow-ups
- The record is the money's only copy; the old app stays running (reconciled with the read-only diff
  tools, outside the repo). **Keys** per person: a lost device costs that member's key rotation.
- The balance's two wordings (Words, above) share one arithmetic (`lib/finance/balance.ts`).
