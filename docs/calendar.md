# 予定調整カレンダー

Chosen months (≤ 6) and names we set (≤ 30); friends open the link and mark days ○ · △ · ✕ as one of those names
(pick only; the link is the capability). Record and `POST /share/mark`: [sharing](sharing.md); the
model `contract/calendar.ts` (rows packed a character a day; a write ≤ 62 cells, last writer wins
a cell).

## The board

`components/calboard/Board.svelte` over `lib/calendar/sync.svelte.ts`'s `CalSync`, the viewer's and the app's. A sticky who row (名前を選んで入力, or the name ▾ and 入力 | 結果) over a 20 px live status line; the
month (Monday first, rows 52 px at ≤ 700 px tall else 58: a month above the fold at 375×667); a day shows ◎ or the ○
count, `✕n` and a tint (results) or my mark and `○n` (input). Input taps cycle ○ → △ → ✕ → blank, said
in a live region; results taps open `DayDetail`. Under it: the legend, holidays
(`jpHolidays.ts`), まとめて入力 (取り消す) or 候補日 (`summary.ts`), 入力状況.

## Saving

Pending cells go 1.2 s after the last tap (62 a request, one in flight); the reply shows with unconfirmed cells over
it. Hidden: a keepalive of the cells not in flight. Offline retries 5 / 15 / 60 s and on online; busy 60 s; stale
reads once and resends; bad drops; gone shows the link's card. Reads on visible or focus (≥ 15 s apart) and every
60 s while touched in the last 3 minutes, never while a write is pending.

## The viewer

`pub/calendar/CalendarShare.svelte`: the title bar (日本 | EN) over the board; `markWrite.ts` writes;
the name and unsent cells in localStorage `cal:<FNV-1a of the token>` (`local.ts`), never the token. Opens on 結果
for a name with marks, else 入力; no name, 結果.
