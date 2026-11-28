# The shared money

The couple's shared expenses (ported from the old shared-expense app): entries, recurring templates and one config,
members only. The contract is `app/src/lib/contract/finance.ts` (types, bounds, the split and the balance); the
client's model `app/src/lib/finance/`. This page is the relay's half: `relay/src/finance.ts`, with
[backend](backend.md) for the record in general.

## The record
Three event types, each a slot per id (the latest op to arrive kept, as any slot):

| type | data | slot |
|---|---|---|
| `fin_e` | an entry: `{id, k: 'x'·'s', d, amt, payer, ps, desc, cat, del?, imp?}` (`ps` basis points, `amt` integer yen) | `fin_e\|<id>` |
| `fin_t` | a recurring template: `{id, desc, cat, payer, amt\|null, ps\|null, months, day, from, to\|null, del?}` | `fin_t\|<id>` |
| `fin_c` | the config: `{id: 'cfg', cats, split: {A, B}, notes}` | `fin_c\|cfg` |

- **Soft delete:** `del` (ms) set by an edit, cleared by the next; never the record's removal, so
  `contract/tomb.ts` neither prunes a `fin_*` row nor drops a late op on one (the rows are kept for good).
- **`imp`:** the import's mark, set only by `fin_import`. A phone's op carrying it is `bad_request`; a phone's edit of
  an imported entry keeps it (the relay carries it over from the stored row).
- Texts are cleaned (`finClean`) and checked (`finEntryOf`, `finTemplateOf`, `finConfigOf`) as any op is.

## Members only
The guest (`KEY_C`) never reads, writes or hears of the money, at two layers:
1. **The gate** (`relay/src/storeRoute.ts finGate`): a body with the guest's key that names a `fin_*` type, the
   money's snapshot, `finlog` or `paircode` is refused `forbidden` (`detail: 'members only'`) in the Worker, before the
   record parses it. JSON escapes are matched too, in the `key` member's name and value as in the rest (`keyGate`).
2. **The record** (`contract/guest.ts`): `membersOnly` (every type named `fin_*`) makes `guestMayWrite` false and
   `rowsFor` drop the rows from the guest's snapshots and deltas; a write of the money alone tells the room
   `guest: false`, so the guest's socket gets no `changed`; no share kind reads them. The guest's money op is refused
   before its id is looked up (no `duplicate` says a members' id exists), and its snapshot pages skip the money's rows
   in the read, so `next` is the last row it was sent (`storeRows.ts rowsPage` `hide`).

`contract/guest.test.ts` enumerates every `fin_*` type of `EVENT_TYPES`, so a type added later is covered.

## fin_log
Append-only: `(seq, at, who, type, id, before, after)`, a row per op kept (`who` the sender, `imp` for the import;
`before` the slot's data before, null for its first op), written in the op's transaction. Never pruned; in the
nightly encrypted dump and `record.ts dump` / `load` (by `seq`, idempotent). Its own index `fin_log_id`; none on
`events`.

## API
On `/api` (members; the guest `forbidden`):

| `action` | Request | Reply |
|---|---|---|
| `event` / `events` | `fin_e` · `fin_t` · `fin_c` ops | as any op |
| `snapshot` | `kinds: 'fin'`, with `since?`, `page?`, `after?` as the whole one | `{ok, me, now, rev, rows: {metrics: [], events}, next?}`: the money's rows only, no wallets or ledgers |
| `finlog` | `id?`, `type?`, `after?` (a `seq`), `desc?`, `limit?` (≤ 500, 100) | `{ok, rows: [[seq, at, who, type, id, before, after]], next?}` |
| `paircode` | | `{ok, code: 'ABCD-EFGH', exp}` |
| `pairredeem` | `code` (no key) | `{ok, me, key}`, or `forbidden` `code` (wrong, used or expired), `busy` |

A full money snapshot reads by `events_type_person`, a poll since a time by `events_at`.

## Pairing
A member mints a code (8 letters of 32: no 0 O 1 I), valid 5 minutes, once, bound to them; at most 3 live a member.
Stored only as a SHA-256 keyed with the members' keys (`fin_pair`, never dumped). A new device redeems it without a key
for that member's key. Redeems: 5 a minute per address (`CF-Connecting-IP`), shed in the Worker before the record
(`storeRoute.ts pairLimiter`, per isolate; every redeem of ≤ 512 bytes, key or none), then 30 code-shaped tries a minute
in all in the record (in memory; a redeem with a key or over 512 bytes is `bad_request` before this count, so no
key-holder can spend it and make pairing `busy` for the members); each
layer logs only its minute's first refusal (`req` `busy`, `fin.pair` `busy`). Other refusals log `fin.pair`.

## The nightly check
`fincheck`, a job of the 03:00 run (`relay/src/nightly.ts`): the live entries' count and the all-time balance
(`finNet`) from the slots, against fin_log's replay (each entry's last `after`). A drift logs `fin.check` as an
error and sets `/health/log`'s `finDrift`, which opens the `alert` issue (health.yml). By hand: `record.ts fincheck`
(its reply carries the balance; the terminal's only).

## Import
`node scripts/record.ts fin-import [dry] <file.json>` (from `relay/`, the admin's keys): the file is a JSON array of
`{type, data}`, `type` a `fin_*` type and `data` its contract payload (no `imp`: the relay adds it to entries).
```json
[{"type": "fin_c", "data": {"id": "cfg", "cats": ["Groceries"], "split": {"A": 8000, "B": 5000}, "notes": []}},
 {"type": "fin_e", "data": {"id": "…", "k": "x", "d": "2026-11-01", "amt": 1200, "payer": "A", "ps": 8000, "desc": "", "cat": "Groceries"}}]
```
- Checked locally first: one row the contract refuses and nothing is sent.
- Sent 200 rows a signed `fin_import` (an optional op: shed by the budget guards, never in `ESSENTIAL_OPS`), each
  chunk refused `budget` past 50 % of the day's rows written: run it early in the UTC day (~10 rows written a row).
- Idempotent by id (event id `fin-imp-<slot>`, which no phone may send: `bad_request`): a re-run is all duplicates,
  and a slot a phone has written is never written over. An id held by another type's row (a squat from before that
  rule) isn't a duplicate: the row is kept under `fin-imp-<slot>|<at>`.
- Prints counts and the file's balance per person on the terminal; the log keeps counts only (`fin.import`).
- The data file is never committed (the repo is public), nor its figures in a commit message.

## Sync from the Sheet
While the old app's Google Sheet is still the couple's system of record (the proof of concept), a one-way sync copies
it into the record on demand: `relay/scripts/fin-sync.ts`, run by hand from the owner's Mac (never a cron or launchd:
no recurring jobs on a Mac), output on that terminal only.
```sh
cd relay; set -a; . ~/.config/island-fund/keys; set +a
node scripts/fin-sync.ts            # --dry (the default): the plan and the parity, nothing written
node scripts/fin-sync.ts --apply    # write the plan, then the parity again on the record re-read
```
Flags: `--force` (conflicts written over too), `--p1 A|B` (whose the Sheet's p1 is; A by default, p2 the other),
`--months` (every month's spend, not only those that differ), `--test` (the test relay).
- **Reading, as the old app does** (`scripts/finSheet.ts`, ported from sharedfinances `schema.js`, `sheets.js`
  `loadAll`, `ledgerState.js` `reconcileById`, `sheetConfig.js`, `money.js`, `balance.js`): the app key
  (`~/.config/island-fund/sf-app-key`, mode 600) POSTed as text/plain to the Apps Script URL (`VITE_SCRIPT_URL` in the
  old app's `.env`) mints a token, then ONE `values:batchGet` of the five tabs (a GET: no write is ever sent to
  Google). The tab is the payer; a blank share is even; an id repeated across tabs is reconciled (live over dead, the
  first live, then the latest `deleted_at`); every row the old app counts (undecoded, undated, unattributed, hidden
  duplicates, refused templates) is listed by tab and row number only. The URL, key, token and spreadsheet id are read
  at run time and never printed, logged or written; nothing is cached on disk.
- **Mapping** (`scripts/finPlan.ts mapSheet`): an expense `k` 'x', a settlement `k` 's' (share 0, no category), a
  recurring instance keeps `<tpl>#YYYY-MM`; `payer_share` → basis points (one not exact is listed and rounded; the
  parity checks each row's yen); `deleted_at` → `del` (ms; an unreadable stamp: the entry's day, listed); a template's
  blank months → `[]`, blank `active_from` → `2000-01`, blank share → null; the config's categories, both default
  shares and the note presets (a missing config tab: not synced). A row the contract can't take (an undated or zero
  amount entry, a bad id, a template with no description) is refused by place, never sent.
- **The plan** (`plan`), against the members' fin-only snapshot (its rows only, by `events_type_person`): each Sheet
  row is **added** (empty slot), **changed** (the slot's last writer was the import: its event id `fin-imp-…`, the same
  op as its fin_log row `who` imp) or unchanged (equal but for `imp`); a live record row whose id the Sheet holds
  nowhere is **deleted** (`del` = now, never removed). A slot a phone wrote last that the Sheet disagrees with, or a
  phone's own row missing from the Sheet, is a **conflict**: listed by slot, written over only with `--force`. A row
  whose id is on a Sheet row the sync refused is left alone.
- **Parity** (`parity`), on the planned state for a dry run and on the record re-read after `--apply`: live rows per
  tab (expenses_p1/p2 by payer, settlements, recurring, config), each person's all-time balance computed the old app's
  way (computeBalance on the Sheet's rows) against `finNet`, to the yen; each month's spend (expenses, live, by
  `d.slice(0, 7)`); the ids of any entry that differs (live, payer, kind, amount, month or the payer's yen) or is on
  one side only. `--apply` exits non-zero unless the parity holds afterwards.
- **Writing:** `fin_import {sync: true, rows: [{type, data, base}]}` (`src/finance.ts syncRows`), 200 rows a request,
  the import's budget rule (refused past 50 % of the day's rows written: run it early in the UTC day). Each row is
  written over its slot only while the slot still holds the event id the plan saw (`base`; null: empty), else counted
  `stale` (someone wrote since: run again); a row already so is a duplicate, so a re-run writes nothing. Entries keep
  `imp: 1`; each write is a fin_log row (`who` imp, `before` the slot's data). The tool first asks the relay a dry,
  empty sync and stops if the relay doesn't know it yet (CI deploys the relay first).
- Tests: `relay/test/finSync.test.ts` (synthetic rows only: the old app's schema, sheets, money and recurring test
  cases, the mapping, the plan, the parity, the mint and the batchGet against mocks, a sync end to end through the
  record), `relay/test/finance.test.ts` (the sync's upsert, `del`, `stale`).

## Budget
Steady use is ~30 rows written a day. An import of 3,000 rows writes ~30k of the account's 100k. `finlog` reads a
page; the nightly check reads the money's rows twice.

## The phone
Two ways in, one screen (`components/finance/MoneyView.svelte`): the old shared-expense app's (sharedfinances
`LedgerScreen` and its sheets) screen for screen, its layout, wording (`i18n/money.ja.json`, from its `ja.js`),
typography (its system font stack, sizes, weights and line heights) and glyphs (`FinIcon.svelte`, its `icons.jsx`),
in fitness's colours, spacing and chrome (the island's ✕), fonts included. Its stylesheet is `components/finance/fin.css`, the old
app's four ported under `.fin`.
- **The band** (sticky): the all-time balance from the viewer's side (「うめに払う分」 / 「うめからもらう分」, or
  精算ずみ; the heading's `aria-label` the whole sentence), ↻ (`MoneySource.refresh`), ⚙, and in the island the
  app's ✕ (back to the island). No settle action: as in the old app, a settlement comes back as an entry (the bank
  import, the sync, or the desk's 精算); one already recorded opens as 精算を編集.
- **支出を追加**, the offline notice (adds wait in the queue), ‹ the month › (› stops at this month), the summary card
  (支出; ひとりあたり as a meter with each person's 負担, 支払い toggled per device; カテゴリー別 as a donut, six
  slices at most), then the entries: 定期の支出 first (the month's unrecorded costs, 未記録 with a tick: one tap, or
  the form when an amount must be typed; then the recorded ones), then a section a day (今日, 昨日, 8月5日(水)). A row:
  its title, then 🐼 / 🐻 (A / B: the old app's marks, the Sheet's p1 / p2) · the category · the viewer's share when
  not even; its trash. A row still in the queue says 保存中… and offers neither. Then 削除ずみ・N件 (closed; 元に戻す).
- **Sheets** (one at a time: `overlay`; each its own chunk): the entry form (金額 → メモ → カテゴリー → 支払った人 →
  日付 → 分担: 半分ずつ · カスタム, カスタム with 「あなたが全額 · 半分 · うめが全額」 over a 5 % slider and the
  breakdown in yen; only a refused amount is said); a delete's confirmation (a row's trash or the form's, whose
  キャンセル hands back what was typed); 設定 (定期の支出 N件を管理, the categories, default splits and note presets
  read-only: edited on the desk, ホームに追加, and in the /money app この端末を外す); 定期の支出 (every cost and what
  the month on screen says of it); a cost's form (名前, 金額 任意, カテゴリー, 支払った人, 毎月の日付, 分担 with 既定;
  its months and from / to ride along untouched; the clock stops or restarts it; 完全に削除 sets the template's `del`).
- Writes are said by a toast (追加しました, 保存しました, 削除しました, 元に戻しました, 停止しました).
- Left out of the old app's 設定: あなたは (the key says who), 言語 and アクセントカラー (the island's), the Sheet link,
  and 削除ずみの行を完全に削除 (the record keeps every row).
- Pure logic: `components/finance/view.ts`; the state: `lib/finance/fold.ts` (rows, then this phone's queue).

| The old app's token | fitness |
|---|---|
| `--bg` (the page, the band) | `--surface` (paper) |
| `--surface` (cards, rows) | `--card` |
| `--sunken` (tracks, pills, presses) | `--c-sunk` |
| `--line` (hairlines) | `--c-edge` 28 % on `--c-card` |
| `--line-input` (field edges, ghost buttons) | `--c-edge` |
| `--ink` / `--ink-2` / `--ink-3` | `--c-ink` / `--c-ink-soft` / `--c-ink-soft` |
| `--accent` (primary fill, meter, tick, focus) | `--c-leaf` fill, `--c-leaf-edge` line, `--c-ink` text |
| `--accent-wash` (settlement row, the meter's other) | `--c-leaf` 16 % on `--c-card` |
| `--danger` | `--c-coral` fill, `--c-coral-text` line and text |
| `--series-1…6` | `--person-a`, `--person-b`, `--c-leaf-edge`, `--c-grape`, `--c-coral-text`, `--c-slate` |
| the sheet's frame | the old app's (`FinSheet`: the title left, a plain ✕, the footer over a hairline; the forms and 定期の支出 full screen) on ui/Sheet's paper (`bare`) |
| spacing: sides, title bar, cards, rows, gaps | fitness's (the owner, 2026-11-29): `--side`, the 48px title bar, `--r-row` cards padded 12 / 14, rows 44–52 with the dashed stitch 12px in, labels 4px in, 14px between blocks and fields, pills 32px |
| fonts, sizes, weights, controls | the old app's own (unchanged) |

### In the island
A member's menu tile お金 (ほか: 結婚式 · ボット · お金; the guest never sees お金: `ui-state/menuGrid.ts`). The sheet
is a lazy feature chunk (`fin.*`: kept once used, never precached). It reads the money from the week store's snapshot
(a member's carries the `fin_*` rows) and writes through the same queue. ホームに追加 (in 設定) explains the three
Safari steps and mints a `paircode` for the new app.

## The /money app
`/money/` (`routes/money`, `components/finance/MoneyApp.svelte`): bare like /gym (no app shell, island or three.js),
its own shell (build-pages/money/index.html, scripts/headers.ts), manifest (`static/money/`: id, scope, start_url
`/money/`, name お金, the old app's icons, 180 · 192 · 512, the latter two maskable too as its
manifest listed them) and service worker (`service-worker.js?entry=money`, scope `/money/`: precaches the list
headers.ts writes beside its shell alone, its sheets' chunks included, never stores `/api`). No font of its own: the
page is the system fonts (the chrome falls back to iOS's rounded gothic).
- **Worker** (`service-worker/money.ts`): a launch is this version's cached shell at once (version-checked as the
  island's), the browser's update check on the navigation installing a deploy in the background; a deploy's install
  copies the unchanged hashed files from the older cache (only the shell, the manifest and the changed chunks
  fetched), and activate keeps that older cache while a page open at the time is (`HELD_KEY`), so it still opens its
  lazy views offline. The island's worker carries the お金 sheet's `fin` chunks by name (`caches.ts carriedNameOf`).
- **Pairing:** the 8-letter code (`pairredeem`), or the key pasted (`whoami`); the guest's: メンバー専用. A paired
  app can mint a code for another phone too (設定 → ホームに追加).
- **Data:** `snapshot {kinds: 'fin'}` paged, then polled `since`, kept in IndexedDB `island-money`; writes go through
  `sync/queue.ts` (an offline add waits, 保存中…; one the record refuses is said: 保存できませんでした). A poll that
  brings nothing new stores only its cursor (`moneyCache.ts writeCursor`): the rows, the ledger (`finFold` memoised on
  the money rows themselves) and the copy left alone.
- **この端末を外す** drops the queued and acked `fin_*` ops and the copy. In the home-screen app (its own storage,
  `navigator.standalone`) the key, who it is, the live outbox and any island snapshot go too. In a browser tab (the
  island's storage) the island's key, queue, outbox and snapshot stay: clearing them signed the island out and lost its
  unsent events; only the page lets go (`island.moneyOff`: it asks for a code again). The worker's cache stays (public
  files only, and an offline launch after pairing again needs it).
- **Budget** (`scripts/load-budget.ts`): first-load JS ≤ 147 KB gz (the bare root layout alone is 116.5; the old
  app's screen came to 144.6 with every sheet a chunk), a fresh container ≤ 300 KB.
- `?demo` (test mode only): the made-up ledger (`store/demo/fin.ts`), `&as=G` the refusal.
- Needs the real iPhone: Add to Home Screen picking up お金's manifest and icon, and the app staying in its scope.

## The desktop
`/money/` on a window ≥ 900 px wide is お金の管理 (`app/src/lib/components/finance/desk/`, its own lazy chunk): members
only, mouse and keyboard, online (no queue: a change is previewed, and either the record took it or the status line
says 未送信 with 再送, the same event ids).
- **記録:** one virtualised table of every entry (`EntryTable.svelte`, rows drawn a window at a time), sortable by any
  column, with each row's running all-time balance (A's side) and a totals row for the filtered set. Filters live in
  the URL (`from`, `to`, `payer`, `cat`, `kind`, `q`, `del`, `sort`, `tab`: `filters.ts`). A cell edits in place: Enter
  or a double click opens it, Enter saves, Esc drops, Tab saves and moves on. "/" searches.
- **Batches** (`batches.ts`): every change is a list of slot ops (before, after) sent as ONE `events` group under a
  batch id, all or none (≤ `GROUP_MAX` rows). A bulk change (category, payer, share, delete, restore) is previewed
  first: the row count and the balance before → after; a delete needs 「削除」 typed; a row changed elsewhere since the
  preview plans it again and shows it again (`stalePlan`), never writing the old values back. ⌘Z sends the inverse as
  another batch, leaving any slot someone changed since alone; a new entry undone is deleted (`del`), never removed.
  Texts go cleaned as the record keeps them (`cleanBatch`), so ⌘Z finds its own row; a cell the record would refuse
  (a date off the calendar, an amount outside 1…1億, a share outside 0–100) is not sent: its editor stays open with
  the text as typed (aria-invalid), the reason under the cell (`cellEdit`).
- **履歴:** a row's `finlog` (who, when in Tokyo, each field before → after) in a drawer.
- **精算** prefilled with who owes whom and how much; **定期**: every template field and a 12-month grid (recorded, due,
  not scheduled; a due fixed-amount month records with a click, its instance id); **設定**: categories, each person's
  default share, note presets; forward only (no past entry is rewritten).
- **Export** of the rows in view, made in the browser: CSV (BOM, CRLF, formula-like cells kept as text), a TSV copy for
  Google Sheets, and XLSX from `xlsx.ts` (no dependency: five parts zipped stored, ~2 KB gzipped, loaded on use).
- **The key:** このパソコン → このセッションだけ moves the key to the tab's sessionStorage; 忘れる removes it. No key:
  a pairing code (`pairredeem`); with このセッションだけ nothing goes into localStorage (not `island.me` either). A
  browser holding another person's island key (the guest's, the other member's) has it replaced only on a confirm
  (their unsent island events dropped, as the island's own pairing does); refused, the new key is the tab's alone.
  The guest sees 「メンバー専用」 and nothing is asked of the relay.
- **Reads:** on the window's return (focus and visibilitychange) one read, none while one runs or within 30 s
  (`refreshBack`); the search is folded once a keystroke and each entry once (`filters.ts`), the URL written once the
  typing pauses (`deskParts.ts debounced`).
- **Words:** the phone's (the old app's), one spelling a term: メモ, 既定の分担, よく使うメモ, 記録ずみ, 定期の支出,
  未分類, 金額は変動; one yen sign, `formatYen`'s half-width ¥ in every engine. 支出を追加 / 精算 is a dialog centred in
  the window; 保存 says a refused field at the field. The menus (書き出す, このパソコン) close on Esc, a press outside
  and a dialog opening.
- Tests: `desk/*.test.ts` (filters, inverse ops, CSV/XLSX), `e2e/money-desk.spec.ts` (1440×900, Chromium and WebKit, a
  record of its own seeded with made-up money).
- Follow-up: `desk/EntryDialog.svelte` and `labels.ts balanceLine` fold into the shared finance components.
