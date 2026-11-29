# お金: the shared money

The couple's shared expenses, A and B only: entries, recurring costs and one config on the record, a phone page (the
island's sheet and its own home-screen app at `/money/`) and a desk page (`/money/` on a wide window). Ported from the
old shared-expense app, whose Google Sheet stays the system of record during the proof of concept: a one-way sync, run
by hand, copies it into the record ([Sync from the Sheet](#sync-from-the-sheet)). The contract is
`app/src/lib/contract/finance.ts` (bounds, checks, split, balance) and `contract/finSlot.ts` (types, slots, ids: the
part `contract/record.ts` needs, kept out of the first load); the phones' logic `app/src/lib/finance/`; the UI
`app/src/lib/components/finance/`; the relay's half `relay/src/finance.ts` ([backend](backend.md) for the record).

## The record
Three event types, a slot per id, the latest op kept as any slot:

| type | data | slot |
|---|---|---|
| `fin_e` | an entry `{id, k: 'x'·'s', d, amt, payer, ps, desc, cat, del?, imp?}` | `fin_e\|<id>` |
| `fin_t` | a recurring cost `{id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?}` | `fin_t\|<id>` |
| `fin_c` | the config `{id: 'cfg', cats, split: {A, B}, notes}` | `fin_c\|cfg` |

- **Money:** integer yen, 1…1億. A share `ps` is the payer's own, integer basis points (10,000 = 100 %), so the other
  owes the rest; a settlement (`k` 's') is share 0 and no special case. `finSplit` rounds as the old app did
  (`Math.round(amt × ps / 10000)` on the double, the other the rest), so a moved row keeps its yen to the one. The
  balance (`finNet`) is all time, from A's side, every live entry incl. settlements; spend figures are expenses only.
- **Soft delete:** `del` (ms) set by an edit, cleared by the next; never a removal, so `contract/tomb.ts` neither prunes
  a `fin_*` row nor drops a late op on one. Rows are kept for good.
- **Recurring:** a template declares, never schedules: each month's entry is recorded by someone under
  `<template id>#YYYY-MM` (`finInstanceId`; template ids have no `#`), so two phones' taps are one entry and a month
  stays recorded, deleted or not. Stopping sets `to`; 完全に削除 sets the template's `del`.
- **Config:** categories, each person's default share as the payer (independent: only the payer's is read), note
  presets; forward only: a change never rewrites a past entry. Before any write: `FIN_CFG_DEFAULT` (even).
- **`imp`:** the import's mark, set only by the relay's `fin_import`; a phone's op carrying it is `bad_request`, a
  phone's edit of an imported entry keeps it. Texts are cleaned (`finClean`) then checked (`finValid`, called from
  `contract/shopCheck.ts validEvent`, the relay's whole check) as any op.
- **`fin_log`:** append-only `(seq, at, who, type, id, before, after, g)`, a row per op that changes its slot (`who`
  the sender or `imp`); `g` a desk group's first event id or an import's / sync's run (`fin_import {run}`), else null.
  Never changed (`FIN_LOG_TOUCH`). Dumped; `load` by `seq` (a clash skipped: `fin_clash`). Indexes `fin_log_id`,
  partial `fin_log_g`.

## Members only
The guest (`KEY_C`) never reads, writes or hears of the money, at two layers:
1. **The gate** (`relay/src/storeRoute.ts finGate`): a guest's body naming a `fin_*` type, `kinds: 'fin'`, `finlog`
   or `paircode` is refused `forbidden` (`members only`) in the Worker before the record parses it; JSON escapes
   match too.
2. **The record** (`contract/guest.ts membersOnly`, every type named `fin_*`): `guestMayWrite` false, `rowsFor` drops
   the rows from the guest's snapshots and deltas, a money-only write tells the room `guest: false` (no `changed`),
   no share kind reads them; the guest's op is refused before its id is looked up, and its snapshot pages skip the
   rows in the read (`storeRows.ts rowsPage` `hide`). `contract/guest.test.ts` enumerates every `fin_*` type.

The UI follows: no お金 tile for the guest; /money and the desk say 「メンバー専用」 and ask nothing of the money (the
desk offers a member's pairing code).
**Logs** are counts only, never an amount, description or category (`fin.check`, `fin.import`, `fin.pair` in
`contract/logRelay.ts`; `req` `why: 'fin'` for a gated guest). **Nothing real in the repo** (it's public): demo rows
are made up (`store/demo/fin.ts`), import files and Sheet secrets stay on the owner's Mac, figures never in a commit.
**Keys are per person:** a pairing code returns that member's own key (`KEY_A` / `KEY_B`), by the owner's choice over
per-device tokens; a lost device means rotating that member's key ([runbook §3](ops/runbook.md#3-rotate-a-key)).

## The phone
One screen in two places (`components/finance/MoneyView.svelte`): the old app's (`LedgerScreen` and its sheets),
screen for screen: its layout, wording (`i18n/money.ja.json`), system font stack, sizes and glyphs (`FinIcon.svelte`)
and its 🐼 / 🐻 marks for A / B, in its own colours (the owner's call), with fitness's spacing and chrome (the
island's ✕, toasts). Stylesheet `components/finance/fin.css`.
- **The band** (sticky, `Header.svelte`): the balance from the viewer's side (「うめに払う分」 / 「うめからもらう分」,
  or 精算ずみ; the heading's `aria-label` the sentence), ↻, ⚙ (お金's 設定), in the island its ✕ (hidden while a
  sheet is up: one ✕ on screen). No settle button, as in the old app: a settlement comes back as an entry (the sync,
  the desk's 取り込み, or its 精算); a recorded one opens as 精算を編集.
- **アクセントカラー** (設定's first field, the old app's swatches, order and names: 藍 (default) · 松葉 · 青緑 · 紫根 ·
  焦茶; hint 「この端末だけの設定です。」, its 「言語と同じく、」 dropped with the language): applied at once, kept per device
  in localStorage `island.money.accent` (`accent.svelte.ts`; the island's sheet and a /money tab share it, the home-screen
  app has its own), set as `data-fin-accent` on each `.fin` root and the desk's. It restyles お金 only (phone and desk).
- **The page:** 支出を追加, the offline notice, ‹ month › (› stops at this month), the summary (支出; ひとりあたり as a
  meter, 支払い toggled per device; カテゴリー別, a donut of ≤ 6 slices), 定期の支出 (the month's unrecorded costs, 未記録
  with a tick: one tap, or the form when the amount varies; then the recorded), then a section a day. A row: title, 🐼 / 🐻 · category · the viewer's share when uneven, its 🗑; a queued row says 保存中… and offers
  neither. Then 削除ずみ・N件 (closed; 元に戻す).
- **The donut** (`view.ts donutSlices`): past 6 categories the smallest fold into one その他; a category itself named
  その他 joins that fold, so the legend never lists the name twice.
- **Sheets** (one at a time, each its own chunk, the old app's frame `FinSheet` on ui/Sheet's paper): the entry form
  (金額 → メモ → カテゴリー → 支払った人 → 日付 → 分担: 半分ずつ · カスタム, a 5 % slider with 「あなたが全額 · 半分 ·
  うめが全額」 and the yen breakdown); a delete's confirmation; 設定 (定期の支出 N件を管理, the categories, default
  splits and presets read-only: edited on the desk; ホームに追加; in the /money app この端末を外す); 定期の支出; a cost's
  form (名前, 金額 任意, カテゴリー, 支払った人, 毎月の日付, 分担; months and from / to ride along). A form with typed
  input asks 「入力した内容を破棄しますか？」 before ✕, Esc or the backdrop drops it; a closed sheet returns focus.
- **Deletes** ask first (the old app's confirmation) and are restored from 削除ずみ, never a 取り消す snackbar. Each
  write is a toast (追加しました, 保存しました, 削除しました, 元に戻しました, 停止しました; a refusal 保存できませんでした).
- Left out of the old app's 設定: あなたは, 言語, the Sheet link, compaction.
- Logic: `components/finance/view.ts`, `entryDraft.ts` (one entry as typed, the phone's form and the desk's dialog
  alike: defaults, the payer's share, what a save refuses, the fin_e), `source.ts` (the one way the money is written); state `lib/finance/fold.ts`
  (rows, then this phone's queue, folded by `ledger.ts`).

| The old app's token | お金 (`fin-palette.css`: `.fin`, fin.css, and the desk's `.fin-palette`) |
|---|---|
| `--bg` (page, band) / `--surface` (cards, rows, sheets) / `--sunken` | the old app's: `#f7f5f2` / `#ffffff` (`--f-surface`) / `#efeae3` |
| `--line` / `--line-input` | `#e4ded6` (also the row stitch's colour) / `#9a9186` |
| `--ink` / `--ink-2` / `--ink-3` / `--ink-4` | `#1c1a17` / `#57514a` / `#756c62` / `#8e8478` |
| `--accent` / `-hover` / `-wash`, `--accent-text` | the preset's (indigo `#3d4e8b` / `#313f73` / `#edeef7`), white text |
| `--danger` / `-hover`, `--danger-text` | `#a33a2e` / `#8d3025`, white text |
| `--series-1…6` | the old app's six, in its order: `#2a78d6` `#eb6834` `#1baf7a` `#eda100` `#e87ba4` `#008300` |
| spacing | fitness's: `--side`, 48px title bar, `--r-row` cards padded 12 / 14, rows 44–52 with the dashed stitch, 14px between blocks, 32px pills, small buttons with a 44px hit |
| fonts, sizes, weights, controls | the old app's |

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
System fonts only. Wider than 900 px it is [the desktop](#the-desktop).
- **Worker** (`service-worker/money.ts`, `service-worker.js?entry=money`, scope `/money/`, cache `island-money-<version>`):
  precaches the build's money/precache.json alone (never the island's ~3.6 MB), never stores `/api`. A launch is this version's
  cached shell at once; the navigation's update check installs a deploy in the background, copying unchanged hashed
  files from the older cache; activate keeps that older cache while a page open at the time is (`HELD_KEY`).
- **Pairing** (`MoneyPair.svelte`): the 8-letter code from the island's ホームに追加 (`pairredeem`), or the key pasted
  (`whoami`); the guest's: メンバー専用. A paired app mints codes for another phone too.
- **Data** (`standalone.svelte.ts`): `snapshot {kinds: 'fin'}` paged, then polled `since` (≥ 30 s apart on return),
  kept in IndexedDB `island-money` (`moneyCache.ts`; a poll with nothing new writes only its cursor); writes through
  `sync/queue.ts`, so an offline add waits (保存中…) and goes when back; a refused one is said.
- **この端末を外す** drops the queued and acked `fin_*` ops and the copy. In the home-screen app (its own storage) the
  key, `me`, live outbox and any island snapshot go too; in a browser tab sharing the island's storage those stay
  (clearing them would sign the island out) and only the page lets go (`island.moneyOff`). The worker's cache stays
  (public files only).
- `?demo` (test mode only): made-up rows (`store/demo/fin.ts`), `&as=G` the refusal.

## The desktop
お金の管理 (`components/finance/desk/`, its own chunk; `DeskApp.svelte`, `deskStore.svelte.ts`): members, mouse and
keyboard, online only (no queue: the record took a change, or 未送信 with 再送, the same event ids).
- **記録:** one virtualised table of every entry (`EntryTable.svelte`), sortable, each row's running balance (A's side),
  a totals row for the filtered set. Filters in the URL (`from`, `to`, `payer`, `cat`, `kind`, `q`, `del`, `sort`,
  `tab`: `filters.ts`).
- **Spreadsheet** (`grid*.ts`, `GridPreview.svelte`): a cursor and range as in Sheets. A value
  reads as typed (`readCell`, `money.ts parse*`, `cellEdit`: ￥１，２００, `2026/1/3`); refused, the
  editor stays with why. Many cells: ONE batch, previewed (rows, balance, each bad cell with a box to fix:
  nothing sent while one is; > 256 rows refused). Read only: 状態, 残高, a settlement's share. Copies: YYYY-MM-DD,
  plain yen, A's `60%` (exact: `33.33%`, so a paste or ⌘D never rounds a share). A paste adds no rows; the new-row line (today, me, my default share, newDraft's first category, as 追加) is sent
  once it has an amount, on Enter or leaving it; Esc drops.
- **Batches** (`batches.ts`): every change is slot ops (before, after) sent as ONE `events` group, all or none
  (≤ `GROUP_MAX`). A bulk change previews the count and the balance
  before → after; a delete needs 「削除」 typed; a row changed since is planned again (`stalePlan`). ⌘Z (50 deep) sends
  the inverse as another batch, skipping slots changed since; an added entry undone is deleted (`del`).
- **履歴:** a row's, a cost's or the config's `finlog` in a drawer (who, when, each field before → after), 30 a
  page (もっと見る). All of it: [History](#history).
- **精算** prefilled with who owes whom; **定期:** every template field and a 12-month grid (recorded, due, not
  scheduled; a due fixed amount records with a click); **設定:** categories, default shares, presets (forward only),
  アクセントカラー.
- **Export** of the rows in view: CSV (BOM, CRLF, formula-like cells as text), a TSV copy, XLSX (`xlsx.ts`,
  loaded on use).
- **The key** (`deskParts.ts`): このセッションだけ (sessionStorage only); 忘れる. No key, or the guest's: a member's
  pairing code; another person's island key replaced only on a confirm, else the tab's alone.
- **The badge:** ライブ only while the record is reached; a send that couldn't reach it: オフライン（未送信 n件）
  till a send or read gets through.
- **Words:** the phone's, one spelling a term; `formatYen`'s half-width ¥. dialogs centred; menus close on Esc, a press
  outside, a dialog.
- **Colours:** the phone's (`fin-palette.css`) in this device's アクセントカラー (`data-fin-accent` on `.desk`:
  `followAccent`). `--sunken` hover and waiting, the accent's wash a chosen row, its tint a range; `--danger` 削除 and
  refusals; money's direction never in a hue; control edges `--ink-4`.

| keys (`?` lists them; `/` search, ⌘Z undo) | |
|---|---|
| arrows, Home / End, PgUp / PgDn, ⌘ arrow | move (Shift, a drag, Shift-click: a range) |
| a key · Enter / F2 / double click | edit, replacing · keeping the value |
| Enter · Tab (Shift: back) · Esc | save, go down · right; drop |
| Delete | empty memos, categories (never a row) |
| ⌘C · ⌘V | the range as TSV · a TSV / CSV block at the cursor |
| ⌘D · ⌘Enter | fill down · the typed value into the range's column |

## The desk's import
取り込み (`components/finance/desk/ImportPanel.svelte`, lazy; logic its `importParse`, `importFormats`, `importRules`, `importStage`): a CSV / TSV pasted or
dropped, read in the browser only (never uploaded; nothing kept but the entries sent). UTF-8, else Shift_JIS converted,
else refused with why. Formats (guessed, changeable): お金's export (round trip), the old app's Sheet tabs (the payer
chosen; a settlements tab by its `payer` column), the bank's TSV (the old script's: 年月日, description, JPY, in, out,
balance, note), or any table with its columns mapped (remembered per header on this device).
- **Staging:** each row OK, 要確認 (why), 重複 (its id in the record, deleted too; the same id twice in the file; a live
  entry of the same date, yen and folded memo: 取り込む takes that one anyway) or スキップ (a rule, by hand, money in (always), a
  file's deleted row); a cell edits in place, the selection's 種別 / payer / share / category in bulk. Windowed like
  the table.
- **Ids:** the file's, else a UUID v5 of `date|description|debit|balance|n`, the old bank script's very ids: a statement
  imported again, by either, is 重複.
- **Amounts:** whole yen (full-width, ¥, 円, commas, `△`/`(…)` negatives); a real fraction or another currency 要確認.
- **Rules** (bank, or a table without a category column): ordered, first match; the row's text contains the pattern
  (folded: width, case, kana, dashes) and its yen within `min`…`max` → `own` (100 %), `share` (its share or the
  import's default), `settle` or `skip`, a category, a payer. No match: shared 未分類 at the default, flagged. Kept on
  the config (`fin_c.rules`, ≤ 200, pattern ≤ 60, members only, never in the repo); the phone ignores them, 設定 and the
  sync keep them.
- **Reconciliation:** the statement's debits = OK + スキップ + 重複 to the yen, nothing 要確認 (credits listed apart);
  the balance now → after.
- **Commit:** a preview, then the OK rows as batches of ≤ 256 (`dki…`, one group each, labelled `取り込み 2/3（256件）`
  when split), each on ⌘Z; 変更履歴 says 取り込み n件. The guest never sees the desk; the relay refuses its `fin_*`.

## History
`components/finance/history.ts` (pure): a change a row, fields before → after, no-ops hidden; a batch (`g`) one line
(一括変更 n件, 取り消し `dku…` (⌘Z; 元に戻す: a delete undone, the old app's word), Sheetから同期 n件 `sync-…`, 取り込み n件); 30 lines a page, a batch never cut.
- **Desk** 変更履歴 (`desk/HistoryPanel.svelte`, lazy): the balance moved, a batch opens; filters `who`, `type`, month;
  CSV (toCsv), waiting out `busy`.
- **Phone** 設定 → 変更履歴, an entry's 履歴 (`HistorySheet.svelte`): online only, no badges.
- `budget`: a calm note; a row's own 履歴 still reads. Never the guest's.

## API
On `/api` (members; the guest `forbidden`):

| `action` | Request | Reply |
|---|---|---|
| `event` / `events` | `fin_e` · `fin_t` · `fin_c` ops | as any op |
| `snapshot` | `kinds: 'fin'`, `since?`, `page?`, `after?` | `{ok, me, now, rev, rows: {metrics: [], events}, next?}`: the money's rows only |
| `finlog` | `id?`, `type?`, `who?` (`'A'`·`'B'`·`'imp'`), `g?`, `after?` (a `seq`), `desc?`, `limit?` (≤ 100, 100) | `{ok, rows: [[seq, at, who, type, id, before, after, g]], next?}` |
| `paircode` | | `{ok, code: 'ABCD-EFGH', exp}`; `busy` with 3 live |
| `pairredeem` | `code` (no key) | `{ok, me, key}`, or `forbidden` `code` (wrong, used, expired), `busy` |
| `/admin` `fin_import` | `rows`, `dry?`, `sync?` ([Import](#import), [sync](#sync-from-the-sheet)) | counts |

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
`fin_digest`): a past row changed, deleted or rolled back drifts, an append doesn't; then the new head, its 8 hex in
`fin.check` and the dump's `finHead`. A drift logs `fin.check` as an error (counts only) and sets `/health/log`'s
`finDrift` (slots drifted): the `alert` issue (health.yml); their names only in `record.ts fincheck`.

## Import
`node scripts/record.ts fin-import [dry] <file.json>` (from `relay/`, the admin's keys): a JSON array of `{type, data}`,
each a contract payload (no `imp`: the relay adds it).
```json
[{"type": "fin_c", "data": {"id": "cfg", "cats": ["Groceries"], "split": {"A": 8000, "B": 5000}, "notes": []}},
 {"type": "fin_e", "data": {"id": "…", "k": "x", "d": "2026-11-01", "amt": 1200, "payer": "A", "ps": 8000, "desc": "", "cat": "Groceries"}}]
```
- Checked locally first: one bad row and nothing is sent. Sent 200 rows a signed `fin_import` (optional: shed by the
  budget guards; refused `budget` past 50 % of the day's rows written: run it early in the UTC day).
- Idempotent by id (event id `fin-imp-<slot>`, which no phone may send): a re-run is all duplicates, and a slot a phone
  wrote is never written over. Prints counts and the file's balance per person; the log keeps counts.

## Sync from the Sheet
While the Sheet is the system of record, `relay/scripts/fin-sync.ts` copies it into the record on demand, by hand
from the owner's Mac (never a cron or launchd), output on that terminal only ([runbook §9](ops/runbook.md#fin-sync)).
```sh
cd relay; set -a; . ~/.config/island-fund/keys; set +a
node scripts/fin-sync.ts            # --dry (the default): the plan and the parity, nothing written
node scripts/fin-sync.ts --apply    # write the plan, then the parity again on the record re-read
```
Flags: `--force` (write over conflicts), `--p1 A|B` (whose the Sheet's p1 is; A), `--months` (every month's spend),
`--test` (the test relay).
- **Secrets** (read at run time, never printed, logged, written or cached; never in the repo): the app key
  `~/.config/island-fund/sf-app-key` (mode 600, or `SF_KEY_FILE`), the Apps Script URL (`VITE_SCRIPT_URL` in the old
  app's `.env`, or `SF_ENV_FILE`), the token and spreadsheet id it mints, the relay's keys.
- **Reading** (`scripts/finSheet.ts`, ported from the old app's `schema.js`, `sheets.js`, `ledgerState.js`,
  `money.js`, `balance.js`): one token mint, ONE `values:batchGet` of the five tabs (no write ever goes to Google). The
  tab is the payer; a blank share is even; an id repeated across tabs is reconciled as the old app does; every row it
  skips is listed by tab and row number only.
- **Mapping** (`scripts/finPlan.ts mapSheet`): an expense `k` 'x', a settlement 's'; instance ids kept; shares → bp
  (an inexact one listed and rounded); `deleted_at` → `del`; template blanks → `[]`, `2000-01`, null; the config's
  categories, splits and presets. A row the contract can't take is refused by place, never sent.
- **The plan** (`plan`, against the members' fin snapshot): each row **added**, **changed** (the slot's last writer was
  the import: event id `fin-imp-…`) or unchanged; a live record row the Sheet lacks is **deleted** (`del` = now). A
  slot a phone wrote last that the Sheet disagrees with, or a phone's row missing from the Sheet, is a **conflict**:
  listed by slot, written over only with `--force`.
- **Parity** (`parity`; planned state on a dry run, the record re-read after `--apply`): live rows per tab, each
  person's all-time balance the old app's way against `finNet` to the yen, each month's spend, the ids of any entry
  that differs. `--apply` exits non-zero unless it holds.
- **Writing:** `fin_import {sync: true, rows: [{type, data, base}]}` (`src/finance.ts syncRows`), 200 a request, the
  import's budget rule. A row is written only while its slot still holds the event id the plan saw (`base`), else
  `stale` (run again); an equal row is a duplicate. Entries keep `imp: 1`; each write is a fin_log row.

## Budgets
- **Rows:** steady use ~30 written a day; a 3,000-row import ~33k of the account's 100k (`fin_log_g` a row each).
  `finlog` reads ≤ 101 rows (a `who` / `type` look ≤ 2,000: no index, a row per op each); the nightly check
  reads them twice.
- **Load** (`app/scripts/load-budget.ts`): /money's first-load JS ≤ 147 KB gz, CSS
  ≤ 21, a fresh container ≤ 300 KB; the island's first load carries none of お金 (`contract/finance.ts` and
  `contract/logRelay.ts` stay off it: `deps.test.ts`). CI's Node 24 gzips ~0.4 % larger than a Mac's: check a cap with `npx node@24 scripts/load-budget.ts`.

## Tests
- Contract and logic: `contract/finance.test.ts`, `contract/guest.test.ts`, `contract/cleanOrder.test.ts` (a text
  cleaned twice is unchanged), `lib/finance/*.test.ts` (split, balance, recurring, ledger, fold, money: incl. what a
  Japanese keyboard types), `store/demo/fin.test.ts` (the made-up ledger never after `now`).
- UI logic: `components/finance/view.test.ts`, `history.test.ts`, `source.test.ts`, `standalone.svelte.test.ts`;
  `desk/*.test.ts` (filters, batches and inverses, the grid and TSV, CSV / XLSX, the store, the import's parsing and
  staging); `service-worker/money.test.ts`.
- Relay: `relay/test/finance.test.ts` (gate, membersOnly, fin_log, pairing, check, import, sync upsert),
  `relay/test/finlog.test.ts` (one row per write path, `g`, paging, the guest, the read guards on a 50k log, drifts,
  clashes), `metrics-kept.test.ts` (FIN_LOG_TOUCH),
  `relay/test/finSync.test.ts` (synthetic rows only: the old app's cases, mapping, plan, parity, mocked Google),
  `relay/scripts/smoke.ts` (a member's entry and snapshot on the test relay).
- e2e: `e2e/money.spec.ts` (the island sheet), `money-app.spec.ts` (/money, pairing), `money-sw.spec.ts` (its worker
  offline); the desk at 1440×900 on a seeded record of made-up money (`e2e/moneyDesk.ts`: the seed, the locators,
  `backLater`): `money-desk.spec.ts` (the table, filters, keys, export, the guest), `money-desk-grid.spec.ts` (the
  spreadsheet), `money-desk-bulk.spec.ts` (bulk changes, ⌘Z, 履歴, 未送信 / 再送), `money-desk-panels.spec.ts` (定期,
  設定, the key, pairing), `money-history.spec.ts` (変更履歴, desk and phone), `money-desk-import.spec.ts` (取り込み);
  WebKit for the sheets.
- Needs the real iPhone: Add to Home Screen taking お金's manifest and icon, the app staying in its scope.

## Limits and follow-ups
- **Cutover:** the Sheet stays the record until the owner moves over; the sync's parity holding run after run is the
  precondition, then the sync retires and the record is the only copy.
- **Bank import** (phase 2) done: [the desk's import](#the-desks-import); the old local Python bank script is retired.
- **Keys:** per person, so a lost device costs that member's key rotation (all their devices re-pair).
- `desk/labels.ts balanceLine` stays the desk's own: a neutral 「うめがウェイに ¥1,200」, where the phone says it from the
  viewer's side (もらう分 / 払う分); the arithmetic is already one (`lib/finance/balance.ts`).
