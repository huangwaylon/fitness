# 予定調整カレンダー

Chosen months (≤ 6) and names we set (≤ 30); friends open the link and mark days ○ · △ · ✕ as one of them
(pick only; the link is the capability). Record and `POST /share/mark`: [sharing](sharing.md); the
model `contract/calendar.ts` (rows packed a char a day; ≤ 62 cells a write, last writer wins).

## The board

`components/calboard/Board.svelte` over `lib/calendar/sync.svelte.ts`'s `CalSync`, viewer's and app's. A sticky who row (名前を選んで入力, or the name ▾ and 入力 | 結果) over a live status line; the
month (Monday first; rows 52 px at ≤ 700 px tall else 58: all in view at 375×667); a day shows ◎ or the ○
count, `✕n` and a tint (results) or my mark and `○n` (input). Input taps cycle ○ → △ → ✕ → blank (said by
word); results taps open `DayDetail`. Under it: the legend, holidays
(`jpHolidays.ts`), まとめて入力 (取り消す) or 候補日 (`summary.ts`), 入力状況.

## Saving

Pending cells go 1.2 s after the last tap (62 a request, one in flight); unconfirmed cells lie over the reply.
Hidden or disposed: a keepalive of the cells not in flight or kept. Offline retries 5 / 15 / 60 s, then on
online, focus or a tap; busy (or a reply not ours) shows もう一度, retried once at 60 s; no timer runs hidden.
Stale reads once; bad drops; gone: the link's card. Reads on visible or focus (≥ 15 s apart) every 60 s
while touched in 3 min, never while writing.

## The viewer

`pub/calendar/CalendarShare.svelte`: the title bar (日本 | EN) over the board; `markWrite.ts` writes;
name and unsent cells in localStorage `cal:<FNV-1a of the token>` (`local.ts`), never the token. Opens on 結果
for a name with marks or none, else 入力.
